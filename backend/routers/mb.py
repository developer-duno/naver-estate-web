"""mibunyang 데이터 API — Phase 1 (읽기 전용)

같은 Supabase DB의 mibunyang 테이블 조회.
기존 get_db() 세션 + 인증 없는 공개 API (complexes.py 패턴 일치).
"""

import logging
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from db import mb_queries
from deps import get_db
from routers.mb_air_annual import air_annual_to_dict
from routers.mb_region_rows import clean_region_rows
from routers.serializers import (
    apartment_to_dict,
    builder_to_dict,
    infra_to_dict,
    mb_price_to_dict,
    mb_region_to_dict,
    mb_trade_to_dict,
    officetel_schedule_to_dict,
    presale_schedule_to_dict,
    presale_summary,
    rental_schedule_to_dict,
    school_to_dict,
    trade_stats_to_dict,
    transport_to_dict,
    unit_supply_to_dict,
    unsold_history_to_dict,
)

router = APIRouter()
logger = logging.getLogger(__name__)


def _apartments_to_dicts(db: Session, items, bundles=mb_queries.READ_NOW) -> list[dict]:
    """단지 응답 — 묶음 세대수와 미분양 판정은 한 번에 읽어 실어 준다(N+1 금지, B22).

    bundles = 목록을 고른 묶음 사전. 그 사이 사전이 새로 읽혀도 고른 판의 값이 나가게 그대로 넘긴다.
    """
    bundles = mb_queries.given_or_current(db, bundles)
    bundle_units = mb_queries.get_bundle_units(db, items, bundles)
    unsold_view = mb_queries.unsold_view(db, items, bundles)
    return [apartment_to_dict(a, bundle_units, unsold_view) for a in items]


# ── 아파트 단지 ──────────────────────────────────────────────


# unsold_rate_desc 는 화면에서 뺐다(👤 2026-12-31) — 옛 주소·옛 화면이 422 를 받지 않게 값만 두고 단지명순으로 답한다
MbAptSortBy = Literal[
    "name_asc", "unsold_desc", "unsold_asc", "unsold_rate_desc",
    "units_desc", "price_asc", "price_desc", "pp_asc", "pp_desc",
]
MbTradeSortBy = Literal[
    "deal_month_desc", "deal_month_asc", "price_desc", "price_asc", "area_desc",
]


@router.get("/gu-list")
def get_gu_list(
    region: str = Query(..., min_length=2, max_length=20, description="시도"),
    db: Session = Depends(get_db),
):
    """시/도 내 시/군/구 목록 (apartments 테이블 기준)"""
    items = mb_queries.get_gu_list(db, region)
    return {"region": region, "gu_list": items}


