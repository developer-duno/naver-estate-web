"""어린이집 API — 보육정보공개포털 cpmsapi030

세션 40에서 재작성. 실측 발견:
- cpmsapi030은 `arcode`만 보내면 해당 시군구 전체 어린이집 목록+좌표+상세를
  한 번에 반환한다 (서비스명은 "어린이집별"이지만 실제로는 목록 API로도 동작).
- 세션 38~39의 4개월 silent failure 원인은 params에 `"stcode": ""` 빈 문자열을
  넣어 보낸 것 단 하나 — stcode 키 자체를 제거하면 정상.
- 응답 태그는 혼재: 소문자(la/lo/crname/crtypename/crstatusname)와 대문자
  (EM_CNT_A2, CHILD_CNT_TOT 등). 파싱 시 양쪽 모두 체크.

인증: CHILDCARE_DETAIL_API_KEY (info.childcare.go.kr cpmsapi030 운영키)
"""

import json
import logging
import os
import threading
import time
import xml.etree.ElementTree as ET
from pathlib import Path

import requests as std_requests

from crawler.emergency_api import haversine

logger = logging.getLogger(__name__)

CHILDCARE_LIST_URL = (
    "http://api.childcare.go.kr/mediate/rest/cpmsapi030/cpmsapi030/request"
)

MAX_RETRIES = 3
RETRY_DELAYS = [2, 5, 10]
REQUEST_TIMEOUT = 30
MIN_REQUEST_INTERVAL = 0.3

# 쿼터/만료/인증키 계열 errcode — 상위로 전파해 배치 중단 유도
_FATAL_ERRCODES = ("INFO-300", "INFO-400", "INFO-100")

# 운영 중으로 보는 창구 상태(crstatusname) — 「재개」는 휴지 뒤 다시 연 곳 (세션 549)
_OPEN_STATUSES = ("정상", "재개")


class ChildcareAPIError(RuntimeError):
    """CPMS API 치명적 에러 (쿼터 초과/만료/유효하지 않은 키)"""


