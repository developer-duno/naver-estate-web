"""크롤링 서비스 — 단지 발견 + 매물 수집 + 상세 보강

A. 단지 발견: 지역별 키워드 검색으로 단지 목록 수집
B. 매물 수집: 단지별 전체 매물 크롤링
C. 상세 보강: 매물 상세 정보 크롤링
"""

import logging
import os
import threading
from collections import Counter
from datetime import timedelta

from dotenv import load_dotenv

from crawler.service_common import fail_job_safely
from crawler.service_price import (
    _RATE_LIMIT_ABORT_STREAK,
    _is_blocked_error,
    _is_rate_limit_exhausted,
    _rate_limited_words,
    is_naver_server_error,
)
from crawler.utils import get_shared_throttle
from db.complex_queries import (
    get_complexes_for_article_crawl,
    get_complexes_for_detail_enrich,
    get_complexes_for_popular_crawl,
)
from db.database import SessionLocal
from db.models import Article, Complex, CrawlJob
from services.cache import get_cache
from services.enricher import enrich_complex_detail
from services.naver_call_counter import record_call
from services.upsert import (
    build_detail_update_dict,
    deactivate_complex_articles,
    delete_missing_articles,
    upsert_article,
    upsert_complex_from_search,
)
from shared.constants import DETAIL_FAIL_CAP, KOREA_REGIONS
from shared.domain.article import RealEstateArticle
from shared.naver_api import NaverEstateAPI
from utils import utcnow

load_dotenv()
logger = logging.getLogger(__name__)

# 적응형 쓰로틀 — 429 발생 시 자동으로 간격 증가, 정상화 시 서서히 복귀.
# 공유 레지스트리 사용 — 스케줄러 배치와 live 경로(_background_crawl)가 같은
# 인스턴스를 참조하므로 네이버 API 호출이 서로의 간격을 존중한다.
_throttle_discover = get_shared_throttle("discover", min_interval=2.0, max_interval=10.0)
_throttle_articles = get_shared_throttle("articles", min_interval=2.0, max_interval=10.0)

# 연속 빈응답 차단기 (세션 402) — "직전에 활성 매물이 있던 단지인데 진짜 0건이 나온" 경우만
# 카운트한다. 네이버가 세션 단위로 일시 소프트 차단하면 활성 단지들이 갑자기 전부 빈
# 목록을 반환할 수 있는데, 그 오응답을 곧이곧대로 믿고 계속 소프트 비활성화를 진행하면
# 짧은 시간에 대량의 매물이 부당하게 비활성화된다. 임계 도달 시 배치/인기 루프가 그
# 회차를 중단해 피해를 막는다(가정이 틀렸으면 되돌릴 수 있는 소프트 비활성이 최후 방어선).
_empty_after_active_streak = 0
_empty_streak_lock = threading.Lock()


def _note_empty_result(had_existing_active: bool) -> None:
    """진짜 0건 결과 발생 시 연속 카운터 갱신. 정상 결과(오류·비어있지 않음)는 별도로 reset_empty_streak() 호출.

    ⚠ 원래 활성 매물이 없던 단지의 0건은 **카운터를 건드리지 않는다**(증가도 리셋도 아님).
    그런 단지의 0건은 정상 결과이지 차단 신호가 아니고, 반대로 여기서 리셋해 버리면
    배치가 활성 lane 80% + 발굴 lane 20% 로 섞여 도는 구조상 발굴 단지 하나만 끼어도
    카운터가 0 으로 돌아가 차단기가 사실상 발동하지 못한다(세션 402 검토에서 실측 확인).
    리셋은 "매물이 실제로 보였다" = reset_empty_streak() 경로에서만 일어난다.
    """
    global _empty_after_active_streak
    if not had_existing_active:
        return
    with _empty_streak_lock:
        _empty_after_active_streak += 1


def reset_empty_streak() -> None:
    """정상(비어있지 않은) 목록 결과가 나왔을 때 연속 카운터를 0으로 되돌린다."""
    global _empty_after_active_streak
    with _empty_streak_lock:
        _empty_after_active_streak = 0


def get_empty_streak() -> int:
    """현재 연속 빈응답 카운터 값(활성 매물 보유 단지 기준)."""
    with _empty_streak_lock:
        return _empty_after_active_streak


# 차단기 "5곳이면 한 번 확인"(B안, 2026-10-07 사장님 결정) — 연속 5곳 0건은 대부분
# 매물 1~2건뿐이던 작은 단지가 실제로 빈 것이 이어진 오판이었다(10-07 01:00·13:00).
# 멈추기 전에 이번 회차에서 매물이 가장 많이 보였던 단지 1곳의 목록 1페이지만 다시 불러
# 매물이 보이면 차단이 아니라고 보고 계속한다. 후보·확인 횟수는 회차 단위라
# reset_empty_streak()(단지마다 불림)와 별개로 reset_round_canary() 가 회차 시작에 비운다.
_CONFIRM_LIMIT_PER_ROUND = 3
_round_canary_no: str | None = None
_round_canary_count = 0
_round_confirm_used = 0


def reset_round_canary() -> None:
    """회차 시작 시 확인 후보 단지와 확인 횟수를 비운다.

    ⚠ 배치(13시)·인기(14:45) 회차가 동시에 돌면 회차 상태를 서로 비운다 — 2026-10-07 기준
    21일 동안 겹침 0회(최장 배치 80분)라 그대로 둠.
    """
    global _round_canary_no, _round_canary_count, _round_confirm_used
    with _empty_streak_lock:
        _round_canary_no = None
        _round_canary_count = 0
        _round_confirm_used = 0


def _note_nonempty_result(complex_no: str, total_articles: int) -> None:
    """목록이 비어 있지 않게 나온 단지 중 매물이 가장 많은 단지를 확인 후보로 기억한다."""
    global _round_canary_no, _round_canary_count
    if total_articles <= 0:
        return
    with _empty_streak_lock:
        if total_articles > _round_canary_count:
            _round_canary_no = complex_no
            _round_canary_count = total_articles


def _confirm_soft_block(stop_label: str) -> bool:
    """연속 0건 임계 도달 시 후보 단지 1곳을 다시 확인한다. True = 차단으로 보고 멈춤.

    확인 호출은 목록 1페이지 1콜뿐이고 DB 에는 아무것도 쓰지 않는다.
    후보가 없거나 회차당 확인 상한을 다 썼으면 확인 없이 멈춘다.
    """
    global _round_confirm_used
    streak = get_empty_streak()
    with _empty_streak_lock:
        canary = _round_canary_no
        exhausted = _round_confirm_used >= _CONFIRM_LIMIT_PER_ROUND
        if canary is not None and not exhausted:
            _round_confirm_used += 1

    head = "활성 단지 %d개 연속 목록 0건 — 네이버 소프트 차단 의심, %s"
    if canary is None:
        logger.error(head + " (확인할 단지 없음)", streak, stop_label)
        return True
    if exhausted:
        logger.error(head + " (확인 %d회 소진)", streak, stop_label, _CONFIRM_LIMIT_PER_ROUND)
        return True

    try:
        _throttle_articles.wait()
        record_call("crawl_articles_batch")
        result = NaverEstateAPI.get_complex_articles(canary, page=1)
    except Exception as e:
        logger.error(head + " (확인 단지 %s 호출 오류: %s)", streak, stop_label, canary, type(e).__name__)
        return True

    if not isinstance(result, dict) or "error" in result:
        logger.error(head + " (확인 단지 %s 도 오류)", streak, stop_label, canary)
        return True
    article_list = result.get("articleList") or []
    if not article_list:
        logger.error(head + " (확인 단지 %s 도 0건)", streak, stop_label, canary)
        return True

    logger.warning(
        "활성 단지 %d개 연속 0건 — 단지 %s 다시 확인하니 매물 %d건, 차단 아님 · 계속",
        streak, canary, len(article_list),
    )
    reset_empty_streak()
    return False


def _finalize_job(db, job: CrawlJob, target_status: str, **extra_fields) -> bool:
    """워커 종료 시 job.status 덮어쓰기 race 가드.

    다른 주체(관리자 pause/cancel)가 status 를 이미 바꿨으면 덮지 않음.
    DB 에서 최신 값을 다시 읽어서 'running' 일 때만 목표 상태로 전환한다.
    반환: 실제로 덮어썼으면 True, skip 했으면 False.
    """
    try:
        db.refresh(job)
    except Exception as e:
        logger.warning("[race guard] job refresh 실패(무시): %s", type(e).__name__)
    if job.status != "running":
        logger.info(
            "[race guard] job %s 종료 skip — 현재 status=%s (target=%s)",
            job.id, job.status, target_status,
        )
        return False
    job.status = target_status
    for k, v in extra_fields.items():
        setattr(job, k, v)
    return True


# 못 받은 대상이 이 수 이하면 비율 규칙(못 받은 > 받은)을 적용하지 않는다 — completed + 사유 (B26).
# 연속 _RATE_LIMIT_ABORT_STREAK 개로 멈춘 회차는 이 문턱과 무관하게 failed.
_SMALL_FAILURE_MAX = 2


class _NaverBlockTally:
    """한 회차에서 네이버가 막거나 오류를 내서 못 받은 대상 집계 (B25 — #732 주간 시세 배치와 같은 규칙).

    error-propagation.md 5번 — 429 소진·403·5xx·네트워크 오류는 "자료 없음"이 아니라 실패다.
    - 막힘(429 소진·401/403·404·네트워크) = 못 받은 수 + 연속 수. 연속 _RATE_LIMIT_ABORT_STREAK 개면 회차를 멈춘다.
    - 서버 오류(5xx) = 못 받은 수에만(재시도 없이 바로 돌아와 잠깐 흔들려도 연속이 찬다). 연속 수는 그대로.
    - 404 아닌 다른 4xx·매물 단위 오류 dict·빈 응답·예외 = 세지 않는다. 연속 수는 성공이 나올 때만 0.
    - 회차 판정: 멈췄거나, 못 받은 수가 _SMALL_FAILURE_MAX 를 넘으면서 받은 수보다 많으면 failed (B26).
      못 받은 것이 1~2개뿐이면 completed + partial_words 사유 — 대상이 적은 회차가 한두 개 막힘만으로
      실패로 보이지 않게 한다(사장님 결정 2026-10-17 "1~2곳 실패는 '완료+사유'").
    - "받은 수" = 네이버가 정상으로 답한 수(저장 성공 + 지워진 매물 + 매물 단위 오류 등 — 호출부가 더해 넘긴다).
    간격 늘리기(429 일 때만)는 각 호출부 규칙 그대로 두고 여기서는 건드리지 않는다.
    """

    def __init__(self) -> None:
        self.unreceived = 0
        self.streak = 0
        self.mixed = False  # 429 아닌 막힘·5xx 가 섞였나 — 문장 머리를 가른다
        self.aborted = False

    def on_success(self) -> None:
        self.streak = 0

    def on_failure(self, result) -> bool:
        """실패 응답 하나를 센다. True = 연속으로 막혀 회차를 멈춰야 한다."""
        if _is_blocked_error(result):
            self.unreceived += 1
            self.streak += 1
            self.mixed = self.mixed or not _is_rate_limit_exhausted(result)
        elif is_naver_server_error(result):
            self.unreceived += 1
            self.mixed = True
        if self.streak >= _RATE_LIMIT_ABORT_STREAK:
            self.aborted = True
        return self.aborted

    def is_failed(self, received: int) -> bool:
        if self.aborted:
            return True
        return self.unreceived > _SMALL_FAILURE_MAX and self.unreceived > received

    def failed_words(self, total: int, processed: int, unit: str) -> str:
        """failed 회차 사유 — 주간 시세 배치 문장 그대로(단위만 다름)."""
        return _rate_limited_words(total, self.unreceived, processed, self.aborted, self.mixed, unit)

    def partial_words(self, total: int, unit: str) -> str | None:
        """completed 회차인데 일부를 못 받았을 때 사유(없으면 None). 머리는 plain_words 통과 표지 그대로."""
        if not self.unreceived:
            return None
        head = "네이버가 막거나 오류를 내서" if self.mixed else "네이버가 요청이 너무 많다며 거절해"
        return f"{head} {total}개 {unit} 중 {self.unreceived}개를 못 받았어요."


