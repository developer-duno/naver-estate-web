"""응급의료기관 API — 중앙응급의료센터(NEMC) 기관 목록 + 근접 필터

API 문서: https://www.data.go.kr/data/15000563/openapi.do
전국 응급의료기관(~400건)을 조회하여 단지별 가장 가까운 기관을 매칭한다.
"""

import logging
import math

from crawler.public_data_base import BasePublicDataAPI

logger = logging.getLogger(__name__)

# 응급의료기관 정보 조회 API
EMERGENCY_LIST_URL = "https://apis.data.go.kr/B552657/ErmctInfoInqireService/getEgytListInfoInqire"
# 응급실 실시간 가용병상 API — 병상 수는 이 op 에서만 전국 1콜로 받을 수 있다
EMERGENCY_BEDS_URL = (
    "https://apis.data.go.kr/B552657/ErmctInfoInqireService/getEmrrmRltmUsefulSckbdInfoInqire"
)

# ⚠ 필드 근거 (세션 417 실응답 확인 — 2026-09-24, 원문은 PR 본문)
# - 목록 op(getEgytListInfoInqire) 응답 항목은 11개뿐이다:
#   dutyAddr·dutyEmcls·dutyEmclsName·dutyName·dutyTel1·dutyTel3·hpid·phpid·rnum·wgs84Lat·wgs84Lon.
#   옛 코드가 읽던 `hvec`(병상)·`dutyLevel`(등급)은 **이 op 에 없다** → 병상은 늘 0,
#   등급은 늘 빈값으로 저장됐다(운영 DB 2,938행 전부 emergency_beds=0).
# - 등급 = 목록의 `dutyEmclsName`(예: "지역응급의료기관", "응급실운영신고기관").
# - 병상 = 실시간 op 의 `hvs01`(응급실 **일반** 병상 기준값 — 고정 수용량).
#   같은 op 의 `hvec` 는 "지금 남은 병상"(음수도 옴)이라 월 1회 스냅샷에 안 맞아 쓰지 않는다.
#   hvs01 은 기관 기본정보의 `hperyn`(응급실 병상 전체)보다 작을 수 있다
#   (울산대병원 실측: hperyn 31 · hvs01 21) → 화면 라벨은 "응급실 일반병상".
#   실시간 op 에는 전국 528기관 중 416기관만 있다 → 나머지는 None(모름, 화면 "-").
_BEDS_NUM_OF_ROWS = "1000"  # 전국 416기관이 1페이지에 다 온다(실측) — 회차당 1콜


def haversine(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """두 WGS84 좌표 간 거리 (미터)"""
    R = 6371000  # 지구 반지름(m)
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    )
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


class EmergencyListIncomplete(Exception):
    """응급의료기관 목록을 끝까지 못 받음 — 일부 목록으로 덮어쓰지 않게 수집기를 멈춘다.

    메시지는 관리자 화면(crawl_jobs.error_message)에 그대로 보이므로 우리말로 둔다(세션 548 · B55).
    """

    def __init__(self, received: int, total: int):
        self.received = received
        self.total = total
        super().__init__(
            f"응급의료기관 목록을 끝까지 못 받음 (받은 줄 {received} / 전체 {total}) — 덮어쓰지 않음"
        )


