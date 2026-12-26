"""면적별 정부 실거래 조회 — 단지 상세·비교·매물 상세 전세가율·엑셀이 같이 쓴다 (세션 474 B27).

표 = complex_area_trade_stats(V073). 한 요청당 이 표 조회 1번(그 단지 최근 6개월 줄 전부) — 목록·검색 직렬화에는
쓰지 않는다(단지마다 조회가 늘기 때문). 6개월 기준 달은 가치지표 잡(crawler/service_metrics.py)과 같은 계산을 쓴다.
세션 479 B29: 시세는 최저~최고(중개거래 기준) 범위 + 거래 하나하나 목록(trades, V074)으로 보여 준다.
세션 581: 이 단지 전세가율과 전세 목록은 정부 전세 신고(complex_area_rent_stats, V077)로 낸다 — 계산은 신규 계약만,
갱신·구분 없음은 목록과 건수에만(사장님 결정 2026-12-26). 단지 상세·비교 응답은 두 표를 각각 1번씩 읽는다.
"""

import re
from statistics import median

from crawler.metrics_helpers import _cutoff_month
from crawler.public_rent_match import RENT_NEW, RENT_RENEW

AREA_PRICE_MONTHS = 6
DIRECT_DEAL = "직거래"  # 정부 응답 dealingGbn 원문 — 범위·전세가율 분모에서 뺀다(사장님 결정 ㄱ, 세션 479)

_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def area_price_source(rep_area_m2: int | None) -> str | None:
    """옛 화면(중위 한 값)용 출처 글자 — 지금 화면은 읽지 않는다(area_price_range_source 를 쓴다). 응답 칸만 남겨 둔다."""
    if not rep_area_m2:
        return None
    return f"정부 실거래 최근 {AREA_PRICE_MONTHS}개월, 전용 {rep_area_m2}㎡ 대는 소수점을 버린 같은 크기끼리"


def area_price_range_source(rep_area_m2: int | None, has_jeonse_rate: bool) -> str | None:
    """화면 출처 줄 '이 단지:' 뒤 글자 — 정본(프런트는 이 글자를 그대로 쓴다, derived-display-ssot · 세션 479 B29).

    has_jeonse_rate = 대표 면적 전세가율이 실제로 있나 — 있을 때만 전세가율 설명 꼬리를 붙인다(세션 581).
    전세가율 재료가 정부 신고라 비로그인도 같은 글자를 본다.
    """
    if not rep_area_m2:
        return None
    head = (
        f"정부 실거래 최근 {AREA_PRICE_MONTHS}개월 최저~최고(중개거래 기준), 전용 {rep_area_m2}㎡ 대는 소수점을 버린 같은 크기끼리"
    )
    if not has_jeonse_rate:
        return head
    return head + f" · 전세가율 = 정부 신고 신규 전세 최근 {AREA_PRICE_MONTHS}개월 가운데 값(같은 면적) ÷ 정부 실거래 최저~최고"


def _as_list(value) -> list:
    """저장된 JSON 칸(prices·trades)이 목록이 아니면(dict·글자·숫자) 빈 목록 — 모양이 깨진 줄로 500 이 나지 않게."""
    return value if isinstance(value, list) else []


def _api_date(value) -> str | None:
    """저장된 거래일("YYYY-MM-DD") → 그대로 · 꼴이 다르거나 달 01~12·일 01~31 밖이면 None."""
    if not isinstance(value, str) or not _DATE.match(value):
        return None
    month, day = int(value[5:7]), int(value[8:10])
    return value if 1 <= month <= 12 and 1 <= day <= 31 else None


def _api_floor(value) -> int | None:
    if isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError, OverflowError):
        return None


def api_trade(raw) -> dict | None:
    """저장 꼴 {"p","d","f","g"} → API 꼴 {"price","date","floor","direct"}. 가격을 못 읽으면 None(그 거래 버림)."""
    if not isinstance(raw, dict):
        return None
    p = raw.get("p")
    if isinstance(p, bool) or not isinstance(p, (int, float)):
        return None
    try:
        price = int(p)
    except (ValueError, OverflowError):
        return None
    if price <= 0:
        return None
    g = raw.get("g")
    g = g.strip() if isinstance(g, str) else None
    return {"price": price, "date": _api_date(raw.get("d")), "floor": _api_floor(raw.get("f")), "direct": g == DIRECT_DEAL}


