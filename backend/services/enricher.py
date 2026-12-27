"""단지 상세 정보 보강 — live.py와 crawler/service.py 통합

Phase 1-1: 두 곳에서 중복/불일치하던 _enrich_complex_detail()을 단일 모듈로 통합.
필드명 불일치(batlRatio vs floorAreaRatio) 수정 포함.
"""

import logging

from db.models import Complex as ComplexModel
from db.models import ComplexPyeongDetail
from formatters.price_core import HEAT_FUEL_MAP, HEAT_METHOD_MAP
from services.naver_call_counter import record_call
from shared.naver_api import NaverEstateAPI
from utils import safe_float, safe_int, utcnow

logger = logging.getLogger(__name__)

# shared/naver_api.py `_request_with_retry` 가 재시도를 다 쓸 때까지 429 를 받았을 때만
# 돌려주는 문구(401/403·다른 상태·예외는 마지막 시도에서 다른 문구로 return 한다).
# shared/ 는 수정 금지라 문구로 구분한다 — 같은 문구가 그 파일에 있는지 시험이 대조한다.
RATE_LIMIT_EXHAUSTED_ERROR = "API 요청이 반복적으로 실패했습니다. 네트워크 연결을 확인해주세요."


def enrich_complex_detail(db, complex_no, throttle=None, *, failed_responses: list | None = None) -> bool:
    """단지 상세 정보 보강 (면적별 정보, 난방, 건설사, 주소 등).

    live.py와 crawler/service.py 모두 이 함수를 호출.
    반환: 보강 성공(detail_crawled_at 갱신됨) 시 True, API 실패 시 False.
    호출자가 성공/실패를 정확히 집계하도록 함 — 실패해도 예외는 던지지 않음.

    throttle(AdaptiveThrottle)을 주면 결과를 알려 준다(B20): 성공 → on_success(),
    429 소진 → on_rate_limit(). 그 밖의 실패(없는 단지·예외·빈 응답)는 간격을 건드리지 않는다.

    failed_responses 를 주면 API 실패 응답(오류 dict·빈 응답)을 거기 담는다(B25) — 단지 상세 배치가
    "네이버가 막았나"를 가르는 데 쓴다. 호출 예외는 담지 않는다.
    """
    try:
        record_call("complex_detail")
        detail = NaverEstateAPI.get_complex_detail(complex_no)
    except Exception as e:
        logger.warning("단지 상세 조회 실패: %s -> %s", complex_no, e)
        return False

    if not detail or not isinstance(detail, dict) or "error" in detail:
        if failed_responses is not None:
            failed_responses.append(detail)
        if (
            throttle is not None
            and isinstance(detail, dict)
            and detail.get("error") == RATE_LIMIT_EXHAUSTED_ERROR
        ):
            throttle.on_rate_limit()
        return False

    cd = detail.get("complexDetail") or {}

    # 난방 정보: 코드 -> 이름 매핑
    heat_method = HEAT_METHOD_MAP.get(cd.get("heatMethodTypeCode"), cd.get("heatMethodTypeName") or "")
    heat_fuel = HEAT_FUEL_MAP.get(cd.get("heatFuelTypeCode"), "")
    heat_str = heat_method + (f" ({heat_fuel})" if heat_fuel else "")

    # 도로명주소 조합
    road_prefix = cd.get("roadAddressPrefix", "")
    road_addr = cd.get("roadAddress", "")
    road_full = f"{road_prefix} {road_addr}".strip() if road_addr else None

    # 용적률/건폐율: API 필드 양쪽 모두 지원
    floor_area_ratio = cd.get("floorAreaRatio") or cd.get("batlRatio")
    building_coverage_ratio = cd.get("buildingCoverageRatio") or cd.get("btlRatio")

    # 방식 이름을 모르는 번호(지역난방 단지 등)면 난방 두 칸은 건드리지 않는다 — 이미 바로잡은 값을 지우지 않게.
    heat_values = {"heat_method_type": heat_str, "heat_fuel_type": heat_fuel or None} if heat_method else {}

    db.query(ComplexModel).filter(ComplexModel.complex_no == complex_no).update({
        **heat_values,
        "total_parking_count": safe_int(cd.get("parkingPossibleCount")) or safe_int(cd.get("totalParkingCount")),
        "construction_company": cd.get("constructionCompanyName"),
        "floor_area_ratio": floor_area_ratio,
        "building_coverage_ratio": building_coverage_ratio,
        "address": cd.get("address"),
        "road_address": road_full,
        "parking_count_by_household": safe_float(cd.get("parkingCountByHousehold")),
        "management_office_tel": cd.get("managementOfficeTelNo"),
        "detail_crawled_at": utcnow(),
    }, synchronize_session=False)

    pyeong_list = detail.get("complexPyeongDetailList") or []

    # N+1 제거: 루프 전 이 단지의 기존 평형 행을 한 번에 prefetch (complex_no 인덱스).
    # 기존엔 평형마다 SELECT .first() 를 돌려 단지당 5~15회 + backfill(최대 1000단지)에서
    # 수천 회 SELECT 가 발생했다. {pyeong_no: row} dict 로 만들어 루프 안에선 dict 조회만.
    existing_map = {
        row.pyeong_no: row
        for row in db.query(ComplexPyeongDetail)
        .filter(ComplexPyeongDetail.complex_no == complex_no)
        .all()
    }

    for p in pyeong_list:
        pyeong_no = safe_int(p.get("pyeongNo"))
        if pyeong_no is None:
            continue

        avg_maint = p.get("averageMaintenanceCost") or {}

        grand_plans = p.get("grandPlanList") or []
        floor_plan_url = None
        if grand_plans:
            src = grand_plans[0].get("imageSrc", "")
            if src:
                floor_plan_url = f"https://landthumb-phinf.pstatic.net{src}" if src.startswith("/") else src

        maint_list = p.get("maintenanceCostList") or []
        latest_maint_cost = None
        maint_basis = None
        if maint_list:
            latest_maint_cost = safe_int(maint_list[0].get("totalPrice"))
            maint_basis = maint_list[0].get("basisYearMonth")

        values = {
            "complex_no": complex_no,
            "pyeong_no": pyeong_no,
            "pyeong_name": p.get("pyeongName"),
            "supply_area": p.get("supplyArea"),
            "supply_area_double": safe_float(p.get("supplyAreaDouble")),
            "exclusive_area": p.get("exclusiveArea"),
            "exclusive_rate": p.get("exclusiveRate"),
            "household_count_by_pyeong": p.get("householdCountByPyeong"),
            "entrance_type": p.get("entranceType"),
            "room_count": safe_int(p.get("roomCnt")),
            "bathroom_count": safe_int(p.get("bathroomCnt")),
            "avg_maintenance_cost": safe_int(avg_maint.get("averageTotalPrice")),
            "summer_maintenance_cost": safe_int(avg_maint.get("summerTotalPrice")),
            "winter_maintenance_cost": safe_int(avg_maint.get("winterTotalPrice")),
            "floor_plan_url": floor_plan_url,
            "supply_pyeong": p.get("supplyPyeong"),
            "exclusive_pyeong": p.get("exclusivePyeong"),
            "latest_maintenance_cost": latest_maint_cost,
            "maintenance_cost_basis": maint_basis,
            "updated_at": utcnow(),
        }

        existing = existing_map.get(pyeong_no)
        if existing:
            for k, v in values.items():
                if k not in ("complex_no", "pyeong_no"):
                    setattr(existing, k, v)
        else:
            new_row = ComplexPyeongDetail(**values)
            db.add(new_row)
            # 같은 응답에 동일 pyeong_no 가 중복으로 와도 두 번 add 하지 않도록 map 갱신.
            existing_map[pyeong_no] = new_row

    db.commit()
    logger.info("단지 상세 보강 완료: %s -> %d개 면적", complex_no, len(pyeong_list))
    if throttle is not None:
        throttle.on_success()
    return True
