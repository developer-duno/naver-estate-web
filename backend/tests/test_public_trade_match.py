"""crawler/public_trade_match.py 시군구 단위 실거래가 짝짓기 시험 (세션 469).

배경: 국토부 실거래가에는 단지 번호·법정동 코드가 없어 이름으로만 짝을 지었는데,
같은 시군구에 같은 이름 단지가 여럿이면(예: 수원 권선구 금곡동·고색동의 '거산') 서로의
거래가 섞여 들어갔다. 이제 응답의 법정동 이름(umdNm 첫 낱말)과 우리 주소 마지막 낱말을
같이 대조하고, 오피스텔은 후보에서 빼며, 해제(취소)된 거래는 가격에서 뺀다.
"""

import pytest

from crawler.public_trade_match import (
    ComplexRef,
    SigunguMatcher,
    bare_name,
    built_year,
    road_key_of_address,
    road_key_of_trade,
)


def _ref(no, name, dong, type_code="APT"):
    """시험용 단지 — 이름은 이미 정규화된 꼴로 넣는다."""
    return ComplexRef(complex_no=no, norm_name=name, dong=dong, type_code=type_code)


def _trade(umd, apt, amount, cancelled=False):
    return {
        "umdNm": umd,
        "aptNm": apt,
        "dealAmount": amount,
        "cdealType": "O" if cancelled else " ",
    }


def test_같은_이름_다른_법정동은_각자_동으로_간다():
    m = SigunguMatcher([_ref("1775", "거산", "금곡동"), _ref("2666", "거산", "고색동")])
    assert m.match("금곡동", "거산") == "1775"
    assert m.match("고색동", "거산") == "2666"
    assert m.match("권선동", "거산") is None


def test_읍면_법정동은_첫_낱말로_맞춘다():
    m = SigunguMatcher([_ref("101582", "광일", "와부읍")])
    assert m.match("와부읍 도곡리", "광일") == "101582"


def test_법정동_정보가_비면_짝_없음():
    m = SigunguMatcher([_ref("1", "거산", ""), _ref("2", "거산", "고색동")])
    assert m.match("금곡동", "거산") is None
    assert m.match("", "거산") is None
    assert m.match(None, None) is None


def test_오피스텔은_후보가_아니다():
    m = SigunguMatcher([_ref("A", "a", "금곡동", "APT"), _ref("O", "a", "금곡동", "OPST")])
    assert m.match("금곡동", "a") == "A"
    only_opst = SigunguMatcher([_ref("O", "a", "금곡동", "OPST"), _ref("B", "a", "금곡동", "OBYG")])
    assert only_opst.match("금곡동", "a") is None


def test_같은_동_같은_이름은_유형_우선순위():
    m1 = SigunguMatcher([_ref("J", "a", "금곡동", "JGC"), _ref("A", "a", "금곡동", "APT")])
    assert m1.match("금곡동", "a") == "A"
    m2 = SigunguMatcher([_ref("B", "a", "금곡동", "ABYG"), _ref("J", "a", "금곡동", "JGC")])
    assert m2.match("금곡동", "a") == "J"


def test_같은_동_같은_유형_둘이면_안_붙인다():
    m = SigunguMatcher([_ref("A1", "a", "금곡동"), _ref("A2", "a", "금곡동")])
    assert m.match("금곡동", "a") is None


def test_끝_단지를_뗀_이름으로도_맞춘다():
    m = SigunguMatcher([_ref("C", "청백3단지", "금곡동")])
    assert m.match("금곡동", "청백3") == "C"


def test_N단지_흡수는_형제가_없을_때만():
    alone = SigunguMatcher([_ref("O", "올림픽선수기자촌", "방이동")])
    assert alone.match("방이동", "올림픽선수기자촌1단지") == "O"

    # 형제 "경희궁의아침2단지"는 다른 동이어도 같은 시군구면 흡수를 막는다
    with_sibling = SigunguMatcher([
        _ref("K", "경희궁의아침", "내수동"),
        _ref("K2", "경희궁의아침2단지", "평동"),
    ])
    assert with_sibling.match("내수동", "경희궁의아침3단지") is None

    # 정확히 같은 "경희궁의아침3단지"가 있으면 그쪽으로
    with_exact = SigunguMatcher([
        _ref("K", "경희궁의아침", "내수동"),
        _ref("K3", "경희궁의아침3단지", "내수동"),
    ])
    assert with_exact.match("내수동", "경희궁의아침3단지") == "K3"


