"""크롤링 수집기 모니터 — 장애 감지 + 쿨다운 + 텔레그램 알림.

APScheduler 의 monitor job 이 주기적으로 run_monitor() 를 호출한다.
감지 신호 3종: 작업 실패 / 작업 마비 / 데이터 미축적.
설계 = docs/superpowers/specs/2026-05-18-crawler-telegram-monitoring-design.md
"""

import logging
import os
import re
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, case, func, select, text

from config.crawl_switches import paused_job_types
from crawler.alert_format import _kst_stamp, format_issue_message, format_resolved_batch
from crawler.plain_words import explain_error, job_words, status_words
from db.models import CrawlJob, MonitorAlert
from routers.admin.freshness import compute_freshness
from services.telegram import send_telegram
from utils import utcnow

logger = logging.getLogger(__name__)

# 작업 마비 판정 — running 인 채 이 시간 넘으면 stale (기본)
_STALE_HOURS = 1
# job_type 별 stale 임계 override (시간) — 정상적으로 오래 도는 잡의 오탐 방지.
# 배경(세션 266): public_trade_data 는 정상 69~105분(실측 4139~6291초) 도는데
# 기본 1h 임계로 "마비" 오탐(5/29 가짜 경보). 정상 최대 소요의 ~2배로 여유.
# 배경(2026-08-15): official_price(공동주택 공시가격, 매월 15일 06:30) 가 이 표에
# 누락돼 8/15 첫 정기 실행(job 43010)이 07:31 오탐 sweep(cancelled + 텔레그램
# "마비 의심" 실발화) — 실제로는 07:55 까지 44,621행 수집 중이었다. 8/10 수동
# 실행 2건(41781·41797)도 동일하게 도중 sweep. 관측 정상 소요 = 청크당 3h36m
# (24,719건·25,475건), 전량 fresh 1패스 약 7.2h → ~2배 여유로 16h.
_STALE_HOURS_BY_TYPE = {
    # ⚠ 3h 는 관측 최대(262분=4.4h)보다 작아 이미 부족했다(2026-09-14 실측).
    #    관측의 ~2배인 8h 로 상향 — kapt_match 4h→8h 와 같은 사유.
    "public_trade_data": 8,
    # 전세 신고(세션 581): 매매와 같은 본체·같은 창구 규칙이고 달 수는 6(매매 24)이라 더 짧게 끝날 것으로 본다(추정 —
    # 첫 회차를 재기 전이라 매매와 같은 값으로 둔다).
    "public_rent_data": 8,
    "official_price": 16,
    # kapt(세션 388): 매칭=2.2만 kapt 단지 목록 + 매칭분 기본정보 1콜로 1h 초과 상시.
    # 관리비=500단지×22콜이라 1h 경계 — 둘 다 예외 등록.
    # ⚠ kapt_match 4h 는 여유가 부족했다(세션 369 오탐 sweep) → 8h 로 상향.
    #    세션 425 부터 K-apt 호출 간격이 1.5초라 기본정보 14,747건 × 1.5s ≈ 6.1h 다
    #    (0.3초 시절 09-21 회차 150분). 21일 14:50 으로 옮겨 혼자 돌고(세션 426), 12:40 관리비
    #    회차가 늦게 끝나 간격을 나눠 쓰는 날도 약 +0.2h 다.
    #    세션 583: 읍·면 단지가 붙어 기본정보가 약 1.52만 → 1.78만 건(12-21 회차 6.4h → 약 7.5h) → 12h.
    "kapt_match": 12,
    "kapt_costs": 3,
    # childcare(세션 393): 배치 100 → 전량(2,938단지) 전환. 호출은 시군구당 1콜
    # 캐시 재사용이라 ~248콜뿐이지만 단지별 반경 매칭까지 합쳐 예상 20~30분이다.
    # 기본 1h 로도 넉넉해 보이나 첫 실전(2026-10-01) 관측 전이라, official_price
    # 가 이 표에 없어 도중 sweep 당한 오탐 사고(세션 369)를 되풀이하지 않도록
    # 보수적으로 3h 선등록한다. 첫 실전 소요 관측 후 조정 가능.
    "childcare": 3,
    # 상세 백필(세션 402): 00:20 배치 1500 ≈ 38분 / 12:20 배치 4000 ≈ 100분 설계.
    # ⚠ 첫 실전(2026-09-14 12:20)에서 **이 표에 없어 기본 1h 로 판정돼 66분에 sweep**
    #    당했다 — official_price(세션 369)·kapt_match 와 **똑같은 오탐 sweep 사고**가
    #    새 잡에서 그대로 재발한 것이다. 배치가 4000 으로 고정이라 매일 같은 지점에서
    #    죽는다(취소 전까지 채운 데이터는 커밋돼 손실은 없으나 회차가 늘 미완주).
    # 관측 최대(100분)의 ~2배 여유로 4h. 배치를 더 키우면 이 값도 함께 올린다.
    "article_detail_backfill": 4,
    # 시세 이력 소급(매일 03:30): 평균 6분이나 **관측 최대 354분(5.9h)** — 대상 단지가
    # 몰린 날 국토교통부 API 를 길게 훑는다. 표에 없어 기본 1h 로 판정돼 90일간
    # monitor 가 3회 cancelled 시켰다(2026-09-14 실측). 관측의 ~2배인 12h.
    "price_backfill": 12,
    # 시세 이력 수집(수요일 04:00): 관측 최대 38분이나 1h 경계라 보수적으로 3h.
    "price_history": 3,
    # 동네 통계 받기(SGIS, 세션 456): 본 실행 ≈7천 + 홍수·산사태 수천 콜(run_sgis_area_refresh.py 머리말과 같은 값)
    # × 0.2초+응답이라 1h 경계를 넘을 수 있다. 정기 등록은 하지 않는다(새 파일이 나올 때 사람이 돌림 — 세션 462).
    # 2026-10-12 전량 실행이 3h15m(호출 12,859) 걸려 옛 임계 3h 에 12:32 monitor 가 cancelled 로 쓸었다
    # (회차 끝에 completed 로 덮임). 실측의 ~2배인 7h.
    "sgis_area": 7,
    # 매물 수집 배치 회차 행(01·13시, B26): 최장 배치 80분(service_discover reset_round_canary 주석) — 1h 경계를 넘을 수 있어
    # 정상 최대의 약 2배인 2h.
    "articles_batch": 2,
}
# 실패 작업 조회 윈도 — 최근 이 시간 내 failed 만
_FAILED_WINDOW_HOURS = 24

