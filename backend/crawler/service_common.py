"""크롤링 서비스 공통 헬퍼 — 시세 upsert + 체크포인트

service_price, service_public에서 공유하는 함수/상태.
"""

import logging

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from crawler.public_rent_match import RENT_NEW, RENT_RENEW
from crawler.utils import CheckpointManager
from db.models import ComplexAreaRentStat, ComplexAreaTradeStat, ComplexPriceHistory
from utils import utcnow

logger = logging.getLogger(__name__)

# 배치 진행 체크포인트 (service_price·service_public·service_official_price·service_metrics 공유)
_checkpoint = CheckpointManager(checkpoint_interval=5)

# 체크포인트 재개 신선도 상한 — 재개는 "중단 직후 곧 재실행" 의도다. 낡은 실패 잡의
# 체크포인트를 다음 주기(주간/월간)가 이어받으면 그 주기 수집의 일부가 조용히 스킵된다
# (실패 잡 체크포인트는 영구 잔존 + 스캔에 시간 제한이 없던 구조 — 세션 370 발견).
# 72h = 주간(7일)·월간(30일) 주기보다 충분히 짧고, 수동 재트리거 여유는 충분.
RESUME_MAX_AGE_HOURS = 72

# 재개 후보 조회 건수 상한 — 72h 창 안의 중단(failed/cancelled) 잡을 몇 건까지 훑을지.
# 10 이면 official_price 의 **동별 소유잡 사슬**(inherited_cutoff_by_dong, 세션 380 B3)이
# 창 안 실패가 10건을 넘는 극단에서 조용히 절단된다 — 오래된 소유잡이 조회에서 밀려나
# 그 동의 컷오프가 더 최신 잡으로 오채택되고, 이미 정상 저장된 단지가 소실로 오판된다
# (public·price 는 체크포인트를 찾으면 break 하므로 비용 영향 0, 상수 통일 목적).
# 무제한 대신 50 — _checkpoint.load 가 잡당 1쿼리라 폭주 방어가 필요하고, 72h 안에
# 50회 넘게 중단됐다면 재개보다 그 반복 실패 자체가 먼저 다뤄져야 할 문제다.
RESUME_LOOKBACK_LIMIT = 50


def fail_job_safely(job_id: int, error_message: str) -> bool:
    """크롤 작업을 'failed' 로 확실히 마킹 — 깨진 세션 대비 새 세션 사용.

    배경(세션 266): except 블록에서 같은 세션으로 db.rollback()/db.commit() 하다가
    연결이 끊긴 상태(SSL closed / OperationalError)면 그 호출이 또 예외를 던져
    except 를 빠져나가 job 이 status='running' 인 채 영원히 남았다. 그러면 모니터가
    '1시간 넘게 running'(마비) 오탐을 내고, 서버 재시작 때야 sweep 으로 정리됐다
    (5/31 39,585초 = 11시간 running 실측).

    이 헬퍼는 호출자의 깨진 세션과 무관하게 **새 SessionLocal** 로 job 을 failed 로
    마킹한다. race guard(_finalize_job)와 동일하게 현재 status='running' 일 때만 덮어쓴다.
    반환: 마킹 성공 True, 실패/skip False (best-effort — 실패해도 예외 전파 안 함).
    """
    from db.database import SessionLocal
    from db.models import CrawlJob

    fresh = SessionLocal()
    try:
        job = fresh.get(CrawlJob, job_id)
        if job is None or job.status != "running":
            return False
        job.status = "failed"
        job.error_message = (error_message or "")[:500]
        job.completed_at = utcnow()
        fresh.commit()
        return True
    except Exception:
        logger.warning("fail_job_safely 실패 (job_id=%s)", job_id, exc_info=True)
        return False
    finally:
        fresh.close()


def _extract_price_list(result: dict) -> list[dict]:
    """네이버 API 시세 응답에서 가격 리스트 추출 (응답 형식 호환)

    marketPrices는 주간(YYYYMMDD) 데이터를 반환. 전체를 그대로 반환하여 누적 저장.
    """
    # 형식 1: marketPrices (현재 API) — 주간 데이터 그대로 유지
    if "marketPrices" in result:
        prices = []
        for p in result["marketPrices"]:
            base_day = p.get("baseYearMonthDay", "")
            if not base_day:
                continue
            # upperPriceLimit 등은 API가 tradeType에 맞게 세팅한 값 (A1=매매, B1=전세)
            # deal* 필드는 항상 매매값이므로 사용 금지
            prices.append({
                "baseMonth": base_day,  # YYYYMMDD 주간 단위
                "upperPrice": p.get("upperPriceLimit"),
                "lowerPrice": p.get("lowPriceLimit"),
                "averagePrice": p.get("averagePriceLimit"),
                "areaNo": result.get("areaNo"),
            })
        return prices
    # 형식 2: realEstatePrice (레거시)
    return result.get("realEstatePrice") or result.get("prices") or []


