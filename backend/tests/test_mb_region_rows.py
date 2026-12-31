"""지역 통계 응답의 틀린 줄 거르기 시험 (세션 596 · 지역 표의 틀린 줄을 숨기기로 한 결정 2026-12-31)

값은 운영 실측(2026-12-31 경기)에서 가져왔다: 옛 이름 줄 14,394 · 수원시와 네 구 14.
실행: python -m pytest tests/test_mb_region_rows.py -q
"""

from datetime import date

from db.mb_models import MBRegion
from routers.mb_region_rows import clean_region_rows


def _row(gu, population=None, households=None, unsold=None):
    return {"region": "경기", "gu": gu, "population": population, "households": households, "regional_unsold": unsold}


def _shown(rows):
    """(시군구, 미분양) 목록으로 줄여 본다"""
    return [(r["gu"], r["regional_unsold"]) for r in clean_region_rows(rows)]


def test_old_name_row_dropped_and_district_blanked():
    """옛 이름 줄은 빠지고, 시 줄의 값은 그대로, 구 줄의 미분양만 비운다(인구는 남는다)"""
    rows = [
        _row(None, 13780735, 6196934, 13001),
        _row("가평군", 61893, 33313, 869),
        _row("수원권선구", unsold=14394),
        _row("수원시", 1186417, 547367, 14),
        _row("수원시 권선구", 363510, 168366, 14),
    ]
    assert _shown(rows) == [(None, 13001), ("가평군", 869), ("수원시", 14), ("수원시 권선구", None)]
    assert clean_region_rows(rows)[-1]["population"] == 363510
    assert rows[-1]["regional_unsold"] == 14  # 받은 줄은 고치지 않는다


def test_old_name_without_pair_stays():
    """짝이 되는 「X시 Y구」 줄이 없으면 이름 꼴만 보고 빼지 않는다"""
    rows = [_row("수원권선구", unsold=14394), _row("수원시", 1186417, 547367, 14)]
    assert _shown(rows) == [("수원권선구", 14394), ("수원시", 14)]


def test_old_name_with_population_or_households_stays():
    """인구나 세대 가운데 하나라도 값이 있으면 남긴다"""
    pair = _row("수원시 권선구", 363510, 168366, 14)
    assert _shown([_row("수원권선구", population=1, unsold=5), pair])[0] == ("수원권선구", 5)
    assert _shown([_row("수원권선구", households=1, unsold=5), pair])[0] == ("수원권선구", 5)


def test_district_without_city_row_keeps_value():
    """시 줄이 없으면 구 줄의 값을 비우지 않는다 · 광역시의 구는 이 규칙과 무관"""
    rows = [_row("수원시 권선구", 363510, 168366, 14), _row("강남구", 550000, 230000, 3)]
    assert _shown(rows) == [("수원시 권선구", 14), ("강남구", 3)]


def test_district_keeps_value_when_city_has_none():
    """시 줄은 있는데 수가 빈칸이면 구 줄의 값을 비우지 않는다(둘 다 사라지지 않게) · 시 줄의 0 은 수가 있는 것"""
    rows = [_row("창원시", 990000, 440000, None), _row("창원시 성산구", 250000, 100000, 33)]
    assert _shown(rows) == [("창원시", None), ("창원시 성산구", 33)]
    rows[0]["regional_unsold"] = 0
    assert _shown(rows) == [("창원시", 0), ("창원시 성산구", None)]


def test_regions_api_applies_rule_before_gu_filter(client, db):
    """/api/mb/regions — 시도 전체와 구 하나만 고른 응답이 같은 값을 낸다(구만 고르면 시 줄이 안 와도 비운다)"""
    for gu, population, unsold in [
        ("수원권선구", None, 14394), ("수원시", 1186417, 14), ("수원시 권선구", 363510, 14),
    ]:
        db.add(MBRegion(region="경기", gu=gu, population=population, regional_unsold=unsold, recorded_at=date(2026, 10, 1)))
    db.commit()

    def get(**params):
        body = client.get("/api/mb/regions", params={"region": "경기", **params}).json()
        return [(r["gu"], r["regional_unsold"]) for r in body["regions"]], body["total"]

    assert get() == ([("수원시", 14), ("수원시 권선구", None)], 2)
    assert get(gu="수원시 권선구") == ([("수원시 권선구", None)], 1)
    assert get(gu="수원시") == ([("수원시", 14)], 1)