_throttle_details = get_shared_throttle("details", min_interval=1.5, max_interval=10.0)
# 단지 상세(get_complex_detail) 전용 — 매물 API 와 엔드포인트가 달라 별도 throttle.
_throttle_detail = get_shared_throttle("complex_detail", min_interval=2.0, max_interval=10.0)

# 크롤링 대상 부동산 유형 (기본: 아파트 관련 4종)
CRAWL_REAL_ESTATE_TYPES = set(
    os.getenv("CRAWL_REAL_ESTATE_TYPES", "APT:ABYG:JGC:PRE:OPST:OBYG:RDV").split(":")
)


# ── A. 단지 발견 ──

# discover_complexes_by_region 의 반환값 (B23) — 바깥 반복이 "네이버가 막은 지역"과 "그 밖의 실패"를 가른다.
DISCOVER_OK = "ok"            # completed (1쪽이 정상이면 단지 0건이어도)
DISCOVER_BLOCKED = "blocked"  # 검색 1쪽이 오류·빈 응답(5xx 제외) → failed
DISCOVER_FAILED = "failed"    # 1쪽 5xx·그 밖의 예외(DB 등) → failed

# 새 단지 찾기가 검색 1쪽 실패 지역을 이만큼 연속으로 만나면 남은 지역을 부르지 않는다 (B23).
# error-propagation.md 5번 — 네이버가 막은 날 229개 지역을 계속 두드리면 차단만 길어진다.
_DISCOVER_ABORT_STREAK = 5

# 검색 1쪽 실패 사유 — ⚠ 머리 "네이버가 막거나 오류를 내서" 는 plain_words._ERROR_RULES 가 원문 그대로 통과시키는
# 표지다. 영문 글자·`|`·문장 중간 마침표를 넣지 않는다(네이버 오류 원문은 로그에만).
def _search_blocked_words(remaining: int = 0) -> str:
    """검색 1쪽 실패 사유. remaining > 0 = 이 지역에서 연속 실패로 회차를 멈춰 남은 지역을 안 부른다(알림에 드러나게)."""
    head = "네이버가 막거나 오류를 내서 이 지역 단지 검색 첫 쪽을 못 받았어요"
    if remaining > 0:
        return f"{head}(남은 지역 {remaining}곳은 이번 회차에서 멈췄어요)."
    return f"{head}."


class _SearchFirstPageBlocked(RuntimeError):
    """검색 1쪽이 오류·빈 응답 — "단지 0개"가 아니라 실패다(B23)."""


class _SearchFirstPageServerError(_SearchFirstPageBlocked):
    """검색 1쪽이 네이버 5xx — 실패로 남기되 연속 수에는 안 센다(재시도 없이 바로 돌아와 잠깐 흔들려도 연속이 찬다)."""


def discover_complexes_by_region(
    sido: str, sigungu: str, dong: str = None, scheduler_job_id: str | None = None, abort_remaining: int = 0,
) -> str:
    """지역 키워드로 네이버 검색 → complexes 테이블 upsert.

    반환: DISCOVER_OK / DISCOVER_BLOCKED / DISCOVER_FAILED. 검색·저장 중 예외는 여기서 흡수해 잡 행에 failed 로 남기므로
    (맨 앞 잡 행 생성이 실패하면 그 예외는 위로 올라간다) 호출자가 실패 종류를 알 유일한 경로가 반환값이다 —
    discover_all_regions 가 이 값으로 연속 실패를 센다.
    abort_remaining: 이 지역이 막혀 연속 실패가 차면 멈춰서 못 부를 남은 지역 수 — 막힘 사유 뒤에 붙인다.
    """
    keyword = f"{sido} {sigungu}"
    if dong:
        keyword += f" {dong}"

    db = SessionLocal()
    job = CrawlJob(job_type="complex_list", target_id=keyword, scheduler_job_id=scheduler_job_id, status="running", started_at=utcnow())
    db.add(job)
    db.commit()
    job_id = job.id  # except 에서 깨진 세션의 ORM 속성 접근 피하기 위해 미리 확보

    saved_found = 0  # 커밋까지 끝난 건수 — 도중 실패 시 failed 행에 남긴다(B18)
    try:
        page = 1
        total_found = 0
        while True:
            record_call("search_discover")
            result = NaverEstateAPI.search_by_keyword(keyword, page=page)
            if not result or "error" in result:
                if page == 1:
                    # 1쪽 오류는 "단지 0개"가 아니라 네이버 실패다 — 예외로 올려 아래 except 가 failed 로 남긴다
                    # (crawl_complex_articles 와 같은 모양). 2쪽 이상은 앞쪽을 이미 저장했으니 지금처럼 멈추고 completed.
                    err_detail = result.get("error") if isinstance(result, dict) else "응답 없음"
                    logger.warning("단지 발견 검색 1쪽 실패: %s → %s", keyword, err_detail)
                    if is_naver_server_error(result):
                        raise _SearchFirstPageServerError(_search_blocked_words())
                    raise _SearchFirstPageBlocked(_search_blocked_words(abort_remaining))
                break

            complex_list = result.get("complexes") or result.get("complexList") or []
            if not complex_list:
                break

            for c_data in complex_list:
                # 설정된 부동산 유형만 필터링
                re_type = c_data.get("realEstateTypeCode", "")
                if re_type and re_type not in CRAWL_REAL_ESTATE_TYPES:
                    continue
                # commit=False: 단지마다 커밋하지 않고 아래에서 페이지 단위로 한 번에 커밋.
                upsert_complex_from_search(db, c_data, sido, sigungu, dong, commit=False)
                total_found += 1
            # 페이지마다 커밋 — 다음 페이지를 네이버에 묻기 전에 complexes 행 잠금을 놓는다.
            # 예전엔 지역 전체를 다 돌 때까지 안 놓아 최대 59초 잠갔다(세션 460, 백로그 B14 — 세션 396 의
            # '잠금 쥔 채 네이버 대기'와 같은 꼴). upsert 는 덮어쓰기라 중간 실패 뒤 다시 돌아도 같은 결과.
            db.commit()
            saved_found = total_found

            # 다음 페이지가 있는지 확인
            if not result.get("isMoreData", False):
                break
            page += 1
            _throttle_discover.wait()

        job.status = "completed"
        # total_items 미설정이면 어드민 scheduler-status 에 total 0 / processed N 으로
        # 어긋나 보였다 (세션 288 라이브 점검 L3). 발견형 잡은 둘이 같은 값.
        job.total_items = total_found
        job.processed_items = total_found
        job.completed_at = utcnow()
        db.commit()
        logger.info("단지 발견 완료: %s → %d건", keyword, total_found)
        outcome = DISCOVER_OK

    except Exception as e:
        blocked = isinstance(e, _SearchFirstPageBlocked)
        outcome = DISCOVER_BLOCKED if blocked and not isinstance(e, _SearchFirstPageServerError) else DISCOVER_FAILED
        try:
            db.rollback()
            job.status = "failed"
            job.error_message = str(e)[:500]
            job.processed_items = saved_found
            db.commit()
        except Exception:
            # 연결 끊김 등으로 같은 세션 마킹 실패 → 새 세션으로 보장 (세션 266)
            fail_job_safely(job_id, str(e))
        if blocked:
            logger.warning("단지 발견 실패(네이버 검색 1쪽): %s", keyword)
        else:
            logger.exception("단지 발견 실패: %s", keyword)
    finally:
        db.close()
    return outcome


def discover_all_regions(scheduler_job_id: str | None = None):
    """전국 모든 지역 순회하며 단지 발견.

    검색 1쪽 실패(DISCOVER_BLOCKED) 지역이 _DISCOVER_ABORT_STREAK 개 연속이면 남은 지역을 부르지 않는다(B23).
    성공 지역이 나오면 연속 수 0. 그 밖의 실패(1쪽 5xx·DB 등)는 연속에 넣지도 끊지도 않는다(B21 판단 ①과 같은 결).
    """
    regions = [(sido, sigungu) for sido, sigungu_dict in KOREA_REGIONS.items() for sigungu in sigungu_dict]
    blocked_streak = 0
    for i, (sido, sigungu) in enumerate(regions):
        logger.info("단지 발견 시작: %s %s", sido, sigungu)
        # 이 지역마저 막히면 여기서 멈춘다 — 그 지역 행의 사유에 "남은 지역 N곳" 을 붙여 알림에 드러낸다.
        remaining = len(regions) - (i + 1) if blocked_streak == _DISCOVER_ABORT_STREAK - 1 else 0
        outcome = discover_complexes_by_region(
            sido, sigungu, scheduler_job_id=scheduler_job_id, abort_remaining=remaining,
        )
        if outcome == DISCOVER_OK:
            blocked_streak = 0
        elif outcome == DISCOVER_BLOCKED:
            blocked_streak += 1
        if blocked_streak >= _DISCOVER_ABORT_STREAK:
            logger.warning(
                "새 단지 찾기 중단: 네이버 검색 1쪽이 %d개 지역 연속 실패 (%d/%d 번째 지역에서)",
                blocked_streak, i + 1, len(regions),
            )
            break
        _throttle_discover.wait(extra_delay=0.5)  # 지역 간 딜레이


# ── B. 매물 수집 ──

# 매물 수집 배치(crawl_articles_batch, 01·13시) 회차 부모 행의 job_type (B26).
# 자식은 단지마다 complex_articles — 관리자 신선도 합산(routers/admin/freshness.py _last_job)은 이 부모를 뺀다.
ARTICLES_BATCH_JOB_TYPE = "articles_batch"