class ChildcareAPI:
    """어린이집 API — cpmsapi030 (시군구 단위 목록 조회)"""

    _lock = threading.Lock()
    _last_request_time = 0.0
    _session: std_requests.Session | None = None

    @classmethod
    def _get_session(cls) -> std_requests.Session:
        with cls._lock:
            if cls._session is None:
                cls._session = std_requests.Session()
            return cls._session

    @classmethod
    def _throttle(cls):
        """요청 간 최소 간격 보장 (0.3초)"""
        with cls._lock:
            now = time.monotonic()
            elapsed = now - cls._last_request_time
            sleep_time = max(0, MIN_REQUEST_INTERVAL - elapsed)
            cls._last_request_time = now + sleep_time
        if sleep_time > 0:
            time.sleep(sleep_time)

    @classmethod
    def _call_api(cls, params: dict) -> list[dict]:
        """API 호출 + XML 파싱 → [{tag: text}, ...]

        200+<errcode> 처리:
          - INFO-200 (검색결과 없음) → 빈 리스트 반환 (재시도 없음)
          - INFO-300/400/100 (쿼터/만료/인증키) → ChildcareAPIError 예외
          - 기타 → 빈 리스트 (로깅만)
        HTTP 429 / 네트워크 에러 → RETRY_DELAYS로 재시도
        """
        api_key = os.getenv("CHILDCARE_DETAIL_API_KEY") or os.getenv("CHILDCARE_API_KEY")
        if not api_key:
            logger.warning("[childcare] CHILDCARE_DETAIL_API_KEY 미설정 — 건너뜀")
            return []

        # CPMS API는 쿼리 파라미터 순서에 민감 — key를 반드시 먼저 보내야 함
        # (arcode 먼저 + key 나중이면 ERROR-100 "필수값 누락" 반환)
        params = {"key": api_key, **params}
        headers = {"User-Agent": "Mozilla/5.0 NaverEstateWeb/1.0"}
        session = cls._get_session()

        for attempt in range(MAX_RETRIES):
            cls._throttle()
            try:
                resp = session.get(
                    CHILDCARE_LIST_URL,
                    params=params,
                    headers=headers,
                    timeout=REQUEST_TIMEOUT,
                )
                if resp.status_code == 200:
                    errcode = _extract_errcode(resp.text)
                    if errcode:
                        if errcode in _FATAL_ERRCODES:
                            raise ChildcareAPIError(
                                f"CPMS API {errcode}: {resp.text[:200]}"
                            )
                        logger.info(
                            "[childcare] empty response: %s", errcode
                        )
                        return []
                    return cls._parse_xml(resp.text)
                if resp.status_code == 429:
                    delay = RETRY_DELAYS[min(attempt, len(RETRY_DELAYS) - 1)]
                    logger.info("[childcare] 429 — %d초 대기 후 재시도", delay)
                    time.sleep(delay)
                    continue
                logger.warning(
                    "[childcare] HTTP %d (시도 %d/%d)",
                    resp.status_code, attempt + 1, MAX_RETRIES,
                )
            except ChildcareAPIError:
                raise
            except Exception as e:
                logger.warning(
                    "[childcare] 요청 실패: %s (시도 %d/%d)",
                    type(e).__name__, attempt + 1, MAX_RETRIES,
                )

            if attempt < MAX_RETRIES - 1:
                time.sleep(RETRY_DELAYS[min(attempt, len(RETRY_DELAYS) - 1)])

        return []

    @classmethod
    def _parse_xml(cls, xml_text: str) -> list[dict]:
        """XML 응답 → item 딕셔너리 리스트"""
        try:
            root = ET.fromstring(xml_text)
        except ET.ParseError:
            logger.warning("[childcare] XML 파싱 실패")
            return []

        items = []
        for item_el in root.iter("item"):
            item: dict[str, str] = {}
            for child in item_el:
                item[child.tag] = (child.text or "").strip()
            if item:
                items.append(item)
        return items

    @classmethod
    def get_childcare_list(cls, sigungu_code: str) -> list[dict]:
        """시군구별 어린이집 목록 조회 — cpmsapi030 (좌표+상세 포함)

        **중요**: params에 `stcode` 키를 넣으면 안 됨(빈 문자열이어도 ERROR-100).
        arcode만 보내면 해당 시군구 전체가 반환된다.

        Args:
            sigungu_code: 행정표준코드 5자리 (예: "11680" = 서울 강남구)

        Returns:
            [{"name", "lat", "lng", "capacity", "current", "type_name",
              "teachers", "status"}, ...]
        """
        raw_items = cls._call_api({"arcode": sigungu_code})
        if not raw_items:
            return []

        result: list[dict] = []
        for item in raw_items:
            lat = _safe_float(item.get("la"))
            lng = _safe_float(item.get("lo"))
            if lat is None or lng is None:
                continue
            status = item.get("crstatusname", "")
            # 「재개」 = 휴지 뒤 다시 연 곳 — 지금 운영 중이라 「정상」과 같이 센다 (세션 549).
            # 빈칸은 옛날처럼 담고, 휴지·폐지·그 밖의 값은 버린다.
            if status and status not in _OPEN_STATUSES:
                continue
            result.append({
                "name": item.get("crname", ""),
                "lat": lat,
                "lng": lng,
                "capacity": _safe_int(item.get("crcapat")),
                "current": _safe_int(item.get("crchcnt")),
                "type_name": item.get("crtypename", ""),
                # 응답이 소문자/대문자 혼재 — 양쪽 모두 체크
                "teachers": _safe_int(
                    item.get("em_cnt_a2") or item.get("EM_CNT_A2")
                ),
                "status": status,
            })
        return result

    @classmethod
    def get_sigungu_facilities(cls, sigungu_code: str) -> list[dict]:
        """코드표 시군구 코드 + 어린이집 창구 짝 코드를 다 불러 합친다 (세션 542 · B55).

        짝이 없는 시군구는 지금처럼 1콜. 같은 시설(이름+위경도 같음)은 한 번만 담는다 —
        두 코드가 같은 시설을 함께 돌려주는 날에도 반경 개수가 두 배로 부풀지 않게.
        """
        merged: list[dict] = []
        seen: set[tuple] = set()
        for code in childcare_query_codes(sigungu_code):
            for f in cls.get_childcare_list(code):
                key = (f.get("name"), f.get("lat"), f.get("lng"))
                if key in seen:
                    continue
                seen.add(key)
                merged.append(f)
        return merged

    @classmethod
    def find_nearest(
        cls, lat: float, lng: float, facilities: list[dict], radius_m: float = 1000
    ) -> dict:
        """단지 좌표 기준 반경 내 어린이집 집계"""
        matches = []
        for f in facilities:
            dist = haversine(lat, lng, f["lat"], f["lng"])
            if dist <= radius_m:
                matches.append({**f, "dist": dist})

        if not matches:
            return {
                "count": 0,
                "nearest_dist": None,
                "nearest_name": "",
                "nearest_capacity": 0,
                "nearest_type": "",
                "nearest_teachers": 0,
            }

        matches.sort(key=lambda x: x["dist"])
        nearest = matches[0]
        return {
            "count": len(matches),
            "nearest_dist": round(nearest["dist"], 1),
            "nearest_name": nearest["name"],
            "nearest_capacity": nearest.get("capacity", 0),
            "nearest_type": nearest.get("type_name", ""),
            "nearest_teachers": nearest.get("teachers", 0),
        }

    @classmethod
    def reset(cls):
        with cls._lock:
            if cls._session:
                try:
                    cls._session.close()
                except (OSError, RuntimeError):
                    pass
            cls._session = None


