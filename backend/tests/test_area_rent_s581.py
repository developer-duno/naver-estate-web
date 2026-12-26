"""단지 전세 카드·전세가율 = 정부 전세 신고 (세션 581).

사장님 결정 2026-12-26: 계산은 신규 계약만 · 갱신과 구분 없음은 목록·건수에만 · 전세가 매매 최저 이상이어도 숨기지 않는다
(「다 · 숫자와 사실 한 줄」) · 비로그인에도 공개. 59㎡ 의 신규 7 · 갱신 3 · 구분 없음 1 은 일부러 서로 다른 건수다.
"""
import pytest
from sqlalchemy import event

from db.area_price_queries import api_rent_deal, complex_area_fields, rent_rate_range
from db.models import Complex, ComplexAreaRentStat
from tests.test_area_price_b27 import M04, M05, M06, _add_6139, _month_before
from tests.test_area_price_range_b29 import (  # noqa: F401  (_detail_route = fixture)
    _add_rent,
    _d,
    _detail_route,
    _r,
    _t,
)


def _add_sales(db):
    """59㎡ 매매 = 중개 15,000·20,000·18,000 + 직거래 9,000(범위에서 빠짐) · 84㎡ 매매 없음."""
    from crawler.service_common import _upsert_area_stats

    _upsert_area_stats(db, "6139", M06, 59, [15000, 20000, 9000], trades=[
        _t(15000, M06, 3, 2), _t(20000, M06, 9, 11), _t(9000, M06, 4, 1, "직거래")])
    _upsert_area_stats(db, "6139", M05, 59, [18000], trades=[_t(18000, M05, 5, 7)])


def _add_rents(db):
    _add_rent(db, M06, 59, [
        _r(15000, M06, 2, 3), _r(16000, M06, 20, 5), _r(16000, M06, 7, 4), _r(17000, M06, 7, 9), _r(18000, M06, 11, 15),
        _r(5000, M06, 12, 6, "갱신"), _r(6000, M06, 13, 7, "갱신"),
    ])
    _add_rent(db, M05, 59, [
        _r(10000, M05, 2, 1), _r(12000, M05, 21, 2), _r(7000, M05, 9, 8, "갱신"), _r(9000, M05, 15, 3, None),
    ])
    _add_rent(db, "202001", 59, [_r(30000, "202001", 3, 1)])   # 6개월 밖
    _add_rent(db, M04, 84, [_r(20000, M04, 1, 5), _r(20001, M04, 2, 6)])
    _add_rent(db, M04, 42, [_r(8000, M04, 1, 5, "갱신")])


def _fields(db, rep=59):
    _add_6139(db, rep=rep)
    _add_sales(db)
    _add_rents(db)
    db.commit()
    return complex_area_fields(db, db.get(Complex, "6139"))


def test_신규만으로_합친_목록의_가운데_값과_전세가율(db):
    """달별 가운데 값의 평균이면 13,500 · 갱신을 섞으면 13,500 · 구분 없음을 섞으면 15,500 이라 각각 FAIL."""
    out = _fields(db)
    rent = out["area_rents"][0]
    assert (rent["area_m2"], rent["new_count"], rent["renew_count"], rent["unknown_count"]) == (59, 7, 3, 1)
    assert (rent["deposit_min"], rent["deposit_max"], rent["deposit_median"]) == (10000, 18000, 16000)
    # 16,000 ÷ 20,000 ~ 16,000 ÷ 15,000 — 100% 를 넘어도 그대로
    assert (rent["rate_min"], rent["rate_max"], rent["sale_low"], rent["sale_count"]) == (80.0, 106.7, 15000, 3)
    assert (out["jeonse_rate_min"], out["jeonse_rate_max"], out["rep_jeonse_new_count"]) == (80.0, 106.7, 7)
    assert out["area_price_range_source"].endswith(
        " · 전세가율 = 정부 신고 신규 전세 최근 6개월 가운데 값(같은 면적) ÷ 정부 실거래 최저~최고")