def crawl_complex_articles(
    complex_no: str, sido: str = None, sigungu: str = None, scheduler_job_id: str | None = None,
    *, failed_responses: list | None = None,
) -> bool:
    """단지의 전체 매물 크롤링 → articles 테이블 upsert.

    반환: 크롤이 정상 완료(자식 잡 completed)면 True, 예외로 실패(자식 잡 failed)면 False.
    예외는 여기서 흡수한다(정책 불변) — 그래서 호출자가 실패를 알 유일한 경로가 반환값이다.
    부모 잡(crawl_popular_complexes)이 이 값으로 자식 실패를 집계한다(세션 396).
    failed_responses 를 주면 목록 1쪽 실패 응답을 거기 담는다 — 부모가 "네이버가 막았나"를 가른다(B25).
    """
    db = SessionLocal()
    job = CrawlJob(job_type="complex_articles", target_id=complex_no, scheduler_job_id=scheduler_job_id, status="running", started_at=utcnow())
    db.add(job)
    db.commit()
    job_id = job.id  # except 에서 깨진 세션의 ORM 속성 접근 피하기 위해 미리 확보

    try:
        page = 1
        all_article_nos = set()
        total_articles = 0

        # 기존 가격 일괄 조회 (N+1 방지)
        existing_prices = {
            row[0]: (row[1], row[2])
            for row in db.query(
                Article.article_no, Article.numeric_price, Article.numeric_rent_price
            ).filter(
                Article.complex_no == complex_no, Article.is_active == True
            ).all()
        }

        # 매물유형명 폴백용 단지 유형명 1회 조회 — 네이버 매물 리스트
        # 응답에 realEstateTypeName 이 거의 없어 매물 유형명이 NULL 로
        # 저장되는 문제(활성매물 78%) 보완. 단지 유형명은 V021 backfill 로
        # NULL 0건이라 폴백 소스로 신뢰 가능.
        complex_type_name = (
            db.query(Complex.real_estate_type_name)
            .filter(Complex.complex_no == complex_no)
            .scalar()
        )

        # V058 완주 판정 플래그 (세션 402) — "완주" = 1페이지가 정상 dict(error 없음)였고
        # 마지막 페이지까지 오류 0. 오류로 끊긴 회차는 articles_crawled_at 을 안 찍어야
        # 선정 키가 오염되지 않는다(last_crawled_at 이 정확히 그렇게 오염됐다).
        first_page_ok = False
        completed_all_pages = True
        partial_error_message = None

        while True:
            record_call("crawl_articles_batch")
            result = NaverEstateAPI.get_complex_articles(complex_no, page=page)
            if not result or "error" in result:
                if page == 1:
                    # 1페이지 오류는 "빈 단지"가 아니라 API 실패다 — 예외로 승격해
                    # 아래 except 가 job 을 failed 로 마킹하고 스탬프를 전혀 안 찍게 한다
                    # (last_crawled_at·articles_crawled_at 모두 미도달, 세션 402 ⑥).
                    err_detail = result.get("error") if isinstance(result, dict) else "응답 없음"
                    if failed_responses is not None:
                        failed_responses.append(result)
                    raise RuntimeError(f"목록 API 1페이지 실패: {err_detail}")
                # 페이지≥2 오류 — 부분 목록이므로 delete_missing_articles 를 호출하면
                # 아직 못 본 뒷 페이지 매물이 부당 삭제된다(세션 402 ⑥-b). 삭제는
                # 생략하고 completed 로 마무리하되 부분 수집 사실을 남긴다.
                completed_all_pages = False
                partial_error_message = f"부분 수집: {page}페이지에서 오류 — 삭제 단계 생략"
                break
            if page == 1:
                first_page_ok = True

            article_list = result.get("articleList") or []
            if not article_list:
                break

            for a_data in article_list:
                article = RealEstateArticle.from_dict(a_data)
                article.complex_no = complex_no
                if not article.article_real_estate_type_name and complex_type_name:
                    article.article_real_estate_type_name = complex_type_name
                upsert_article(db, article, track_price=True, existing_prices=existing_prices)
                all_article_nos.add(article.article_no)
                total_articles += 1

            if not result.get("isMoreData", False):
                break
            page += 1
            _throttle_articles.wait()

        # 진짜 0건(1페이지 정상 dict + articleList 빈 배열) 인지 판정 — 이때만
        # 활성 매물을 소프트 비활성화한다. 페이지≥2 오류로 끊긴 부분 목록은
        # 위에서 이미 break 했으므로 이 지점의 all_article_nos 는 "0건"이 아니라
        # "미완주"라 여기 도달하지 않는다(completed_all_pages=False 로 아래 분기).
        is_genuine_empty = first_page_ok and completed_all_pages and not all_article_nos
        had_existing_active = bool(existing_prices)

        if completed_all_pages:
            if is_genuine_empty:
                deactivate_complex_articles(db, complex_no)
            else:
                # 이번 크롤링에서 안 보인 매물 → 물리 삭제 (네이버에 없는 매물은 보존 불필요)
                delete_missing_articles(db, complex_no, all_article_nos)
            # /api/stats 캐시 무효화 — 매물 활성 상태 변동
            get_cache("stats", dynamic=True).delete("db_stats")

        # 차단기 갱신 — 활성 매물이 있던 단지가 진짜 0건이면 연속 카운터 증가,
        # 그 외 정상 결과(오류는 이미 raise/break 로 여기 도달 안 함)는 리셋.
        if is_genuine_empty:
            _note_empty_result(had_existing_active)
        else:
            reset_empty_streak()
            _note_nonempty_result(complex_no, total_articles)

        # 단지 last_crawled_at 업데이트 (+ 완주했으면 V058 articles_crawled_at 도 같이)
        complex_update = {"last_crawled_at": utcnow()}
        if first_page_ok and completed_all_pages:
            complex_update["articles_crawled_at"] = utcnow()
        db.query(Complex).filter(Complex.complex_no == complex_no).update(complex_update)
        # 상세 보강(네이버 1콜) 전에 커밋 — 대기 동안 complexes 행 잠금을 쥐지 않는다(B18)
        db.commit()

        # 단지 상세 정보 보강 (1회성: detail_crawled_at이 없는 경우만)
        cpx = db.query(Complex).filter(Complex.complex_no == complex_no).first()
        if cpx and not cpx.detail_crawled_at:
            _throttle_detail.wait()
            enrich_complex_detail(db, complex_no, throttle=_throttle_detail)

        _finalize_job(
            db, job, "completed",
            total_items=total_articles,
            processed_items=total_articles,
            completed_at=utcnow(),
            error_message=partial_error_message,
        )
        db.commit()
        logger.info("매물 수집 완료: complex %s → %d건", complex_no, total_articles)
        return True

    except Exception as e:
        try:
            db.rollback()
            _finalize_job(db, job, "failed", error_message=str(e)[:500], completed_at=utcnow())
            db.commit()
        except Exception:
            # 연결 끊김 등으로 같은 세션 마킹 실패 → 새 세션으로 보장 (세션 266)
            fail_job_safely(job_id, str(e))
        logger.exception("매물 수집 실패: complex %s", complex_no)
        return False
    finally:
        NaverEstateAPI.clear_cache()
        db.close()


def crawl_popular_complexes(batch_size: int = 100, scheduler_job_id: str | None = None):
    """인기 단지 선제적 크롤링 — 최근 7일 사용자 클릭 단지 우선.

    선정 기준: last_viewed_at 최근순(V058, 사용자가 start-crawl 을 호출한
    시각). 부족분은 활성 lane(articles_crawled_at 오래된 순)으로 채운다.

    옛 키 `last_crawled_at DESC` 는 배치·자매 프로젝트의 일괄 스탬프에
    함께 오염돼, 최근 7일 1,050회 인기 크롤 중 846회(81%)가 직전 24시간
    안에 배치가 이미 긁은 단지를 그대로 재방문하는 낭비였다(세션 402 실측).
    `get_complexes_for_popular_crawl` 로 교체해 진짜 사용자 클릭을 반영한다.
    """
    db = SessionLocal()
    job = CrawlJob(job_type="popular_crawl", scheduler_job_id=scheduler_job_id, status="running", started_at=utcnow())
    db.add(job)
    db.commit()
    job_id = job.id  # except 에서 깨진 세션의 ORM 속성 접근 피하기 위해 미리 확보

    try:
        complexes = get_complexes_for_popular_crawl(db, batch_size)

        total = len(complexes)
        logger.info("인기 단지 선제적 크롤링 시작: %d개 단지", total)
        processed = 0
        failed = 0
        failed_nos: list[str] = []
        streak_aborted = False
        tally = _NaverBlockTally()  # 네이버가 막아 못 받은 단지 (B25)
        reset_empty_streak()  # 회차 시작 전 리셋 — 이전 회차 카운터가 누적되지 않게 한다
        reset_round_canary()
        for i, cpx in enumerate(complexes):
            try:
                # crawl_complex_articles 는 예외를 자체 흡수하므로(정책 불변) 아래 except
                # 는 자식 실패에 도달하지 않는다 — 실패는 반환값 False 로만 드러난다.
                # 반환값을 무시하던 옛 코드는 자식이 13건 failed 여도 부모를
                # 50/50 completed·error_message None 으로 보고했다(2026-09-09 사건).
                # except 안전망은 그대로 둔다(예외 정책이 바뀌면 여전히 잡힌다).
                responses: list = []
                if crawl_complex_articles(cpx.complex_no, cpx.sido, cpx.sigungu, failed_responses=responses):
                    processed += 1
                    tally.on_success()
                else:
                    failed += 1
                    failed_nos.append(str(cpx.complex_no))
                    tally.on_failure(responses[0] if responses else None)
            except Exception:
                failed += 1
                failed_nos.append(str(cpx.complex_no))
                logger.exception("인기 단지 크롤링 개별 실패: complex %s", cpx.complex_no)
            if tally.aborted:
                logger.warning(
                    "인기 단지 크롤링 중단: 네이버 거절·오류로 %d개 단지 연속 실패 (%d/%d 단지에서)",
                    tally.streak, i + 1, total,
                )
                break
            if get_empty_streak() >= 5 and _confirm_soft_block("인기 크롤 회차 중단"):
                streak_aborted = True
                break
            _throttle_articles.wait(extra_delay=0.5)

        # race guard: 아래 status 판정 결과를 일괄로 _finalize_job 에 전달
        if tally.is_failed(processed):
            # 네이버가 막아 연속 5개로 멈췄거나 못 받은 단지가 받은 단지보다 많다 (B25) — 주간 시세 배치 문장 그대로.
            # 알림에 원문 그대로 나가도록 `|` 를 붙이지 않는다(plain_words 통과 표지).
            target_status = "failed"
            err_msg = tally.failed_words(total, processed, "단지")
            if streak_aborted:
                # 괄호를 한 번 더 겹치지 않고 한 문장으로 잇는다(꼬리 마침표 하나 — 해소 알림이 그것만 뗀다)
                err_msg = f"{err_msg[:-1]}, 그리고 빈 응답이 5번 이어져 회차를 멈췄어요."
        elif failed == 0:
            target_status = "completed"
            err_msg = None
        elif processed == 0 and failed > tally.unreceived:
            # 네이버 막힘 1~2개뿐인 회차는 아래 completed(B26) — 그 밖의 실패(저장 오류 등)가 섞여 전부 실패면 failed
            target_status = "failed"
            err_msg = f"전체 {total}개 단지 실패: {', '.join(failed_nos[:20])}"
        else:
            target_status = "completed"
            err_msg = f"{failed}/{total}개 단지 실패: {', '.join(failed_nos[:20])}"
        if streak_aborted and not tally.is_failed(processed):
            abort_note = "연속 빈응답 5회로 회차 중단"
            err_msg = f"{err_msg} | {abort_note}" if err_msg else abort_note
        _finalize_job(
            db, job, target_status,
            total_items=total,
            processed_items=processed,
            completed_at=utcnow(),
            error_message=err_msg,
        )
        db.commit()
        logger.info("인기 단지 선제적 크롤링 완료: 성공 %d / 실패 %d / 전체 %d", processed, failed, total)

    except Exception as e:
        try:
            db.rollback()
            _finalize_job(db, job, "failed", error_message=str(e)[:500], completed_at=utcnow())
            db.commit()
        except Exception:
            fail_job_safely(job_id, str(e))  # 연결 끊김 대비 새 세션 보장 (세션 266)
        logger.exception("인기 단지 선제적 크롤링 실패")
    finally:
        db.close()