def _extract_errcode(xml_text: str) -> str | None:
    """XML 응답에서 <errcode>XXX</errcode> 추출"""
    start = xml_text.find("<errcode>")
    if start == -1:
        return None
    end = xml_text.find("</errcode>", start)
    if end == -1:
        return None
    return xml_text[start + len("<errcode>"):end].strip()


def _safe_float(val) -> float | None:
    if val is None or val == "" or val == "-":
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def _safe_int(val) -> int:
    if val is None or val == "" or val == "-":
        return 0
    try:
        return int(float(val))
    except (ValueError, TypeError):
        return 0


# --- 행정표준코드 매핑 ---

_SIGUNGU_MAP: dict[str, dict[str, str]] | None = None

# 일반구(행정구/신도시명) → 모시(母市) 별칭
# sigungu_codes.json은 시/군 레벨까지만 매핑 → mibunyang 원본이
# "경기 고양시 덕양구"를 region="경기"/gu="덕양구"로 시 정보 누락 저장한
# 22건을 resolve 폴백으로 구제 (세션 42). CPMS cpmsapi030은 시 단위
# 법정코드로도 시 전체 어린이집을 반환하므로 모시 코드 매핑으로 충분.
# region 튜플 키로 중복 구명 모호성 회피 (경북 북구 ≠ 부산 북구).
_GU_TO_PARENT_CITY: dict[tuple[str, str], str] = {
    ("충남", "서북구"): "천안시",
    ("충남", "동남구"): "천안시",
    ("경기", "덕양구"): "고양시",
    ("경기", "일산동구"): "고양시",
    ("경기", "일산서구"): "고양시",
    ("경기", "동탄구"): "화성시",  # 행정구 아닌 신도시명, mibunyang 원본 오표기
    ("경기", "오정구"): "부천시",
    ("경기", "소사구"): "부천시",
    ("경기", "원미구"): "부천시",
    ("경기", "만안구"): "안양시",
    ("경기", "동안구"): "안양시",
    ("경기", "장안구"): "수원시",
    ("경기", "권선구"): "수원시",
    ("경기", "팔달구"): "수원시",
    ("경기", "영통구"): "수원시",
    ("경기", "기흥구"): "용인시",
    ("경기", "수지구"): "용인시",
    ("경기", "처인구"): "용인시",
    ("경기", "분당구"): "성남시",
    ("경기", "수정구"): "성남시",
    ("경기", "중원구"): "성남시",
    ("경북", "북구"): "포항시",
    ("경북", "남구"): "포항시",
    ("충북", "상당구"): "청주시",
    ("충북", "서원구"): "청주시",
    ("충북", "흥덕구"): "청주시",
    ("충북", "청원구"): "청주시",
    ("경남", "의창구"): "창원시",
    ("경남", "성산구"): "창원시",
    ("경남", "마산합포구"): "창원시",
    ("경남", "마산회원구"): "창원시",
    ("경남", "진해구"): "창원시",
}