def sort_api_trades(trades: list[dict]) -> list[dict]:
    """거래일 내림차순(날짜 없는 거래는 뒤) → 같은 날은 가격 내림차순."""
    return sorted(trades, key=lambda t: (t["date"] is not None, t["date"] or "", t["price"]), reverse=True)


def api_trades(raw_list) -> list[dict]:
    """저장된 trades 목록 → API 꼴 목록(못 읽는 거래는 버림, 정렬 = sort_api_trades)."""
    return sort_api_trades([t for t in (api_trade(r) for r in _as_list(raw_list)) if t is not None])


def _row_prices(prices) -> list[int]:
    return [int(p) for p in _as_list(prices) if p]


def brokered_prices(raw_trades) -> list[int] | None:
    """한 줄(한 달) trades 의 중개거래 가격 — 읽을 수 있는 거래가 하나도 없으면 None(그 줄은 prices 로 폴백)."""
    trades = [t for t in (api_trade(r) for r in _as_list(raw_trades)) if t is not None]
    if not trades:
        return None
    return [t["price"] for t in trades if not t["direct"]]


def gov_month_range(low, high, raw_trades, trade_count=None) -> tuple[int | None, int | None, int | None]:
    """정부 실거래 한 달 줄의 (최저, 최고, 거래 수) — 그래프 정부 줄과 공개 범위 API 가 같이 부른다(세션 480·482).

    trades 가 있으면 직거래를 뺀 중개거래로 셈(중개거래 0건이면 (None, None, 0)), 비면 저장된 price_min·price_max·trade_count.
    """
    brokered = brokered_prices(raw_trades)
    if brokered is None:
        return low, high, trade_count
    if not brokered:
        return None, None, 0
    return min(brokered), max(brokered), len(brokered)


def row_range_material(prices, raw_trades) -> list[int]:
    """한 줄(한 달)의 범위 재료 — trades 가 있으면 그 줄의 중개거래 가격, 비면 그 줄 prices (세션 480 — 달 단위)."""
    brokered = brokered_prices(raw_trades)
    return brokered if brokered is not None else _row_prices(prices)


def _range_material(rows) -> dict[int, list[int]]:
    """{묶음: 범위 재료 가격 목록} — rows = (area_m2, prices, trades) 저장 꼴 줄들, 줄마다 row_range_material 로 고른다."""
    material: dict[int, list[int]] = {}
    for area_m2, prices, trades in rows:
        material.setdefault(int(area_m2), []).extend(row_range_material(prices, trades))
    return material


def _ranges_of(material: dict[int, list[int]]) -> dict[int, tuple[int, int] | None]:
    return {area: (min(m), max(m)) if m else None for area, m in material.items()}


def area_ranges(rows) -> dict[int, tuple[int, int] | None]:
    """{묶음: (최저, 최고)} — 묶음 범위 = 고른 재료(_range_material) 전체의 최저·최고(재료 0 이면 None).
    단지 상세·매물 상세·엑셀이 모두 이 함수(세션 479 B29·480)."""
    return _ranges_of(_range_material(rows))


def _recent_area_material(db, complex_no: str, cutoff: str | None = None):
    """그 단지 최근 6개월 줄을 한 번 읽어 ({묶음: 가격 목록}, {묶음: API 꼴 거래 목록}, {묶음: 범위}, {묶음: 범위 재료 거래 수})."""
    from db.models import ComplexAreaTradeStat

    cutoff = cutoff or _cutoff_month(AREA_PRICE_MONTHS)
    rows = (
        db.query(ComplexAreaTradeStat.area_m2, ComplexAreaTradeStat.prices, ComplexAreaTradeStat.trades)
        .filter(ComplexAreaTradeStat.complex_no == complex_no, ComplexAreaTradeStat.base_month >= cutoff)
        .all()
    )
    prices_out: dict[int, list[int]] = {}
    trades_out: dict[int, list[dict]] = {}
    for area_m2, prices, trades in rows:
        prices_out.setdefault(int(area_m2), []).extend(_row_prices(prices))
        trades_out.setdefault(int(area_m2), []).extend(
            t for t in (api_trade(r) for r in _as_list(trades)) if t is not None
        )
    material = _range_material(rows)
    return (
        {area: prices for area, prices in prices_out.items() if prices},
        {area: sort_api_trades(trades) for area, trades in trades_out.items() if trades},
        _ranges_of(material),
        {area: len(m) for area, m in material.items()},
    )