def crawl_articles_batch(
    batch_size: int = 50, scheduler_job_id: str | None = None, *, record_round: bool = True,
):
    """활성매물 0건 단지를 먼저, 그 다음 last_crawled_at 오래된 순으로 매물 수집.

    live 경로(_background_crawl)와 단지별 소유권을 공유 — 이미 live 쪽이
    같은 complex_no를 크롤 중이면 해당 단지는 skip하고 다음으로 넘어간다.
    또한 live 경로의 `crawl_done:{complex_no}` 캐시(get_dynamic_ttl)를 공유해
    최근 크롤된 단지는 동적 TTL 동안 재크롤하지 않는다.

    선정 기준은 get_complexes_for_article_crawl 참조 — last_crawled_at
    허수(2026-04-13 일괄 UPDATE)로 매물 0건 단지가 후순위로 밀린 문제 보완.

    회차 행(B26): job_type ARTICLES_BATCH_JOB_TYPE 부모 행 1개를 남기고, 자식(단지별 complex_articles)
    결과를 인기 단지 회차와 같은 규칙(_NaverBlockTally)으로 판정한다. 건너뛴 단지(캐시·이미 크롤 중)는
    받은/못 받은 어디에도 세지 않는다. 예외는 부모를 failed 로 적은 뒤 다시 던진다(옛 동작 — 관리자
    일괄 재크롤 wrapper·잡 에러 리스너가 그 예외를 본다).
    record_round=False(관리자 일괄 재크롤 — 자기 부모 행 bulk_recrawl 이 따로 있다)면 부모 행·판정·연속 5개 중단 없이
    옛 동작 그대로 돈다.
    """
    from routers.live._shared import _cache, release_complex, try_acquire_complex

    db = SessionLocal()
    job = job_id = None
    if record_round:
        job = CrawlJob(
            job_type=ARTICLES_BATCH_JOB_TYPE, scheduler_job_id=scheduler_job_id,
            status="running", started_at=utcnow(),
        )
        db.add(job)
        db.commit()
        job_id = job.id  # except 에서 깨진 세션의 ORM 속성 접근 피하기 위해 미리 확보
    try:
        complexes = get_complexes_for_article_crawl(db, batch_size)
        total = len(complexes)
        logger.info("매물 수집 배치 시작: %d개 단지", total)
        processed = 0
        failed = 0
        skipped = 0
        failed_nos: list[str] = []
        streak_aborted = False
        tally = _NaverBlockTally()  # 네이버가 막아 못 받은 단지 (B26 — 인기 단지 회차와 같은 규칙)
        reset_empty_streak()  # 회차 시작 전 리셋 — 이전 회차 카운터가 누적되지 않게 한다
        reset_round_canary()
        for i, cpx in enumerate(complexes):
            done_key = f"crawl_done:{cpx.complex_no}"
            if _cache.get(done_key) is not None:
                logger.info("배치 skip: %s 동적 TTL 캐시 히트", cpx.complex_no)
                skipped += 1
                continue
            if not try_acquire_complex(cpx.complex_no):
                logger.info("배치 skip: %s 이미 크롤 진행 중", cpx.complex_no)
                skipped += 1
                continue
            responses: list = []
            try:
                ok = crawl_complex_articles(
                    cpx.complex_no, cpx.sido, cpx.sigungu, scheduler_job_id=scheduler_job_id,
                    failed_responses=responses,
                )
                _cache.set(done_key, True)
            finally:
                release_complex(cpx.complex_no)
            if ok:
                processed += 1
                tally.on_success()
            else:
                failed += 1
                failed_nos.append(str(cpx.complex_no))
                tally.on_failure(responses[0] if responses else None)
            if record_round and tally.aborted:
                logger.warning(
                    "매물 수집 배치 중단: 네이버 거절·오류로 %d개 단지 연속 실패 (%d/%d 단지에서)",
                    tally.streak, i + 1, total,
                )
                break
            if get_empty_streak() >= 5 and _confirm_soft_block("배치 회차 중단"):
                streak_aborted = True
                break
            _throttle_articles.wait()

        if not record_round:
            logger.info(
                "매물 수집 배치 완료(회차 행 없음): 성공 %d / 실패 %d / 건너뜀 %d / 전체 %d",
                processed, failed, skipped, total,
            )
            return
        # 판정·사유는 인기 단지 회차(crawl_popular_complexes)와 같다.
        if tally.is_failed(processed):
            target_status = "failed"
            err_msg = tally.failed_words(total, processed, "단지")
            if streak_aborted:
                err_msg = f"{err_msg[:-1]}, 그리고 빈 응답이 5번 이어져 회차를 멈췄어요."
        elif failed == 0:
            target_status = "completed"
            err_msg = None
        elif processed == 0 and failed > tally.unreceived:
            # 네이버 막힘 1~2개뿐인 회차는 아래 completed(B26) — 그 밖의 실패(저장 오류 등)가 섞여 전부 실패면 failed
            target_status = "failed"
            err_msg = f"전체 {failed}개 단지 실패: {', '.join(failed_nos[:20])}"
        else:
            target_status = "completed"
            err_msg = f"{failed}/{total}개 단지 실패: {', '.join(failed_nos[:20])}"
        if streak_aborted and not tally.is_failed(processed):
            abort_note = "연속 빈응답 5회로 회차 중단"
            err_msg = f"{err_msg} | {abort_note}" if err_msg else abort_note
        _finalize_job(
            db, job, target_status,
            total_items=total,
            processed_items=processed,
            completed_at=utcnow(),
            error_message=err_msg,
        )
        db.commit()
        logger.info(
            "매물 수집 배치 완료: 성공 %d / 실패 %d / 건너뜀 %d / 전체 %d", processed, failed, skipped, total,
        )
    except Exception as e:
        if job is not None:
            try:
                db.rollback()
                _finalize_job(db, job, "failed", error_message=str(e)[:500], completed_at=utcnow())
                db.commit()
            except Exception:
                fail_job_safely(job_id, str(e))  # 연결 끊김 대비 새 세션 보장 (세션 266)
        raise
    finally:
        db.close()


# ── C. 상세 보강 ──

# 네이버 상세 API 가 "매물 없음(진짜 dead)" 으로 응답하는 error code 목록.
# 라이브 실측: dead 매물은 HTTP 200 + 본문 {"error": {"code": "errorCode.NotExistInformation", ...}}.
# 반면 transient(401/403/429/5xx/네트워크)는 naver_api 가 {"error": "<문자열 메시지>"} 로 반환한다.
# 즉 error 값이 dict 이고 code 가 아래 집합이면 진짜 dead, 그 외 error 는 transient.
_DEAD_ERROR_CODES = frozenset({"errorCode.NotExistInformation"})


def _is_dead_detail(detail_data) -> bool:
    """상세 응답이 '네이버에서 지워진 매물(진짜 dead)' 인지 판정.

    True  = 비활성화 대상 (detail_crawled=True, is_active=False).
    False = transient 오류 → 플래그 유지하고 다음 배치 재시도 (살아있는 매물 오비활성화 방지).
    """
    if not isinstance(detail_data, dict):
        return False
    err = detail_data.get("error")
    if isinstance(err, dict):
        return err.get("code") in _DEAD_ERROR_CODES
    return False


# 매물 단위 오류 연속 허용 횟수. 상세 보강 잡은 30분 interval 이므로 6회 ≈ 3시간 연속으로
# 같은 매물에 대해 네이버가 매물 단위 오류를 답했다는 뜻 = 영구성으로 간주한다.
# 초과 시 그 매물의 **상세 시도만** 중단한다(선정 쿼리에서 제외). is_active 는 건드리지
# 않는다 — 상세 API 가 오류를 줘도 매물이 네이버 목록에 살아 있을 수 있고, 살아있는
# 매물을 오비활성화하지 않는다는 원칙(_is_dead_detail docstring)은 그대로 유지된다.
# 수동 복구: UPDATE articles SET detail_fail_count = 0 WHERE article_no = '...';
# 값 자체는 shared/constants.py 로 옮겼다(세션 396) — 온디맨드 상세 워커
# (routers/live/_detail_worker.py)도 같은 상한을 봐야 하는데, routers 가 무거운
# crawler.service_discover 를 top-level import 하게 만들지 않기 위해서다.
# 이 별칭은 기존 참조(같은 파일·vacuum_maintenance·테스트)를 그대로 두기 위해 유지한다.
_DETAIL_FAIL_CAP = DETAIL_FAIL_CAP

# 배치 전수 매물단위 오류 = 시스템성(소프트 차단) 의심 임계. 이 크기 이상의 배치에서
# **모든** 매물이 매물단위 오류로 돌아오면, 매물 하나하나의 문제가 아니라 네이버가 우리
# 세션 전체를 앱 레벨에서 소프트 차단(HTTP 200 + dict 오류 일괄 응답)했을 가능성이 높다.
# 그대로 카운트하면 살아있는 매물 100건이 6회(≈3시간) 뒤 통째로 상한에 걸려 상세 보강에서
# 조용히 빠진다(24시간 차단이면 최대 800건). 그래서 그 회차는 카운트를 **보류**한다 —
# "문자열 오류(전체 장애)는 안 센다"와 같은 결의 안전핀이다.
# 배치가 작을 때(라이브 실측의 2건 케이스처럼 대기 매물 자체가 적을 때)는 "전수"가
# 우연히 성립하기 쉬워 판정 근거가 못 되므로, 임계 미만이면 그대로 카운트해 원래 목적
# (개별 매물 무한 재시도 차단)을 유지한다.
_ARTICLE_ERROR_SYSTEMIC_MIN = 20