# 실패 버스트 판정 — 이 창 안에 이만큼 failed 가 몰리면 "묶음 실패" 로 별도 발화.
# 배경(2026-09-09 14:45~14:47): 인기 단지 크롤(부모 popular, 50단지)의 자식
# complex_articles 잡 13건이 statement_timeout 으로 failed 했는데, 같은 배치의
# 나머지 37건이 그 뒤에 completed 되면서 아래 "1-a. 자가 복구" 선필터(job_type
# 단위 max(failed) < max(completed))가 13건을 통째로 삼켜 경보가 0건이었다.
# 자가복구 판정은 "같은 잡이 다음 회차에 성공한 경우"를 위한 것이지 한 배치
# 안의 부분 실패용이 아니므로, 그 판정과 무관한 별도 신호를 둔다.
# 임계 근거: 사건이 3분에 13건이었고 평시 failed 는 0~2건이라 5건이면 충분히
# 이례적이다. env 오버라이드 없이 상수 — 튜닝 대상이 아니라 사각 차단용.
_BURST_WINDOW_MIN = 60
_BURST_MIN_FAILED = 5

# 실패 알림 문턱 — 끝난 회차를 최신순으로 봤을 때 "연속 몇 번" 실패해야 알리는가.
# 표에 없는 작업은 1(= 한 번 실패하면 바로 알림, 옛 동작 그대로).
# 배경(세션 427, 사장님 결정 2026-10-02 "연속 두 번 실패 때만"): 관리비 받기는 하루 세
# 회차(06:20·12:40·21:00)라 한 번 실패해도 다음 회차가 같은 단지를 받아 준다. 그런데
# 한 회차만 실패해도 "실패 → 계속 → 복구" 3통이 갔고, 21:00 회차가 실패하면 새벽 3시쯤
# "계속" 알림이 울렸다. 두 회차가 잇달아 실패할 때만 알려 새벽 알림을 줄인다.
# 이 문턱은 "1. 작업 실패" 신호에만 쓴다 — 묶음 실패·마비·자료 오래됨 신호는 그대로다.
# 매물 상세 채우기(article_detail, 30분 주기 — 사장님 결정 2026-10-15 "두 회차 연속 실패때만", B25): 네이버가 막은 회차를
# failed 로 남기게 됐는데 대상 20건 미만 회차가 38% 라 1~2건 막힘만으로 곧바로 울리지 않게 한다.
# 상세 백필(article_detail_backfill)·단지 상세·인기 단지는 1 그대로.
_MIN_CONSECUTIVE_FAILED_BY_TYPE = {"kapt_costs": 2, "article_detail": 2}


def _tail_failed_count(db, job_type: str, need: int) -> int:
    """끝난 회차(completed·failed)를 최신순 need 개 읽어, 맨 위부터 이어진 failed 개수.

    running·cancelled 등 그 밖의 상태는 아예 읽지 않는다 — 도는 중인 회차나 강제 정리된
    회차가 "연속 실패"를 끊지도 채우지도 않게 하려는 것이다(예: 실패 → 취소 → 실패 = 2,
    실패 뒤 다음 회차가 도는 중 = 1).
    24시간 창(_FAILED_WINDOW_HOURS)은 일부러 걸지 않는다 — 걸면 21:00 실패 → 다음 날
    06:20 실패로 켜진 알림이, 그날 21:00 에 첫 실패가 창을 빠져나가는 순간 성공 없이
    사라지는 새 길이 생긴다. 창은 호출하는 쪽(failed 집계)이 이미 본다.
    정렬은 _resolution_reason 과 같은 관례(created_at desc, id desc).
    """
    rows = db.execute(
        select(CrawlJob.status)
        .where(and_(
            CrawlJob.job_type == job_type,
            CrawlJob.status.in_(("completed", "failed")),
        ))
        .order_by(CrawlJob.created_at.desc(), CrawlJob.id.desc())
        .limit(need)
    ).all()
    count = 0
    for r in rows:
        if r.status != "failed":
            break
        count += 1
    return count


def _burst_rows(db, burst_cutoff):
    """실패 버스트 조건(창 안 failed >= 임계)을 만족하는 job_type 집계 행.

    detect_issues_ex 의 1-b 발화와 run_monitor 의 해소 사유 판정이 **같은 조건**을
    봐야 해서 함수로 뽑았다 — 한쪽만 고치면 "발화 기준과 해소 문구 기준이 어긋나는"
    silent drift 가 난다(세션 397).
    """
    return db.execute(
        select(
            CrawlJob.job_type,
            func.count(CrawlJob.id).label("cnt"),
            func.count(func.distinct(CrawlJob.target_id)).label("targets"),
        )
        .where(and_(CrawlJob.status == "failed", CrawlJob.created_at >= burst_cutoff))
        .group_by(CrawlJob.job_type)
        .having(func.count(CrawlJob.id) >= _BURST_MIN_FAILED)
    ).all()