def _upsert_price_history(
    db: Session,
    complex_no: str,
    trade_type: str,
    area_no: str | None,
    price_upper: int | None,
    price_lower: int | None,
    price_avg: int | None,
    base_month: str,
):
    """시세 이력 upsert — PostgreSQL ON CONFLICT (원자적)"""
    area_key = area_no or ""
    values = dict(
        complex_no=complex_no,
        trade_type=trade_type,
        area_no=area_key,
        price_upper=price_upper,
        price_lower=price_lower,
        price_avg=price_avg,
        base_month=base_month,
        recorded_at=utcnow(),
    )
    stmt = pg_insert(ComplexPriceHistory).values(**values)
    stmt = stmt.on_conflict_do_update(
        constraint="complex_price_history_upsert_key",
        set_={
            "price_upper": stmt.excluded.price_upper,
            "price_lower": stmt.excluded.price_lower,
            "price_avg": stmt.excluded.price_avg,
            "recorded_at": stmt.excluded.recorded_at,
        },
    )
    db.execute(stmt)


def _upsert_area_stats(
    db: Session, complex_no: str, base_month: str, area_m2: int, prices: list[int], trades: list[dict] | None = None,
):
    """면적별 정부 실거래 한 줄 upsert — 단지·달·면적 묶음(정수 ㎡) (V073, 세션 474 B27).

    값 = 거래 수 · 중위(짝수면 가운데 둘의 평균 내림 — crawler/stats.compute_median_price) · 최저 · 최고 ·
    가격 목록(오름차순). recorded_at 을 지금으로 새로 찍어 회차 뒤 정리(_delete_stale_area_rows)에서 남는다.
    trades = 거래 하나하나 목록(aggregate_trades_by_area 순서 그대로, V074 · 세션 479 B29). None 이면 그 칸을
    아예 안 건드린다 — trades 를 안 넘기는 호출이 이미 저장된 목록을 지우지 않게.
    """
    from crawler.stats import compute_median_price

    ordered = sorted(int(p) for p in prices)
    values = dict(
        complex_no=complex_no,
        base_month=base_month,
        area_m2=int(area_m2),
        trade_count=len(ordered),
        price_median=compute_median_price(ordered),
        price_min=ordered[0] if ordered else None,
        price_max=ordered[-1] if ordered else None,
        prices=ordered,
        recorded_at=utcnow(),
    )
    if trades is not None:
        values["trades"] = list(trades)
    stmt = pg_insert(ComplexAreaTradeStat).values(**values)
    set_ = {
        "trade_count": stmt.excluded.trade_count,
        "price_median": stmt.excluded.price_median,
        "price_min": stmt.excluded.price_min,
        "price_max": stmt.excluded.price_max,
        "prices": stmt.excluded.prices,
        "recorded_at": stmt.excluded.recorded_at,
    }
    if trades is not None:
        set_["trades"] = stmt.excluded.trades
    stmt = stmt.on_conflict_do_update(index_elements=["complex_no", "base_month", "area_m2"], set_=set_)
    db.execute(stmt)


def _upsert_area_rent_stats(db: Session, complex_no: str, base_month: str, area_m2: int, deals: list[dict]):
    """면적별 정부 전세 신고 한 줄 upsert — 단지·계약 달·면적 묶음(정수 ㎡) (V077, 세션 581).

    deals = crawler/public_rent_match.py rents_by_area 가 만든 신고 목록(순서 그대로 저장). 구분("t")으로 세 가지 수를
    세고, 신규만 보증금 목록에 담는다. recorded_at 을 지금으로 새로 찍어 회차 뒤 정리에서 남는다.
    """
    kinds = [d["t"] for d in deals]
    stmt = pg_insert(ComplexAreaRentStat).values(
        complex_no=complex_no,
        base_month=base_month,
        area_m2=int(area_m2),
        new_count=kinds.count(RENT_NEW),
        renew_count=kinds.count(RENT_RENEW),
        unknown_count=kinds.count(None),
        deposits_new=sorted(d["p"] for d in deals if d["t"] == RENT_NEW),
        deals=list(deals),
        recorded_at=utcnow(),
    )
    keys = ["complex_no", "base_month", "area_m2"]
    stmt = stmt.on_conflict_do_update(
        index_elements=keys, set_={c.name: c for c in stmt.excluded if c.name not in keys},
    )
    db.execute(stmt)