def _is_article_error(detail_data) -> bool:
    """상세 응답이 '이 매물에 한정된(= 재시도해도 안 풀릴 가능성이 높은) 오류' 인지 판정.

    shared/naver_api.py _request_with_retry 의 오류 형태 구분을 그대로 따른다:
    - 시스템성 transient(401/403/429/5xx/네트워크) → {"error": "<문자열>"} → False.
      전체 장애라 카운트하면 안 된다(네이버 4시간 장애에 살아있는 매물 수백 개가
      한꺼번에 상한에 걸려 상세 보강에서 통째로 빠진다).
    - 네이버가 매물 단위로 답한 오류 → {"error": {"code": ..., "message": ...}} → True.
      단 진짜 dead(_DEAD_ERROR_CODES)는 별도 비활성화 경로가 처리하므로 제외한다.

    라이브 실측 사례(2026-09-08): 매물 2643869752·2643862927 이 HTTP 200 +
    {"error": {"code": "ERROR", "message": "알수없는 오류(시스템 오류)"}} 를 이틀째
    일관 반환 → dead 집합에 없어 transient 로 분류돼 30분마다 영원히 재시도됐다.
    """
    if not isinstance(detail_data, dict):
        return False
    err = detail_data.get("error")
    if not isinstance(err, dict):
        return False
    return err.get("code") not in _DEAD_ERROR_CODES


def _apply_article_error_counts(db, hits: list[tuple[str, int, str, str]]) -> None:
    """매물단위 오류 매물의 detail_fail_count 를 일괄 +1 하고 상한 도달을 로그한다.

    hits = (article_no, 선추출 detail_fail_count, code, message). 차단기 보류 회차의
    "되살린 매물 예외"와 평시 경로가 **같은 갱신 로직**을 쓰도록 분리한 것뿐이고,
    동작은 세션 395 원본과 동일하다.
    """
    if not hits:
        return
    db.query(Article).filter(
        Article.article_no.in_([an for an, _, _, _ in hits])
    ).update(
        {"detail_fail_count": Article.detail_fail_count + 1},
        synchronize_session=False,
    )
    for article_no, prev_fail_count, code, message in hits:
        # 선추출값 + 1 = 이번 갱신 후의 값
        if prev_fail_count + 1 >= _DETAIL_FAIL_CAP:
            logger.warning(
                "상세 시도 중단(연속 %d회 매물단위 오류): article %s code=%s msg=%s",
                prev_fail_count + 1, article_no, code, message,
            )


# 매물 한 건의 상세 저장 실패(불량값 — NUL·길이 초과 등)가 회차 전체를 끝내지 않게 한다.
# 2026-10-07 05:35~10:25: 매물 한 건의 NUL 이 UPDATE 를 깨뜨려 회차가 통째로 실패했고,
# 그 매물이 신선도 정렬 맨 앞에 남아 9회 연속 0건이 됐다. 그래서 그 한 건만 되돌리고
# 다음 매물로 넘어간 뒤, 회차 끝에 자료 모양 실패 건의 detail_fail_count 를 +1 한다
# (상한이면 선정 제외). 구조는 위 매물단위 오류 차단기(루프 뒤 판정)와 같다.
# 저장 실패가 _ARTICLE_ERROR_SYSTEMIC_MIN(20) 이상인데 저장 성공이 0건이면 매물 문제가 아니라
# 시스템성(DB 장애·스키마 어긋남)으로 보고 카운트를 보류하고 회차를 failed 로 끝낸다
# (error-propagation.md 5항). 20 미만이면 판정 근거가 못 되므로(대기 매물이 불량 몇 건뿐인
# 회차가 평소 흔하다) 그대로 +1 해 상한에서 저절로 빠지게 한다 — 매물오류 차단기와 같은 문턱.
# DB 연결 계열 오류는 저장 성공 없이 아래 수만큼 쌓이면 루프 도중에 바로 멈춘다.
_SAVE_FAIL_SYSTEMIC_MIN = 3

# 저장 실패 회차의 crawl_jobs.error_message (completed 회차) — 관리자 화면에 그대로 보이므로
# 우리말 한 줄(infra.md 텔레그램 알림 문구 절 · plain_words.explain_stored_error ③).
_SAVE_FAILED_WORDS = "상세 저장 실패 {n}건 — 그 매물만 건너뛰고 다음 매물로 넘어갔어요"


def _is_db_system_error(exc: Exception) -> bool:
    """매물 자료 탓이 아닌 DB 쪽 일시 장애(연결 끊김·QueryCanceled 등)인가.

    codes.md "시스템성 transient 는 세지 않는다" — 이 갈래는 detail_fail_count 를 안 올린다.
    연결 창고 대기 초과(sqlalchemy.exc.TimeoutError, 세션 486)도 DB 쪽 일시 장애라 같은 갈래다.
    """
    from sqlalchemy.exc import InterfaceError, OperationalError
    from sqlalchemy.exc import TimeoutError as PoolTimeoutError

    return isinstance(exc, (OperationalError, InterfaceError, PoolTimeoutError)) or bool(
        getattr(exc, "connection_invalidated", False)
    )


def _exc_head(exc: Exception) -> str:
    """로그용 예외 메시지 앞 200자(개행 제거). SQLAlchemy 예외는 원 드라이버 메시지만 —
    str(StatementError) 에는 [SQL]·[parameters](매물 값)가 붙기 때문이다."""
    return " ".join(str(getattr(exc, "orig", None) or exc).split())[:200]


class _DetailSaveGuard:
    """상세 배치 한 회차의 매물별 저장 실패 기록·판정 (두 경로 공용)."""

    def __init__(self) -> None:
        self.failed = 0
        self._db_error_run = 0  # 저장 성공 없이 쌓인 DB 연결 계열 오류 수
        self._shape_hits: list[tuple[str, int]] = []  # (article_no, 선추출 detail_fail_count)
        self._last_type = ""

    def on_success(self) -> None:
        self._db_error_run = 0

    def on_failure(self, db, article_no: str, prev_fail_count: int, exc: Exception) -> None:
        """그 매물 변경만 되돌리고 기록한다. 순회마다 commit 하므로(세션 396) rollback 으로
        잃는 변경은 이 매물의 UPDATE 1건뿐이다(rollback 자체가 실패하면 그대로 올라간다)."""
        db.rollback()
        self.failed += 1
        self._last_type = type(exc).__name__
        db_error = _is_db_system_error(exc)
        logger.warning(
            "상세 저장 실패(이 매물만 건너뜀): article %s (%s%s) %s",
            article_no, self._last_type, ", DB 장애 의심" if db_error else "", _exc_head(exc),
        )
        if db_error:
            # DB 가 죽어 있으면 남은 매물도 전부 실패한다 — 네이버 콜을 더 쓰지 않고 멈춘다.
            self._db_error_run += 1
            if self._db_error_run >= _SAVE_FAIL_SYSTEMIC_MIN:
                raise exc
        else:
            self._shape_hits.append((article_no, prev_fail_count or 0))

    def finish(self, db, processed: int) -> None:
        """회차 끝 판정. 저장 성공 0건 + 실패 ≥ _ARTICLE_ERROR_SYSTEMIC_MIN 이면 카운트 보류 +
        회차 failed(예외). 그 밖에는 자료 모양 실패 건 전부 +1(commit 은 호출측의 _finalize_job
        뒤 commit) — 성공 0건이어도 실패가 문턱 미만이면 completed + error_message 로 끝난다
        (불량 몇 건뿐인 회차를 failed 로 올리면 상한에 닿을 때까지 30분마다 경보가 반복된다).

        보류 회차에도 03:50 정비 잡이 CAP-1 로 되살린 매물(prev ≥ CAP-1)은 매물오류 차단기의
        revived_hits 와 같이 +1 을 적용한다 — 안 그러면 그 매물이 매 회차 계속 다시 뽑혀 같은
        보류를 되풀이한다. 호출측 except 가 db.rollback() 하므로 여기서 commit 한 뒤 raise 한다.
        +1 저장이 실패해도 회차 사유는 '상세 저장 0건' 그대로(2026-10-08)."""
        if processed == 0 and self.failed >= _ARTICLE_ERROR_SYSTEMIC_MIN:
            revived = [h for h in self._shape_hits if h[1] >= _DETAIL_FAIL_CAP - 1]
            logger.warning(
                "상세 저장 실패 %d건·성공 0건 — 시스템 문제 의심, 실패 횟수 올리기 보류 %d건"
                " (되살린 매물 %d건은 예외 적용)",
                self.failed, len(self._shape_hits) - len(revived), len(revived),
            )
            if revived:
                try:
                    self._bump(db, revived)
                    db.commit()
                except Exception as exc:
                    # +1 저장이 실패해도(DB 끊김 등) 회차 사유는 아래 RuntimeError 로 지킨다.
                    try:
                        db.rollback()
                    except Exception:
                        pass
                    logger.warning(
                        "되살린 매물 %d건 +1 저장 실패(보류 회차) — %s", len(revived), _exc_head(exc),
                    )
            raise RuntimeError(
                f"상세 저장이 한 건도 안 됐어요 — 저장 실패 {self.failed}건이라 시스템 문제로 보고"
                f" 이번 회차를 멈췄어요(마지막 오류 종류 {self._last_type})"
            )
        if self._shape_hits:
            self._bump(db, self._shape_hits)

    @staticmethod
    def _bump(db, hits: list[tuple[str, int]]) -> None:
        """자료 모양 실패 매물의 detail_fail_count 를 일괄 +1 하고 상한 도달을 로그한다."""
        db.query(Article).filter(
            Article.article_no.in_([an for an, _ in hits])
        ).update(
            {"detail_fail_count": Article.detail_fail_count + 1},
            synchronize_session=False,
        )
        for article_no, prev in hits:
            if prev + 1 >= _DETAIL_FAIL_CAP:
                logger.warning("상세 시도 중단(저장 실패 상한 도달): article %s", article_no)

    def job_note(self) -> dict:
        """completed 회차에 남길 error_message (저장 실패가 없으면 빈 dict)."""
        return {"error_message": _SAVE_FAILED_WORDS.format(n=self.failed)} if self.failed else {}


