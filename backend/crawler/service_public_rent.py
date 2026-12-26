"""크롤링 서비스 — 정부 전세 신고 수집 (세션 581)

국토교통부 아파트 전월세 신고 중 전세(월세 0)만 골라 단지·면적별 표 complex_area_rent_stats(V077)에 받아 둔다.
재개·실패 세기·연속 실패 중단·마감은 매매 주간 수집과 같은 본체(service_public._collect_weekly)가 한다.
"""

import logging
from collections import Counter
from datetime import datetime

from sqlalchemy import inspect

from crawler.public_rent_match import RENT_NEW, RENT_RENEW, monthly_unreadable, rents_by_area
from crawler.service_common import _upsert_area_rent_stats
from crawler.service_public import _STALE_CHUNK, WeeklyKind, _collect_weekly
from db.models import ComplexAreaRentStat

logger = logging.getLogger(__name__)

RENT_MONTHS = 6
_LABEL = "정부 전세 신고"
_SHARED_WITH = "미분양 사이트·코스피 보고서"
_NO_TABLE_WORDS = f"{_LABEL}를 담을 표가 아직 없어 받지 않고 멈췄어요 — 표를 만든 뒤 다음 회차가 받아요"


def _save_rent_month(db, matcher, deal_ymd: str, rents: list[dict], counts: Counter) -> int:
    written = 0
    counts["monthly_unreadable"] += sum(map(monthly_unreadable, rents))
    for complex_no, by_area in rents_by_area(matcher, rents).items():
        for area_m2, deals in by_area.items():
            _upsert_area_rent_stats(db, complex_no, deal_ymd, area_m2, deals)
            counts.update(d["t"] for d in deals)
            written += 1
    return written


def _cleanup_rent(
    db, sigungu_cd: str, complex_nos: list[str], months: list[str], started_at: datetime, counts: Counter,
) -> None:
    """이번 회차에 다시 쓰이지 않은 전세 줄 정리 — 차단기는 매매와 같다: 지울 줄이 그 시군구·그 달들 보유의 절반을
    넘으면 건너뛴다. 단지를 _STALE_CHUNK 개씩 나눠 문장마다 8초 안에 끝나게 한다."""
    rows = [
        db.query(ComplexAreaRentStat).filter(
            ComplexAreaRentStat.complex_no.in_(complex_nos[i:i + _STALE_CHUNK]),
            ComplexAreaRentStat.base_month.in_(months),
        )
        for i in range(0, len(complex_nos), _STALE_CHUNK)
    ]
    old = [q.filter(ComplexAreaRentStat.recorded_at < started_at) for q in rows]
    stale = sum(q.count() for q in old)
    if stale == 0:
        return
    existing = sum(q.count() for q in rows)
    if stale * 2 > existing:
        logger.warning(
            "[%s] 시군구 %s 옛 줄 정리 건너뜀 — 지울 줄 %d 이 보유 %d 의 절반을 넘음", _LABEL, sigungu_cd, stale, existing,
        )
        return
    deleted = sum(q.delete(synchronize_session=False) for q in old)
    counts["stale"] += deleted
    logger.info("[%s] 시군구 %s 옛 줄 %d개 정리 (보유 %d)", _LABEL, sigungu_cd, deleted, existing)


def _missing_table(db) -> str | None:
    """V077 을 적용하기 전에 코드가 먼저 떴으면 창구를 부르기 전에 멈춘다(하루 한도를 헛쓰지 않게)."""
    return None if inspect(db.connection()).has_table(ComplexAreaRentStat.__tablename__) else _NO_TABLE_WORDS


def collect_public_rent_data(batch_size: int = 300, scheduler_job_id: str | None = None):
    """정부 전세 신고 받기 — 최근 6달 × 시군구 전체 → complex_area_rent_stats."""
    from crawler.public_data_api import PublicRentAPI

    _collect_weekly(
        WeeklyKind(
            job_type="public_rent_data",
            label=_LABEL,
            run_name="정부 전세 신고 받기",
            months=RENT_MONTHS,
            api=PublicRentAPI,
            save_month=_save_rent_month,
            cleanup=_cleanup_rent,
            summary=lambda c: (
                f"저장한 전세 신고: 신규 {c[RENT_NEW]} · 갱신 {c[RENT_RENEW]} · 구분 없음 {c[None]}"
                f" · 월세를 못 읽어 버림 {c['monthly_unreadable']}"
                f" · 이번에 안 쓰인 옛 줄 {c['stale']}개 정리"
            ),
            blocked=_missing_table,
            shared_with=_SHARED_WITH,
        ),
        batch_size, scheduler_job_id,
    )
