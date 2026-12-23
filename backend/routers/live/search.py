"""검색 라우트 — 키워드/지역 검색 + 매물 수 집계

네이버 쿨다운(429 장시간 지속) 시에도 사이트 검색이 죽지 않도록
DB 폴백 경로를 내장. _search_all_types 가 모든 그룹 실패로 502 를
던지면 상위 엔드포인트가 DB 단지 검색으로 전환해 200 응답 유지.
"""

import logging
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

from fastapi import Depends, HTTPException, Query
from sqlalchemy.orm import Session

from db.article_visibility import article_visible
from db.complex_queries import (
    get_complexes_by_region,
    get_trade_type_counts_by_complexes,
    search_complexes,
)
from db.database import SessionLocal
from db.models import Article as ArticleModel
from deps import get_db, get_viewer
from routers.estate_serializers import complex_to_dict
from routers.public_fields import list_for_viewer
from services.cache import get_cache
from services.naver_call_counter import record_call
from services.upsert import upsert_complex_from_search
from shared.naver_api import NaverEstateAPI

from ._shared import (
    _LIVE_SEARCH_ACQUIRE_TIMEOUT,
    CRAWL_REAL_ESTATE_TYPES,
    INTER_PAGE_DELAY,
    KEYWORD_SUFFIX_GROUPS,
    MAX_SEARCH_PAGES,
    _cache,
    _live_search_semaphore,
    router,
)

logger = logging.getLogger(__name__)

# 네이버 쿨다운 기간 동안 db_fallback 응답도 짧게 캐시 — 동일 키워드 반복 입력
# 시 DB 중복 쿼리 방어. 네이버 복구 시 빠른 전환을 위해 기본 TTL(300s) 사용.
_fallback_cache = get_cache("search_fallback")


def _db_fallback_response(
    complexes: list, db: Session, source: str = "db_fallback",
) -> dict:
    """네이버 실패 시 DB 단지로 검색 응답 구성 — 서비스 연명용."""
    dicts = [complex_to_dict(c) for c in complexes]
    response = _build_search_response(dicts, db)
    response["source"] = source
    response["notice"] = (
        "네이버 실시간 검색이 일시적으로 지연되어 저장된 단지 데이터로 표시합니다."
    )
    return response


def _parse_allowed_types(types: str | None) -> set[str]:
    """types 쿼리 파라미터를 허용 유형 set으로 변환"""
    if types and types.strip():
        return set(t.strip() for t in types.split(",") if t.strip()) & CRAWL_REAL_ESTATE_TYPES
    return set(CRAWL_REAL_ESTATE_TYPES)


def _search_one_group(keyword: str, suffix: str | None, group_codes: set[str],
                      allowed_types: set[str], upsert_kwargs: dict | None = None
                      ) -> tuple[list[dict], dict | None]:
    """단일 그룹 검색 (스레드 안전 — 자체 DB 세션 사용)"""
    complexes: list[dict] = []
    first_error = None
    search_keyword = f"{keyword} {suffix}" if suffix else keyword

    db = SessionLocal()
    try:
        page = 1
        while page <= MAX_SEARCH_PAGES:
            record_call("search")
            result = NaverEstateAPI.search_by_keyword(search_keyword, page=page)
            if not result or "error" in result:
                if page == 1 and first_error is None:
                    first_error = result
                break

            complex_list = result.get("complexes") or result.get("complexList") or []
            if not complex_list:
                break

            for c_data in complex_list:
                re_type = c_data.get("realEstateTypeCode", "")
                if not re_type or re_type not in allowed_types:
                    continue
                # commit=False: 단지마다 COMMIT 하지 않고 아래에서 페이지 단위로 한 번에 커밋.
                # 기존엔 검색 결과 N개 단지가 각각 flush+fsync 로 N번 커밋했다(write 증폭).
                cpx = upsert_complex_from_search(db, c_data, commit=False, **(upsert_kwargs or {}))
                if cpx:
                    complexes.append(cpx)
            # 페이지마다 커밋 — 페이지 사이 대기·다음 네이버 호출 동안 complexes 행 잠금을 쥐지 않는다.
            # 예전엔 그룹 전체(최대 MAX_SEARCH_PAGES 쪽)를 다 돌고 한 번 커밋해, 병렬로 도는 다른 검색어 그룹·
            # 새 단지 찾기의 같은 단지 쓰기가 그동안 기다렸다(세션 460, 백로그 B18①). 쓰기는 이 for 안뿐이라
            # 루프 밖에 남는 미커밋 쓰기는 없다. upsert 는 덮어쓰기라 중간 실패 뒤 다시 검색해도 같은 결과.
            db.commit()

            if not result.get("isMoreData", False):
                break
            page += 1
            time.sleep(INTER_PAGE_DELAY)
    finally:
        db.close()

    return complexes, first_error