def _process_detail_batch(db, arts: list[tuple], record_call_label: str) -> dict:
    """상세 API 순회 처리 공통 루프 — crawl_article_details·backfill_article_details 공유.

    arts = (article_no, trade_type_name, deal_or_warrant_prc, rent_prc, area2_m2,
    detail_fail_count) 튜플 리스트(호출측이 선추출, 세션 342 PK lazy-load 폭풍 방지 답습).
    record_call_label 만 호출측마다 다르다(관측 구분용, naver_call_counter 집계 키).

    반환 dict: processed/skipped_dead/skipped_transient/skipped_article_error/
    save_failed/job_note/article_error_reasons/systemic_suspected/tally(B25 네이버 막힘 집계) — crawl_article_details 의 기존 로그·
    _finalize_job 문구를 그대로 재사용할 수 있도록 원본과 동일한 키로 돌려준다.

    ⚠ crawl_article_details 본문은 이 함수 추출 전과 동일 동작을 유지한다(로직 이동만,
    분기·commit 타이밍·systemic 판정 전부 원본 그대로). backfill_article_details 는
    이 루프를 그대로 재사용해 "선정만 다르고 처리는 같다"는 요구를 만족한다.
    """
    processed = 0
    skipped_dead = 0
    skipped_transient = 0
    skipped_article_error = 0
    save_guard = _DetailSaveGuard()
    article_error_reasons: Counter[tuple[str, str]] = Counter()
    article_error_hits: list[tuple[str, int, str, str]] = []
    tally = _NaverBlockTally()  # 네이버가 막아 못 받은 매물 (B25 — crawl_article_details 와 같은 규칙)

    for i, (
        article_no,
        trade_type_name,
        deal_or_warrant_prc,
        rent_prc,
        area2_m2,
        detail_fail_count,
    ) in enumerate(arts):
        record_call(record_call_label)
        detail_data = NaverEstateAPI.get_article_detail(article_no)
        if detail_data and "error" not in detail_data:
            # 매물 1건 실패가 회차 전체를 끝내지 않게(_DetailSaveGuard 주석 참조)
            try:
                domain_article = RealEstateArticle(
                    article_no=article_no,
                    trade_type_name=trade_type_name or "",
                )
                domain_article.deal_or_warrant_prc = deal_or_warrant_prc
                domain_article.rent_prc = rent_prc
                domain_article.area2_m2 = area2_m2
                domain_article.update_from_detail(detail_data)

                update_data = build_detail_update_dict(domain_article, detail_data)
                db.query(Article).filter(Article.article_no == article_no).update(
                    update_data, synchronize_session=False
                )
                db.commit()
            except Exception as e:
                save_guard.on_failure(db, article_no, detail_fail_count, e)
            else:
                processed += 1
                save_guard.on_success()
                tally.on_success()
                _throttle_details.on_success()
        elif _is_dead_detail(detail_data):
            db.query(Article).filter(Article.article_no == article_no).update(
                {"detail_crawled": True, "is_active": False},
                synchronize_session=False,
            )
            skipped_dead += 1
        elif _is_article_error(detail_data):
            err = detail_data.get("error") or {}
            code = str(err.get("code") or "")
            message = str(err.get("message") or "")
            skipped_article_error += 1
            article_error_reasons[(code, message)] += 1
            article_error_hits.append((article_no, detail_fail_count or 0, code, message))
        else:
            skipped_transient += 1
            tally.on_failure(detail_data)
            if _is_rate_limit_exhausted(detail_data):
                _throttle_details.on_rate_limit()  # 429 소진만 간격을 늘린다(B26 — 단지 정보 B20 과 같은 꼴)

        # 순회마다 commit — 호출 간격의 최소값·순서는 손대지 않는다(429 소진·성공 알림만, B26)
        # (infra.md §IP차단, crawl_article_details 원본과 동일 기전 — 세션 396 참조).
        db.commit()
        if tally.aborted:
            logger.warning(
                "상세 순회 중단: 네이버 거절·오류로 %d개 매물 연속 실패 (%d/%d 매물에서)",
                tally.streak, i + 1, len(arts),
            )
            break
        _throttle_details.wait()

    # 저장 실패 회차 끝 판정(성공 0 + 실패 ≥ 문턱이면 예외로 회차 failed)
    save_guard.finish(db, processed)

    systemic_suspected = (
        len(arts) >= _ARTICLE_ERROR_SYSTEMIC_MIN and skipped_article_error == len(arts)
    )
    reason_summary = ", ".join(
        f"{code or '?'}/{message or '?'}×{cnt}"
        for (code, message), cnt in article_error_reasons.most_common(3)
    )
    if systemic_suspected:
        revived_hits = [h for h in article_error_hits if h[1] >= _DETAIL_FAIL_CAP - 1]
        logger.warning(
            "배치 전수 매물단위 오류 %d건 — 시스템성(소프트 차단) 의심,"
            " detail_fail_count 증가 보류 %d건 (되살린 매물 %d건은 예외 적용, 사유 %s)",
            skipped_article_error, len(article_error_hits) - len(revived_hits),
            len(revived_hits), reason_summary or "?",
        )
        _apply_article_error_counts(db, revived_hits)
    elif article_error_hits:
        _apply_article_error_counts(db, article_error_hits)

    return {
        "processed": processed,
        "skipped_dead": skipped_dead,
        "skipped_transient": skipped_transient,
        "skipped_article_error": skipped_article_error,
        "save_failed": save_guard.failed,
        "job_note": save_guard.job_note(),
        "systemic_suspected": systemic_suspected,
        "reason_summary": reason_summary,
        "tally": tally,
    }


def _detail_round_outcome(
    tally: _NaverBlockTally, total: int, processed: int, received: int, save_note: dict,
) -> tuple[str, dict]:
    """매물 상세 회차(crawl_article_details·backfill_article_details)의 (상태, 사유 필드) (B25).

    네이버가 막아 멈췄거나 못 받은 매물이 받은 매물보다 많으면 failed, 아니면 completed (못 받은 1~2개는 completed — B26).
    received = 네이버가 정상으로 답한 매물(저장 성공 + 지워진 매물 + 매물 단위 오류, B26) — 판정에만 쓰고,
    사유 문장의 "받은 매물" 숫자는 지금처럼 저장 성공 수(processed)다.
    사유 = 못 받은 매물 문장 + 저장 실패 문장(있는 것만). 둘 다면 `|`·문장 중간 마침표 없이 한 문장으로 잇는다 —
    plain_words 통과 표지 유지 + 해소 알림이 꼬리 마침표만 떼고 잇는 규칙(plain_words UNKNOWN_ERROR_WORDS 주석)과 맞춘다.
    """
    if tally.is_failed(received):
        status, head = "failed", tally.failed_words(total, processed, "매물")
    else:
        status, head = "completed", tally.partial_words(total, "매물")
    save = save_note.get("error_message")
    if head and save:
        msg = f"{head[:-1]}, 그리고 {save}."
    else:
        msg = head or save
    return status, ({"error_message": msg} if msg else {})