def _list_page(data) -> tuple[list, int] | None:
    """목록 op 한 쪽 응답 → (원래 줄 목록, totalCount). 못 쓰는 응답이면 None (세션 548 · B55).

    None = 호출 실패(call_api 가 None) · 모양 이상 · 오류 봉투(resultCode 가 00 이 아님 —
    call_api 는 HTTP 200 이면 내용을 안 보므로 여기서 거른다) · body 가 dict 가 아님(null 포함) ·
    totalCount 칸이 없음 · totalCount 가 숫자가 아님. 뒤의 셋을 0·빈 목록으로 채우면 2쪽 이후의
    이상 응답이 전체 개수를 0 으로 덮어 덜 받은 목록이 「다 받음」으로 통과한다(세션 548 · B55 검사관).
    줄 목록이 비어 있는 것은 None 이 아니다(끝인지 덜 받았는지는 부르는 쪽이 줄 수로 가른다).
    """
    if not isinstance(data, dict):
        return None
    response = data.get("response")
    if not isinstance(response, dict):
        return None
    header = response.get("header") or {}
    code = header.get("resultCode") if isinstance(header, dict) else None
    if code is not None and str(code).strip().lstrip("0"):
        logger.warning(
            "[emergency] 목록 응답 오류 코드 %s: %s", code, header.get("resultMsg"),
        )
        return None
    body = response.get("body")
    if not isinstance(body, dict) or "totalCount" not in body:
        return None
    items_wrapper = body.get("items") or {}
    if not isinstance(items_wrapper, dict):
        return None
    items = items_wrapper.get("item", [])
    if isinstance(items, dict):
        items = [items]
    if not isinstance(items, list):
        return None
    try:
        total = int(body["totalCount"])
    except (TypeError, ValueError):
        return None
    return items, total


class EmergencyAPI(BasePublicDataAPI):
    """응급의료기관 API"""

    _api_name = "emergency"

    @classmethod
    def get_emergency_list(cls, stage1: str = "", stage2: str = "") -> list[dict]:
        """응급의료기관 목록 조회

        Args:
            stage1: 시도명 (예: "서울특별시", 빈 문자열이면 전국)
            stage2: 시군구명 (예: "강남구")

        Returns:
            [{"name", "lat", "lng", "beds", "level", "addr"}, ...]
            beds·level 은 모르면 None (0·빈값으로 채우지 않는다 — 화면이 "0" 과 "모름"을 구분).

        Raises:
            EmergencyListIncomplete: 첫 쪽은 받았는데 도중에 끊겨(쪽 실패·모양 이상·오류 봉투·
                빈 쪽) 받은 줄이 totalCount 보다 적을 때. 일부 목록으로 전 단지의 응급실 칸을
                덮어쓰지 않게 수집기를 failed 로 끝낸다(세션 548 · B55). 첫 쪽부터 실패하면
                지금처럼 빈 목록을 돌려주고 수집기가 「목록 조회 실패」로 끝낸다.
        """
        all_items: list[dict] = []
        # 병상 맵은 목록과 별개 op 라 실패해도 목록 수집은 계속한다(병상만 None).
        bed_map = cls.get_er_bed_map()
        # 끝 판정은 파싱 전 **원래 줄 수**로 한다 — 좌표 없는 줄을 버린 개수(all_items)로
        # 재면 정상 회차도 「빈 다음 쪽」으로 끝나 덜 받음과 구분이 안 된다(세션 548 · B55).
        raw_count = 0
        total: int | None = None
        page = 1
        while True:
            params = {"numOfRows": "100", "pageNo": str(page)}
            if stage1:
                params["Q0"] = stage1
            if stage2:
                params["Q1"] = stage2

            got = _list_page(cls.call_api(EMERGENCY_LIST_URL, params))
            if got is None:
                break
            items, page_total = got
            # 전체 개수는 첫 쪽 값으로 고정 — 뒤 쪽이 더 크게 알려 오면 올리고, 줄어든 값은
            # 무시한다(줄어든 값을 믿으면 덜 받은 목록이 「다 받음」이 된다 · 세션 548 · B55 검사관).
            total = page_total if total is None else max(total, page_total)
            if not items:
                break
            raw_count += len(items)

            for item in items:
                parsed = _parse_list_item(item, bed_map)
                if parsed is not None:
                    all_items.append(parsed)

            if raw_count >= total:
                break
            page += 1

        if total is not None and raw_count < total:
            raise EmergencyListIncomplete(raw_count, total)
        return all_items

    @classmethod
    def get_er_bed_map(cls) -> dict[str, int | None]:
        """기관 ID(hpid) → 응급실 일반병상 수(hvs01). 전국 1콜.

        실패·빈 응답이면 빈 dict(= 모든 기관 병상 None). 병상은 부가 정보라 이 실패로
        수집 잡 전체를 실패시키지 않는다 — 대신 경고 로그를 남긴다.
        """
        data = cls.call_api(EMERGENCY_BEDS_URL, {"numOfRows": _BEDS_NUM_OF_ROWS, "pageNo": "1"})
        body = ((data or {}).get("response") or {}).get("body") or {}
        items_wrapper = body.get("items") if isinstance(body, dict) else None
        items = items_wrapper.get("item", []) if isinstance(items_wrapper, dict) else []
        if isinstance(items, dict):
            items = [items]
        bed_map = _parse_bed_items(items)
        if not bed_map:
            logger.warning("[emergency] 응급실 병상 조회 실패 또는 빈 응답 — 병상은 모두 '모름'으로 저장")
        total_count = _safe_nonneg_int(body.get("totalCount")) if isinstance(body, dict) else None
        num_of_rows = int(_BEDS_NUM_OF_ROWS)
        if total_count is not None and total_count > num_of_rows:
            logger.warning(
                "[emergency] 실시간 병상 응답이 한 페이지를 넘음 — totalCount=%s > numOfRows=%s, 뒷 페이지 누락",
                total_count,
                num_of_rows,
            )
        return bed_map

    @classmethod
    def find_nearest(
        cls, lat: float, lng: float, facilities: list[dict], radius_m: float = 3000
    ) -> dict:
        """단지 좌표 기준 반경 내 응급의료기관 집계

        Returns:
            {"count": int, "nearest_dist": float|None,
             "nearest_beds": int|None, "nearest_level": str|None}
        """
        matches = []
        for f in facilities:
            dist = haversine(lat, lng, f["lat"], f["lng"])
            if dist <= radius_m:
                matches.append({**f, "dist": dist})

        if not matches:
            # 반경 안에 기관이 없으면 병상·등급은 "해당 없음" — 0·빈값이 아니라 None
            return {"count": 0, "nearest_dist": None, "nearest_beds": None, "nearest_level": None}

        matches.sort(key=lambda x: x["dist"])
        nearest = matches[0]
        return {
            "count": len(matches),
            "nearest_dist": round(nearest["dist"], 1),
            "nearest_beds": nearest["beds"],
            "nearest_level": nearest["level"],
        }


