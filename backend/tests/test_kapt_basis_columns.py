"""K-apt 기본정보 다섯 칸(V079, 세션 583) — 뽑기 · 매칭 회차 저장 · 짝 변경 · /kapt 응답 · 마이그레이션.

외부 API 호출은 전부 가짜. 응답 보기 값은 단지 120761 의 실제 기본정보(2026-12-27)에서 가져왔다.
"""

import re
from pathlib import Path

import pytest
from sqlalchemy import Integer, Text

from crawler import service_kapt
from crawler.kapt_api import KaptApiError
from crawler.service_kapt import basis_extra_columns, match_kapt_complexes
from db.models import Complex, KaptComplexMap
from routers.complexes import _kapt_cost_cache

_V079 = (
    Path(__file__).resolve().parent.parent / "db" / "migrations" / "V079__kapt_complex_map_basis_columns.sql"
)
_BASIS = {
    "codeHallNm": "계단식", "kaptdaCnt": 120.0,
    "kaptBcompany": "SM상선", "kaptTel": "0415314033", "codeHeatNm": "개별난방",
    "doroJuso": "충청남도 아산시 배방읍 배방로 58-44", "kaptTopFloor": 27,
}
_SAVED = {
    "builder": "SM상선", "office_tel": "0415314033", "heat_type": "개별난방",
    "road_address": "충청남도 아산시 배방읍 배방로 58-44", "top_floor": 27,
}
_ALL_NONE = {"builder": None, "office_tel": None, "heat_type": None, "road_address": None, "top_floor": None}


@pytest.fixture(autouse=True)
def _clear_kapt_cache():
    """/kapt 응답 캐시는 모듈 전역이라 시험마다 비운다(test_kapt.py 와 같은 까닭)."""
    _kapt_cost_cache._store.clear()
    yield
    _kapt_cost_cache._store.clear()


def _add_complex(db):
    db.add(Complex(
        complex_no="1001", complex_name="배방시험단지", cortar_no="1111011800",
        real_estate_type_code="APT", total_household_count=120,
    ))
    db.commit()


def _run_match(monkeypatch, basis, code="A_NEW"):
    """목록 1건 + 기본정보 하나로 매칭 회차를 돌린다. basis 가 예외면 던진다."""
    def fake_basis(_code):
        if isinstance(basis, Exception):
            raise basis
        return basis

    rows = [{"kaptCode": code, "kaptName": "배방시험단지", "bjdCode": "1111011800"}]
    monkeypatch.setattr(service_kapt, "_fetch_all_kapt", lambda *a, **k: (rows, True))
    monkeypatch.setattr(service_kapt, "fetch_apt_basis_info", fake_basis)
    return match_kapt_complexes()


def _saved(db) -> dict:
    db.expire_all()
    row = db.query(KaptComplexMap).one()
    return {col: getattr(row, col) for col in _ALL_NONE}


# ── 뽑기 함수 ──


def test_extract_all_five_columns():
    """실제 응답 보기에서 다섯 칸이 각각 제 응답 칸에서 온다."""
    assert basis_extra_columns(_BASIS) == _SAVED


@pytest.mark.parametrize("basis", [None, {}, {"codeHallNm": "계단식"}])
def test_extract_missing_basis_gives_all_five_none(basis):
    """응답이 없거나 칸이 없어도 다섯 칸이 모두 None 으로 온다(칸이 빠지면 옛 값이 남는다)."""
    assert basis_extra_columns(basis) == _ALL_NONE


@pytest.mark.parametrize("column,key", [
    ("builder", "kaptBcompany"), ("office_tel", "kaptTel"),
    ("heat_type", "codeHeatNm"), ("road_address", "doroJuso"),
])
@pytest.mark.parametrize("raw,expected", [
    ("  값 하나  ", "값 하나"), ("", None), ("   ", None), ("-", None), (" - ", None),
    ("0", None), (" 0 ", None), (None, None), (0, None),
])
def test_extract_text_rules(column, key, raw, expected):
    """글자 칸 넷 모두 같은 규칙 — 앞뒤 공백 제거, 빈 글자·"-"·"0"·None 은 None."""
    assert basis_extra_columns({key: raw}) == {**_ALL_NONE, column: expected}


@pytest.mark.parametrize("raw", ["041-531-4033", "관리실 041)531-4033 / 내선 2", "02-0000-0000"])
def test_extract_phone_keeps_original_text(raw):
    """전화번호는 다른 글이 섞여도 원문 그대로 — 숫자만 뽑거나 버리지 않는다."""
    assert basis_extra_columns({"kaptTel": raw})["office_tel"] == raw


