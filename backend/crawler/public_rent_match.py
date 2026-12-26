"""국토부 아파트 전월세 신고에서 전세만 골라 단지·면적별로 묶기 (세션 581).

- 월세가 0 이라고 분명히 적힌 신고만 전세다. 월세 칸을 못 읽으면 전세로 치지 않는다.
- 보증금을 못 읽거나 0 이하면 버린다.
- 계약 구분은 「신규」·「갱신」 두 낱말만 받는다. 창구는 빈칸을 공백 한 칸(" ")으로 준다 → 구분 없음(None).
- 이 창구에는 취소(해제) 표시가 없다. 모든 칸이 같은 신고도 지우지 않는다(진짜 다른 집인지 겹친 신고인지 못 가른다).
- 단지 짝짓기는 매매와 같은 규칙이다(public_trade_match.SigunguMatcher — 동 이름·이름·도로명·준공 연도·막는 규칙).
"""

from crawler.area_group import area_group_of
from crawler.public_trade_match import SigunguMatcher, _trade_order, trade_detail
from utils import safe_int

RENT_NEW, RENT_RENEW = "신규", "갱신"


def _won(value) -> int | None:
    """만원 단위 금액 — 숫자(80)와 쉼표 낀 글자("30,000") 둘 다 온다. 못 읽으면 None."""
    return safe_int(str(value if value is not None else "").replace(",", "").strip())


def jeonse_deposit(rent: dict) -> int | None:
    """전세 보증금(만원). 월세가 0 이 아니거나 못 읽음 · 보증금이 0 이하이거나 못 읽음이면 None."""
    if _won(rent.get("monthlyRent")) != 0:
        return None
    deposit = _won(rent.get("deposit"))
    return deposit if deposit and deposit > 0 else None


def monthly_unreadable(rent: dict) -> bool:
    """월세 칸을 못 읽었나 — 전세인지 알 수 없어 버린다(jeonse_deposit). 회차 끝 로그에 수를 남기는 데 쓴다."""
    return _won(rent.get("monthlyRent")) is None


def contract_kind(rent: dict) -> str | None:
    """계약 구분 「신규」·「갱신」, 그 밖(공백 한 칸 포함)은 None."""
    kind = str(rent.get("contractType") or "").strip()
    return kind if kind in (RENT_NEW, RENT_RENEW) else None


def rent_deal(rent: dict, deposit: int) -> dict:
    """전세 신고 하나 → deals 원소 {"p", "d", "f", "t"}. 날짜·층은 매매(trade_detail)와 같은 칸·같은 규칙."""
    base = trade_detail(rent, deposit)
    return {"p": deposit, "d": base["d"], "f": base["f"], "t": contract_kind(rent)}


def rents_by_area(matcher: SigunguMatcher, rents: list[dict]) -> dict[str, dict[int, list[dict]]]:
    """전월세 신고 목록 → 단지 번호별 · 전용면적 묶음(정수 ㎡)별 전세 신고 목록(계약일 오름차순).

    짝짓기 갈래 수(match_counts)와 면적을 못 읽어 뺀 수(area_unreadable)는 매매처럼 matcher 에 쌓는다 — 전세만 센다.
    """
    out: dict[str, dict[int, list[dict]]] = {}
    for rent in rents:
        deposit = jeonse_deposit(rent)
        if deposit is None:
            continue
        complex_no, how = matcher.match_rent(rent)
        matcher.match_counts[how] += 1
        if not complex_no:
            continue
        area = area_group_of(rent.get("excluUseAr"))
        if area is None:
            matcher.area_unreadable += 1
            continue
        out.setdefault(complex_no, {}).setdefault(area, []).append(rent_deal(rent, deposit))
    for by_area in out.values():
        for deals in by_area.values():
            deals.sort(key=_trade_order)
    return out