def _parse_list_item(item: dict, bed_map: dict[str, int | None]) -> dict | None:
    """목록 op 항목 1건 → 기관 dict. 좌표가 없으면 None(매칭 불가라 버린다)."""
    lat = _safe_float(item.get("wgs84Lat"))
    lng = _safe_float(item.get("wgs84Lon"))
    if lat is None or lng is None:
        return None
    return {
        "name": item.get("dutyName", ""),
        "lat": lat,
        "lng": lng,
        # 병상은 실시간 op 에만 있다 — 그 op 에 없는 기관은 None(모름)
        "beds": bed_map.get(str(item.get("hpid") or "")),
        "level": item.get("dutyEmclsName") or None,
        "addr": item.get("dutyAddr", ""),
    }


def _parse_bed_items(items: list) -> dict[str, int | None]:
    """실시간 op 항목들 → {hpid: hvs01}. hvs01 이 없거나 숫자가 아니거나 음수면 None."""
    bed_map: dict[str, int | None] = {}
    for it in items:
        if not isinstance(it, dict):
            continue
        hpid = it.get("hpid")
        if not hpid:
            continue
        bed_map[str(hpid)] = _safe_nonneg_int(it.get("hvs01"))
    return bed_map


def _safe_nonneg_int(val) -> int | None:
    """0 이상 정수로 변환, 실패·음수는 None (0 은 0 으로 보존 — '없음'과 구분)"""
    if val is None or val == "" or val == "-":
        return None
    try:
        n = int(val)
    except (ValueError, TypeError):
        return None
    return n if n >= 0 else None


def _safe_float(val) -> float | None:
    """안전한 float 변환"""
    if val is None or val == "" or val == "-":
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None