def recent_area_prices(db, complex_no: str, cutoff: str | None = None) -> dict[int, list[int]]:
    """그 단지 최근 6개월 면적 묶음별 거래 가격 목록(만원) — 달마다 나뉜 prices 를 합친다."""
    return _recent_area_material(db, complex_no, cutoff)[0]


def recent_area_trades(db, complex_no: str, cutoff: str | None = None) -> dict[int, list[dict]]:
    """그 단지 최근 6개월 면적 묶음별 거래 하나하나(API 꼴, 거래일 내림차순) — 달마다 나뉜 trades 를 합친다."""
    return _recent_area_material(db, complex_no, cutoff)[1]


def recent_area_prices_and_ranges(db, complex_no: str, cutoff: str | None = None):
    """(가격 목록, 범위) — 매물 상세·엑셀용, 표 조회 1번."""
    prices, _trades, ranges, _counts = _recent_area_material(db, complex_no, cutoff)
    return prices, ranges


def summarize_area_prices(
    by_area: dict[int, list[int]],
    households: dict[int, int] | None = None,
    rep_area_m2: int | None = None,
    by_area_trades: dict[int, list[dict]] | None = None,
    ranges: dict[int, tuple[int, int] | None] | None = None,
) -> list[dict]:
    """[{area_m2, households, trade_count, price_min, price_max, trades}] — 평형표의 모든 묶음 +
    새 표에만 있는 묶음 (보완 ①).

    거래 없는 묶음은 trade_count·price_min·price_max None, trades [](화면 "42㎡ —").
    price_min/max = ranges(area_ranges — 달마다 직거래 제외 · 빈 달은 prices 폴백).
    ranges 를 안 넘기면 prices 만으로 범위를 낸다.
    households = 평형표 세대수 합(평형표에 없으면 None).
    순서 = 대표 면적 먼저, 나머지는 거래 수 많은 순(같으면 작은 면적 먼저). 평형표가 없으면 새 표 묶음만.
    """
    households = households or {}
    by_area_trades = by_area_trades or {}
    if ranges is None:
        ranges = area_ranges((area, prices, None) for area, prices in by_area.items())
    rows = []
    for area in set(households) | set(by_area):
        prices = by_area.get(area) or []
        rng = ranges.get(area)
        rows.append({
            "area_m2": area,
            "households": households.get(area),
            "trade_count": len(prices) if prices else None,
            "price_min": rng[0] if rng else None,
            "price_max": rng[1] if rng else None,
            "trades": by_area_trades.get(area) or [],
        })
    rows.sort(key=lambda r: (r["area_m2"] != rep_area_m2, -(r["trade_count"] or 0), r["area_m2"]))
    return rows


def jeonse_range(jeonse: int | None, rng: tuple[int, int] | None) -> tuple[float, float] | None:
    """매물 하나의 (보증금÷최고 %, 보증금÷최저 %) — 네이버 매물 보증금용. 보증금이 최저 이상이면 None(숨김).

    실제 비율이 100% 미만이므로 반올림이 100.0 을 만들면 99.9 로 낮춘다(세션 480).
    단지 전세가율은 숨기지 않는 rent_rate_range 를 쓴다(세션 581).
    """
    if not jeonse or jeonse <= 0 or not rng:
        return None
    low, high = rng
    if not low or low <= 0 or jeonse >= low:
        return None
    return min(round(jeonse / high * 100, 1), 99.9), min(round(jeonse / low * 100, 1), 99.9)


def _percent(part: float, whole: int) -> float:
    """소수 첫째 자리 % — 참값이 100 미만인데 반올림이 100.0 이면 99.9(100% 가 아닌 것을 100% 로 보이지 않게)."""
    rounded = round(part / whole * 100, 1)
    return min(rounded, 99.9) if part < whole else rounded