@router.get("/apartments")
def get_apartments(
    region: str = Query(..., min_length=2, max_length=20, description="시도"),
    gu: Optional[str] = Query(None, max_length=20, description="시군구"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    sort_by: MbAptSortBy = Query("name_asc"),
    keyword: Optional[str] = Query(None, min_length=2, max_length=100),
    db: Session = Depends(get_db),
):
    """지역별 아파트 목록 (정렬 + 검색)"""
    bundles = mb_queries.current_bundles(db)
    items, total = mb_queries.get_apartments_page(
        db, region, gu, page, page_size, sort_by, keyword, bundles=bundles
    )
    return {
        "apartments": _apartments_to_dicts(db, items, bundles),
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/apartments/{apartment_id}")
def get_apartment_detail(
    apartment_id: str,
    db: Session = Depends(get_db),
):
    """아파트 상세 정보 (부속 데이터 포함)"""
    apt = mb_queries.get_apartment_by_id(db, apartment_id)
    if not apt:
        raise HTTPException(status_code=404, detail="아파트를 찾을 수 없습니다")

    result = _apartments_to_dicts(db, [apt])[0]

    # 부속 정보 병합
    ts = mb_queries.get_trade_stats(db, apartment_id)
    if ts:
        result["trade_stats"] = trade_stats_to_dict(ts)

    infra = mb_queries.get_infra(db, apartment_id)
    if infra:
        result["infra"] = infra_to_dict(infra)
        # 대기질 = 측정소별 3년 평균(미분양 표 · 세션604). 측정소가 없거나 표에 없으면 null
        air_row = mb_queries.get_air_station_annual(db, infra.air_station_name)
        result["infra"]["air_annual"] = air_annual_to_dict(air_row) if air_row else None

    school = mb_queries.get_school(db, apartment_id)
    if school:
        result["school"] = school_to_dict(school)

    transport = mb_queries.get_transport(db, apartment_id)
    if transport:
        result["transport"] = transport_to_dict(transport)

    prices = mb_queries.get_apartment_prices(db, apartment_id)
    if prices:
        result["prices"] = [mb_price_to_dict(p) for p in prices]

    if apt.builder:
        builder = mb_queries.get_builder(db, apt.builder)
        if builder:
            result["builder_info"] = builder_to_dict(builder)

    return result


# ── 미분양 현황 ──────────────────────────────────────────────


@router.get("/unsold")
def get_unsold(
    region: str = Query(..., min_length=2, max_length=20, description="시도"),
    gu: Optional[str] = Query(None, max_length=20, description="시군구"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    sort_by: MbAptSortBy = Query("unsold_desc"),
    keyword: Optional[str] = Query(None, min_length=2, max_length=100),
    db: Session = Depends(get_db),
):
    """지역별 미분양 아파트 목록 (보이는 미분양 수가 있거나 비공개, 정렬 + 검색 + 페이지네이션)"""
    bundles = mb_queries.current_bundles(db)
    try:
        items, total = mb_queries.get_unsold_by_region(
            db, region, gu, sort_by, keyword, page, page_size, bundles=bundles
        )
    except mb_queries.UnsoldViewUnavailable as e:
        raise HTTPException(
            status_code=503,
            detail="미분양 자료를 잠시 읽지 못했습니다. 조금 뒤 다시 시도해 주세요",
            headers={"Retry-After": str(e.retry_after)},
        ) from e
    return {
        "unsold": _apartments_to_dicts(db, items, bundles),
        "total": total,
    }


@router.get("/unsold/{apartment_id}/history")
def get_unsold_history(
    apartment_id: str,
    limit: int = Query(24, ge=1, le=60),
    db: Session = Depends(get_db),
):
    """단지별 미분양 추이 (월별)"""
    items = mb_queries.get_unsold_history(db, apartment_id, limit)
    return {
        "apartment_id": apartment_id,
        "items": [unsold_history_to_dict(u) for u in items],
    }


# ── 지역 통계 ────────────────────────────────────────────────


@router.get("/regions")
def get_region_stats(
    region: str = Query(..., min_length=2, max_length=20),
    gu: Optional[str] = Query(None, max_length=20),
    db: Session = Depends(get_db),
):
    """지역별 인구/세대/미분양/시세 통계"""
    # 짝 판정에 시도 전체 줄이 필요해, 시군구로는 거른 뒤에 고른다 (지역 표의 틀린 줄을 숨기기로 한 결정 2026-12-31)
    rows = clean_region_rows([mb_region_to_dict(r) for r in mb_queries.get_region_stats(db, region)])
    if gu:
        rows = [r for r in rows if r["gu"] == gu]
    return {
        "regions": rows,
        "total": len(rows),
    }


# ── 실거래 ───────────────────────────────────────────────────


@router.get("/trades")
def get_trades(
    region: str = Query(..., min_length=2, max_length=20),
    gu: Optional[str] = Query(None, max_length=20),
    dong: Optional[str] = Query(None, max_length=20),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    sort_by: MbTradeSortBy = Query("deal_month_desc"),
    db: Session = Depends(get_db),
):
    """지역별 실거래 내역 (정렬)"""
    items = mb_queries.get_trades(db, region, gu, dong, page, page_size, sort_by)
    total = mb_queries.count_trades(db, region, gu, dong)
    return {
        "trades": [mb_trade_to_dict(t) for t in items],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


# ── 분양 단지 ────────────────────────────────────────────────


# sort_by Literal 은 db.mb_apartment_queries 의 _presale_sort_order / get_competition_page
# sort_map 과 짝꿍 — 키 추가·삭제 시 양쪽 답습 (domain-mapping-ssot.md).
MbPresaleType = Literal["all", "private", "public"]
MbPresaleSortBy = Literal[
    "recruit_date_desc", "competition_rate_desc", "units_desc", "price_asc", "price_desc",
]
MbCompetitionSortBy = Literal[
    "competition_rate_desc", "applicants_desc",
]
# 1차 구현은 공고일순 고정 — FE lib/mb-sort-options.ts MB_OFFICETEL_RENTAL_SORT_OPTIONS 짝꿍
# (오피스텔·임대 단위가 달라 가격·경쟁률 정렬은 후속 PR, 이슈 #323)
MbOfficetelRentalSortBy = Literal[
    "recruit_date_desc",
]


@router.get("/presale")
def get_presale(
    presale_type: MbPresaleType = Query("all", description="all=전체 / private=민간계열 / public=LH·SH 공공계열 (분류 SSOT=db.mb_apartment_queries PRIVATE_TYPES/PUBLIC_TYPES)"),
    stage: Optional[str] = Query(None, max_length=20, description="분양중|청약중|분양계획"),
    region: Optional[str] = Query(None, min_length=2, max_length=20, description="시도"),
    gu: Optional[str] = Query(None, max_length=20, description="시군구"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    sort_by: MbPresaleSortBy = Query("recruit_date_desc"),
    keyword: Optional[str] = Query(None, min_length=2, max_length=100),
    db: Session = Depends(get_db),
):
    """분양 단지 목록 (민간/공공 분류 + 단계 + 지역 필터)

    분류 정확 리스트는 db.mb_apartment_queries 의 PRIVATE_TYPES/PUBLIC_TYPES (SSOT):
    - private: 민간 사업자 공급 계열 (민간분양 등 4종)
    - public: LH/SH 공공기관 공급 계열 (공공분양·국민임대 등 7종)
    - all: presale_type 있는 전체
    recruit_date_desc 정렬은 presale_schedule_official.recruit_date(진짜 공고일) 단지별 MAX 기준.
    """
    items, total = mb_queries.get_presale_page(
        db,
        presale_type=presale_type,
        stage=stage,
        region=region,
        gu=gu,
        page=page,
        page_size=page_size,
        sort_by=sort_by,
        keyword=keyword,
    )
    return {
        "presale": _apartments_to_dicts(db, items),
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/presale/officetel-rental")
def get_officetel_rental(
    region: Optional[str] = Query(None, min_length=2, max_length=20, description="시도"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    """오피스텔·도시형 + 공공지원 민간임대 청약 목록 (분양 탭 4번째 세그먼트, 이슈 #323).

    오피스텔은 house_manage_no 기준 전량 upsert 분(house_type='officetel',
    apartments 로스터 매칭 아님 — 2026-08-08 근본수정), 민간임대는 독립 로스터
    (rental_schedule_official) — 서로 다른 테이블을 한 목록으로 합친다.

    ⚠ 이 정적 경로는 반드시 아래 `/presale/{apartment_id}` 동적 경로보다 먼저 등록해야
    한다 — FastAPI/Starlette는 등록 순서대로 매칭하므로, 순서가 바뀌면
    "officetel-rental"이 apartment_id 로 캡처돼 404가 난다.

    V049 근본수정(세션 384) — 옛 결함(민간임대 `region_code` 가 숫자코드라 한글
    시도명과 매칭 안 됨, 세션 383 발견)을 오피스텔과 동일한 `region_name` 필터
    패턴으로 통일했다. 상세 = `db/mb_misc_queries.py` `get_rental_schedules()`
    docstring. ⚠ V049 적용 이전에 수집된 민간임대 행은 `region_name` 이 아직
    NULL이라, 다음 정기 수집(월요일) 전까지는 지역 필터에서 제외된다.
    """
    officetel_rows = mb_queries.get_officetel_schedules(db, region=region)
    rental_rows = mb_queries.get_rental_schedules(db, region=region)

    items = [officetel_schedule_to_dict(s) for s in officetel_rows] + [
        rental_schedule_to_dict(r) for r in rental_rows
    ]
    # 공고일 최신순 통합 정렬 (kind 무관)
    items.sort(key=lambda x: x.get("recruit_date") or "", reverse=True)

    total = len(items)
    start = (page - 1) * page_size
    paged = items[start : start + page_size]

    return {"items": paged, "total": total, "page": page, "page_size": page_size}


@router.get("/presale/{apartment_id}")
def get_presale_detail(
    apartment_id: str,
    db: Session = Depends(get_db),
):
    """분양 단지 상세 — 청약 일정(차수별) + 평형별 공급정보 + 시공사/인프라/학군 포함"""
    apt = mb_queries.get_apartment_by_id(db, apartment_id)
    if not apt:
        raise HTTPException(status_code=404, detail="아파트를 찾을 수 없습니다")

    result = _apartments_to_dicts(db, [apt])[0]

    # 청약홈 공식 분양 일정 (차수별)
    schedules = mb_queries.get_presale_schedules(db, apartment_id)
    result["schedules"] = [presale_schedule_to_dict(s) for s in schedules]

    # 평형별 공급정보 (특공 세분화 포함)
    units = mb_queries.get_unit_supplies(db, apartment_id)
    result["unit_supplies"] = [unit_supply_to_dict(u) for u in units]

    # 분양 요약 집계 (BE 1회 집계 = SSOT, FE 합산 금지)
    result["presale_summary"] = presale_summary(units, schedules)

    # 부속 정보
    ts = mb_queries.get_trade_stats(db, apartment_id)
    if ts:
        result["trade_stats"] = trade_stats_to_dict(ts)

    infra = mb_queries.get_infra(db, apartment_id)
    if infra:
        result["infra"] = infra_to_dict(infra)
        # 대기질 = 측정소별 3년 평균(미분양 표 · 세션604). 측정소가 없거나 표에 없으면 null
        air_row = mb_queries.get_air_station_annual(db, infra.air_station_name)
        result["infra"]["air_annual"] = air_annual_to_dict(air_row) if air_row else None

    school = mb_queries.get_school(db, apartment_id)
    if school:
        result["school"] = school_to_dict(school)

    transport = mb_queries.get_transport(db, apartment_id)
    if transport:
        result["transport"] = transport_to_dict(transport)

    if apt.builder:
        builder = mb_queries.get_builder(db, apt.builder)
        if builder:
            result["builder_info"] = builder_to_dict(builder)

    return result


@router.get("/competition")
def get_competition(
    region: Optional[str] = Query(None, min_length=2, max_length=20, description="시도"),
    gu: Optional[str] = Query(None, max_length=20, description="시군구"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    sort_by: MbCompetitionSortBy = Query("competition_rate_desc"),
    keyword: Optional[str] = Query(None, min_length=2, max_length=100),
    db: Session = Depends(get_db),
):
    """분양결과 — 경쟁률 있는 단지 목록 (presale_stage 또는 competition_rate 보유)"""
    items, total = mb_queries.get_competition_page(
        db,
        region=region,
        gu=gu,
        page=page,
        page_size=page_size,
        sort_by=sort_by,
        keyword=keyword,
    )
    return {
        "competition": _apartments_to_dicts(db, items),
        "total": total,
        "page": page,
        "page_size": page_size,
    }