def test_정확_일치가_흡수보다_먼저다():
    m = SigunguMatcher([_ref("A", "a", "금곡동"), _ref("A1", "a1단지", "금곡동")])
    assert m.match("금곡동", "a1단지") == "A1"


def test_aggregate_는_해제와_가격0을_빼고_단지별로_모은다():
    m = SigunguMatcher([_ref("1775", "거산", "금곡동"), _ref("2666", "거산", "고색동")])
    trades = [
        _trade("금곡동", "거산", "50,000"),
        _trade("금곡동", "거산", "52,000"),
        _trade("금곡동", "거산", "99,999", cancelled=True),
        _trade("고색동", "거산", "30,000"),
        _trade("고색동", "거산", "0"),
    ]
    assert m.aggregate(trades) == {"1775": [50000, 52000], "2666": [30000]}


def test_aggregate_는_여러_국토부_이름을_한_단지로_합친다():
    m = SigunguMatcher([_ref("O", "올림픽선수기자촌", "방이동")])
    trades = [
        _trade("방이동", "올림픽선수기자촌1단지", "150,000"),
        _trade("방이동", "올림픽선수기자촌2단지", "160,000"),
    ]
    assert m.aggregate(trades) == {"O": [150000, 160000]}


def test_from_db_는_시군구_단지만_읽는다(db):
    from db.models import Complex

    db.add_all([
        Complex(complex_no="1775", complex_name="거산", cortar_no="4111313400",
                cortar_address="경기도 수원시 권선구 금곡동", real_estate_type_code="APT"),
        Complex(complex_no="2666", complex_name="거산", cortar_no="4111312800",
                cortar_address="경기도 수원시 권선구 고색동", real_estate_type_code="APT"),
        Complex(complex_no="9001", complex_name="거산", cortar_no="1168010100",
                cortar_address="서울시 강남구 역삼동", real_estate_type_code="APT"),
    ])
    db.commit()

    from crawler.public_trade_match import SigunguMatcher as M

    m = M.from_db(db, "41113")
    assert sorted(m.complex_nos) == ["1775", "2666"]
    assert m.match("금곡동", "거산") == "1775"


def test_정확_일치가_모호하면_끝_단지_단계로_넘어가지_않는다():
    """같은 동 APT 'a' 둘 + 'a단지' 하나, 국토부 'a' → None — 모호함을 느슨한 규칙으로 풀지 않는다."""
    m = SigunguMatcher([_ref("A1", "a", "금곡동"), _ref("A2", "a", "금곡동"), _ref("AD", "a단지", "금곡동")])
    assert m.match("금곡동", "a") is None


# ── 세션 479 B29: 면적 묶음별 거래 하나하나(가격·거래일·층·거래방식) ─────────────


def _full_trade(amount, day, floor, cancelled=False, **over):
    """정부 응답 거래 한 건의 실제 키 모양(2026-10-25 유성구 202606 실측) — 6139 자연 59㎡."""
    trade = {
        "umdNm": "궁동", "aptNm": "자연", "dealAmount": amount, "excluUseAr": 59.988,
        "dealYear": 2026, "dealMonth": 6, "dealDay": day, "floor": floor,
        "dealingGbn": "중개거래", "cdealType": "O" if cancelled else " ",
    }
    trade.update(over)
    return trade


