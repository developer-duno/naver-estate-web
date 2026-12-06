"""청약홈 오피스텔·도시형·공공지원 민간임대 API 클라이언트 (이슈 #323).

data.go.kr 카탈로그 15098547 (한국부동산원_청약홈 분양정보 조회 서비스) —
기존 PUBLIC_DATA_API_KEY 로 이미 승인된 서비스 안에 오피스텔·민간임대
오퍼레이션이 함께 포함돼 있다 (2026-08-08 실측, 승인 완료).

API 문서: https://www.data.go.kr/data/15098547/openapi.do

`BasePublicDataAPI`(emergency_api.py·air_quality_api.py 와 동일 기반 클래스)를
상속해 공유 일일 쿼터(9,000회, mibunyang 과 공유) 추적·throttle·재시도를
그대로 재사용한다 — 별도 재시도 로직을 새로 만들지 않는다 (`oss-first.md` 답습).
"""

import logging
from datetime import date, datetime

from crawler.public_data_base import BasePublicDataAPI

logger = logging.getLogger(__name__)

BASE_URL = "https://api.odcloud.kr/api/ApplyhomeInfoDetailSvc/v1"

# 창구 실패 사유 글에 쓰는 우리말 이름 — 관리자 화면(crawl_jobs.error_message)에 그대로 보인다.
_OP_LABELS = {
    "getUrbtyOfctlLttotPblancDetail": "오피스텔 공고 상세",
    "getUrbtyOfctlLttotPblancMdl": "오피스텔 평형별 공급",
    "getPblPvtRentLttotPblancDetail": "민간임대 공고 상세",
    "getPblPvtRentLttotPblancMdl": "민간임대 평형별 공급",
}


class ApplyhomeNoResponse(Exception):
    """청약홈 창구가 쓸 수 있는 응답을 안 줌 — 수집 잡을 failed 로 끝내게 올린다 (세션 548 · B55)."""


class ApplyhomeOfficetelAPI(BasePublicDataAPI):
    """청약홈 오피스텔·도시형·공공지원 민간임대 API — odcloud 기반 (BasePublicDataAPI 상속)."""

    _api_name = "applyhome_officetel"

    @classmethod
    def _call(cls, op: str, page: int, per_page: int) -> dict:
        """odcloud.kr 오퍼레이션 1페이지 호출.

        BasePublicDataAPI.call_api() 가 None 을 반환할 수 있다(API 키 없음·
        쿼터초과·전체 재시도 실패). 예전엔 이것을 빈 결과로 바꿔 돌려줘 수집 잡이
        「완료 0/0」으로 끝나고 알림이 안 나갔다 — 이제는 ApplyhomeNoResponse 를 올려
        잡이 failed + 우리말 사유로 끝난다(세션 548 · B55). 응답이 dict 가 아니거나
        `data` 목록이 없는 모양 이상도 같다. 창구가 정상 응답으로 `data: []` 를 주는
        진짜 0건은 그대로 돌려준다.
        """
        url = f"{BASE_URL}/{op}"
        data = cls.call_api(url, {
            "page": str(page),
            "perPage": str(per_page),
            "returnType": "JSON",
        })
        if not isinstance(data, dict) or not isinstance(data.get("data"), list):
            logger.warning("[applyhome_officetel] %s 쓸 수 있는 응답 없음 — 잡 실패 처리", op)
            raise ApplyhomeNoResponse(
                f"청약홈 창구 응답 없음({_OP_LABELS.get(op, op)}) — 키·한도·접속 확인"
            )
        return data


def fetch_officetel_detail(page: int = 1, per_page: int = 1000) -> dict:
    """오피스텔/도시형/생숙 공고 상세 (getUrbtyOfctlLttotPblancDetail)."""
    return ApplyhomeOfficetelAPI._call("getUrbtyOfctlLttotPblancDetail", page, per_page)


def fetch_officetel_unit(page: int = 1, per_page: int = 1000) -> dict:
    """오피스텔/도시형/생숙 평형별 공급정보 (getUrbtyOfctlLttotPblancMdl)."""
    return ApplyhomeOfficetelAPI._call("getUrbtyOfctlLttotPblancMdl", page, per_page)


def fetch_rental_detail(page: int = 1, per_page: int = 1000) -> dict:
    """공공지원 민간임대 공고 상세 (getPblPvtRentLttotPblancDetail)."""
    return ApplyhomeOfficetelAPI._call("getPblPvtRentLttotPblancDetail", page, per_page)


def fetch_rental_unit(page: int = 1, per_page: int = 1000) -> dict:
    """공공지원 민간임대 평형별 공급정보 (getPblPvtRentLttotPblancMdl)."""
    return ApplyhomeOfficetelAPI._call("getPblPvtRentLttotPblancMdl", page, per_page)


def parse_compact_date(v: str | None) -> date | None:
    """ISO("2026-08-06")·compact("20260804") 두 형식 모두 date 로. 그 외 None.

    mibunyang 실측(설계문서 §4-3 인용, 원 출처 applyhome-competition-8ch-design.md §3-2):
    같은 odcloud.kr 시스템 안에서도 오퍼레이션마다 날짜 형식이 다르다.
    """
    if not isinstance(v, str):
        return None
    t = v.strip()
    if not t:
        return None
    try:
        if len(t) == 10 and t[4] == "-" and t[7] == "-":
            return datetime.strptime(t, "%Y-%m-%d").date()
        if len(t) == 8 and t.isdigit():
            return datetime.strptime(t, "%Y%m%d").date()
    except ValueError:
        return None
    return None


def parse_comma_amount(v) -> int | None:
    """콤마 유무 상관없이 금액 문자열을 int 로. "-"·None·빈문자열은 None.

    mibunyang 실측: getOPTLttotPblancMdl 은 "62,342"(콤마 있음),
    getRemndrLttotPblancMdl 은 "134190"(콤마 없음) — 같은 필드가 오퍼레이션마다 다르다.
    """
    if v is None:
        return None
    s = str(v).strip().replace(",", "")
    if not s or s == "-":
        return None
    try:
        n = int(float(s))
    except (ValueError, OverflowError):
        # OverflowError: float(s) 가 "inf"/거대 지수 문자열로 무한대가 되면
        # int() 변환이 ValueError 가 아니라 OverflowError 를 던진다(세션557 적대검증 발견,
        # 재현: int(float("1e400")) → OverflowError). 실제 청약홈 응답에서 관측된 적은
        # 없으나, 외부 API 응답을 신뢰 경계로 다루는 원칙상 방어한다.
        return None
    # ⚠ 파싱에 성공해도 **PostgreSQL INTEGER(INT4) 범위를 넘으면 INSERT 에서 죽는다** —
    # 위 except 만으로는 못 막는다(세션558 적대검증 실측: `"9"*20` → 1e20 → 파싱 성공 →
    # `select 100000000000000000000::integer` → NumericValueOutOfRange "integer out of range").
    # 이 함수의 반환값은 전부 INTEGER 컬럼(ApplyhomeUnitSupply.top_amount·
    # RentalUnitSupply.supply_amount/subscrpt_reqst_amount 등)에 들어가므로, 여기서 걸러야
    # 값 하나 때문에 그 배치의 나머지 행까지 롤백되는 것을 막는다. 범위 밖은 정상 금액이
    # 아니므로(21억 만원 = 21조 원) 저장하지 않고 None 으로 넘긴다.
    if not (-2147483648 <= n <= 2147483647):
        return None
    return n