def _search_all_types(keyword: str, allowed_types: set[str], db: Session,
                      upsert_kwargs: dict | None = None):
    """매물유형 그룹별 네이버 API 검색 → upsert → 결과 병합

    dialect-aware 실행:
    - PostgreSQL(prod): ThreadPoolExecutor 병렬 호출
    - SQLite(CI): 순차 실행 (동시 쓰기 불안정 방지)
    """
    # 실행할 그룹 필터링
    groups_to_search = [
        (suffix, group_codes)
        for suffix, group_codes in KEYWORD_SUFFIX_GROUPS
        if group_codes & allowed_types
    ]

    if not groups_to_search:
        return []

    all_complexes: list[dict] = []
    seen: set[str] = set()
    first_error = None

    # dialect 감지 — SQLite는 동시 쓰기 불안정 → 순차 실행
    dialect = db.bind.dialect.name if db.bind else "postgresql"

    if dialect == "sqlite":
        logger.info("SQLite dialect — 순차 검색 모드 (%d그룹)", len(groups_to_search))
        for suffix, group_codes in groups_to_search:
            complexes, error = _search_one_group(
                keyword, suffix, group_codes, allowed_types, upsert_kwargs,
            )
            if error and first_error is None:
                first_error = error
            for cpx in complexes:
                if cpx["complex_no"] not in seen:
                    seen.add(cpx["complex_no"])
                    all_complexes.append(cpx)
    else:
        # PostgreSQL: 그룹별 병렬 호출
        with ThreadPoolExecutor(max_workers=len(groups_to_search)) as executor:
            futures = {
                executor.submit(
                    _search_one_group, keyword, suffix, group_codes,
                    allowed_types, upsert_kwargs,
                ): (suffix, group_codes)
                for suffix, group_codes in groups_to_search
            }
            for future in as_completed(futures):
                complexes, error = future.result()
                if error and first_error is None:
                    first_error = error
                for cpx in complexes:
                    if cpx["complex_no"] not in seen:
                        seen.add(cpx["complex_no"])
                        all_complexes.append(cpx)

    # 모든 그룹 실패 + 결과 0건이면 502 (상위 라우터가 DB 폴백으로 전환)
    if not all_complexes and first_error is not None:
        detail = first_error.get("error", "네이버 API 요청 실패") if first_error else "네이버 API 응답 없음"
        raise HTTPException(status_code=502, detail=str(detail))

    return all_complexes


# 네이버 검색 wall-clock timeout (초). 이 시간 안에 결과 못 받으면 DB 폴백.
# 쿨다운(429 반복)·네트워크 지연 둘 다 이 가드로 막음.
NAVER_SEARCH_WALL_TIMEOUT = 15.0