def _job_stats(db, job_type: str) -> dict | None:
    """해당 job_type 의 마지막 completed 작업 통계 1건.

    24h 합산이 아니라 마지막 1건만 — completed 여도 처리율이 낮을 수 있어
    합산하면 의미가 섞인다 (실측: public_trades 가 completed 인데 18% 처리).
    """
    row = db.execute(
        select(
            CrawlJob.processed_items,
            CrawlJob.total_items,
            CrawlJob.completed_at,
        )
        .where(and_(CrawlJob.job_type == job_type, CrawlJob.status == "completed"))
        .order_by(CrawlJob.completed_at.desc())
        .limit(1)
    ).first()
    if row is None:
        return None
    return {
        "processed": int(row.processed_items or 0),
        "total": int(row.total_items or 0),
        "completed_at": row.completed_at.isoformat() if row.completed_at else None,
    }


def _latest_failure_error(db, job_type: str, cutoff: datetime) -> str:
    """관찰 창(cutoff 이후) 안에서 가장 최근 실패 1건의 error_message.

    옛 구현은 func.max(error_message) 로 뽑아 "사전순 마지막"을 대표 에러로 썼다 —
    같은 job_type 이 여러 번 실패하면 옛 에러가 최신 에러를 가려(예: "zzz 옛 원인"이
    "aaa 새 원인"을 이김) 사장님이 이미 해결된 원인을 계속 보게 된다(세션 393 §5-J ②).
    created_at 동률(같은 초 저장)일 때를 대비해 id 로 2차 정렬한다.
    """
    row = db.execute(
        select(CrawlJob.error_message)
        .where(and_(
            CrawlJob.job_type == job_type,
            CrawlJob.status == "failed",
            CrawlJob.created_at >= cutoff,
        ))
        .order_by(CrawlJob.created_at.desc(), CrawlJob.id.desc())
        .limit(1)
    ).first()
    if row is None:
        return ""
    return row.error_message or ""


def detect_issues(db) -> list[dict]:
    """현재 크롤링 장애를 감지해 리스트로 반환 (기존 계약 유지 래퍼).

    각 항목: {"alert_key": str, "kind": str, "detail": str, "data": dict}
    alert_key 는 장애 종류 식별자 — monitor_alerts 쿨다운 키.
    detail 은 평문 (MonitorAlert.detail 컬럼 저장용), data 는 메시지 포맷용 구조화 필드.

    신선도 계산 성공 여부까지 필요하면 detect_issues_ex 를 쓴다 (세션 391).
    """
    return detect_issues_ex(db)[0]