def test_목록은_계약일_내림차순이고_날짜_없는_신고는_뒤(db):
    _add_6139(db, rep=59)
    _add_rent(db, M06, 59, [_r(11000), _r(16000, M06, 7, 4), _r(17000, M06, 7, 9), _r(5000, M06, 20, 6, "갱신"), _r(9000, M06, 9, 3, None)])
    db.commit()
    deals = complex_area_fields(db, db.get(Complex, "6139"))["area_rents"][0]["deals"]
    assert deals == [
        {"deposit": 5000, "date": _d(M06, 20), "floor": 6, "kind": "갱신"},
        {"deposit": 9000, "date": _d(M06, 9), "floor": 3, "kind": None},
        {"deposit": 17000, "date": _d(M06, 7), "floor": 9, "kind": "신규"},
        {"deposit": 16000, "date": _d(M06, 7), "floor": 4, "kind": "신규"},
        {"deposit": 11000, "date": None, "floor": None, "kind": "신규"},
    ]


def test_짝수면_두_값_평균이고_같은_면적_매매가_없으면_전세가율_없음(db):
    rent = next(r for r in _fields(db)["area_rents"] if r["area_m2"] == 84)
    assert rent["deposit_median"] == 20000.5
    assert (rent["rate_min"], rent["rate_max"], rent["sale_low"], rent["sale_count"]) == (None, None, None, 0)


def test_갱신만_있는_면적은_보증금도_전세가율도_비움(db):
    """신규 0 — 갱신 8,000 을 신규처럼 쓰지 않는다."""
    out = _fields(db, rep=42)
    rent = out["area_rents"][0]
    assert (rent["area_m2"], rent["new_count"], rent["renew_count"], rent["unknown_count"]) == (42, 0, 1, 0)
    assert (rent["deposit_min"], rent["deposit_max"], rent["deposit_median"], rent["rate_min"]) == (None,) * 4
    assert (out["jeonse_rate_min"], out["jeonse_rate_max"], out["rep_jeonse_new_count"]) == (None, None, 0)
    assert "전세가율" not in out["area_price_range_source"]


def test_기준_달_신고는_넣고_한_달_앞은_뺀다(db):
    """매매와 같은 6개월 — 기준 달을 빼면 16,000 · 한 달 앞까지 넣으면 25,000 이라 각각 FAIL."""
    from crawler.metrics_helpers import _cutoff_month
    from db.area_price_queries import AREA_PRICE_MONTHS

    first = _cutoff_month(AREA_PRICE_MONTHS)
    _add_6139(db, rep=59)
    _add_rent(db, _month_before(first), 59, [_r(30000), _r(31000)])
    _add_rent(db, first, 59, [_r(20000)])
    _add_rent(db, M06, 59, [_r(16000)])
    db.commit()
    rent = complex_area_fields(db, db.get(Complex, "6139"))["area_rents"][0]
    assert (rent["new_count"], rent["deposit_min"], rent["deposit_max"], rent["deposit_median"]) == (2, 16000, 20000, 18000)


def test_대표_면적에만_신고가_없으면_다른_면적_값을_대표로_쓰지_않는다(db):
    _add_6139(db, rep=84)
    _add_sales(db)
    _add_rent(db, M06, 59, [_r(16000, M06, 2, 3)])
    db.commit()
    out = complex_area_fields(db, db.get(Complex, "6139"))
    assert (out["area_rents"][0]["area_m2"], out["area_rents"][0]["rate_min"]) == (59, 80.0)
    assert (out["jeonse_rate_min"], out["jeonse_rate_max"], out["rep_jeonse_new_count"]) == (None, None, 0)


def test_면적_순서는_대표_먼저_나머지는_신규_많은_순(db):
    assert [r["area_m2"] for r in _fields(db, rep=84)["area_rents"]] == [84, 59, 42]


def test_대표_면적이_없으면_대표_칸은_None(db):
    out = _fields(db, rep=None)
    assert (out["jeonse_rate_min"], out["rep_jeonse_new_count"], out["area_price_range_source"]) == (None, None, None)
    assert [r["area_m2"] for r in out["area_rents"]] == [59, 84, 42]