def _load_sigungu_map() -> dict[str, dict[str, str]]:
    global _SIGUNGU_MAP  # noqa: PLW0603
    if _SIGUNGU_MAP is None:
        p = Path(__file__).resolve().parent.parent / "data" / "sigungu_codes.json"
        with open(p, encoding="utf-8") as f:
            _SIGUNGU_MAP = json.load(f)
    return _SIGUNGU_MAP


# --- 어린이집 창구 짝 코드 (세션 542 · B55) ---
# 코드표(`data/sigungu_codes.json`)는 옛 코드인데, CPMS 창구는 행정구역이 바뀐 시군구를
# 새 코드(또는 바뀌기 전 코드)로만 돌려준다 — 옛 코드로 물으면 에러가 아니라 조용히 0건.
# 2026-12-03 01:00 회차에서 34 시군구가 0건 → 367단지가 「어린이집 0곳」으로 덮였다.
# 2026-12-04 창구 실측(16콜): 광주 서구 29140=0 · 12240=133 / 목포 46110=0 · 12110=112 /
# 전주 45110=0 · 52110=329 / 군산 45130=0 · 52130=129 / 제주시 50110=0 · 49110=270 /
# 여주 41670=0 · 41730=54 / 당진 44270=0 · 44830=100 (대조 강남 11680=162).
# 그래서 짝이 있으면 두 코드를 다 불러 합친다(`ChildcareAPI.get_sigungu_facilities`).
# ⚠ 광주·전남 27줄은 `crawler/cortar_legacy.py` `LEGACY_CORTAR_MAP` 앞 5자리 짝과 같아야 한다
#   (시험 `test_childcare_api.py` 가 맞댄다 — 손으로 고치면 그 표도 본다).
# ⚠ 추정(미실측) = 전북 12줄(전주·군산 말고) · 서귀포. 계룡 44250·증평 43745 은 짝을 몰라 없다.
# ⚠ `sigungu_codes.json` 자체는 고치지 않는다 — `scripts/build_region_codes.py` 도 읽는다.
CHILDCARE_ALT_CODES: dict[str, str] = {
    # 광주 (옛 29 → 새 12 · LEGACY_CORTAR_MAP 짝)
    "29110": "12210",  # 동구
    "29140": "12240",  # 서구 (실측)
    "29155": "12270",  # 남구
    "29170": "12300",  # 북구
    "29200": "12330",  # 광산구
    # 전남 (옛 46 → 새 12 · LEGACY_CORTAR_MAP 짝)
    "46110": "12110",  # 목포시 (실측)
    "46130": "12130",  # 여수시
    "46150": "12150",  # 순천시
    "46170": "12170",  # 나주시
    "46230": "12190",  # 광양시
    "46710": "12710",  # 담양군
    "46720": "12720",  # 곡성군
    "46730": "12730",  # 구례군
    "46770": "12740",  # 고흥군
    "46780": "12750",  # 보성군
    "46790": "12760",  # 화순군
    "46800": "12770",  # 장흥군
    "46810": "12780",  # 강진군
    "46820": "12790",  # 해남군
    "46830": "12800",  # 영암군
    "46840": "12810",  # 무안군
    "46860": "12820",  # 함평군
    "46870": "12830",  # 영광군
    "46880": "12840",  # 장성군
    "46890": "12850",  # 완도군
    "46900": "12860",  # 진도군
    "46910": "12870",  # 신안군
    # 전북 (45 → 52 · 뒤 3자리 같음 — 전주·군산만 실측)
    "45110": "52110",  # 전주시 (실측)
    "45130": "52130",  # 군산시 (실측)
    "45140": "52140",  # 익산시
    "45180": "52180",  # 정읍시
    "45190": "52190",  # 남원시
    "45210": "52210",  # 김제시
    "45710": "52710",  # 완주군
    "45720": "52720",  # 진안군
    "45730": "52730",  # 무주군
    "45740": "52740",  # 장수군
    "45750": "52750",  # 임실군
    "45770": "52770",  # 순창군
    "45790": "52790",  # 고창군
    "45800": "52800",  # 부안군
    # 제주 (2006 특별자치도 전 49 코드)
    "50110": "49110",  # 제주시 (실측)
    "50130": "49130",  # 서귀포시 (추정)
    # 시 승격 전 군 코드
    "41670": "41730",  # 경기 여주시 ← 옛 여주군 (실측)
    "44270": "44830",  # 충남 당진시 ← 옛 당진군 (실측)
}