def crawl_article_details(batch_size: int = 100, scheduler_job_id: str | None = None):
    """detail_crawled=FALSE인 활성 매물의 상세 정보 크롤링"""
    db = SessionLocal()
    job = CrawlJob(job_type="article_detail", scheduler_job_id=scheduler_job_id, status="running", started_at=utcnow())
    db.add(job)
    db.commit()
    job_id = job.id  # except 에서 깨진 세션의 ORM 속성 접근 피하기 위해 미리 확보

    try:
        # 아래 후보 SELECT 가 부하 꼬리에서 간헐적으로 8s statement_timeout 에 잘린다
        # (2026-06-10 라이브 24h 31회 중 2회 QueryCanceled, 동일 쿼리 EXPLAIN 1.4~3.3s).
        # 8s 가드(세션 255)는 웹 요청 폭주 보호용 — 배치 잡 세션에 한해 30s 로 상향.
        # ⚠ 적용 범위 = **이 SET LOCAL 직후부터 다음 commit 전까지**(= 아래 후보 SELECT).
        #   LOCAL 이라 이 트랜잭션 안에서만 30s 이고 commit·rollback 뒤엔 8s 로 돌아온다 —
        #   연결 창고(QueuePool, 세션 486)로 반납된 연결이 다음 요청에 30s 를 들고 가지 않는다.
        #   세션 396 에서 루프가 순회마다 commit 하도록 바뀌었으므로 루프 안 UPDATE 들은 8s 로
        #   보호된다(의도된 동작 — 개별 UPDATE 는 단건이라 8s 로 충분하고, 길게 잡으면 잠금
        #   보유가 다시 늘어난다).
        # 아래 후보 SELECT 는 V057 부분 인덱스(ix_articles_detail_pending, 세션 400)로
        # 커버된다 — 옛 "인덱스 추가 폐기"(세션 266·267) 판정의 전제가 반전됐다(대기 38만 →
        # 실질 0 으로 수렴해 LIMIT 조기 종료가 불가능해지고 매회 전량 스캔).
        if db.bind is not None and db.bind.dialect.name == "postgresql":
            from sqlalchemy import text
            db.execute(text("SET LOCAL statement_timeout = 30000"))

        articles = (
            db.query(Article)
            .filter(
                Article.detail_crawled == False,
                Article.is_active == True,
                # 매물 단위 오류가 상한(_DETAIL_FAIL_CAP)에 도달한 매물은 제외 —
                # 영원히 헛도는 재시도 차단(세션 395, V056).
                Article.detail_fail_count < _DETAIL_FAIL_CAP,
            )
            # 신선도 우선: 최근 본(=네이버에 살아있는) 매물부터 상세 크롤. heap 순서면
            # 2.5개월 묵은 죽은 매물(상세 API 404)부터 픽해 배치가 100% 헛돈다(filled 0).
            # last_seen_at 최신 = 상세 API 살아있음(라이브 실증).
            # ⚠ 이 SELECT 의 술어·정렬은 V057 부분 인덱스와 글자 단위로 맞춰져 있다
            #   (ix_articles_detail_pending: ON articles (last_seen_at DESC NULLS LAST)
            #    WHERE detail_crawled = false AND is_active = true, 세션 400).
            #   옛 "인덱스 불필요"(세션 266·268, 1584ms cold / 305ms warm 근거)는 대기 38만
            #   국면의 판정이었다 — LIMIT 500 이 조기 종료되던 전제가 대기 실질 0 으로 반전돼
            #   매회 636MB 힙 전량 스캔(81,480 buffers·290MB 디스크 읽기·결과 0행, 37회/일)이
            #   됐고, 그게 shared_buffers 512MB 의 절반을 상시 축출한다.
            #   술어(detail_crawled/is_active)나 정렬(last_seen_at DESC NULLS LAST)을 바꾸면
            #   인덱스가 **조용히** 무시된다 — tests/test_migration_v057_detail_pending_idx.py
            #   의 드리프트 가드가 실행 SQL 을 캡처해 대조하므로, 바꿀 땐 인덱스도 함께
            #   재검토(새 마이그레이션)해야 한다. detail_fail_count 는 일부러 인덱스 술어에서
            #   제외했다(상수 _DETAIL_FAIL_CAP 변경 시 인덱스가 죽는 것 방지 — V057 헤더 참조).
            .order_by(Article.last_seen_at.desc().nullslast())
            .limit(batch_size)
            .all()
        )

        job.total_items = len(articles)
        processed = 0

        # 루프 전 속성 선추출 — 배치 commit(50건, line 459)이 expire_on_commit=True(기본,
        # database.py:65)로 art 객체를 expired 시키면, 다음 순회 art.article_no 등 접근이
        # PK 재조회 lazy-load(SELECT ... WHERE article_no=:pk)를 유발한다. 평상시엔 throttle
        # 1.5초에 흡수되나 DB 부하 구간엔 이 PK 조회가 20~30초로 치솟아 statement_timeout →
        # QueryCanceled → 트랜잭션 aborted → _finalize_job 2차 사망(세션 342 실측: 2026-07-04
        # 21:53·22:26). 루프에 필요한 6개 속성을 미리 뽑아 ORM 재접근을 제거한다.
        arts = [
            (
                a.article_no,
                a.trade_type_name,
                a.deal_or_warrant_prc,
                a.rent_prc,
                a.area2_m2,
                a.detail_fail_count,
            )
            for a in articles
        ]
        # total_items 확정 저장 — autoflush=False(database.py:65) 라 위 대입은 메모리에만
        # 남고, _finalize_job 첫 동작 db.refresh(job) 이 DB 값(default=0)으로 되돌린다.
        # 50건 미만 배치는 배치 commit(line 473)이 한 번도 안 와 0/N 으로 박제됐다
        # (세션 393, prod job 49181 = 0/39). 선추출 뒤에 두는 이유는 위 세션 342 주석 —
        # 선추출 앞에서 commit 하면 articles 가 expire 돼 PK lazy-load 폭풍이 난다.
        db.commit()

        skipped_dead = 0
        skipped_transient = 0
        skipped_article_error = 0
        save_guard = _DetailSaveGuard()
        # 매물 단위 오류 사유 집계 — 로그에 (code, message) 별 건수를 남겨야 다음 진단이
        # 가능하다(세션 395 이전엔 오류 내용이 로그에 전혀 안 남아 원인 추적이 불가능했다).
        article_error_reasons: Counter[tuple[str, str]] = Counter()
        # 매물단위 오류 매물 (article_no, 선추출 detail_fail_count, code, message) —
        # 루프 뒤 시스템성 판정 후 일괄 적용/보류한다.
        article_error_hits: list[tuple[str, int, str, str]] = []
        # 네이버가 막거나 오류를 내서 상세를 못 받은 매물 (B25) — 회차 판정·연속 5개 중단.
        # detail_fail_count 규칙(문자열 오류는 안 셈)과는 별개다 — 이 집계는 회차 상태만 정한다.
        tally = _NaverBlockTally()
        for i, (
            article_no,
            trade_type_name,
            deal_or_warrant_prc,
            rent_prc,
            area2_m2,
            detail_fail_count,
        ) in enumerate(arts):
            record_call("article_detail_batch")
            detail_data = NaverEstateAPI.get_article_detail(article_no)
            if detail_data and "error" not in detail_data:
                # 매물 1건 실패가 회차 전체를 끝내지 않게(_DetailSaveGuard 주석 참조)
                try:
                    # 도메인 객체로 변환 후 상세 업데이트
                    domain_article = RealEstateArticle(
                        article_no=article_no,
                        trade_type_name=trade_type_name or "",
                    )
                    domain_article.deal_or_warrant_prc = deal_or_warrant_prc
                    domain_article.rent_prc = rent_prc
                    domain_article.area2_m2 = area2_m2
                    domain_article.update_from_detail(detail_data)

                    update_data = build_detail_update_dict(domain_article, detail_data)
                    db.query(Article).filter(Article.article_no == article_no).update(
                        update_data, synchronize_session=False
                    )
                    db.commit()
                except Exception as e:
                    save_guard.on_failure(db, article_no, detail_fail_count, e)
                else:
                    processed += 1
                    save_guard.on_success()
                    tally.on_success()
                    _throttle_details.on_success()
            elif _is_dead_detail(detail_data):
                # 진짜 dead (NotExistInformation) → 네이버에서 이미 지운 매물.
                # detail_crawled=TRUE + is_active=FALSE로 마크해 같은 매물이 다음
                # 배치에서 반복 pick되지 않도록 한다.
                db.query(Article).filter(Article.article_no == article_no).update(
                    {"detail_crawled": True, "is_active": False},
                    synchronize_session=False,
                )
                skipped_dead += 1
            elif _is_article_error(detail_data):
                # 매물 단위 오류 (error 가 dict, code 는 dead 집합 밖) → 실패 후보로 적립.
                # 여기서 바로 UPDATE 하지 않는 이유: 배치 **전수**가 이 갈래면 개별 매물
                # 문제가 아니라 시스템성 소프트 차단 의심이라 회차 통째로 보류해야 하는데,
                # 그 판정은 배치를 다 돌아봐야 가능하다(루프 뒤에서 일괄 적용).
                # detail_crawled·is_active 는 어느 경우에도 건드리지 않는다.
                err = detail_data.get("error") or {}
                code = str(err.get("code") or "")
                message = str(err.get("message") or "")
                skipped_article_error += 1
                article_error_reasons[(code, message)] += 1
                article_error_hits.append((article_no, detail_fail_count or 0, code, message))
            else:
                # 시스템성 transient 오류 (401/403/429/5xx/네트워크 = error 가 문자열)
                # → 플래그·카운터 모두 안 건드림. 신선도 우선 정렬로 배치 앞이 살아있는
                # 신선 매물이라, 전체 장애로 살아있는 매물을 잘못 끊지 않도록 다음 배치
                # 재시도에 맡긴다.
                skipped_transient += 1
                tally.on_failure(detail_data)
                if _is_rate_limit_exhausted(detail_data):
                    _throttle_details.on_rate_limit()  # 429 소진만 간격을 늘린다(B26 — 단지 정보 B20 과 같은 꼴)

            # 순회마다 commit — throttle 대기 **전에** 행 잠금을 놓는다.
            # (옛 "CV-49: 배치 commit(50건 단위)" 를 세션 396 에 되돌린 이유)
            # 50건 배치 commit 은 위 UPDATE 가 잡은 articles 행 잠금을
            # 최대 50 × _throttle_details(1.5s) ≈ 75초 동안 쥔 채 대기했다. 그 사이
            # 같은 매물을 INSERT ... ON CONFLICT DO UPDATE 하는 인기 크롤·12h 배치·
            # 사용자 온디맨드 크롤이 8초 statement_timeout 에 잘렸다(2026-09-09 14:45
            # complex_articles 13건 failed, 원문 "canceling statement due to statement
            # timeout ... while inserting index tuple ... relation articles").
            # 순회마다 commit 하면 잠금 보유가 1순회(대기 전)로 줄어든다.
            # 루프 안에 ORM 인스턴스 재접근이 없어(위 선추출, 세션 342) expire 폭풍 없음.
            # 쓰기가 없는 순회의 commit 은 no-op 수준이라 분기 없이 매 순회 호출한다.
            # 네이버 호출 간격(_throttle_details)의 최소값은 손대지 않는다 — infra.md §IP차단(429 소진·성공 알림만, B26).
            db.commit()

            if tally.aborted:
                logger.warning(
                    "상세 보강 중단: 네이버 거절·오류로 %d개 매물 연속 실패 (%d/%d 매물에서)",
                    tally.streak, i + 1, len(arts),
                )
                break

            _throttle_details.wait()

        # ── 매물단위 오류 카운트 적용 (시스템성 소프트 차단 차단기) ──
        # 배치가 판정 가능한 크기인데 **전수**가 매물단위 오류면 = 개별 매물 문제가 아니라
        # 네이버 세션 전체가 소프트 차단됐을 가능성 → 그 회차는 증가를 보류한다.
        # 보류해도 손해는 "이번 회차만큼 상한 도달이 늦어지는 것"뿐이고, 반대로 잘못
        # 카운트하면 살아있는 매물이 통째로 상세 보강에서 빠진다(비대칭 위험).
        # 저장 실패 회차 끝 판정(성공 0 + 실패 ≥ 문턱이면 예외로 회차 failed)
        save_guard.finish(db, processed)

        systemic_suspected = (
            len(arts) >= _ARTICLE_ERROR_SYSTEMIC_MIN and skipped_article_error == len(arts)
        )
        reason_summary = ", ".join(
            f"{code or '?'}/{message or '?'}×{cnt}"
            for (code, message), cnt in article_error_reasons.most_common(3)
        )
        if systemic_suspected:
            # ⚠ 차단기에도 **예외**가 있다 — 정비 잡(vacuum_maintenance, 매일 03:50)이
            # 되살린 매물(선추출 카운터가 이미 CAP-1)은 보류하지 않고 +1 을 적용한다.
            # 그 매물들은 과거에 이미 혼합 배치(전수 아님)에서 6회 확정된 이력이 있어
            # "개별 매물 문제"가 입증된 쪽이다. 이걸 보류하면, 되살린 매물만으로 배치가
            # 채워졌을 때 배치가 항상 전수 매물오류 → 항상 보류 → 카운터가 CAP-1 에
            # 머물러 다음 배치에 같은 매물이 또 선정되는 **무한 반복**이 된다(정비 잡이
            # 의도한 "하루 1콜" 바운드가 깨진다). 예외를 두면 그 매물은 이번 회차에
            # CAP 으로 복귀해 즉시 재제외되므로 바운드가 유지된다.
            # 반대로 카운터가 낮은(=한 번도 상한에 간 적 없는) 살아있는 매물은 그대로
            # 보류돼, 소프트 차단으로 수백 건이 통째로 빠지는 원래 사고는 계속 막힌다.
            revived_hits = [
                h for h in article_error_hits if h[1] >= _DETAIL_FAIL_CAP - 1
            ]
            logger.warning(
                "배치 전수 매물단위 오류 %d건 — 시스템성(소프트 차단) 의심,"
                " detail_fail_count 증가 보류 %d건 (되살린 매물 %d건은 예외 적용, 사유 %s)",
                skipped_article_error, len(article_error_hits) - len(revived_hits),
                len(revived_hits), reason_summary or "?",
            )
            _apply_article_error_counts(db, revived_hits)
        elif article_error_hits:
            _apply_article_error_counts(db, article_error_hits)

        target_status, note = _detail_round_outcome(
            tally, len(arts), processed, processed + skipped_dead + skipped_article_error, save_guard.job_note(),
        )
        _finalize_job(
            db, job, target_status,
            processed_items=processed,
            completed_at=utcnow(),
            **note,
        )
        db.commit()  # 나머지 flush
        error_note = f"({reason_summary})" if reason_summary else ""
        if systemic_suspected:
            error_note += "(카운트 보류)"
        logger.info(
            "상세 보강 완료: %d/%d건 (dead %d건 비활성화, transient %d건 재시도 대기,"
            " 매물오류 %d건%s, 저장 실패 %d건)",
            processed, len(articles), skipped_dead, skipped_transient,
            skipped_article_error, error_note, save_guard.failed,
        )

    except Exception as e:
        try:
            db.rollback()
            _finalize_job(db, job, "failed", error_message=str(e)[:500], completed_at=utcnow())
            db.commit()
        except Exception:
            fail_job_safely(job_id, str(e))  # 연결 끊김 대비 새 세션 보장 (세션 266)
        logger.exception("상세 보강 실패")
    finally:
        db.close()


