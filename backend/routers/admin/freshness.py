"""관리자 데이터 신선도 라우트

스케줄러 completed 여부와 별개로 "DB 행이 실제로 갱신되었는가" 를
종목별로 한 번에 보여준다. 헛바퀴 감지를 위해 종목마다:
  - last_updated: DB 행에 박힌 마지막 갱신 시각
  - last_job: 마지막 수집 작업 시각·처리 건수 (crawl_jobs)
  - new_rows: last_job.started_at 이후 새로 들어온 행 수 (가능한 종목만)
  - status: green/yellow/red/unknown + 헛바퀴면 red 격상 · paused = 일부러 꺼 둔 수집(세션 581, 경보 대상 아님)
"""

import logging
from datetime import date, datetime, timedelta, timezone

from fastapi import Depends
from sqlalchemy import func, select, text
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session

from config.crawl_switches import NAVER_JOB_IDS, naver_crawl_enabled
from config.legal_rates import BOK_BASE_RATE, BOK_BASE_RATE_DATE, legal_rent_conversion_cap
from db.mb_models import MBTrade, OfficetelPresaleSchedule, RentalScheduleOfficial, UnsoldHistory
from db.models import Article, Complex, ComplexOfficialPrice, ComplexPriceHistory, CrawlJob, RegionStats
from deps import get_admin_user, get_db
from services.cache import get_cache

from ._shared import router
from .freshness_meta import FRESHNESS_ITEMS

logger = logging.getLogger(__name__)

# data-freshness 캐시 (세션 260). compute_freshness 가 종목마다 표를 훑는 집계라 5초+.
# 관리자 화면(30초 폴링)·수동 수집 후 무효화만 캐시 공유. monitor 는 직접 compute 유지
# (10분 1회라 캐시 이득 0 + stale 캐시 false alarm 위험). 고정 5분 TTL.
_FRESHNESS_CACHE_NAME = "freshness"
_FRESHNESS_CACHE_KEY = "data_freshness"

# batch 윈도우 — 같은 scheduler_job_id 의 잡들이 이 시간 안에 연속 끝나면 한 batch.
# crawl_articles_batch (50단지) 가 보통 수 분~10분 안에 끝남. 60분이면 한 batch 가
# 통째로 들어오고 그 다음 interval (12h) 와는 충분히 구분된다.
_BATCH_WINDOW_MINUTES = 60

# 회차 부모 행 job_type — 자식(단지별 행)과 같은 scheduler_job_id 를 쓰지만 단위가 달라(단지 수 vs 매물 수)
# _last_job 합산에서 뺀다. 값 = crawler/service_discover.py ARTICLES_BATCH_JOB_TYPE (B26 — 시험이 대조,
# 무거운 crawler 모듈을 라우터가 import 하지 않으려고 글자로 둔다).
_ROUND_PARENT_JOB_TYPES = ("articles_batch",)

# 헛바퀴 판정 최소 대상 건수 기본값 — 카드별 meta["spinning_min_total"] 이 없으면 이 값(1).
# 세션 421 04:13 헛경보(매물 상세 회차 #58967 대상1·처리0)는 매물 상세(article_detail)
# 카드에만 해당하는 사례라, 문턱은 freshness_meta.py 의 그 카드 항목에만 5 로 올려 두고
# 나머지 카드는 옛 동작(대상 1건도 헛바퀴로 잡음)을 그대로 유지한다(세션 421 #612 보완 — 전역
# 5는 대상 중앙값 0인 단지 상세 카드의 헛바퀴 감지를 사실상 꺼버렸다).
_DEFAULT_SPINNING_MIN_TOTAL = 1