def rent_rate_range(deposit: float | None, rng: tuple[int, int] | None) -> tuple[float, float] | None:
    """단지 전세가율 (신규 전세 가운데 값 ÷ 매매 최고 %, ÷ 최저 %) — 100% 를 넘어도 그대로 준다(사장님 결정 「다」, 세션 581).

    정부 신고 자료라 네이버의 전세=매매 같은 값 결함이 없다. 매매 범위나 신규 전세가 없으면 None.
    """
    if not deposit or deposit <= 0 or not rng:
        return None
    low, high = rng
    if low <= 0:
        return None
    return _percent(deposit, high), _percent(deposit, low)


def api_rent_deal(raw) -> dict | None:
    """저장 꼴 {"p","d","f","t"} → API 꼴 {"deposit","date","floor","kind"}. 보증금을 못 읽으면 None(그 신고 버림).

    kind = "신규"·"갱신", 그 밖은 None(구분 없음) — 신규로 치지 않는다.
    """
    base = api_trade(raw)   # 금액·날짜·층은 매매와 같은 칸·같은 규칙
    if base is None:
        return None
    kind = raw.get("t")
    return {
        "deposit": base["price"], "date": base["date"], "floor": base["floor"],
        "kind": kind if kind in (RENT_NEW, RENT_RENEW) else None,
    }


def _rent_row_material(deposits_new, raw_deals, new_count, renew_count, unknown_count):
    """한 줄(한 달)의 (신규 보증금 목록, 신규·갱신·구분 없음 건수, API 꼴 신고 목록).

    신고 목록이 있으면 셋 다 그 목록에서 센다(화면 목록과 건수가 늘 맞는다). 하나도 못 읽으면 저장된 보증금 목록·건수로.
    """
    deals = [d for d in (api_rent_deal(r) for r in _as_list(raw_deals)) if d is not None]
    if deals:
        kinds = [d["kind"] for d in deals]
        deposits = [d["deposit"] for d in deals if d["kind"] == RENT_NEW]
        return deposits, (len(deposits), kinds.count(RENT_RENEW), kinds.count(None)), deals
    deposits = [t["price"] for t in (api_trade({"p": p}) for p in _as_list(deposits_new)) if t is not None]
    return deposits, (len(deposits), renew_count or 0, unknown_count or 0), []


def recent_area_rents(db, complex_no: str, ranges, sale_counts, rep_area_m2: int | None, cutoff: str) -> list[dict]:
    """면적 묶음별 최근 6개월 정부 전세 신고 — 표 조회 1번 (세션 581).

    달마다 나뉜 보증금을 합친 목록에서 가운데 값을 낸다(달별 가운데 값의 평균이 아님).
    rate_min/max = 가운데 값 ÷ 같은 면적 매매 범위(ranges) · sale_low = 견준 매매 최저 · sale_count = 그 범위 재료 거래 수
    (직거래 제외). 순서 = 대표 면적 먼저, 나머지는 신규 건수 많은 순(같으면 작은 면적).
    """
    from db.models import ComplexAreaRentStat as R

    rows = (
        db.query(R.area_m2, R.deposits_new, R.deals, R.new_count, R.renew_count, R.unknown_count)
        .filter(R.complex_no == complex_no, R.base_month >= cutoff)
        .all()
    )
    by_area: dict[int, tuple[list[int], list[int], list[dict]]] = {}
    for area_m2, *stored in rows:
        deposits, counts, deals = by_area.setdefault(int(area_m2), ([], [0, 0, 0], []))
        row_deposits, row_counts, row_deals = _rent_row_material(*stored)
        deposits.extend(row_deposits)
        deals.extend(row_deals)
        counts[:] = [a + b for a, b in zip(counts, row_counts)]
    out = []
    for area, (deposits, (new, renew, unknown), deals) in by_area.items():
        middle = median(deposits) if deposits else None
        rng = ranges.get(area)
        rate = rent_rate_range(middle, rng)
        out.append({
            "area_m2": area,
            "new_count": new, "renew_count": renew, "unknown_count": unknown,
            "deposit_min": min(deposits) if deposits else None,
            "deposit_max": max(deposits) if deposits else None,
            "deposit_median": middle,
            "rate_min": rate[0] if rate else None,
            "rate_max": rate[1] if rate else None,
            "sale_low": rng[0] if rng else None,
            "sale_count": sale_counts.get(area, 0),
            # 계약일 내림차순(날짜 없는 신고는 뒤) → 같은 날은 보증금 내림차순
            "deals": sorted(deals, key=lambda d: (d["date"] or "", d["deposit"]), reverse=True),
        })
    out.sort(key=lambda r: (r["area_m2"] != rep_area_m2, -r["new_count"], r["area_m2"]))
    return out