def test_aggregate_trades_by_area_는_거래일_층_거래방식을_싣고_거래일순():
    m = SigunguMatcher([_ref("6139", "자연", "궁동")])
    trades = [
        _full_trade("15,700", 26, 4),
        _full_trade("17,200", 5, 8),
        _full_trade("99,000", 12, 10, cancelled=True),  # 해제 → 제외
    ]
    assert m.aggregate_trades_by_area(trades) == {"6139": {59: [
        {"p": 17200, "d": "2026-06-05", "f": 8, "g": "중개거래"},
        {"p": 15700, "d": "2026-06-26", "f": 4, "g": "중개거래"},
    ]}}
    # 옛 함수는 같은 거래의 가격만(같은 순서)
    assert m.aggregate_by_area(trades) == {"6139": {59: [17200, 15700]}}


def test_aggregate_trades_by_area_못_읽은_칸은_None_날짜없음은_뒤_같은날은_가격순():
    m = SigunguMatcher([_ref("6139", "자연", "궁동")])
    trades = [
        _full_trade("16,000", None, "abc", dealingGbn="  "),  # 날짜·층·거래방식 못 읽음
        _full_trade("18,500", 9, 3, dealingGbn="직거래"),
        _full_trade("18,000", 9, None, dealingGbn=None),
    ]
    assert m.aggregate_trades_by_area(trades) == {"6139": {59: [
        {"p": 18000, "d": "2026-06-09", "f": None, "g": None},
        {"p": 18500, "d": "2026-06-09", "f": 3, "g": "직거래"},
        {"p": 16000, "d": None, "f": None, "g": None},
    ]}}


# ── 도로명 짝 (세션 581) ─────────────────────────────────────────────────────
# 칸 모양은 상세 창구(RTMSDataSvcAptTradeDev) 실제 응답 그대로 — 번호는 0 을 채운 5자리 글자, 부번 없음은
# "00000", 도로명 없음은 한 칸 공백, 지하 여부(roadNmbCd)는 0·1, 준공 연도는 정수.


def _road_ref(no, name, dong, road, built=None, type_code="APT"):
    return ComplexRef(
        complex_no=no, norm_name=name, dong=dong, type_code=type_code, road=road, built=built, bare=bare_name(name),
    )


def _road_trade(umd, apt, road, main, sub=0, built=2000, amount="50,000", under=0, cancelled=False):
    return {
        **_trade(umd, apt, amount, cancelled), "roadNm": road, "roadNmBonbun": f"{main:05d}",
        "roadNmBubun": f"{sub:05d}", "roadNmbCd": under, "buildYear": built,
        "excluUseAr": 84.97, "dealYear": 2026, "dealMonth": 10, "dealDay": 5, "floor": 7,
    }


@pytest.mark.parametrize("address, key", [
    ("인천시 남동구 만수로105번길 18-6", ("만수로105번길", 18, 6)),
    ("부산시 해운대구 대천로103번길 47", ("대천로103번길", 47, 0)),
    ("서울시 서초구 효령로 327 (서초동) 327", ("효령로", 327, 0)),  # 괄호 뒤 번호가 되풀이된 꼴
    ("서울시 서초구 효령로 327 (서초동) 328", None),
    ("서울시 서초구 효령로", None),
    ("서울시 서초구 효령로 0", None),
    ("서울시 서초구 효령로 지하 12", None),
    ("강원도 강릉시 포남동 산 12", None),
    ("", None),
    (None, None),
])
def test_우리_도로명_주소를_열쇠로(address, key):
    assert road_key_of_address(address) == key


@pytest.mark.parametrize("changed, key", [
    ({}, ("대천로103번길", 47, 0)),
    ({"roadNmBubun": "00006"}, ("대천로103번길", 47, 6)),
    ({"roadNmBubun": " "}, ("대천로103번길", 47, 0)),
    ({"roadNm": " "}, None),
    ({"roadNmBonbun": "00000"}, None),
    ({"roadNmBonbun": " "}, None),
    ({"roadNmBubun": "가"}, None),
    ({"roadNmbCd": 1}, None),  # 지하
])
def test_정부_거래의_도로명을_열쇠로(changed, key):
    trade = {**_road_trade("좌동", "엘지", "대천로103번길", 47), **changed}
    assert road_key_of_trade(trade) == key