def detect_issues_ex(db) -> tuple[list[dict], bool, dict[str, dict]]:
    """detect_issues + 신선도 계산 성공 여부(freshness_ok) + 이번 스캔 신선도 항목 전부.

    세 번째 값 = {freshness 항목 key: 항목 dict} — red 가 아닌 항목도 담긴다. 해소
    알림이 "지금 값"(마지막으로 들어온 때)을 쓰려고 받는다(2026-10-06). 신선도를 해소
    경로에서 다시 계산하지 않기 위함이다(8초 statement_timeout·풀스캔 부하). 계산이
    실패한 스캔이면 빈 dict.

    freshness_ok=False 는 "compute_freshness 가 예외로 죽어 freshness:* 신호를
    이번 스캔에서 아예 못 만들었다" 는 뜻이다. 이 경우 freshness:* 키가 통째로
    사라지므로, 해소 판정에서 그대로 쓰면 "복구됐다" 로 오인한다 (세션 391 §5-C
    가짜 복구 경로 ③) — run_monitor 가 이 플래그로 해소를 건너뛴다.
    """
    now = datetime.now(timezone.utc)
    issues: list[dict] = []
    freshness_ok = True
    fresh_items: dict[str, dict] = {}
    # 꺼 둔 수집(세션 581)의 옛 실패는 알리지 않는다 — 끄기 전 24시간 실패가 하루 더 울리지 않게.
    # 작업 마비(아래 2)는 그대로 본다: 남은 running 행을 정리하는 신호라서.
    paused_types = paused_job_types()

    # 1. 작업 실패 — 최근 24h failed job_type 별
    # 대표 에러는 아래 _latest_failure_error() 로 job_type 마다 따로 조회한다.
    # (옛 구현은 func.max(error_message) = 사전순 마지막이라 "가장 최근 실패"가 아니었다 —
    #  옛 에러가 최신 에러를 가려 원인 진단을 어긋나게 함, 세션 393 §5-J ②)
    cutoff = now - timedelta(hours=_FAILED_WINDOW_HOURS)
    failed = db.execute(
        select(
            CrawlJob.job_type,
            func.count(CrawlJob.id).label("cnt"),
        )
        .where(and_(CrawlJob.status == "failed", CrawlJob.created_at >= cutoff))
        .group_by(CrawlJob.job_type)
    ).all()

    # 1-a. 자가 복구된 job_type 식별 — 마지막 failed 이후 같은 job_type 에 completed 가 있으면
    # 이미 정상 복구된 것으로 간주하고 발화 skip. run_monitor 의 line 215 분기가 자동으로
    # "✅ 크롤링 복구" 텔레그램 알림 + status='resolved' 전이.
    # (배경: 24h 윈도 안에 옛 failed 가 있으면 매 스캔마다 active 유지되어 stale 알림 결함)
    recovery = db.execute(
        select(
            CrawlJob.job_type,
            func.max(case((CrawlJob.status == "failed", CrawlJob.created_at))).label("last_failed"),
            func.max(case((CrawlJob.status == "completed", CrawlJob.created_at))).label("last_completed"),
        )
        .where(CrawlJob.created_at >= cutoff)
        .group_by(CrawlJob.job_type)
    ).all()
    recovered = {
        r.job_type for r in recovery
        if r.last_failed and r.last_completed and r.last_completed > r.last_failed
    }

    for row in failed:
        if row.job_type in recovered or row.job_type in paused_types:
            continue
        # 문턱이 2 이상인 작업(관리비 받기)만 추가로 1쿼리 — 끝난 회차 맨 위가 문턱만큼
        # 잇달아 실패가 아니면 아직 알리지 않는다(한 번 실패는 다음 회차가 받아 준다).
        # 문턱 1 인 나머지 작업은 이 조회를 하지 않아 쿼리 수·결과가 옛 그대로다.
        need = _MIN_CONSECUTIVE_FAILED_BY_TYPE.get(row.job_type, 1)
        if need > 1 and _tail_failed_count(db, row.job_type, need) < need:
            continue
        stats = _job_stats(db, row.job_type)
        # 실패 job_type 은 평시 0~2개라 job_type 당 1쿼리(N+1)의 부담이 무시 가능하다.
        err = _latest_failure_error(db, row.job_type, cutoff)
        issues.append({
            "alert_key": f"crawl_failed:{row.job_type}",
            "kind": "crawl_failed",
            # 이 문장은 monitor_alerts.detail 에 저장돼 **해소 알림 때 재발송**된다
            # (monitor 가 alert.detail 을 그대로 넘김). 그래서 만들 때부터 우리말이어야
            # 한다 — 영문 job_type·개발자 에러가 여기 박히면 복구 알림까지 오염된다
            # (세션 407 사장님 지시: "어려운 말은 금지").
            "detail": f"{job_words(row.job_type)} 작업 {row.cnt}건 실패 — {explain_error(err)}",
            "data": {
                "job_type": row.job_type,
                "count": row.cnt,
                "error": err,
                "processed": stats["processed"] if stats else None,
                "total": stats["total"] if stats else None,
                "last_completed_at": stats["completed_at"] if stats else None,
            },
        })

    # 1-b. 실패 버스트 — 짧은 창(60분)에 failed 가 몰리면 recovered 와 무관하게 발화.
    # 위 1-a 자가복구 선필터는 job_type 단위라, 한 배치의 일부만 실패하고 나머지가
    # 그 뒤 completed 되면 실패가 통째로 은폐된다(2026-09-09 complex_articles 13건).
    # 이 신호는 그 선필터를 타지 않는다 — "복구됐는가" 가 아니라 "한꺼번에 무너졌는가"
    # 를 보기 때문이다. 다만 같은 job_type 에 crawl_failed 가 이미 발화 중이면(=자가복구가
    # 아니어서 위 루프가 이미 알렸으면) 같은 사실을 두 번 알리는 셈이라 생략한다.
    # 이 생략으로 활성 버스트 경보의 키가 사라지면 run_monitor 의 해소 판정이 "창 이탈"이
    # 아니라 "같은 작업의 실패 경보로 이어짐" 문구를 붙인다 — 실패가 계속되는 중에 "추가
    # 실패만 멈춤" 으로 나가면 거짓 안심이 되기 때문이다(세션 397).
    burst_cutoff = now - timedelta(minutes=_BURST_WINDOW_MIN)
    already_failed = {i["data"]["job_type"] for i in issues if i["kind"] == "crawl_failed"}
    bursts = _burst_rows(db, burst_cutoff)
    for row in bursts:
        if row.job_type in already_failed or row.job_type in paused_types:
            continue
        err = _latest_failure_error(db, row.job_type, burst_cutoff)
        issues.append({
            "alert_key": f"crawl_failed_burst:{row.job_type}",
            "kind": "crawl_failed_burst",
            "detail": (
                f"{job_words(row.job_type)} 작업 최근 {_BURST_WINDOW_MIN}분 내 {row.cnt}건 실패 "
                f"(일부는 성공했지만 몰려서 실패) — {explain_error(err)}"
            ),
            "data": {
                "job_type": row.job_type,
                "count": row.cnt,
                "window_min": _BURST_WINDOW_MIN,
                "error": err,
                "targets": row.targets,
            },
        })

    # 2. 작업 마비 — running 인 채 job_type 별 임계 초과
    # 가장 작은 기본 임계(1h)로 후보를 넓게 가져온 뒤 Python 에서 job_type 별 임계로
    # 필터한다. public_trade_data 처럼 정상적으로 오래 도는 잡(69~105분)의 오탐 방지
    # (세션 266: 5/29 정상 80분 잡이 1h 임계로 "마비" 가짜 경보).
    base_cutoff = now - timedelta(hours=_STALE_HOURS)
    stale = db.execute(
        select(
            CrawlJob.job_type,
            func.count(CrawlJob.id).label("cnt"),
            func.min(CrawlJob.started_at).label("oldest"),
        )
        .where(and_(CrawlJob.status == "running", CrawlJob.started_at < base_cutoff))
        .group_by(CrawlJob.job_type)
    ).all()
    for row in stale:
        threshold = _STALE_HOURS_BY_TYPE.get(row.job_type, _STALE_HOURS)
        # oldest 가 job_type 임계를 아직 안 넘었으면 정상 — skip (오탐 방지).
        # SQLite 는 DateTime(timezone=True) 라도 naive 로 돌려줄 수 있어 tz 보정
        # (run_monitor line 224 _to_utc 패턴 답습).
        oldest = row.oldest
        if oldest is not None and oldest.tzinfo is None:
            oldest = oldest.replace(tzinfo=timezone.utc)
        if oldest is not None and oldest >= now - timedelta(hours=threshold):
            continue
        issues.append({
            "alert_key": f"crawl_stale:{row.job_type}",
            "kind": "crawl_stale",
            "detail": (
                f"{job_words(row.job_type)} 작업 {row.cnt}건이 "
                f"{threshold}시간 넘게 끝나지 않고 있어요 — 멈춘 것으로 보입니다"
            ),
            "data": {
                "job_type": row.job_type,
                "count": row.cnt,
                "stale_hours": threshold,
                "started_at": row.oldest.isoformat() if row.oldest else None,
            },
        })

    # 3. 데이터 미축적 — 신선도 red 종목
    # ⚠ compute_freshness 는 종목마다 표를 훑는 집계라 부하 시 8초 statement_timeout 을
    # 넘길 수 있다(세션 342 실측: articles slow query 9.6초). timeout 이 나면 트랜잭션이
    # aborted 되는데, 메인 db 를 공유하면 그 뒤 monitor_alerts SELECT/UPDATE 가 전부
    # InFailedSqlTransaction 으로 연쇄 실패한다. 그래서 freshness 는 **별도 세션**으로
    # 격리해 실패해도 메인 트랜잭션을 오염시키지 않게 한다(연결 창고에서 연결 1개를 잠깐 더 꺼낸다).
    try:
        from db.database import SessionLocal
        fresh_db = SessionLocal()
        try:
            fresh = compute_freshness(fresh_db)
        finally:
            fresh_db.close()
        fresh_items = {item["key"]: item for item in fresh["items"]}
        for item in fresh["items"]:
            if item["status"] != "red":
                continue
            # age_hours 는 item 에 없음 — last_updated 로 직접 계산
            age_hours = None
            if item["last_updated"]:
                last = datetime.fromisoformat(item["last_updated"])
                age_hours = int((now - last).total_seconds() // 3600)
            job = item.get("last_job") or {}
            issues.append({
                "alert_key": f"freshness:{item['key']}",
                "kind": "freshness",
                # ⏰ 시각은 반드시 _kst_stamp 경유 (세션 406 적대검증 HIGH-1).
                # 원래 `{item['last_updated']}` 로 ISO 원문을 f-string 에 직접 끼워
                # 넣어 UTC(`2026-09-12T19:29:08.510825+00:00`)가 그대로 나갔다.
                # 이 detail 은 monitor_alerts.detail 에 저장되고 **해소 알림 때 그대로
                # 재송출**되므로 사장님이 9시간 어긋난 시각을 읽게 된다.
                # f-string 직접 삽입은 str() 과 결과가 완전히 동일한데(실측), 세션 406 이
                # 처음 만든 가드는 `str(` 글자만 찾아 이 형태를 못 잡았다 — 그래서
                # test_alert_time_kst_guard 에 f-string 패턴을 추가했다.
                "detail": (
                    f"{item['label']} 자료가 새로 안 들어오고 있어요 "
                    f"({status_words(item['status'])}, 마지막으로 들어온 때 "
                    f"{_kst_stamp(item['last_updated'])})"
                ),
                "data": {
                    "label": item["label"],
                    "status": item["status"],
                    "spinning": item.get("spinning", False),
                    "new_rows": item.get("new_rows"),
                    "last_updated": item["last_updated"],
                    "age_hours": age_hours,
                    "processed": job.get("processed_items"),
                    "total": job.get("total_items"),
                    "link_path": "/admin#freshness",
                },
            })
    except Exception:
        logger.warning("[monitor] 신선도 계산 실패 — 이번 스캔 skip", exc_info=True)
        freshness_ok = False
        fresh_items = {}

    return issues, freshness_ok, fresh_items


# 문제 때 저장한 신선도 문장(detect_issues_ex 3번) 의 앞부분 — 괄호(상태·그때 시각)를 뗀다.
_FRESH_STORED_HEAD = re.compile(r"^(?P<label>.+?) 자료가 새로 안 들어오고 있어요\s*\(.*\)\s*$", re.S)


def _freshness_resolved_detail(stored: str, item: dict | None) -> tuple[str, str]:
    """신선도 해소 알림 문장 — (문장, 상태) · 상태 = "resumed"(지금 값으로 새로 씀) |
    "unknown"(지금 값이 없어 확인 못 함) | "as_is"(옛 형식이 아님 — 원문 그대로) |
    "paused"(우리가 꺼 둔 수집 — 다시 들어온 것이 아니라 감시를 그만두는 것, 세션 581).

    monitor_alerts.detail 에 저장된 것은 **문제가 생겼을 때** 문장("…새로 안 들어오고
    있어요 (빨강, 마지막으로 들어온 때 <그때 시각>)")이라 해소 때 그대로 보내면 앞뒤가
    안 맞고 그때 시각이 지금 시각처럼 읽힌다(2026-10-06 사장님 결정). 그래서 보낼 때만
    같은 스캔의 지금 값으로 새로 쓴다 — 저장된 값은 건드리지 않는다.
    이번 스캔에 그 항목이 없거나 마지막 시각이 비어 있으면(라벨 삭제·칸이 통째로 빔) 옛 문장에서
    이름만 꺼내 "unknown" 으로 돌려준다 — 호출부가 "확인 못 함" 갈래로 보내, 확인 없이
    "다시 들어오고 있어요" 라고 안심시키지 않는다(2026-10-06 검사관 지적).
    옛 형식이 아니면 원문 그대로(발송 쪽 plainify_detail 이 이어서 다듬는다).
    """
    if item and item.get("status") == "paused":
        return f"{item['label']} 자료", "paused"
    if item and item.get("last_updated"):
        # ⏰ 시각은 반드시 _kst_stamp 경유 (UTC 원문 금지 — test_alert_time_kst_guard).
        return (
            f"{item['label']} 자료가 다시 들어오고 있어요 "
            f"(마지막으로 들어온 때 {_kst_stamp(item['last_updated'])})"
        ), "resumed"
    m = _FRESH_STORED_HEAD.match(stored or "")
    if m:
        return f"{m.group('label')} 자료", "unknown"
    return stored, "as_is"


# 해소 알림을 "상태 먼저, 문제는 뒤에" 로 다시 쓰는 작업 경보 종류 (2026-10-06).
_JOB_ALERT_KINDS = ("crawl_failed", "crawl_failed_burst", "crawl_stale")


def _cooldown_hours() -> int:
    """쿨다운 시간 (기본 6h)."""
    return int(os.getenv("MONITOR_COOLDOWN_HOURS", "6"))


def _sweep_stale_jobs(db, issues: list[dict], now: datetime) -> int:
    """crawl_stale 로 감지된 job_type 의 running 잡을 cancelled 로 정리.

    모니터가 stale 을 감지(알림)만 하던 사각지대 보완 — 부팅 sweep(main.py)이
    '부팅 직전 시작된 잡'을 5분 임계로 놓치면 고아 running 이 영원히 남아
    매 사이클 텔레그램 오탐을 유발한다(세션 269: 잡 22665, 6시간 잔존).

    cutoff 는 detect_issues 와 동일한 job_type 별 임계(_STALE_HOURS_BY_TYPE)로
    계산 — 감지와 정리 조건을 일치시켜 drift 방지. UPDATE 는 run_monitor 의
    기존 db.commit() 에 함께 묶인다(별도 커밋 없음).
    'cancelled' 사용(failed 아님) — 강제종료/유령 잔재는 실패 통계에 잡히면 안 됨.
    """
    swept = 0
    for issue in issues:
        if issue["kind"] != "crawl_stale":
            continue
        job_type = issue["data"]["job_type"]
        threshold = _STALE_HOURS_BY_TYPE.get(job_type, _STALE_HOURS)
        cutoff = now - timedelta(hours=threshold)
        # raw text SQL — ORM update() 는 SQLite 에서 in-Python 평가 시 naive/aware
        # datetime 비교로 깨진다(_sweep_stale_running_jobs main.py 패턴 답습).
        # cutoff 는 Python 측 계산해 paramize (PG/SQLite 호환, NOW()-INTERVAL 금지).
        #
        # 마커는 COALESCE(덮어쓰기 방지)가 아니라 **항상 append** 한다 — 진행 상황을
        # error_message 에 기록하는 잡(official_price 가 대표)은 스윕 시점에 이미 값이
        # 있어 COALESCE 로는 마커가 안 붙었고, 그러면 _resolution_reason 이 그 잡을
        # 'swept' 가 아니라 '수동 취소' 로 오분류한다(세션 391). 기존 문구는 보존.
        res = db.execute(
            text("""
                UPDATE crawl_jobs
                SET status = 'cancelled',
                    completed_at = :now,
                    error_message = COALESCE(error_message || ' | ', '')
                                    || 'stale running — swept by monitor'
                WHERE status = 'running'
                  AND completed_at IS NULL
                  AND job_type = :job_type
                  AND started_at < :cutoff
            """),
            {"now": now, "job_type": job_type, "cutoff": cutoff},
        )
        swept += res.rowcount or 0
    if swept:
        logger.info("[monitor] stale running crawl_jobs %d개 cancelled 정리", swept)
    return swept


def _resolution_reason(db, kind: str, job_type: str) -> tuple[str, str]:
    """해소(resolved) 사유를 판정 — (reason, detail) 반환.

    "이번 스캔에 그 키가 없다" 는 것은 **성공 확인이 아니다**. 원인이 셋인데
    지금까지 전부 "✅ 정상으로 돌아왔습니다" 한 문구로 나가 사장님이 가짜 복구를
    믿게 만들었다 (세션 391 §5-C):
      ① _sweep_stale_jobs 가 running 잡을 강제 cancelled → 다음 스캔에 키 소멸
      ② 24h 관찰 창에서 failed 가 빠져나감 (성공은 한 번도 없었음)
      ③ 신선도 계산 실패로 freshness:* 키 통째 소멸 (→ 이건 run_monitor 가 아예 차단)

    reason:
      "recovered"   — 최근 실행이 completed. 진짜 복구.
      "swept"       — 모니터/부팅 스윕이 강제 정리(cancelled + 'swept' 마커). 원인 미해결.
      "unconfirmed" — 조건은 해소됐으나 성공 실행 미확인. detail 에 마지막 실행 상태 명시.

    ⚠ 사유는 문구·이모지에만 영향을 준다 — status 전환(active→resolved)은 전부 기존과 동일.
    """
    if kind not in ("crawl_failed", "crawl_stale", "crawl_failed_burst"):
        # freshness:* 는 신선도 계산이 성공한 스캔에서만 해소된다(run_monitor 가 보장).
        # 그 스캔에서 키가 빠졌다 = 실제로 red 를 벗어난 것이므로 진짜 복구.
        return "recovered", ""

    row = db.execute(
        select(CrawlJob.status, CrawlJob.error_message)
        .where(and_(CrawlJob.job_type == job_type, CrawlJob.status != "running"))
        .order_by(CrawlJob.created_at.desc(), CrawlJob.id.desc())
        .limit(1)
    ).first()

    if row is None:
        return "unconfirmed", "실행한 기록이 없음"
    if row.status == "completed":
        return "recovered", ""
    if row.status == "cancelled":
        # monitor 스윕('swept by monitor')·부팅 스윕('swept on startup') 양쪽 포괄.
        if "swept" in (row.error_message or ""):
            return "swept", ""
        return "unconfirmed", "마지막 실행은 취소됨, 사람이 멈췄거나 스위치가 꺼짐"
    if row.status == "failed":
        # ⚠ 해소 알림이 이 문구를 괄호로 감싼다(2026-10-06) — 안에 괄호·" — "·영문을 넣지 말 것.
        # "24시간 지켜보는 기간" 은 crawl_failed 알림의 해소 사유일 때만 참이다.
        # crawl_stale(마비)은 24h 창과 무관하게 running 소멸로 해소되므로 그 문구를
        # 붙이면 거짓 설명이 된다.
        if kind == "crawl_failed":
            return "unconfirmed", f"마지막 실행은 실패, {_FAILED_WINDOW_HOURS}시간 지켜보는 기간이 지남"
        if kind == "crawl_failed_burst":
            return "unconfirmed", f"마지막 실행은 실패, {_BURST_WINDOW_MIN}분 안에 몰리던 실패만 멈춤"
        return "unconfirmed", "마지막 실행은 실패"
    # pending·paused 등 그 밖의 상태 — "실패" 라 부르지 않는다. 영문 상태 이름은 알림에
    # 내보내지 않는다(쉬운 우리말 규칙, 2026-10-06).
    return "unconfirmed", "마지막 실행이 아직 끝나지 않은 상태"


def run_monitor(db) -> None:
    """장애 감지 → monitor_alerts 대조 → 쿨다운 적용 → 텔레그램 발송.

    APScheduler monitor job 이 호출. 예외는 흡수하지 않고 전부 위로 던진다 —
    run_monitor_job → APScheduler EVENT_JOB_ERROR → job_error_listener 텔레그램
    경로가 발화해야 "감시자 자신이 죽은 것"을 사장님이 알 수 있다(세션 393 §5-J ①).
    옛 구현은 여기서 흡수해 monitor 가 매 주기 죽어도 무알림이었다.
    freshness 계산 실패 격리(detect_issues_ex 내부 try/except)는 그대로 유지 —
    그건 "부분 신호 결손" 이라 스캔 전체를 죽일 이유가 아니다.
    """
    try:
        issues, freshness_ok, fresh_items = detect_issues_ex(db)
    except Exception:
        logger.warning("[monitor] 장애 감지 실패", exc_info=True)
        raise

    now = utcnow()
    current_keys = {i["alert_key"] for i in issues}
    cooldown = timedelta(hours=_cooldown_hours())
    # 헤더 "N건 활성" — 이번 스캔 장애 총 건수. 모든 발송에 동일 값 (전체 상황 요약).
    header_ctx = {"active_count": len(issues), "now": now}

    # 0. stale running 잡 정리 — 감지만 하던 사각지대 보완 (세션 269).
    #    아래 alert 처리의 db.commit() 에 함께 묶임.
    _sweep_stale_jobs(db, issues, now)

    # 1. 현재 장애 — 신규 발송 / 쿨다운 억제
    for issue in issues:
        key = issue["alert_key"]
        kind = issue["kind"]
        data = issue["data"]
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == key)
        ).scalar_one_or_none()

        if alert is None:
            # 신규 장애 — 발송 성공 시에만 last_notified 기록
            msg = format_issue_message(kind, data, event="new", header_ctx=header_ctx)
            sent = send_telegram(msg, parse_mode="HTML")
            db.add(MonitorAlert(
                alert_key=key, status="active",
                detail=issue["detail"],
                last_notified=now if sent else None,
            ))
        elif alert.status == "resolved":
            # 해소됐던 장애 재발 — 발송 성공 시에만 last_notified 갱신
            msg = format_issue_message(kind, data, event="recur", header_ctx=header_ctx)
            sent = send_telegram(msg, parse_mode="HTML")
            alert.status = "active"
            alert.detail = issue["detail"]
            if sent:
                alert.last_notified = now
        else:
            # 진행 중 장애 — 쿨다운 확인
            last = alert.last_notified
            # SQLite 는 DateTime(timezone=True) 라도 naive 로 돌려줄 수 있어
            # tz-aware now 와 빼면 에러 → freshness._to_utc 와 동일하게 보정
            if last is not None and last.tzinfo is None:
                last = last.replace(tzinfo=timezone.utc)
            if last is None or (now - last) >= cooldown:
                msg = format_issue_message(kind, data, event="ongoing", header_ctx=header_ctx)
                if send_telegram(msg, parse_mode="HTML"):
                    alert.last_notified = now
            alert.detail = issue["detail"]

    # 2. 해소된 장애 — 이번 스캔에 없는 active 행
    #    발송은 "먼저 전부 모은 뒤" 1건이면 단건, 2건 이상이면 1통 묶음 (세션 393 §5-J ④).
    #    DB 장애 복구 직후처럼 여러 건이 한 스캔에 해소되면 건당 1통이 알림 폭탄이 됐다.
    actives = db.execute(
        select(MonitorAlert).where(MonitorAlert.status == "active")
    ).scalars().all()
    # 버스트 조건이 "아직" 성립하는 job_type — 해소 사유가 '창 이탈'인지 'crawl_failed
    # 승계'인지 가르는 유일한 지표다(세션 397). 1-b 와 같은 헬퍼를 써 기준을 일치시킨다.
    # 사유 판정용 부가 정보라 아래 _resolution_reason 과 같은 결로 예외를 흡수한다 —
    # 집계가 statement_timeout 등으로 죽으면 빈 집합으로 격하(승계 케이스가 옛 "창 이탈"
    # 문구로 나갈 뿐, 스캔·alert 전이는 무손상). 세션 342 의 "부가 쿼리 예외가 스캔
    # 전체를 죽임" 재발 방지(세션 397 독립 리뷰 MEDIUM 반영).
    try:
        burst_still_true = {
            r.job_type for r in _burst_rows(db, now - timedelta(minutes=_BURST_WINDOW_MIN))
        }
    except Exception:
        logger.warning("[monitor] 버스트 성립 집계 실패 — 해소 문구 '창 이탈' 폴백", exc_info=True)
        burst_still_true = set()
    resolved_targets: list[tuple[MonitorAlert, str, dict]] = []
    paused_types = paused_job_types()
    for alert in actives:
        if alert.alert_key not in current_keys:
            # 복구 알림 성공 시에만 resolved 처리 — 실패 시 다음 스캔 재시도
            # 구조화 data 없음 → alert_key·detail 만 전달
            # kind = alert_key 의 prefix (crawl_failed / crawl_stale / freshness).
            kind, _, target = alert.alert_key.partition(":")
            # 신선도 계산이 실패한 스캔에서는 freshness:* 키가 통째로 사라진다 —
            # 이걸 해소로 읽으면 "가짜 복구" 알림이 나간다(세션 391 경로 ③).
            # 계산이 성공한 다음 스캔에서 판정하도록 이번엔 건드리지 않는다.
            if not freshness_ok and kind == "freshness":
                continue
            if kind in ("crawl_failed", "crawl_failed_burst") and target in paused_types:
                # 꺼 둔 수집 — 키가 사라진 까닭은 회복이 아니라 우리가 끈 것(세션 581)
                reason, reason_detail = "paused", ""
            elif (
                kind == "crawl_failed_burst"
                and f"crawl_failed:{target}" in current_keys
                and target in burst_still_true
            ):
                # 버스트 키가 사라진 이유가 "60분 창 이탈"이 아니라, 같은 job_type 의
                # crawl_failed 로 승계된 것(1-b 의 already_failed 생략). 실패가 계속·증가하는
                # 중이라 "추가 실패만 멈춤" 은 거짓 안심 문구가 된다(세션 396 사후검증 → 세션 397).
                # ⚠ crawl_failed 존재만으로는 판별이 안 된다 — 진짜 창 이탈 때도 24h 창에는
                # 옛 failed 가 남아 crawl_failed 가 함께 떠 있다. 버스트 조건 자체가 아직
                # 성립하는지(burst_still_true)를 같이 봐야 둘이 갈린다.
                # (역은 성립: 키가 사라졌는데 burst_still_true 면 1-b 가 already_failed 로
                # 생략한 것뿐이라 crawl_failed 는 항상 current_keys 에 있다. 그 conjunct 는
                # 논리상 군더더기지만 1-b 와의 결합을 명시하는 방어선으로 둔다 — 세션 397 리뷰.)
                reason, reason_detail = "unconfirmed", "같은 작업의 실패 알림으로 이어짐, 실패가 계속되는 중"
            else:
                try:
                    reason, reason_detail = _resolution_reason(db, kind, target)
                except Exception:
                    # 사유 판정은 부가 정보일 뿐이다 — 여기서 예외가 새면 스캔 전체
                    # 트랜잭션이 되돌아가 alert 처리가 통째로 죽는다(세션 342 재현).
                    # reason="" 는 alert_format 이 기존 문구로 폴백하는 값.
                    logger.warning("[monitor] 해소 사유 판정 실패 — 기존 문구 폴백", exc_info=True)
                    reason, reason_detail = "", ""
            detail, resumed, fresh_unknown = alert.detail, False, False
            if kind == "freshness":
                # 보낼 문장만 바꾼다 — alert.detail(DB) 은 그대로 (2026-10-06).
                detail, state = _freshness_resolved_detail(alert.detail, fresh_items.get(target))
                resumed = state == "resumed"
                if state == "paused":
                    reason, reason_detail = "paused", ""
                if state == "unknown":
                    reason, reason_detail, fresh_unknown = "unconfirmed", "", True
            resolved_targets.append((alert, kind, {
                "alert_key": alert.alert_key,
                "detail": detail,
                "resumed": resumed,
                "fresh_unknown": fresh_unknown,
                # 작업 경보만 job_type 을 싣는다 — alert_format 이 "상태 먼저, 문제는 뒤에"
                # 문장으로 다시 쓴다(2026-10-06 사장님 결정). freshness 는 싣지 않는다.
                "job_type": target if kind in _JOB_ALERT_KINDS else None,
                "reason": reason,
                "reason_detail": reason_detail,
            }))

    if len(resolved_targets) == 1:
        alert, kind, data = resolved_targets[0]
        msg = format_issue_message(kind, data, event="resolved", header_ctx=header_ctx)
        if send_telegram(msg, parse_mode="HTML"):
            alert.status = "resolved"
    elif resolved_targets:
        # 묶음 발송 1회가 성공해야만 전부 resolved 로 전이 — 실패하면 아무도 전이하지
        # 않고 다음 스캔에서 재시도(단건 경로의 "성공 시에만 전이" 의미 그대로 보존).
        msg = format_resolved_batch(
            [data for _, _, data in resolved_targets], header_ctx=header_ctx
        )
        if send_telegram(msg, parse_mode="HTML"):
            for alert, _, _ in resolved_targets:
                alert.status = "resolved"

    db.commit()


def run_monitor_job() -> None:
    """APScheduler 진입점 — DB 세션 열고 run_monitor 호출.

    예외는 rollback 후 **재던진다** — APScheduler EVENT_JOB_ERROR 가 떠야
    job_error_listener 가 텔레그램으로 "크롤링 모니터 작업 실패" 를 알린다.
    옛 구현은 logger.warning 으로 삼켜 감시자 자신의 사망이 무알림이었다
    (감시 사각, 세션 393 §5-J ①). 리스너는 in-process 쿨다운(600초)이라 DB 가
    죽은 상황에서도 동작하고, 스팸도 억제된다.
    """
    from db.database import SessionLocal

    db = SessionLocal()
    try:
        run_monitor(db)
    except Exception:
        logger.warning("[monitor] job 실행 실패", exc_info=True)
        db.rollback()
        raise
    finally:
        db.close()