# --- 코드표에 없는 새 시군구 (세션 548 · B55 후속) ---
# 2026-07-01 인천 개편(중구·동구 → 제물포·영종구 · 서구 → 서해·검단구)이 코드표에 없어
# 12-07 회차에서 98단지가 「시군구 코드 매핑 없음」으로 건너뛰어졌다(우리 단지 표에는 새 이름만 남았다).
# 2026-12-07 창구 실측: 새 코드 28125=51 · 28155=95 · 28275=200 · 28290=219 / 옛 28110·28140·28260 = 전부 0
# → 새 코드로만 묻는다(짝 코드 없음). 코드 값 = `crawler/cortar_legacy.py`·`scripts/generate_legacy_cortar_map.py` 와 같다.
# ⚠ 증평 43745·계룡 44250 은 창구가 0건이고 괴산 43760·논산 44230 목록에도 그 주소가 없다(같은 날 실측) — 짝 없음.
NEW_SIGUNGU_CODES: dict[tuple[str, str], str] = {
    ("인천", "제물포구"): "28125",
    ("인천", "영종구"): "28155",
    ("인천", "서해구"): "28275",
    ("인천", "검단구"): "28290",
}


def childcare_query_codes(sigungu_code: str) -> list[str]:
    """어린이집 창구에 물어볼 코드 목록 — 원래 코드 + 짝 코드(있으면)"""
    alt = CHILDCARE_ALT_CODES.get(sigungu_code)
    return [sigungu_code, alt] if alt else [sigungu_code]


def resolve_sigungu_code(region: str, gu: str | None) -> str | None:
    """DB region(축약명) + gu → 행정표준코드 5자리 변환

    예: resolve_sigungu_code("서울", "강남구") → "11680"
    """
    # 세종은 광역=시군구가 1:1이라 gu 없이도 매핑 (full 배치 40건 구제)
    if region in ("세종", "세종특별자치시"):
        return "36110"
    if not gu:
        return None
    new_code = NEW_SIGUNGU_CODES.get((region, gu))
    if new_code:
        return new_code
    m = _load_sigungu_map().get(region)
    if not m:
        return None
    code = m.get(gu)
    if code:
        return code
    if " " in gu:
        # 기존 폴백: "수원시 영통구" 같은 복합 gu
        token_code = m.get(gu.split(" ")[0])
        if token_code:
            return token_code
    # 일반구 단독 → 모시 별칭 (세션 42: 22건 실패 원인)
    parent = _GU_TO_PARENT_CITY.get((region, gu))
    if parent:
        return m.get(parent)
    return None