def test_도로명_칸이_없는_거래는_이름만으로():
    assert road_key_of_trade(_trade("좌동", "엘지", "50,000")) is None
    m = SigunguMatcher([_road_ref("7935", "lg", "좌동", ("대천로103번길", 61, 0), 1996)])
    assert m.match_trade(_trade("좌동", "엘지", "50,000")) == (None, "unmatched")
    assert m.match_trade(_trade("좌동", "LG", "50,000")) == ("7935", "name")


@pytest.mark.parametrize("value, year", [
    ("20030916", 2003), ("199510", 1995), ("1995", 1995), (2003, 2003), ("", None), (" ", None), (None, None), ("0", None),
])
def test_준공_연도는_앞_네_자리(value, year):
    assert built_year(value) == year


def test_이름이_없어도_도로명이_하나뿐이면_붙는다():
    """단지 셋·주소 둘 — 이름이 다른 단지라도 그 주소에 하나뿐이면 붙고, 둘 있는 주소는 안 붙는다."""
    m = SigunguMatcher([
        _road_ref("7935", "lg", "좌동", ("대천로103번길", 61, 0), 1996),
        _road_ref("A", "동부올림픽", "좌동", ("양운로", 97, 0), 1996),
        _road_ref("B", "코오롱", "좌동", ("양운로", 97, 0), 1996),
    ])
    assert m.match_trade(_road_trade("좌동", "엘지", "대천로103번길", 61, built=1996)) == ("7935", "road")
    assert m.match_trade(_road_trade("좌동", "엘지", "대천로103번길", 62, built=1996)) == (None, "unmatched")
    assert m.match_trade(_road_trade("좌동", "엘지", "대천로103번길", 61, sub=1, built=1996)) == (None, "unmatched")
    assert m.match_trade(_road_trade("좌동", "엘지", "양운로", 97, built=1996)) == (None, "unmatched")


def test_같은_주소에_유형이_다른_둘이어도_안_붙인다():
    """상암로 214 — 60세대 삼익맨션(APT)과 708세대 삼익가든(JGC)이 한 주소다. 유형 순서로 고르면 틀린다."""
    m = SigunguMatcher([
        _road_ref("A", "삼익맨션(5동)", "명일동", ("상암로", 214, 0)),
        _road_ref("J", "삼익가든", "명일동", ("상암로", 214, 0), type_code="JGC"),
    ])
    assert m.match_trade(_road_trade("명일동", "삼익가든맨션", "상암로", 214)) == (None, "unmatched")


def test_도로명이_같아도_법정동이_다르면_안_붙인다():
    m = SigunguMatcher([_road_ref("7935", "lg", "좌동", ("대천로103번길", 61, 0), 2000)])
    assert m.match_trade(_road_trade("중동", "엘지", "대천로103번길", 61)) == (None, "unmatched")


def test_도로명_주소에_오피스텔은_없는_셈():
    road = ("대천로103번길", 61, 0)
    m = SigunguMatcher([_road_ref("7935", "lg", "좌동", road), _road_ref("O", "lg오피스텔", "좌동", road, type_code="OPST")])
    assert m.match_trade(_road_trade("좌동", "엘지", "대천로103번길", 61))[0] == "7935"
    only = SigunguMatcher([_road_ref("O", "lg오피스텔", "좌동", road, type_code="OPST")])
    assert only.match_trade(_road_trade("좌동", "엘지", "대천로103번길", 61))[0] is None


@pytest.mark.parametrize("ours, api, no", [
    (2000, 2001, "7935"), (2000, 1999, "7935"),  # 1년 차는 신고 방식 차이
    (2000, 2002, None), (2000, 1998, None),
    (None, 1950, "7935"), (2000, " ", "7935"),  # 한쪽을 모르면 따지지 않는다
])
def test_준공_연도가_2년_이상_다르면_도로명_짝이_아니다(ours, api, no):
    m = SigunguMatcher([_road_ref("7935", "lg", "좌동", ("대천로103번길", 61, 0), ours)])
    assert m.match_trade(_road_trade("좌동", "엘지", "대천로103번길", 61, built=api))[0] == no


