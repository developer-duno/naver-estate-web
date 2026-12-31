"""세션 482 PR 1b — 소비자 단지 화면용 공개 API 두 가지(B1 공개 가격 기록 · B2 지역 흐름).

인증 없이 200 · 네이버 재료 칸 0 · 직거래 제외 규칙은 그래프 정부 줄과 같은 gov_month_range.
실행: python -m pytest tests/test_public_history_s482.py -q
"""
from decimal import Decimal

from crawler.metrics_helpers import _cutoff_month
from db.area_price_queries import gov_month_range
from db.models import Complex, ComplexAreaTradeStat, RegionStats
from db.price_queries import BASELINE_MONTHS
from db.public_complex_queries import public_price_history

NO = "S482"
B1_KEYS = {"area_m2", "months", "two_year", "basis", "trades"}
B1_MONTH_KEYS = {"month", "trade_count", "price_min", "price_max", "price_median"}
B2_KEYS = {"region_code", "region_name", "source", "items"}


def _month_shift(ym: str, delta: int) -> str:
    total = int(ym[:4]) * 12 + int(ym[4:]) - 1 + delta
    y, m0 = divmod(total, 12)
    return f"{y:04d}{m0 + 1:02d}"


CUTOFF = _cutoff_month(BASELINE_MONTHS)          # 24개월 창의 첫 달(포함)
BEFORE = _month_shift(CUTOFF, -1)                # 25개월 전 달(제외)


def _complex(db, no=NO, rep=59, cortar="3020012300"):
    db.add(Complex(complex_no=no, complex_name="공개기록단지", sido="대전", sigungu="유성구",
                   cortar_no=cortar, rep_area_m2=rep))
    db.commit()