@pytest.mark.parametrize("raw,expected", [
    (27, 27), (27.0, 27), ("27", 27), (" 27 ", 27), (1, 1), ("1", 1),
    (0, None), (0.0, None), ("0", None), (-3, None), (27.5, None), ("27.5", None), (0.5, None),
    ("", None), ("-", None), ("27층", None), (None, None),
    (float("nan"), None), (float("inf"), None),
    (200, 200), (201, None), (3_000_000_000, None),  # 정수 칸을 넘는 값이 그 단지 저장 전체를 깨지 않게
])
def test_extract_top_floor_rules(raw, expected):
    """층은 1~200 정수만 — 1층은 살리고 0·음수·소수·글자는 None."""
    floor = basis_extra_columns({"kaptTopFloor": raw})["top_floor"]
    assert floor == expected
    assert floor is None or type(floor) is int


# ── 매칭 회차 저장 ──


def test_match_run_saves_five_columns(db, monkeypatch):
    """회차를 돌리면 새 행에 다섯 칸이 저장되고, 기존 복도유형·세대수도 그대로 들어간다."""
    _add_complex(db)

    assert _run_match(monkeypatch, _BASIS)["matched"] == 1

    assert _saved(db) == _SAVED
    row = db.query(KaptComplexMap).one()
    assert (row.corridor_type, row.kapt_household_count) == ("계단식", 120)


@pytest.mark.parametrize("old_code", ["A_OLD", "A_NEW"])
def test_match_run_overwrites_old_values_with_none(db, monkeypatch, old_code):
    """짝이 바뀌거나(A_OLD) 같은 짝의 새 응답에서 그 칸만 비면(A_NEW) 옛 값이 남지 않는다."""
    _add_complex(db)
    db.add(KaptComplexMap(complex_no="1001", kapt_code=old_code, kapt_name="옛이름", **_SAVED))
    db.commit()

    _run_match(monkeypatch, {**_BASIS, "kaptBcompany": "", "kaptTel": None, "kaptTopFloor": 0})

    assert db.query(KaptComplexMap).one().kapt_code == "A_NEW"
    assert _saved(db) == {**_SAVED, "builder": None, "office_tel": None, "top_floor": None}


@pytest.mark.parametrize("blank", [None, {}, {"kaptCode": None, "kaptTel": " ", "kaptdaCnt": None}])
def test_same_pair_with_blank_answer_keeps_old_values(db, monkeypatch, blank):
    """같은 짝인데 답이 통째로 비면 정부 답이 빈 것 — 연결·복도유형·다섯 칸을 그대로 두고 못 받은 수에 센다."""
    _add_complex(db)
    db.add(KaptComplexMap(complex_no="1001", kapt_code="A_NEW", corridor_type="복도식", **_SAVED))
    db.commit()

    assert _run_match(monkeypatch, blank)["basis_failed"] == 1

    assert _saved(db) == _SAVED
    assert db.query(KaptComplexMap).one().corridor_type == "복도식"


def test_blank_answer_does_not_keep_duplicate_holder(db, monkeypatch):
    """같은 코드를 쥔 옛 중복 행은 빈 답이어도 정리된다 — 두 단지가 한 관리사무소 전화를 보이지 않게."""
    _add_complex(db)
    for no in ("1001", "2002"):
        db.add(KaptComplexMap(complex_no=no, kapt_code="A_NEW", corridor_type="복도식", **_SAVED))
    # 정리가 도는 회차가 되게(못 받은 수 <= 연결 수) 제대로 답이 오는 단지 하나를 더한다
    db.add(Complex(
        complex_no="3003", complex_name="다른시험마을", cortar_no="1111011900",
        real_estate_type_code="APT", total_household_count=120,
    ))
    db.commit()
    rows = [
        {"kaptCode": "A_NEW", "kaptName": "배방시험단지", "bjdCode": "1111011800"},
        {"kaptCode": "B_NEW", "kaptName": "다른시험마을", "bjdCode": "1111011900"},
    ]
    monkeypatch.setattr(service_kapt, "_fetch_all_kapt", lambda *a, **k: (rows, True))
    monkeypatch.setattr(service_kapt, "fetch_apt_basis_info", lambda code: None if code == "A_NEW" else _BASIS)

    match_kapt_complexes()

    db.expire_all()
    assert {r.complex_no for r in db.query(KaptComplexMap)} == {"1001", "3003"}