def _search_with_fallback(
    *, keyword: str, allowed_types: set[str], db: Session,
    upsert_kwargs: dict | None = None,
    fallback: callable,
) -> dict:
    """네이버 호출 → 실패/지연/0건 시 DB 폴백. 응답 반환.

    fallback: () -> list[Complex]  — DB 단지 조회 클로저

    폴백 trigger 3 종:
    1. 네이버가 NAVER_SEARCH_WALL_TIMEOUT 안에 응답 못 함 (쿨다운/네트워크)
    2. 네이버가 502/예외 던짐
    3. 네이버 정상 응답이지만 결과 0건 (= 키워드 매칭 실패, 동명 검색 등)
    """
    import concurrent.futures as cf

    executor = cf.ThreadPoolExecutor(max_workers=1)
    future = executor.submit(
        _search_all_types, keyword, allowed_types, db, upsert_kwargs,
    )
    try:
        all_complexes = future.result(timeout=NAVER_SEARCH_WALL_TIMEOUT)
        executor.shutdown(wait=False)
        if all_complexes:
            return _build_search_response(all_complexes, db)
        logger.info(
            "naver search 결과 0건 — DB 폴백 시도 (keyword=%s)", keyword,
        )
    except cf.TimeoutError:
        logger.warning(
            "naver search wall-clock %ss 초과 — DB 폴백으로 전환 (keyword=%s)",
            NAVER_SEARCH_WALL_TIMEOUT, keyword,
        )
        # 백그라운드 스레드는 계속 돌되 응답은 즉시 반환
        executor.shutdown(wait=False)
    except HTTPException as e:
        executor.shutdown(wait=False)
        if e.status_code != 502:
            raise
        logger.warning(
            "naver search 실패(%s) — DB 폴백으로 전환 (keyword=%s)",
            e.detail, keyword,
        )
    except Exception as e:  # noqa: BLE001 — 네트워크 예외도 폴백
        executor.shutdown(wait=False)
        logger.warning(
            "naver search 예외(%s) — DB 폴백으로 전환 (keyword=%s)",
            type(e).__name__, keyword,
        )

    db_complexes = fallback()
    if not db_complexes:
        # 폴백도 비었으면 원래 에러로 502
        raise HTTPException(
            status_code=502,
            detail="네이버 검색 실패 + 저장된 데이터도 없습니다",
        )
    return _db_fallback_response(db_complexes, db)


def _get_article_counts(db: Session, complex_nos: list[str]) -> dict[str, int]:
    """Get active article counts per complex"""
    if not complex_nos:
        return {}
    from sqlalchemy import func
    rows = (
        db.query(ArticleModel.complex_no, func.count(ArticleModel.article_no))
        .filter(ArticleModel.complex_no.in_(complex_nos), ArticleModel.is_active == True, article_visible())
        .group_by(ArticleModel.complex_no)
        .all()
    )
    return {r[0]: r[1] for r in rows}


def _build_search_response(all_complexes: list[dict], db: Session) -> dict:
    """검색 결과에 매물 수 + 거래유형별 매물 수 추가"""
    complex_nos = [c["complex_no"] for c in all_complexes]
    counts = _get_article_counts(db, complex_nos)
    trade_counts = get_trade_type_counts_by_complexes(db, complex_nos)
    return {
        "complexes": [
            {
                **c,
                "article_count": counts.get(c["complex_no"], 0),
                "trade_type_counts": trade_counts.get(c["complex_no"]),
            }
            for c in all_complexes
        ],
        "total": len(all_complexes),
    }