def _stat(db, month, area=59, prices=(15700, 18000), trades=None, no=NO):
    prices = sorted(prices)
    db.add(ComplexAreaTradeStat(
        complex_no=no, base_month=month, area_m2=area, trade_count=len(prices),
        price_median=prices[len(prices) // 2], price_min=prices[0], price_max=prices[-1],
        prices=list(prices), trades=trades or [],
    ))
    db.commit()


# ── 순수 함수 ──────────────────────────────────────────────────────────────


def test_gov_month_range_trades_있으면_직거래_빼고_세고_비면_저장값():
    trades = [{"p": 14000, "g": "직거래"}, {"p": 15700, "g": "중개거래"}, {"p": 18000, "g": "중개거래"}]
    assert gov_month_range(14000, 18000, trades, 3) == (15700, 18000, 2)
    assert gov_month_range(14000, 18000, [], 3) == (14000, 18000, 3)
    assert gov_month_range(14000, 14000, [{"p": 14000, "g": "직거래"}], 1) == (None, None, 0)


# ── B1 공개 가격 기록 ────────────────────────────────────────────────────────


def test_B1_비로그인_200_키_스냅샷_캐시_헤더(client, db):
    _complex(db)
    _stat(db, CUTOFF)
    res = client.get(f"/api/complexes/{NO}/public-price-history")
    assert res.status_code == 200
    assert res.headers["cache-control"] == "public, max-age=3600"
    body = res.json()
    assert set(body) == B1_KEYS
    assert body["area_m2"] == 59                                  # 면적 없으면 대표 면적
    assert set(body["months"][0]) == B1_MONTH_KEYS
    assert body["two_year"] == {"min": 15700, "max": 18000, "count": 2}
    assert "59㎡" in body["basis"] and "네이버" not in body["basis"]


def test_B1_직거래_제외(client, db):
    _complex(db)
    _stat(db, CUTOFF, prices=(14700, 15700, 18000), trades=[
        {"p": 14700, "d": f"{CUTOFF[:4]}-{CUTOFF[4:]}-03", "f": 3, "g": "직거래"},
        {"p": 15700, "d": f"{CUTOFF[:4]}-{CUTOFF[4:]}-10", "f": 7, "g": "중개거래"},
        {"p": 18000, "d": f"{CUTOFF[:4]}-{CUTOFF[4:]}-20", "f": 12, "g": "중개거래"},
    ])
    m = client.get(f"/api/complexes/{NO}/public-price-history").json()["months"][0]
    assert (m["price_min"], m["price_max"], m["trade_count"]) == (15700, 18000, 2)


def test_B1_직거래만_있던_달은_빠진다(client, db):
    _complex(db)
    _stat(db, CUTOFF, prices=(14000,), trades=[{"p": 14000, "g": "직거래"}])
    body = client.get(f"/api/complexes/{NO}/public-price-history").json()
    assert body["months"] == [] and body["two_year"] is None


def test_B1_24개월_경계_25개월_전_달_제외(client, db):
    _complex(db)
    _stat(db, BEFORE, prices=(10000, 30000))
    _stat(db, CUTOFF, prices=(15200, 18000))
    body = client.get(f"/api/complexes/{NO}/public-price-history").json()
    assert [m["month"] for m in body["months"]] == [CUTOFF]
    assert body["two_year"] == {"min": 15200, "max": 18000, "count": 2}


def test_B1_면적_지정과_다른_면적_분리(client, db):
    _complex(db)
    _stat(db, CUTOFF, area=59, prices=(15700, 18000))
    _stat(db, CUTOFF, area=84, prices=(22000, 23000))
    body = client.get(f"/api/complexes/{NO}/public-price-history?area_m2=84").json()
    assert body["area_m2"] == 84
    assert body["two_year"] == {"min": 22000, "max": 23000, "count": 2}


def test_B1_자료_없는_단지_200_빈_목록_대표면적도_없으면_area_None(client, db):
    _complex(db, rep=None)
    res = client.get(f"/api/complexes/{NO}/public-price-history")
    assert res.status_code == 200
    assert res.json() == {"area_m2": None, "months": [], "two_year": None, "basis": None, "trades": []}


def test_B1_없는_단지_404_캐시_헤더_없음(client, db):
    res = client.get("/api/complexes/NOPE482/public-price-history")
    assert res.status_code == 404
    assert "cache-control" not in res.headers


# ── B1 거래 하나하나(trades · 세션 600 층 건물) ─────────────────────────────────


def _deal(month, day, price, floor=5, direct=False):
    """저장 꼴 거래 한 건 {"p","d","f","g"}."""
    return {"p": price, "d": f"{month[:4]}-{month[4:]}-{day:02d}", "f": floor, "g": "직거래" if direct else "중개거래"}


def _api(month, day, price, floor=5, direct=False):
    """_deal 이 응답에 나올 꼴."""
    return {"price": price, "date": f"{month[:4]}-{month[4:]}-{day:02d}", "floor": floor, "direct": direct}


def _deal_month(db, month, deals, **kw):
    _stat(db, month, prices=[d["p"] for d in deals], trades=deals, **kw)


def _history(client, query=""):
    res = client.get(f"/api/complexes/{NO}/public-price-history{query}")
    assert res.status_code == 200
    return res.json()


def test_B1_거래목록_여러_달을_합쳐_최신순(client, db):
    # 달 2개 · 거래 5건 — 두 축이 다른 값. 저장 순서는 일부러 뒤섞는다.
    later = _month_shift(CUTOFF, 3)
    _complex(db)
    _deal_month(db, CUTOFF, [_deal(CUTOFF, 3, 15000, 2), _deal(CUTOFF, 21, 15500, 9)])
    _deal_month(db, later, [_deal(later, 7, 16000, 4), _deal(later, 25, 17000, 12), _deal(later, 7, 16500, -1)])
    body = _history(client)
    assert len(body["months"]) == 2
    assert body["trades"] == [
        _api(later, 25, 17000, 12), _api(later, 7, 16500, -1), _api(later, 7, 16000, 4),
        _api(CUTOFF, 21, 15500, 9), _api(CUTOFF, 3, 15000, 2),
    ]


def test_B1_직거래만_있던_달도_거래목록에는_있고_months_에는_없다(client, db):
    later = _month_shift(CUTOFF, 1)
    _complex(db)
    _deal_month(db, CUTOFF, [_deal(CUTOFF, 4, 14000, 3, direct=True), _deal(CUTOFF, 9, 14100, 6, direct=True)])
    _deal_month(db, later, [_deal(later, 2, 18000, 8)])
    body = _history(client)
    assert [m["month"] for m in body["months"]] == [later]
    assert body["two_year"] == {"min": 18000, "max": 18000, "count": 1}
    assert body["trades"] == [
        _api(later, 2, 18000, 8), _api(CUTOFF, 9, 14100, 6, direct=True), _api(CUTOFF, 4, 14000, 3, direct=True)]


def test_B1_거래목록_25개월_전_달과_다른_면적은_안_섞인다(client, db):
    _complex(db)
    _deal_month(db, BEFORE, [_deal(BEFORE, 5, 10000)])
    _deal_month(db, CUTOFF, [_deal(CUTOFF, 5, 15000), _deal(CUTOFF, 6, 15100)])
    _deal_month(db, CUTOFF, [_deal(CUTOFF, 7, 22000)], area=84)
    # 다른 단지의 같은 달·같은 면적 거래도 안 섞인다(단지 거르기를 빼면 33000 이 끼어든다).
    _deal_month(db, CUTOFF, [_deal(CUTOFF, 8, 33000)], no="S483")
    assert [t["price"] for t in _history(client)["trades"]] == [15100, 15000]
    assert [t["price"] for t in _history(client, "?area_m2=84")["trades"]] == [22000]


def test_B1_거래목록_깨진_줄은_버린다(client, db):
    # 한 건이 깨지면 그 거래만, 한 달 칸이 목록이 아니면 그 달만 버린다(500 이 나지 않는다).
    good = _deal(CUTOFF, 10, 15700, 7)
    _complex(db)
    _stat(db, CUTOFF, trades=["글자", None, {"p": None, "d": good["d"]}, {"p": -5}, good])
    # 숫자 하나가 든 달 — 목록으로 바꾸는 걸음을 빼면 여기서 500 이 난다(dict 는 열쇠 글자만 돌아 못 잡는다).
    _stat(db, _month_shift(CUTOFF, 1), trades=7)
    assert _history(client)["trades"] == [_api(CUTOFF, 10, 15700, 7)]


def test_B1_거래목록_600건도_안_잘린다(client, db):
    _complex(db)
    for i in range(3):
        month = _month_shift(CUTOFF, i)
        _deal_month(db, month, [_deal(month, n % 28 + 1, 15000 + n, n % 20 + 1) for n in range(200)])
    body = _history(client)
    assert (len(body["trades"]), len(body["months"]), body["two_year"]["count"]) == (600, 3, 600)


def test_B1_거래목록은_고를_때만_싣는다(db):
    _complex(db)
    _deal_month(db, CUTOFF, [_deal(CUTOFF, 5, 15000)])
    assert set(public_price_history(db, NO, 59)) == B1_KEYS - {"trades"}
    assert "trades" not in public_price_history(db, NO, None)
    assert public_price_history(db, NO, None, with_trades=True)["trades"] == []


def test_한눈에_보기_응답에는_거래목록이_없다(client, db):
    _complex(db, no="600")                                        # 이 주소는 숫자 단지 번호만 받는다
    _deal_month(db, CUTOFF, [_deal(CUTOFF, 5, 15000), _deal(CUTOFF, 6, 16000)], no="600")
    res = client.get("/api/complexes/600/public-summary")
    assert res.status_code == 200
    assert res.json()["area_ranges"][0]["recent24"] == {"min": 15000, "max": 16000, "count": 2}   # 거래는 읽었다
    assert "trades" not in res.text


# ── B2 지역 흐름 ─────────────────────────────────────────────────────────────


def _region(db, code, period, jeonse=None, sale=None):
    if jeonse is not None:
        db.add(RegionStats(region_code=code, period=period, stat_code="reb_apt_jeonse_ratio_median",
                           value=Decimal(str(jeonse)), source="A_2024_00073"))
    if sale is not None:
        db.add(RegionStats(region_code=code, period=period, stat_code="reb_apt_sale_price_median",
                           value=Decimal(str(sale)), source="A_2024_00062"))
    db.commit()


def test_B2_24줄_키_스냅샷_캐시_헤더(client, db):
    _complex(db)
    _region(db, "30200", BEFORE, jeonse=60.0, sale=30000)              # 창 밖 — 빠진다
    for i in range(24):
        _region(db, "30200", _month_shift(CUTOFF, i), jeonse=69.2 + i * 0.01, sale=40000 + i * 25)
    _region(db, "30100", CUTOFF, jeonse=50.0, sale=1)                  # 다른 지역 — 빠진다
    res = client.get(f"/api/complexes/{NO}/region-trend")
    assert res.status_code == 200
    assert res.headers["cache-control"] == "public, max-age=3600"
    body = res.json()
    assert set(body) == B2_KEYS
    assert (body["region_code"], body["region_name"]) == ("30200", "유성구")
    assert body["source"] == "한국부동산원 전국주택가격동향조사"
    assert len(body["items"]) == 24
    assert body["items"][0] == {"period": CUTOFF, "jeonse_ratio": 69.2, "sale_price_median": 40000}
    assert body["items"][-1]["sale_price_median"] == 40575


def test_B2_한_통계만_있는_달은_다른_칸_None(client, db):
    _complex(db)
    _region(db, "30200", CUTOFF, jeonse=69.5454)
    items = client.get(f"/api/complexes/{NO}/region-trend").json()["items"]
    assert items == [{"period": CUTOFF, "jeonse_ratio": 69.5454, "sale_price_median": None}]


def test_B2_지역_연결_없음_200_빈_목록(client, db):
    _complex(db, cortar=None)
    res = client.get(f"/api/complexes/{NO}/region-trend")
    assert res.status_code == 200
    body = res.json()
    assert set(body) == B2_KEYS and body["items"] == [] and body["region_code"] is None


def test_B2_세종은_시도_줄로(client, db):
    _complex(db, cortar="3611011000")
    _region(db, "36000", CUTOFF, jeonse=55.0, sale=35000)
    body = client.get(f"/api/complexes/{NO}/region-trend").json()
    assert body["region_name"] == "세종시"
    assert body["items"] == [{"period": CUTOFF, "jeonse_ratio": 55.0, "sale_price_median": 35000}]