@pytest.mark.parametrize("ours, api, no", [
    ("현대3차", "현대산업2차", None), ("현대2차", "현대산업2차", "C"), ("현대", "현대산업2차", "C"),
    ("주공3단지", "좌동주공2단지", None), ("주공2단지", "좌동주공2단지", "C"),
    ("주공3단지", "주공아파트2차", "C"),  # 차와 단지는 서로 견주지 않는다
])
def test_차_단지_번호가_다르면_도로명_짝이_아니다(ours, api, no):
    m = SigunguMatcher([_road_ref("C", ours, "좌동", ("양운로", 10, 0))])
    assert m.match_trade(_road_trade("좌동", api, "양운로", 10))[0] == no


def test_이름과_도로명이_다른_단지를_가리키면_안_붙인다():
    """권선동 벽산 — 이름은 권중로 158 의 벽산, 주소는 권중로 99 의 벽산한성."""
    m = SigunguMatcher([
        _road_ref("1754", "벽산", "권선동", ("권중로", 158, 0), 1996),
        _road_ref("1755", "벽산한성", "권선동", ("권중로", 99, 0), 1995),
    ])
    assert m.match_trade(_road_trade("권선동", "벽산", "권중로", 99, built=1995)) == (None, "conflict")
    assert m.match_trade(_road_trade("권선동", "벽산", "권중로", 158, built=1996)) == ("1754", "name")


@pytest.mark.parametrize("other", [
    [],  # 그 주소에 우리 단지 없음
    [("X", "한성", 1995), ("Y", "신한성", 1995)],  # 여럿
    [("X", "한성", 1990)],  # 준공 연도 검문
])
def test_도로명_쪽이_분명하지_않으면_이름_짝_그대로(other):
    refs = [_road_ref(no, name, "권선동", ("권중로", 99, 0), built) for no, name, built in other]
    m = SigunguMatcher([_road_ref("1754", "벽산", "권선동", ("권중로", 158, 0), 1995), *refs])
    assert m.match_trade(_road_trade("권선동", "벽산", "권중로", 99, built=1995)) == ("1754", "name")


@pytest.mark.parametrize("ours_road, ours_built, api_road, api_built, no", [
    (("현암로", 112, 0), 1998, ("용구대로2801번길", 17), 1997, None),  # 주소도 연도도 다름
    (("현암로", 112, 0), 1998, ("용구대로2801번길", 17), 1998, "109977"),  # 주소만 다름
    (("현암로", 112, 0), 1998, ("현암로", 112), 1997, "109977"),  # 연도만 다름
    (("현암로", 112, 0), 1998, ("현암로", 112), 1990, "109977"),
    (None, 1998, ("용구대로2801번길", 17), 1997, "109977"),  # 한쪽이라도 비면 따지지 않는다
    (("현암로", 112, 0), None, ("용구대로2801번길", 17), 1997, "109977"),
    (("현암로", 112, 0), 1998, (" ", 0), 1997, "109977"),
    (("현암로", 112, 0), 1998, ("용구대로2801번길", 17), " ", "109977"),
])
def test_이름_짝도_주소와_준공_연도가_둘_다_다르면_안_붙인다(ours_road, ours_built, api_road, api_built, no):
    """죽전동 벽산블루밍3단지 거래가 이름이 같은 19세대 벽산블루밍에 붙던 꼴(세션 581)."""
    m = SigunguMatcher([_road_ref("109977", "벽산블루밍", "죽전동", ours_road, ours_built)])
    trade = _road_trade("죽전동", "벽산블루밍3단지", *api_road, built=api_built)
    assert m.match_trade(trade) == (no, "name" if no else "conflict")


@pytest.mark.parametrize("name, bare", [
    ("현대6차(78~81,83,84,86,87동)", "현대6차"), ("역삼하나빌(주상복합)", "역삼하나빌"), ("LH뜨란채아파트", "lh뜨란채"),
    ("(임대)", ""), ("", ""), (None, ""),
])
def test_괄호째_뗀_이름(name, bare):
    assert bare_name(name) == bare