def test_전세_표는_단지당_한_번만_읽는다(db):
    _add_6139(db, rep=59)
    _add_rents(db)
    db.commit()
    c = db.get(Complex, "6139")
    seen = []
    engine = db.get_bind()

    def on_sql(conn, cursor, statement, *args):
        if "complex_area_rent_stats" in statement:
            seen.append(statement)

    event.listen(engine, "before_cursor_execute", on_sql)
    try:
        complex_area_fields(db, c)
    finally:
        event.remove(engine, "before_cursor_execute", on_sql)
    assert len(seen) == 1


@pytest.mark.parametrize(("deposit", "rng", "expected"), [
    (16000, (15000, 20000), (80.0, 106.7)),
    (15000, (15000, 20000), (75.0, 100.0)),      # 정확히 같으면 100.0
    (19999, (20000, 20001), (99.9, 99.9)),       # 참값 99.99… 를 100.0 으로 올리지 않는다
    (20001, (20000, 20000), (100.0, 100.0)),     # 100 이상이 100 미만으로 보이지 않는다
    (16000.5, (16000, 20000), (80.0, 100.0)),
    (None, (15000, 20000), None),
    (0, (15000, 20000), None),
    (16000, None, None),
    (16000, (0, 20000), None),
])
def test_전세가율_범위_계산(deposit, rng, expected):
    assert rent_rate_range(deposit, rng) == expected


@pytest.mark.parametrize(("raw", "expected"), [
    ({"p": 16000, "d": "2026-11-03", "f": 4, "t": "신규"},
     {"deposit": 16000, "date": "2026-11-03", "floor": 4, "kind": "신규"}),
    ({"p": "1억", "d": "2026-11-03", "f": 4, "t": "신규"}, None),
    ({"p": 16000, "d": 5, "f": "b1", "t": ["신규"]}, {"deposit": 16000, "date": None, "floor": None, "kind": None}),
    ("글자", None),
    (None, None),
])
def test_깨진_신고_한_건(raw, expected):
    assert api_rent_deal(raw) == expected


@pytest.mark.parametrize(("deposits_new", "deals", "median_", "counts"), [
    # 신고 목록이 비었으면 보증금 목록·저장된 건수로 — 못 읽는 보증금만 버린다
    ([16000, "깨짐", None, 18000], None, 17000, (2, 3, 1)),
    ("글자", {"p": 1}, None, (0, 3, 1)),
    # 읽히는 신고가 하나라도 있으면 그 목록에서 센다(목록과 건수가 늘 맞게)
    ([99999], ["x", {"p": 15000, "t": "신규"}, {"t": "신규"}], 15000, (1, 0, 0)),
])
def test_깨진_줄이_있어도_상세가_200(client, db, _detail_route, deposits_new, deals, median_, counts):  # noqa: F811
    _add_6139(db, rep=59)
    _add_sales(db)
    db.add(ComplexAreaRentStat(complex_no="6139", base_month=M06, area_m2=59, new_count=7, renew_count=3,
                               unknown_count=1, deposits_new=deposits_new, deals=deals))
    db.commit()
    res = client.get("/api/complexes/6139")
    assert res.status_code == 200
    rent = res.json()["area_rents"][0]
    assert rent["deposit_median"] == median_
    assert (rent["new_count"], rent["renew_count"], rent["unknown_count"]) == counts


def test_비로그인도_전세_칸과_출처가_로그인과_같다(client, db, approved_headers, _detail_route):  # noqa: F811
    """사장님 결정 「모든 손님에게 공개」 — 매물 수 같은 네이버 칸은 계속 걷어낸다."""
    _fields(db)
    anon = client.get("/api/complexes/6139").json()
    auth = client.get("/api/complexes/6139", headers=approved_headers).json()
    for key in ("area_rents", "jeonse_rate_min", "jeonse_rate_max", "rep_jeonse_new_count", "area_price_range_source"):
        assert anon[key] == auth[key], key
    assert (anon["jeonse_rate_max"], anon["rep_jeonse_new_count"], len(anon["area_rents"][0]["deals"])) == (106.7, 7, 11)
    assert "article_count" in auth and "article_count" not in anon