def test_kapt_cache_is_one_hour():
    """짝이 바뀐 뒤 옛 단지 전화가 나가는 시간의 상한."""
    assert _kapt_cost_cache._ttl == 3600


def test_match_run_without_basis_item_clears_all_five(db, monkeypatch):
    """응답은 왔는데 item 이 없으면(None) 다섯 칸 모두 비운다 — corridor_type 과 같은 규칙."""
    _add_complex(db)
    db.add(KaptComplexMap(complex_no="1001", kapt_code="A_OLD", corridor_type="복도식", **_SAVED))
    db.commit()

    assert _run_match(monkeypatch, None)["matched"] == 1

    assert _saved(db) == _ALL_NONE
    assert db.query(KaptComplexMap).one().corridor_type is None


def test_match_run_basis_failure_keeps_old_values(db, monkeypatch):
    """기본정보 호출 **실패**는 빈 값이 아니다 — 저장된 다섯 칸을 건드리지 않는다."""
    _add_complex(db)
    db.add(KaptComplexMap(complex_no="1001", kapt_code="A_NEW", **_SAVED))
    db.commit()

    result = _run_match(monkeypatch, KaptApiError("오류 04", code="04", op="getAphusBassInfoV5"))

    assert result["basis_failed"] == 1
    assert _saved(db) == _SAVED


# ── /kapt 응답 ──


@pytest.mark.parametrize("stored", [_SAVED, {}])
def test_kapt_endpoint_returns_five_columns(db, client, stored):
    """비로그인 /kapt 응답에 다섯 칸이 같은 이름으로 온다 — 값이 없으면 칸은 있고 null."""
    _add_complex(db)
    db.add(KaptComplexMap(complex_no="1001", kapt_code="A_NEW", kapt_name="배방시험단지", **stored))
    db.commit()

    res = client.get("/api/complexes/1001/kapt")

    assert res.status_code == 200
    body = res.json()
    assert {col: body[col] for col in _ALL_NONE} == (stored or _ALL_NONE)


# ── 마이그레이션 V079 ──


def test_v079_sql_matches_orm_columns():
    """실행문이 멱등으로 더하는 칸·형이 ORM 과 같고, 되돌리기 DROP 은 주석에만 있다."""
    sql = _V079.read_text(encoding="utf-8")
    executable = "\n".join(line for line in sql.splitlines() if not line.startswith("--"))

    added = dict(re.findall(r"ADD COLUMN IF NOT EXISTS (\w+) (\w+)", executable))

    assert added == {
        "builder": "TEXT", "office_tel": "TEXT", "heat_type": "TEXT",
        "road_address": "TEXT", "top_floor": "INTEGER",
    }
    for name, sql_type in added.items():
        column = KaptComplexMap.__table__.c[name]
        assert column.nullable is True
        assert isinstance(column.type, Integer if sql_type == "INTEGER" else Text)
    assert "SET LOCAL lock_timeout = '5s';" in executable
    assert "NOT NULL" not in executable
    assert "DROP" not in executable
    assert "NOTIFY pgrst, 'reload schema';" in executable
    assert "운영 선행 적용 필수" in sql


@pytest.mark.parametrize(("raw", "shown"), [
    ("010-0123-4567", None), ("01001234567", None), ("011-012-3456", None), ("+82 10-0123-4567", None), ("관리소장 010 0123 4567", None),
    ("041-000-4033, 010-0123-4567", None), ("02-000-1234/010-0123-4567", None), ("0082-10-0123-4567", None),
    ("1670-0000(1234)", "1670-0000(1234)"), ("1688-0000 02-000-0000", "1688-0000 02-000-0000"), ("1588-0000 1234", "1588-0000 1234"),
    ("0415314033", "0415314033"), ("02-1012-3456", "02-1012-3456"), ("1588-0000", "1588-0000"), ("031-010-1234", "031-010-1234"),
    ("0101", "0101"), ("", ""), (None, None),
])
def test_response_hides_mobile_numbers(raw, shown):
    """개인 휴대전화로 보이는 번호는 응답에 싣지 않는다 — 사무실 번호·짧은 글은 원문 그대로(세션 584)."""
    from types import SimpleNamespace

    from routers.estate_serializers import kapt_cost_to_dict

    m = SimpleNamespace(kapt_code="A1", kapt_name="n", corridor_type=None, builder=None, office_tel=raw,
                        heat_type=None, road_address=None, top_floor=None)
    assert kapt_cost_to_dict(None, m)["office_tel"] == shown