@pytest.mark.parametrize("hidden_name, hidden_dong, hidden_road, no", [
    ("현대6,7차", "압구정동", None, None),  # 진짜 단지의 도로명 주소가 비어 있다 — 60세대도 안 되는 옆 건물에 붙던 꼴
    ("압구정현대6,7차", "압구정동", None, None),  # 앞에 붙은 동 이름은 떼고 견준다
    ("한양6,7차", "압구정동", None, "27498"),  # 주소가 비었어도 이름이 다르면 상관없다
    ("현대6,7차", "신사동", None, "27498"),  # 다른 법정동
    ("현대6,7차", "압구정동", ("압구정로", 301, 0), "27498"),  # 주소를 아는데 다른 곳이다
])
def test_주소가_빈_같은_이름_단지가_있으면_도로명만으로는_안_붙인다(hidden_name, hidden_dong, hidden_road, no):
    """압구정로 201 — 정부는 한 지번에 도로명 하나라 현대6차 거래가 현대65동 주소로 온다."""
    m = SigunguMatcher([
        _road_ref("27498", "현대65동대림아크로빌", "압구정동", ("압구정로", 201, 0), 1979),
        _road_ref("724", hidden_name, hidden_dong, hidden_road, 1978, type_code="JGC"),
        _road_ref("3", "미성2차", "압구정동", ("압구정로29길", 57, 0), 1987),
    ])
    trade = _road_trade("압구정동", "현대6차(78~81,83,84,86,87동)", "압구정로", 201, built=1979)
    assert m.match_trade(trade) == (no, "road" if no else "unmatched")


@pytest.mark.parametrize("api_built, neighbor, no", [
    (1994, "신음금류", None),  # 1년 차 + 동 이름을 떼면 똑같은 이웃
    (1995, "신음금류", "114170"),  # 준공 연도가 같으면 붙는다
    (1994, "신음금강", "114170"),  # 이웃 이름이 다르면 붙는다
    (1994, "신음금류2차", "114170"),  # 번호까지 같아야 똑같은 이름이다
])
def test_준공이_1년_다르고_이름이_똑같은_이웃이_있으면_안_붙인다(api_built, neighbor, no):
    m = SigunguMatcher([
        _road_ref("114170", "신음금류3차", "신음동", ("시청2길", 30, 0), 1995),
        _road_ref("4285", neighbor, "신음동", ("시청2길", 40, 0), 1994),
    ])
    assert m.match_trade(_road_trade("신음동", "금류", "시청2길", 30, built=api_built))[0] == no


def test_고른_단지_이름도_똑같으면_1년_차여도_붙는다():
    m = SigunguMatcher([
        _road_ref("A", "신음금류", "신음동", ("시청2길", 30, 0), 1995),
        _road_ref("B", "신음동금류아파트", "신음동", ("시청2길", 40, 0), 1994),
        _road_ref("C", "신음금류", "신음동", ("시청2길", 50, 0), 1994),
    ])
    assert m.match_trade(_road_trade("신음동", "금류", "시청2길", 30, built=1994)) == ("A", "road")


def test_이름이_번호뿐이면_주소가_빈_이웃과_같은_이름으로_치지_않는다():
    """번호를 떼면 둘 다 빈 글자가 된다 — 빈 글자끼리 같다고 막으면 안 된다."""
    m = SigunguMatcher([
        _road_ref("A", "가람", "좌동", ("대천로", 10, 0), 2000),
        _road_ref("B", "2차", "좌동", None, 2000),
    ])
    assert m.match_trade(_road_trade("좌동", "101", "대천로", 10)) == ("A", "road")