def _legacy_range(db, complex_no: str) -> dict | None:
    """옛 값 단지 — 마지막 정부 섞인 줄(cph A1 · area_no ''/NULL · 6자리) {lower, upper, month} (사장님 결정 ㄱ, 세션 479).

    lower·upper 가 둘 다 비면 그 줄은 건너뛰고 그 앞 달로. 없으면 None.
    """
    from sqlalchemy import func, or_

    from db.models import ComplexPriceHistory

    rows = (
        db.query(ComplexPriceHistory.price_lower, ComplexPriceHistory.price_upper, ComplexPriceHistory.base_month)
        .filter(
            ComplexPriceHistory.complex_no == complex_no,
            ComplexPriceHistory.trade_type == "A1",
            or_(ComplexPriceHistory.area_no == "", ComplexPriceHistory.area_no.is_(None)),
            func.length(ComplexPriceHistory.base_month) == 6,
        )
        .order_by(ComplexPriceHistory.base_month.desc())
        .all()
    )
    for lower, upper, month in rows:
        if lower is not None or upper is not None:
            return {"lower": lower, "upper": upper, "month": month}
    return None


def complex_area_fields(db, c) -> dict:
    """단지 상세·비교 응답에 덧붙이는 면적별 시세 — area_prices · area_rents(면적별 정부 전세 신고, 세션 581)
    · area_price_source(옛 화면) · area_price_range_source · jeonse_rate_min/max · rep_jeonse_new_count · legacy_range.

    rep_area_m2 는 complexes 칸이라 complex_to_dict 가 싣는다. 조회 = 매매 표 1번 + 전세 표 1번 + 평형표 1번
    · 옛 값 단지면 옛 정부 줄 1번. jeonse_rate_min/max·rep_jeonse_new_count = 대표 면적의 area_rents 값
    (대표 면적이 없으면 셋 다 None · 대표 면적에 전세 신고가 없으면 건수 0).
    평형표·거래가 다 없으면 area_prices = [] · 대표 면적이 없으면 source = None.
    """
    from crawler.area_group import load_pyeong_tables

    rep = getattr(c, "rep_area_m2", None)
    table = load_pyeong_tables(db, [c.complex_no]).get(c.complex_no, [])
    households: dict[int, int] = {}
    for _pno, area, hh in table:
        if area is not None:
            households[area] = households.get(area, 0) + hh
    cutoff = _cutoff_month(AREA_PRICE_MONTHS)
    by_area, by_area_trades, ranges, sale_counts = _recent_area_material(db, c.complex_no, cutoff)
    rents = recent_area_rents(db, c.complex_no, ranges, sale_counts, rep, cutoff)
    rep_rent = next((r for r in rents if r["area_m2"] == rep), {})
    rate_min = rep_rent.get("rate_min")

    legacy = None
    if rep is None and getattr(c, "nearby_median_price", None) is not None:
        legacy = _legacy_range(db, c.complex_no)

    return {
        "area_prices": summarize_area_prices(by_area, households, rep, by_area_trades, ranges),
        "area_rents": rents,
        "area_price_source": area_price_source(rep),
        "area_price_range_source": area_price_range_source(rep, rate_min is not None),
        "jeonse_rate_min": rate_min,
        "jeonse_rate_max": rep_rent.get("rate_max"),
        "rep_jeonse_new_count": rep_rent.get("new_count", 0) if rep is not None else None,
        "legacy_range": legacy,
    }