@router.get("/search")
def live_search(
    q: str = Query(..., min_length=1, max_length=100, description="Search keyword"),
    types: str = Query(None, max_length=100, description="매물유형 코드 (쉼표 구분: APT,OPST,JGC 등)"),
    db: Session = Depends(get_db),
    user: dict | None = Depends(get_viewer),  # 비로그인 = 응답에서 네이버 재료 칸만 걷어냄(세션 481)
):
    """Live keyword search - Naver API -> DB upsert -> return"""
    allowed_types = _parse_allowed_types(types)
    cache_key = f"search:{q}:{','.join(sorted(allowed_types))}"
    cached = _cache.get(cache_key) or _fallback_cache.get(cache_key)
    if cached is not None:
        return list_for_viewer(cached, user)  # 캐시 hit 은 네이버 호출 0 → 세마포어 우회

    # cache miss = 네이버 실호출 경로만 동시성 제한 (release 는 finally 보장)
    if not _live_search_semaphore.acquire(blocking=True, timeout=_LIVE_SEARCH_ACQUIRE_TIMEOUT):
        raise HTTPException(status_code=503, detail="검색 요청이 많아 잠시 후 다시 시도해주세요.")
    try:
        response = _search_with_fallback(
            keyword=q, allowed_types=allowed_types, db=db,
            fallback=lambda: search_complexes(db, q, limit=50),
        )
        if response.get("source") == "db_fallback":
            _fallback_cache.set(cache_key, response)
        else:
            _cache.set(cache_key, response)
        return list_for_viewer(response, user)
    finally:
        _live_search_semaphore.release()


@router.get("/region")
def live_region(
    sido: str = Query(...),
    sigungu: str = Query(None),
    dong: str = Query(None),
    types: str = Query(None, max_length=100, description="매물유형 코드 (쉼표 구분: APT,OPST,JGC 등)"),
    db: Session = Depends(get_db),
    user: dict | None = Depends(get_viewer),  # 비로그인 = 응답에서 네이버 재료 칸만 걷어냄(세션 481)
):
    """Live region search - Naver API -> DB upsert -> return"""
    allowed_types = _parse_allowed_types(types)
    cache_key = f"region:{sido}:{sigungu}:{dong}:{','.join(sorted(allowed_types))}"
    cached = _cache.get(cache_key) or _fallback_cache.get(cache_key)
    if cached is not None:
        return list_for_viewer(cached, user)

    keyword = sido
    if sigungu and sigungu != sido:
        keyword += f" {sigungu}"
    if dong:
        keyword += f" {dong}"

    # cache miss = 네이버 실호출 경로만 동시성 제한 (release 는 finally 보장).
    # 내부 dong→시구 폴백도 네이버/DB 호출이라 슬롯 점유 안에서 수행.
    if not _live_search_semaphore.acquire(blocking=True, timeout=_LIVE_SEARCH_ACQUIRE_TIMEOUT):
        raise HTTPException(status_code=503, detail="검색 요청이 많아 잠시 후 다시 시도해주세요.")
    try:
        try:
            response = _search_with_fallback(
                keyword=keyword, allowed_types=allowed_types, db=db,
                upsert_kwargs={"sido": sido, "sigungu": sigungu, "dong": dong},
                fallback=lambda: get_complexes_by_region(db, sido, sigungu, dong, limit=500),
            )
        except HTTPException as e:
            # dong 있는 검색이 완전 실패 (네이버 0 + DB 동 단위 0) → 시구 단위로 한 번 더 폴백
            # 네이버는 동명 단독 매칭이 약하고, DB 동 메타데이터도 모든 단지에 안 채워져 있어
            # 사용자에게 "검색 실패" 보다 시구 단위 결과 + 안내 노출이 더 친절.
            if e.status_code != 502 or not dong:
                raise
            sigungu_complexes = get_complexes_by_region(db, sido, sigungu, None, limit=500)
            if not sigungu_complexes:
                raise
            logger.info(
                "region 동 단위 폴백 실패 → 시구 단위 폴백 (sido=%s, sigungu=%s, dong=%s, %d건)",
                sido, sigungu, dong, len(sigungu_complexes),
            )
            response = _db_fallback_response(sigungu_complexes, db, source="region_fallback")
            response["notice"] = (
                f"'{dong}'에 등록된 단지가 아직 없어 '{sigungu}' 단위로 결과를 표시합니다."
            )
            response["fallback_dong"] = dong

        if response.get("source") in ("db_fallback", "region_fallback"):
            _fallback_cache.set(cache_key, response)
        else:
            _cache.set(cache_key, response)
        return list_for_viewer(response, user)
    finally:
        _live_search_semaphore.release()