# 카드 하나가 스케줄 회차 여러 개를 함께 세는 경우(세션 422) — 카드의 scheduler_job_id → 함께 볼 id 들.
# 단지 관리비 받기는 06:20(kapt_costs)·12:40(kapt_costs_noon)·21:00(kapt_costs_evening, 세션 426)
# 세 회차가 같은 함수·같은 표를 채운다.
# 한 회차가 포털 장애로 실패하고 다른 회차만 성공한 날에도 카드(와 이 함수를 쓰는 monitor 의
# "자료 오래됨" 경보)가 "받았음"으로 보게 한다. 여기 없는 카드는 옛 동작(단일 id ==) 그대로.
_CARD_SCHEDULER_IDS: dict[str, tuple[str, ...]] = {
    "kapt_costs": ("kapt_costs", "kapt_costs_noon", "kapt_costs_evening"),
}


def _scheduler_id_match(scheduler_job_id: str | tuple[str, ...]):
    """단일 id 면 ==(옛 동작), 묶음이면 IN — CrawlJob 조회 조건."""
    if isinstance(scheduler_job_id, tuple):
        return CrawlJob.scheduler_job_id.in_(scheduler_job_id)
    return CrawlJob.scheduler_job_id == scheduler_job_id


def _to_utc(value):
    """date / naive datetime / aware datetime → tz-aware UTC datetime (또는 None)."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, tzinfo=timezone.utc)
    return None


def _status(last_updated: datetime | None, expected: int, now: datetime) -> str:
    """신호등: green/yellow/red/unknown — yellow=1.5x, red=3x"""
    if last_updated is None:
        return "unknown"
    age = (now - last_updated).total_seconds()
    if age <= expected * 1.5:
        return "green"
    if age <= expected * 3.0:
        return "yellow"
    return "red"


def _last_job(db: Session, scheduler_job_id: str | tuple[str, ...]) -> dict | None:
    """마지막 batch 통계 — 같은 scheduler_job_id 의 잡들이 _BATCH_WINDOW_MINUTES
    안에 연속 실행된 묶음의 processed/total 합산.

    `crawl_articles_batch` 가 50단지 한 번에 도는 동안 단지별로 CrawlJob row 가
    N개 생긴다. 마지막 1건만 보면 0/0 잡 (매물 0건 단지) 이 우연히 마지막이면
    "처리 0/0" 으로 misleading. batch 합산 = 진짜 활동량 (세션 219 false alarm
    회귀 가드).
    """
    # 1) 가장 최근 completed_at 1건으로 batch 의 "끝" 식별
    tail = db.execute(
        select(CrawlJob.completed_at, CrawlJob.started_at)
        .where(
            _scheduler_id_match(scheduler_job_id)
            & (CrawlJob.status == "completed")
            & CrawlJob.job_type.notin_(_ROUND_PARENT_JOB_TYPES),
        )
        .order_by(CrawlJob.completed_at.desc())
        .limit(1)
    ).first()
    if tail is None:
        return None
    batch_end = tail.completed_at
    # 2) batch 시작 = 마지막 completed_at 에서 _BATCH_WINDOW_MINUTES 이전까지의 잡들
    window_start = batch_end - timedelta(minutes=_BATCH_WINDOW_MINUTES)
    agg = db.execute(
        select(
            func.min(CrawlJob.started_at).label("batch_start"),
            func.max(CrawlJob.completed_at).label("batch_end"),
            func.coalesce(func.sum(CrawlJob.processed_items), 0).label("proc_sum"),
            func.coalesce(func.sum(CrawlJob.total_items), 0).label("total_sum"),
        )
        .where(
            _scheduler_id_match(scheduler_job_id)
            & (CrawlJob.status == "completed")
            & (CrawlJob.completed_at >= window_start)
            & CrawlJob.job_type.notin_(_ROUND_PARENT_JOB_TYPES),
        )
    ).first()
    if agg is None or agg.batch_start is None:
        return None
    started = agg.batch_start
    completed = agg.batch_end
    return {
        "started_at": _to_utc(started).isoformat() if started else None,
        "completed_at": _to_utc(completed).isoformat() if completed else None,
        "processed_items": int(agg.proc_sum or 0),
        "total_items": int(agg.total_sum or 0),
        "_started_at_dt": _to_utc(started),  # 내부 계산용 (new_rows = batch 시작 기준)
    }


def _approx_count(db: Session, table_name: str, exact_stmt) -> int:
    """대형 테이블 행수 근사 — pg_class.reltuples (인덱스 없이 즉시, 풀스캔 회피).

    articles(121만)·trades(80만)·complex_price_history(36만)·complexes(6.4만) 의 정확 count 는 풀스캔이라
    부하 시 8초 statement_timeout 을 넘겨 monitor 를 죽였다(세션 342). freshness 의 count 는
    화면 "대략 N건" 표시용이라 근사로 충분. reltuples 는 autovacuum/analyze 후 갱신되며
    평상시 오차 <1%(실측 0%). SQLite(테스트)는 reltuples 가 없으므로 정확 count 로 폴백.
    """
    dialect_name = db.bind.dialect.name if db.bind else ""
    if dialect_name != "postgresql":
        return db.execute(exact_stmt).scalar() or 0
    approx = db.execute(
        text("SELECT reltuples::bigint FROM pg_class WHERE relname = :t").bindparams(t=table_name)
    ).scalar()
    # reltuples = -1 (ANALYZE 한 번도 안 됨) 또는 None 이면 정확 count 로 폴백.
    if approx is None or approx < 0:
        return db.execute(exact_stmt).scalar() or 0
    return int(approx)


def _region_stats_freshness(db: Session) -> tuple:
    """동네 공식 통계 카드 (최근 받은 시각, 행 수) — 표가 없으면(V072 미적용) 화면 전체가 깨지지 않게 (None, 0)."""
    try:
        with db.begin_nested():
            return tuple(db.execute(
                select(func.max(RegionStats.loaded_at), func.count(RegionStats.region_code))
            ).one())
    except (ProgrammingError, OperationalError):
        logger.warning("신선도: 동네 공식 통계 표를 읽지 못해 빈 카드로 둬요")
        return (None, 0)


def compute_freshness(db: Session) -> dict:
    """종목별 신선도 + 헛바퀴 감지 신호 계산 (DB 세션만 의존).

    라우터·monitor 양쪽이 호출. 응답 형식은 기존 /data-freshness 와 동일.
    """
    now = datetime.now(timezone.utc)

    # 종목별 (last_updated, count) — 1쿼리씩.
    # ⚠ 대형 테이블(articles 121만·trades 80만·complex_price_history 36만·complexes 6.4만)은
    # max+count 를 묶으면 count 풀스캔이 max 인덱스를 무효화하고, 정확 count 풀스캔 자체가
    # 부하 시 8초 statement_timeout 을 넘겨 monitor 를 죽였다(세션 342).
    # → max 는 인덱스 역스캔(ms)으로 분리, count 는 reltuples 근사(_approx_count, 즉시)로.
    # ⚠ "max 는 인덱스 역스캔" 은 해당 컬럼에 인덱스가 있어야만 성립한다 — articles 는
    # V038(updated_at)·V039(created_at), trades·complex_price_history·complexes 는
    # V048(세션 381) 로 인덱스를 갖췄다. 인덱스 없이 분리만 하면 여전히 풀스캔(Seq Scan)이다.
    # 소형 테이블은 정확 count 유지(풀스캔 부담 0). 메모리 [[feedback-combined-aggregate-index-void]] 답습.
    art_max = db.execute(select(func.max(Article.updated_at))).scalar()
    art_count = _approx_count(db, "articles", select(func.count(Article.article_no)))
    cph_max = db.execute(select(func.max(ComplexPriceHistory.recorded_at))).scalar()
    cph_count = _approx_count(db, "complex_price_history", select(func.count(ComplexPriceHistory.id)))
    trade_max = db.execute(select(func.max(MBTrade.recorded_at))).scalar()
    trade_count = _approx_count(db, "trades", select(func.count(MBTrade.id)))
    cpx_max = db.execute(select(func.max(Complex.last_crawled_at))).scalar()
    cpx_count = _approx_count(db, "complexes", select(func.count(Complex.complex_no)))
    # V050(세션 385): official_price 도 동일 패턴으로 분리 — max 는 ix_complex_official_prices_collected_at
    # 인덱스 스캔, count 는 _approx_count 근사. 138,795행(28MB)이라 지금 당장 8초 timeout 위험은
    # 없었으나(EXPLAIN 33.5ms), 월 1회 갱신 데이터를 10분마다 풀스캔하는 낭비를 V048과 함께 정리.
    op_max = db.execute(select(func.max(ComplexOfficialPrice.collected_at))).scalar()
    op_count = _approx_count(db, "complex_official_prices", select(func.count(ComplexOfficialPrice.id)))
    raw: dict[str, tuple] = {
        "complexes": (cpx_max, cpx_count),
        "articles": (art_max, art_count),
        "complex_price_history": (cph_max, cph_count),
        "unsold": db.execute(select(func.max(UnsoldHistory.recorded_at), func.count(UnsoldHistory.id))).one(),
        "childcare": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                (CrawlJob.scheduler_job_id == "collect_childcare") & (CrawlJob.status == "completed"),
            )
        ).one(),
        # 세션 359: 당시 Infra.emergency_updated_at 컬럼이 없어 childcare 와 동일하게
        # CrawlJob.completed_at 경유로 최신성을 측정했다.
        # 세션 394 현행화: V054 로 컬럼 자체는 생겼지만(배치 순환 키 용도), 월 1회 잡이라
        # CrawlJob 기준 측정을 그대로 유지한다. air/crime 처럼 max(emergency_updated_at)
        # 으로 전환하는 것도 선택지이나, 지금 방식으로도 신선도 판정이 정확해 굳이 바꾸지
        # 않는다(전환하려면 childcare 와 함께 같은 결로 옮기는 편이 일관적).
        "emergency": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                (CrawlJob.scheduler_job_id == "collect_emergency") & (CrawlJob.status == "completed"),
            )
        ).one(),
        # 세션 473: 동네 공식 통계(부동산원) — 받은 시각·행 수. 월 1회(16일)라 31일 기준.
        "region_stats": _region_stats_freshness(db),
        "public_trades": (trade_max, trade_count),
        # 신규 3종 (세션 359) — "조용한 실패"(0건인데 status=completed) 가 monitor.py
        # 의 작업실패 감지를 우회하는 사각지대를 이 신선도 축으로 메운다. 전량 upsert
        # 구조라 created_at 없이 fetched_at/collected_at 최신성만 측정(air_quality 패턴 답습).
        "officetel_presale": db.execute(
            select(func.max(OfficetelPresaleSchedule.fetched_at), func.count(OfficetelPresaleSchedule.id))
        ).one(),
        "rental_presale": db.execute(
            select(func.max(RentalScheduleOfficial.fetched_at), func.count(RentalScheduleOfficial.id))
        ).one(),
        # 세션 581: 정부 전세 신고 — 표(V077)가 아니라 작업 기록으로 잰다(적용 전에도 카드 전체가 안 깨지게).
        # 저장 0건으로 끝난 회차는 세지 않는다 — 창구가 빈 응답만 줘도 completed 라, 세면 카드가 계속 초록이다.
        "public_rents": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                (CrawlJob.scheduler_job_id == "collect_public_rents") & (CrawlJob.status == "completed")
                & (CrawlJob.processed_items > 0),
            )
        ).one(),
        "official_price": (op_max, op_count),
        # 세션 359: 매물 상세 보강(crawl_details) — "몇 시간이고 0건만 처리해도
        # completed 로 조용히 끝나는" 사각지대 사례. articles 카드는 crawl_articles
        # (매물 목록 수집, 별개 잡) 기준이라 이 잡을 못 잡는다.
        "article_detail": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                (CrawlJob.scheduler_job_id == "crawl_details") & (CrawlJob.status == "completed"),
            )
        ).one(),
        # 세션 359: 시급하지 않다고 분류됐던 잡도 마저 메움(사장님 지시 — 전체 적용).
        "complex_metric": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                (CrawlJob.scheduler_job_id == "collect_metrics") & (CrawlJob.status == "completed"),
            )
        ).one(),
        # 세션 359: test_scheduler_monitoring_coverage.py(CI 커버리지 검사)가 실제로
        # 찾아낸 사각지대 — article_detail과 동일 패턴.
        "complex_detail_apt": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                (CrawlJob.scheduler_job_id == "complex_detail_APT") & (CrawlJob.status == "completed"),
            )
        ).one(),
        "complex_detail_opst": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                (CrawlJob.scheduler_job_id == "complex_detail_OPST") & (CrawlJob.status == "completed"),
            )
        ).one(),
        # V051: K-apt 관리비 연동 2종 — CrawlJob 경유(childcare 패턴). 관리비
        # 테이블을 직접 스캔하지 않는 이유는 max+count 풀스캔이 monitor 10분 주기에
        # 얹히는 것을 피하기 위함(세션 342 답습) + 매칭 잡은 애초에 쓰는 테이블이 다름.
        "kapt_match": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                (CrawlJob.scheduler_job_id == "kapt_match") & (CrawlJob.status == "completed"),
            )
        ).one(),
        "kapt_costs": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                _scheduler_id_match(_CARD_SCHEDULER_IDS["kapt_costs"]) & (CrawlJob.status == "completed"),
            )
        ).one(),
        # 세션 582: 정부 새 소식 — 스케줄러 밖이라 scheduler_job_id 가 비어 있어 job_type 으로 찾는다.
        # 표(V078)가 아니라 작업 기록으로 잰다(표가 없어도 목록 전체가 안 깨지게).
        "policy_news": db.execute(
            select(
                func.max(CrawlJob.completed_at),
                func.coalesce(func.max(CrawlJob.processed_items), 0),
            ).where(
                (CrawlJob.job_type == "policy_news") & (CrawlJob.status == "completed"),
            )
        ).one(),
    }

    naver_on = naver_crawl_enabled()
    items = []
    for meta in FRESHNESS_ITEMS:
        key = meta["key"]
        last_raw, count = raw[key]
        last_updated = _to_utc(last_raw)
        sched_id = meta.get("scheduler_job_id")
        # 네이버 수집을 꺼 둔 동안 — 같은 표를 채우는 정부 잡이 있으면 그 잡으로 재고, 없으면 "꺼 둠"
        paused = False
        if not naver_on and sched_id in NAVER_JOB_IDS:
            sched_id = meta.get("naver_off_job_id", sched_id)
            paused = sched_id in NAVER_JOB_IDS

        # 작업 메타 (해당 종목에 정기 job 있는 경우만)
        job = _last_job(db, _CARD_SCHEDULER_IDS.get(sched_id, sched_id)) if sched_id else None
        job_start = job.get("_started_at_dt") if job else None

        # N0: 작업 시작 후 신규 행 수 (가능한 종목만)
        new_rows: int | None = None
        new_rows_kind = meta.get("new_rows_kind")  # "created_at" | "recorded_at" | None
        if job_start and new_rows_kind == "created_at" and key == "articles":
            new_rows = int(db.execute(
                select(func.count(Article.article_no)).where(Article.created_at >= job_start)
            ).scalar() or 0)
        elif job_start and new_rows_kind == "created_at" and key == "complexes":
            new_rows = int(db.execute(
                select(func.count(Complex.complex_no)).where(Complex.created_at >= job_start)
            ).scalar() or 0)
        elif job_start and new_rows_kind == "recorded_at" and key == "complex_price_history":
            new_rows = int(db.execute(
                select(func.count(ComplexPriceHistory.id)).where(ComplexPriceHistory.recorded_at >= job_start)
            ).scalar() or 0)

        # 헛바퀴 감지: 작업 메타로 status 격상
        status = _status(last_updated, meta["expected_interval_seconds"], now)
        spinning = False
        if job is not None:
            # processed_items=0 이고 total_items>=문턱 이면 헛바퀴. 문턱은 카드별
            # meta["spinning_min_total"](없으면 1=옛 동작). 대상이 몇 건뿐인 회차
            # (상한 재시도 매물 등)만 실패하는 것은 헛바퀴가 아닌 카드만 문턱을
            # 올려 예외로 둔다(세션 421 04:13 헛경보 — article_detail 카드 한정).
            min_total = meta.get("spinning_min_total", _DEFAULT_SPINNING_MIN_TOTAL)
            if job["processed_items"] == 0 and job["total_items"] >= min_total:
                spinning = True
            # N0 측정 가능 + 작업 후 신규 행 0 + 종목 특성상 신규가 기대되는 경우
            if new_rows is not None and new_rows == 0 and meta.get("new_rows_expected", False):
                spinning = True
        if paused:
            status, spinning = "paused", False
        if spinning and status in ("green", "yellow"):
            status = "red"

        # 응답 객체 (내부 _started_at_dt 제거)
        last_job_out = None
        if job is not None:
            last_job_out = {k: v for k, v in job.items() if not k.startswith("_")}

        items.append({
            "key": key,
            "label": meta["label"],
            "count": int(count or 0),
            "last_updated": last_updated.isoformat() if last_updated else None,
            "expected_interval_seconds": meta["expected_interval_seconds"],
            "status": status,
            "spinning": spinning,
            "last_job": last_job_out,
            "new_rows": new_rows,
        })

    # 손으로 적는 상수(config/legal_rates.py) — 금통위 뒤 사람이 고친다. 화면에 날짜와 함께 보여 낡음을 드러낸다(세션 473).
    legal_rates = {
        "bok_base_rate": BOK_BASE_RATE,
        "bok_base_rate_date": BOK_BASE_RATE_DATE,
        "legal_rent_conversion_cap": legal_rent_conversion_cap(),
    }
    return {"items": items, "generated_at": now.isoformat(), "legal_rates": legal_rates}


def get_freshness_cached(db: Session) -> dict:
    """compute_freshness 의 5분 TTL 캐시 래퍼 (라우터 전용).

    monitor 는 호출하지 않는다 (직접 compute 로 실시간 알림 보장). 관리자 화면은 30초
    폴링이라 캐시 없이는 풀스캔 부하가 크다. 수집 직후 invalidate_freshness_cache() 로
    무효화되므로 수동 수집 결과는 즉시 반영된다.
    """
    cache = get_cache(_FRESHNESS_CACHE_NAME)  # dynamic 인자 없음 = 고정 5분 TTL
    cached = cache.get(_FRESHNESS_CACHE_KEY)
    if cached is not None:
        return cached
    result = compute_freshness(db)
    cache.set(_FRESHNESS_CACHE_KEY, result)
    return result


def invalidate_freshness_cache() -> None:
    """수집 직후 호출 → 다음 data-freshness 조회가 fresh compute (화면 즉시 반영)."""
    get_cache(_FRESHNESS_CACHE_NAME).delete(_FRESHNESS_CACHE_KEY)


@router.get("/data-freshness")
def get_data_freshness(
    db: Session = Depends(get_db),
    admin: dict = Depends(get_admin_user),
):
    """종목별 신선도 + 헛바퀴 감지 신호 일괄 반환 (5분 캐시)."""
    return get_freshness_cached(db)
