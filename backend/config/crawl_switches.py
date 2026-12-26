"""수집 스위치 두 개 — 닫힌 네이버 수집 끄기 · 이 컴퓨터에서 자동 일감 안 켜기 (세션 581).

- NAVER_CRAWL_ENABLED (기본 꺼짐): 네이버 옛 주소가 2026-12-23 부터 404 라 예약된 네이버 잡이 매번 실패한다.
  꺼져 있으면 NAVER_JOB_IDS 를 예약하지 않고, 그 잡에만 기대는 신선도 카드는 "paused"(꺼 둠), 실패 경보는 멈춘다.
  저장된 자료·손님이 누르는 실시간 길·관리자 수동 버튼은 그대로다. 운영 .env 를 안 고쳐도 꺼지도록 기본값이 꺼짐이다.
  다시 켜기 = .env 에 `NAVER_CRAWL_ENABLED=true` + 재시작(잡마다의 개별 스위치도 그대로 함께 본다).
- SCHEDULER_ENABLED (기본 켜짐): false 면 이 서버는 화면·API 만 답하고 예약 일감을 하나도 안 돌린다 —
  같은 DB 를 보는 두 컴퓨터(집 서버 → 맥 이사)가 같은 일을 겹쳐 하지 않게 한다. 판정 자리 = main.py lifespan.

값은 부를 때마다 환경 변수에서 읽는다(import 순서·.env 로드 시점에 안 흔들리게).
"""

import logging
import os

logger = logging.getLogger(__name__)

# 네이버 자료가 있어야만 뜻이 있는 예약 잡 — 등록(scheduler.py)·관리자 예약표·신선도 카드가 이 목록 하나를 본다.
# field_drift_monitor 는 네이버를 부르지 않지만 "최근 48시간에 받은 매물 상세"를 재는 잡이라 함께 끈다.
NAVER_JOB_IDS: frozenset[str] = frozenset({
    "discover_regions", "crawl_articles", "crawl_details", "collect_prices",
    "popular_1030", "popular_1430", "popular_1900",
    "backfill_detail_dawn", "backfill_detail_noon",
    "complex_detail_APT", "complex_detail_OPST",
    "complex_detail_JGC", "complex_detail_ABYG", "complex_detail_OBYG",
    "field_drift_monitor",
})

# 위 잡들이 crawl_jobs 에 남기는 job_type(스케줄러 id 와 이름이 다르다 — infra.md §스케줄러).
# complex_articles 는 crawl_articles·popular_* 가 단지마다 남기는 자식 행이다. 정부 잡과 겹치는 값은 없다
# (근거 = CrawlJob(job_type=…) 호출부 · 대조 시험 = tests/test_crawl_switches.py).
NAVER_JOB_TYPES: frozenset[str] = frozenset({
    "complex_list", "articles_batch", "complex_articles", "article_detail", "article_detail_backfill",
    "price_history", "popular_crawl",
    "complex_detail_APT", "complex_detail_OPST",
    "complex_detail_JGC", "complex_detail_ABYG", "complex_detail_OBYG",
    "field_drift_monitor",
})

_ON = ("true", "1", "yes", "on")
_OFF = ("false", "0", "no", "off")


def _read(name: str, default: bool) -> bool:
    """켬/끔 값 읽기 — 앞뒤 공백·대소문자 무시. 비었거나 모르는 글자면 기본값."""
    value = os.getenv(name, "").strip().lower()
    if value in _ON:
        return True
    if value in _OFF:
        return False
    if value:
        logger.warning("%s 값을 알아볼 수 없어 기본값(%s)으로 둡니다 — true 또는 false 로 적어 주세요", name, default)
    return default


def naver_crawl_enabled() -> bool:
    """예약된 네이버 수집을 돌리나 (기본 꺼짐)."""
    return _read("NAVER_CRAWL_ENABLED", False)


def scheduler_enabled() -> bool:
    """이 서버가 예약 일감을 돌리나 (기본 켜짐)."""
    return _read("SCHEDULER_ENABLED", True)


def paused_job_types() -> frozenset[str]:
    """지금 꺼 둔 수집의 job_type — 켜져 있으면 빈 집합."""
    return frozenset() if naver_crawl_enabled() else NAVER_JOB_TYPES