def test_이름_짝이_있으면_주소가_빈_이웃이_있어도_서로_다름은_그대로():
    """㉮㉯ 는 도로명으로만 붙는 짝에만 — 서로 다름이 이름 짝으로 되살아나면 안 된다."""
    m = SigunguMatcher([
        _road_ref("1754", "벽산", "권선동", None, 1996),
        _road_ref("1755", "벽산한성", "권선동", ("권중로", 99, 0), 1995),
    ])
    assert m.match_trade(_road_trade("권선동", "벽산", "권중로", 99, built=1995)) == (None, "conflict")


def test_이름은_같고_도로명이나_연도가_다른_거래가_잇달아_와도_각자_맞는_답():
    m = SigunguMatcher([
        _road_ref("5360", "우산2단지", "문흥동", ("면앙로31번길", 10, 0), 1990),
        _road_ref("5333", "우산1단지", "문흥동", ("면앙로31번길", 7, 0), 1989),
    ])
    asked = [(10, 1990), (7, 1989), (8, 1989), (7, 1995), (10, 1990)]
    got = [m.match_trade(_road_trade("문흥동", "주공", "면앙로31번길", n, built=y))[0] for n, y in asked]
    assert got == ["5360", "5333", None, None, "5360"]


def test_두_집계가_도로명으로도_붙이고_갈래는_한_번만_센다():
    m = SigunguMatcher([
        _road_ref("7935", "lg", "좌동", ("대천로103번길", 61, 0), 1996),
        _road_ref("1754", "벽산", "좌동", ("권중로", 158, 0), 1996),
        _road_ref("1755", "벽산한성", "좌동", ("권중로", 99, 0), 1996),
    ])
    trades = [
        _road_trade("좌동", "엘지", "대천로103번길", 61, built=1996, amount="50,000"),
        _road_trade("좌동", "엘지", "대천로103번길", 61, built=1996, amount="52,000"),
        _road_trade("좌동", "엘지", "대천로103번길", 61, built=1996, amount="99,000", cancelled=True),
        _road_trade("좌동", "엘지", "대천로103번길", 61, built=1996, amount="0"),  # 가격을 못 읽은 거래는 갈래에도 안 센다
        _road_trade("좌동", "엘지", "대천로103번길", 61, built=1996, amount=" "),
        _road_trade("좌동", "벽산", "권중로", 158, built=1996, amount="30,000"),
        _road_trade("좌동", "벽산", "권중로", 99, built=1996, amount="70,000"),
        _road_trade("좌동", "모르는집", "모르는로", 1, built=1996),
        _road_trade("좌동", "모르는집", "모르는로", 1, built=1996),
        _road_trade("좌동", "모르는집", "모르는로", 1, built=1996),
    ]
    assert m.aggregate(trades) == {"7935": [50000, 52000], "1754": [30000]}
    assert m.aggregate_by_area(trades) == {"7935": {84: [50000, 52000]}, "1754": {84: [30000]}}
    assert m.match_counts == {"road": 2, "name": 1, "conflict": 1, "unmatched": 3}


def test_DB_의_도로명_주소와_준공일로_색인을_만든다(db):
    from db.models import Complex

    db.add(Complex(
        complex_no="7935", complex_name="LG", cortar_no="2635010700", cortar_address="부산시 해운대구 좌동",
        road_address="부산시 해운대구 대천로103번길 61", use_approve_ymd="199611", real_estate_type_code="APT",
    ))
    db.commit()
    m = SigunguMatcher.from_db(db, "26350")
    assert m.match_trade(_road_trade("좌동", "엘지", "대천로103번길", 61, built=1996)) == ("7935", "road")
    assert m.match_trade(_road_trade("좌동", "엘지", "대천로103번길", 61, built=1999)) == (None, "unmatched")

    db.add(Complex(
        complex_no="1", complex_name="엘지(임대)", cortar_no="2635010700", cortar_address="부산시 해운대구 좌동",
        real_estate_type_code="APT",
    ))
    db.commit()
    m = SigunguMatcher.from_db(db, "26350")  # 주소가 빈 '엘지' 가 생기면 도로명만으로는 못 정한다
    assert m.match_trade(_road_trade("좌동", "엘지", "대천로103번길", 61, built=1996)) == (None, "unmatched")