# ── C-2. 상세 백필 (네이버 키 드리프트 대응, 세션 402) ──
#
# 세션 401(PR #503)에서 네이버 매물 상세 API 응답 키가 바뀐 것을 발견해 파서를 고쳤다
# (heatingTypeName→aptHeatMethodTypeName 등, shared/domain/article.py 참조). 그런데
# 그 수정은 **앞으로 새로 긁는 매물에만** 적용된다 — 이미 detail_crawled=True 로
# 마킹된 기존 매물은 3컬럼(heating_type·use_approve_ymd·jibun_address)이 NULL 인
# 채 남아 있고, crawl_article_details 는 detail_crawled=False 후보만 고르므로
# 이 매물들은 영원히 재선정되지 않는다. 이 함수가 그 사각을 메운다.
#
# ⚠ 후보 SELECT 가 crawl_article_details 와 정반대 술어(detail_crawled=True)라
# V057 부분 인덱스(ix_articles_detail_pending, WHERE detail_crawled=false)를 타지
# 못한다 — 의도된 정상 동작이다(그 인덱스의 대상이 애초에 아니다). 이 잡은 하루
# 1~2회(BACKFILL_DETAIL_ENABLED 스케줄, crawler/scheduler.py)만 돌고 대상이
# "최근 30일 활성 매물" 로 좁혀져 있어(사장님 결정, 비활성 매물 ~120만건 제외)
# 인덱스 없이도 감당 가능한 규모다(prod 실측 2026-09-13: 대상 105,675건).
# 대상이 더 늘거나 호출 빈도가 오르면 부분 인덱스 신설을 검토할 것
# (WHERE detail_crawled=true AND heating_type IS NULL AND is_active=true 형태).
def backfill_article_details(batch_size: int = 300, scheduler_job_id: str | None = None):
    """이미 detail_crawled=True 인 매물 중 heating_type 이 NULL 인 최근 매물을 재크롤.

    네이버 상세 API 키 드리프트(세션 401)로 3컬럼(heating_type·use_approve_ymd·
    jibun_address)이 NULL 인 채 굳어버린 기존 매물을 구제한다. crawl_article_details
    와 처리 로직(dead·매물오류 판정, throttle, commit 타이밍)은 완전히 동일하게
    _process_detail_batch 를 공유하고, **후보 선정 쿼리만 다르다**:

    - detail_crawled == True  (crawl_article_details 는 False — 이게 핵심 차이)
    - heating_type IS NULL    (드리프트로 비어버린 매물만)
    - last_seen_at > 30일 전  (사장님 결정: 비활성 매물 ~120만건은 제외 — 아무도
      안 보는 죽은 매물에 재크롤 콜을 쓰면 IP 차단 위험만 키운다)
    - is_active == True       (활성 매물만)
    - detail_fail_count < DETAIL_FAIL_CAP (매물오류 상한 매물 제외 — crawl_article_details 와 동일 원칙)
    """
    db = SessionLocal()
    job = CrawlJob(
        job_type="article_detail_backfill", scheduler_job_id=scheduler_job_id,
        status="running", started_at=utcnow(),
    )
    db.add(job)
    db.commit()
    job_id = job.id

    try:
        # LOCAL = 아래 후보 SELECT 가 든 이 트랜잭션 안에서만 30s · commit 뒤 8s 로 복귀 —
        # 연결 창고(세션 486)로 반납된 연결에 30s 가 새지 않는다(crawl_article_details 와 같은 이유).
        if db.bind is not None and db.bind.dialect.name == "postgresql":
            from sqlalchemy import text
            db.execute(text("SET LOCAL statement_timeout = 30000"))

        cutoff = utcnow() - timedelta(days=30)
        articles = (
            db.query(Article)
            .filter(
                Article.is_active == True,
                Article.detail_crawled == True,
                Article.heating_type.is_(None),
                Article.last_seen_at > cutoff,
                Article.detail_fail_count < _DETAIL_FAIL_CAP,
            )
            .order_by(Article.last_seen_at.desc().nullslast())
            .limit(batch_size)
            .all()
        )

        job.total_items = len(articles)
        arts = [
            (
                a.article_no,
                a.trade_type_name,
                a.deal_or_warrant_prc,
                a.rent_prc,
                a.area2_m2,
                a.detail_fail_count,
            )
            for a in articles
        ]
        db.commit()

        result = _process_detail_batch(db, arts, "article_detail_backfill")

        target_status, note = _detail_round_outcome(
            result["tally"], len(arts), result["processed"],
            result["processed"] + result["skipped_dead"] + result["skipped_article_error"],
            result["job_note"],
        )
        _finalize_job(
            db, job, target_status,
            processed_items=result["processed"],
            completed_at=utcnow(),
            **note,
        )
        db.commit()

        error_note = f"({result['reason_summary']})" if result["reason_summary"] else ""
        if result["systemic_suspected"]:
            error_note += "(카운트 보류)"
        # 남은 대상 추정 — 이번 배치가 batch_size 를 다 채웠으면 다음 회차에도
        # 대기 매물이 남아있을 가능성이 높다는 신호(정확한 잔여 COUNT 는 별도
        # 쿼리 비용이 들어 로그 문구로 근사만 남긴다).
        remaining_hint = "배치 마감(잔여 가능성 높음)" if len(arts) >= batch_size else "배치 미달(잔여 소진 근접)"
        logger.info(
            "상세 백필 완료: 채움 %d건 / dead %d건 / transient %d건 / 매물오류 %d건%s"
            " / 저장 실패 %d건 (%s, 대상 %d건)",
            result["processed"], result["skipped_dead"], result["skipped_transient"],
            result["skipped_article_error"], error_note, result["save_failed"],
            remaining_hint, len(arts),
        )

    except Exception as e:
        try:
            db.rollback()
            _finalize_job(db, job, "failed", error_message=str(e)[:500], completed_at=utcnow())
            db.commit()
        except Exception:
            fail_job_safely(job_id, str(e))
        logger.exception("상세 백필 실패")
    finally:
        db.close()


# ── K. 단지 상세 유형별 backfill ──

def crawl_complex_details_batch(
    real_estate_type: str, batch_size: int = 500, scheduler_job_id: str | None = None
):
    """detail_crawled_at IS NULL 단지를 매물유형별로 골라 단지 상세 보강.

    real_estate_type 으로 유형(APT/OPST/JGC/ABYG/OBYG)을 분리해 backfill.
    단지별 개별 try/except — 한 단지 실패가 배치 전체를 멈추지 않는다.
    enrich_complex_detail 이 정상 응답 시 detail_crawled_at 을 채운다.
    """
    db = SessionLocal()
    job = CrawlJob(
        job_type=f"complex_detail_{real_estate_type}",
        scheduler_job_id=scheduler_job_id,
        status="running",
        started_at=utcnow(),
    )
    db.add(job)
    db.commit()
    job_id = job.id  # except 에서 깨진 세션의 ORM 속성 접근 피하기 위해 미리 확보

    try:
        complex_nos = get_complexes_for_detail_enrich(db, real_estate_type, batch_size)
        job.total_items = len(complex_nos)
        db.commit()
        logger.info("단지 상세 backfill 시작: %s %d개 단지", real_estate_type, len(complex_nos))

        processed = 0
        failed = 0
        tally = _NaverBlockTally()  # 네이버가 막아 못 받은 단지 (B25)
        for i, complex_no in enumerate(complex_nos):
            _throttle_detail.wait()
            try:
                # enrich_complex_detail 은 API 실패 시 예외 대신 False 반환 —
                # 실패가 성공으로 집계되던 문제를 반환값으로 정확히 구분.
                # 간격 조절(성공 → 줄이기, 429 소진 → 늘리기)은 함수 안에서 한다(B20).
                responses: list = []
                if enrich_complex_detail(db, complex_no, throttle=_throttle_detail, failed_responses=responses):
                    processed += 1
                    tally.on_success()
                else:
                    failed += 1
                    tally.on_failure(responses[0] if responses else None)
            except Exception:
                # 여기 오는 것은 DB 저장 예외다(API 실패는 False 반환) — 네이버 간격은
                # 건드리지 않는다(B20 — 옛 코드는 DB 예외마다 공유 간격을 두 배로 늘렸다).
                db.rollback()
                failed += 1
                logger.exception("단지 상세 보강 개별 실패: complex %s", complex_no)
            # 순회마다 commit — enrich_complex_detail 이 잡은 complexes/평형 행 잠금을
            # 다음 _throttle_detail.wait()(2s) 대기 전에 놓는다. 옛 50건 배치 commit 은
            # 잠금을 최대 50 × 2s ≈ 100초 쥔 채 대기해, 같은 단지를 upsert 하는 실시간
            # 검색·인기 크롤이 8초 statement_timeout 에 걸릴 수 있었다(세션 396,
            # crawl_article_details 와 같은 기전). 루프 변수 complex_no 는 평범한 str
            # (get_complexes_for_detail_enrich → list[str])이라 commit expire 영향 없음.
            # 단 job 은 ORM 인스턴스라 commit 마다 대입하면 순회마다 PK 재조회가 붙는다
            # → 진행률 표시용 job.processed_items 갱신만 기존 50건 주기를 유지한다.
            db.commit()
            if (i + 1) % 50 == 0:
                job.processed_items = processed
                db.commit()
            if tally.aborted:
                logger.warning(
                    "단지 상세 backfill 중단: %s 네이버 거절·오류로 %d개 단지 연속 실패 (%d/%d 단지에서)",
                    real_estate_type, tally.streak, i + 1, len(complex_nos),
                )
                break

        # 네이버가 막아 멈췄거나 못 받은 단지가 받은 단지보다 많으면 failed (B25 — 옛 코드는 전부 실패해도 completed·사유 없음).
        # 그 밖에 못 받은 단지가 있으면 completed 에 수를 남긴다(없는 단지·저장 오류 포함).
        total = len(complex_nos)
        if tally.is_failed(processed):
            target_status, err_msg = "failed", tally.failed_words(total, processed, "단지")
        else:
            target_status = "completed"
            err_msg = f"{total}개 단지 중 {failed}개 상세를 못 받았어요." if failed else None
        _finalize_job(
            db, job, target_status,
            processed_items=processed,
            completed_at=utcnow(),
            error_message=err_msg,
        )
        db.commit()
        logger.info(
            "단지 상세 backfill 완료: %s 성공 %d / 실패 %d / 전체 %d",
            real_estate_type, processed, failed, len(complex_nos),
        )

    except Exception as e:
        try:
            db.rollback()
            _finalize_job(db, job, "failed", error_message=str(e)[:500], completed_at=utcnow())
            db.commit()
        except Exception:
            fail_job_safely(job_id, str(e))  # 연결 끊김 대비 새 세션 보장 (세션 266)
        logger.exception("단지 상세 backfill 실패: %s", real_estate_type)
    finally:
        NaverEstateAPI.clear_cache()
        db.close()
