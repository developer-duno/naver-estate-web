"""미분양 응답·목록·추이가 VIEW 의 묶음 값으로 나가는지 — API 까지 한 줄기 (세션 599)

재료는 줄 값과 묶음 값이 다르다. 묶음의 카드가 아닌 줄에는 눈에 띄는 값(수 999)을 넣어 새면 바로 보이게 한다.
실행: python -m pytest tests/test_mb_unsold_list.py -q
"""

from datetime import date

import pytest

from db import mb_bundle_units, mb_queries
from db.mb_models import Apartment, UnsoldHistory
from tests.mb_flat_view import add_bundle, drop_flat_view

FIELDS = ("unsold", "unsold_kind", "unsold_as_of", "unsold_hidden", "unsold_listed_as_of")
BLANK = (None, None, None, False, None)


def _add(db, id_, key, source=None, unsold=None, name=None, **kw):
    fields = dict(region="광주", gu="북구", dong="운암동", presale_stage="분양중", presale_type="민간분양")
    fields.update(kw)
    db.add(Apartment(id=id_, name=name or f"단지{id_}", complex_key=key, unsold_source=source, unsold=unsold, **fields))
    db.commit()


def _fields(row):
    return tuple(row[k] for k in FIELDS)


def _get(client, path, **params):
    res = client.get(path, params={"region": "광주", **params})
    assert res.status_code == 200, res.text
    return res.json()


def _everywhere(client, id_):
    """그 줄이 실리는 응답 다섯 곳의 미분양 칸"""
    lists = [("apartments", "apartments"), ("presale", "presale"), ("competition", "competition")]
    got = [_fields(x) for path, key in lists for x in _get(client, f"/api/mb/{path}")[key] if x["id"] == id_]
    return got + [_fields(client.get(f"/api/mb/{path}/{id_}").json()) for path in ("apartments", "presale")]


# ── 응답 다섯 곳 ──────────────────────────────────────────────


def test_row_number_does_not_leak_when_bundle_is_estimate(client, db):
    """줄은 청약홈 187 인데 묶음은 추정이 이김 → 어느 응답에도 187 이 없고 「미분양만」에서도 빠진다"""
    _add(db, "A1", "CK", "applyhome", 187, unsold_as_of=date(2026, 9, 22))
    add_bundle(db, "CK", ["A1"], source="kosis", unsold=40)
    assert _everywhere(client, "A1") == [BLANK] * 5
    assert _get(client, "/api/mb/unsold") == {"unsold": [], "total": 0}


def test_bundle_number_shows_on_every_member(client, db):
    """줄은 추정인데 묶음은 청약홈 5 → 구성원 줄마다 5 · 추가 모집 · 수가 같은 청약홈 구성원의 공고일"""
    _add(db, "A1", "CK", "kosis", 40, unsold_as_of=date(2026, 8, 1))
    _add(db, "A2", "CK", "applyhome", 5, unsold_as_of=date(2026, 9, 22))
    add_bundle(db, "CK", ["A2", "A1"], material="A1", source="applyhome", unsold=5)
    expected = (5, "recruit", "2026-09-22", False, None)
    assert _everywhere(client, "A1") == [expected] * 5
    assert _everywhere(client, "A2") == [expected] * 4  # 카드는 재료 줄(A1)이라 단지 목록에는 없다
    assert [x["id"] for x in _get(client, "/api/mb/unsold")["unsold"]] == ["A1"]


def test_expired_hidden_follows_view(client, db):
    """줄은 명단·빈칸 그대로인데 VIEW 가 만료로 답함 → 비공개 아님 · 「미분양만」에 없음"""
    _add(db, "A1", "CK", "govlist", None, unsold_listed_as_of=date(2026, 3, 31))
    add_bundle(db, "CK", ["A1"], source="govlist", hidden=False, listed_as_of=date(2026, 3, 31))
    assert _everywhere(client, "A1") == [(None, None, None, False, "2026-03-31")] * 5
    assert _get(client, "/api/mb/unsold")["total"] == 0


def test_hidden_bundle_shows_on_estimate_row(client, db):
    """줄은 추정 수인데 VIEW 가 비공개로 답함 → 비공개 · 명단 기준월 · 「미분양만」에 있음"""
    _add(db, "A1", "CK", "kosis", 40)
    add_bundle(db, "CK", ["A1"], source="govlist", hidden=True, listed_as_of=date(2026, 10, 31))
    assert _everywhere(client, "A1") == [(None, None, None, True, "2026-10-31")] * 5
    assert _get(client, "/api/mb/unsold")["total"] == 1


def test_officetel_row_inside_apartment_bundle_is_blank(client, db):
    """아파트 묶음에 섞인 (오) 줄은 구성원이 아니다 — 제 줄에 수가 있어도 빈칸, 카드도 아니다"""
    _add(db, "A1", "CK", "applyhome", 5)
    _add(db, "O1", "CK", "applyhome", 999, name="단지(오)")
    add_bundle(db, "CK", ["A1"], source="applyhome", unsold=5)
    assert _fields(client.get("/api/mb/apartments/O1").json()) == BLANK
    assert [x["id"] for x in _get(client, "/api/mb/apartments")["apartments"]] == ["A1"]


def test_officetel_only_bundle_card_outside_members(client, db):
    """(오)뿐인 묶음은 재료 줄이 VIEW 의 구성원에 없다 — 그래도 두 목록에 카드가 나오고 값은 묶음 값"""
    for id_ in ("O1", "O2"):
        _add(db, id_, "CK", "kosis", 999, name="단지(오)")
    add_bundle(db, "CK", ["O1"], material="O2", source="applyhome", unsold=7)
    for path, key in (("apartments", "apartments"), ("unsold", "unsold")):
        body = _get(client, f"/api/mb/{path}")
        assert ([(x["id"], x["unsold"]) for x in body[key]], body["total"]) == ([("O2", 7)], 1)


# ── 카드 묶기 ─────────────────────────────────────────────────


def test_cards_follow_bundle_not_name(client, db):
    """이름이 같은 두 블록은 카드 둘, 이름이 다른 회차 셋은 카드 하나(= 재료 줄)"""
    _add(db, "B1", "CK-1BL", name="한빛마을(1BL)")
    _add(db, "B2", "CK-2BL", name="한빛마을(2BL)")
    for id_, name in (("R1", "두빛(1차)"), ("R2", "두빛마을"), ("R3", "두빛 재공급")):
        _add(db, id_, "CK-R", name=name)
    add_bundle(db, "CK-1BL", ["B1"])
    add_bundle(db, "CK-2BL", ["B2"])
    add_bundle(db, "CK-R", ["R1", "R2", "R3"], material="R2")
    body = _get(client, "/api/mb/apartments")
    assert ([x["id"] for x in body["apartments"]], body["total"]) == (["R2", "B1", "B2"], 3)


def test_filter_applies_to_card_row(client, db):
    """구·검색어 조건은 카드 줄에 건다 — 카드가 아닌 줄만 맞으면 나오지 않는다"""
    _add(db, "A1", "CK", name="한빛마을", gu="북구")
    _add(db, "A2", "CK", name="두빛마을", gu="남구")
    add_bundle(db, "CK", ["A1", "A2"], material="A1")
    assert _get(client, "/api/mb/apartments", keyword="한빛", gu="북구")["total"] == 1
    assert _get(client, "/api/mb/apartments", keyword="두빛")["total"] == 0
    assert _get(client, "/api/mb/apartments", gu="남구")["total"] == 0


# ── 정렬 × 쪽 경계 ────────────────────────────────────────────

# id: (이름, 세대수, 분양가, 평당가, 보이는 수, 비공개) — 이름 차례와 id 차례가 다르고, 값마다 동률과 빈칸이 있다
CARDS = {
    "C1": ("마", 100, 500, 20, 5, False),
    "C2": ("라", 300, 500, 0, None, False),  # 평당가 0 = 빈 값
    "C3": ("다", None, 900, 10, 187, False),
    "C4": ("나", 300, None, None, 5, False),
    "C5": ("가", 50, 100, 20, None, False),
    "C6": ("바", 100, 900, 30, None, True),
    "C0": ("아", 999, 1, 1, None, True),  # 비공개 — 안 미루면 세대수·값싼순에서 맨 앞
}
ALL_ORDER = {
    "name_asc": "C5 C4 C3 C2 C1 C6 C0",
    "unsold_desc": "C3 C1 C4 C5 C2 C6 C0",
    "unsold_asc": "C1 C4 C3 C5 C2 C6 C0",
    "unsold_rate_desc": "C5 C4 C3 C2 C1 C6 C0",  # 화면에서 뺀 옛 키 — 단지명순
    "units_desc": "C0 C2 C4 C1 C6 C5 C3",
    "price_asc": "C0 C5 C1 C2 C3 C6 C4",
    "price_desc": "C3 C6 C1 C2 C5 C0 C4",
    "pp_asc": "C0 C3 C1 C5 C6 C2 C4",
    "pp_desc": "C6 C1 C5 C3 C0 C2 C4",
}
UNSOLD_ORDER = {
    "name_asc": "C4 C3 C1 C6 C0",
    "unsold_desc": "C3 C1 C4 C6 C0",
    "unsold_asc": "C1 C4 C3 C6 C0",
    "unsold_rate_desc": "C4 C3 C1 C6 C0",
    "units_desc": "C4 C1 C3 C0 C6",
    "price_asc": "C1 C3 C4 C0 C6",
    "price_desc": "C3 C1 C4 C6 C0",
    "pp_asc": "C3 C1 C4 C0 C6",
    "pp_desc": "C1 C3 C4 C6 C0",
}


def _add_cards(db):
    for id_, (name, units, price, pp, shown, hidden) in CARDS.items():
        # 카드 줄의 수는 묶음과 다르다(추정 700) · 카드가 아닌 줄은 이름·값이 모두 맨 앞에 올 것들
        _add(db, id_, f"CK-{id_}", "kosis", 700, name=name, units=units, presale_min_price=price, presale_pp=pp)
        _add(db, f"A{id_}", f"CK-{id_}", "applyhome", 999, name="가가", units=9999, presale_min_price=0, presale_pp=9999)
        add_bundle(db, f"CK-{id_}", [f"A{id_}", id_], material=id_, unsold=shown, hidden=hidden,
                   source="govlist" if hidden else "applyhome" if shown else "kosis")


@pytest.mark.parametrize("fetch, orders", [
    (mb_queries.get_apartments_page, ALL_ORDER),
    (mb_queries.get_unsold_by_region, UNSOLD_ORDER),
])
def test_sort_and_page_boundaries(db, fetch, orders):
    """정렬마다 정해진 차례이고, 동률이 쪽 경계에 걸려도 이어 붙이면 겹침·빠짐이 없다. 전체 수 = 카드 수"""
    _add_cards(db)
    for sort_by, order in orders.items():
        expected = order.split()
        for size in (1, 2, 3, 200):
            got = []
            for page in range(1, len(expected) // size + 2):
                rows, total = fetch(db, "광주", sort_by=sort_by, page=page, page_size=size)
                got += [a.id for a in rows]
                assert total == len(expected)
            assert got == expected, (sort_by, size)


# ── VIEW 를 못 읽을 때 ────────────────────────────────────────


def _age(sec):
    """마지막 성공과 마지막 시도를 sec 초 전으로 — 시계를 바꾸면 시험 서버가 멈춘다"""
    for k in ("loaded_at", "checked_at"):
        mb_bundle_units._state[k] -= sec


def _listed(db):
    _add(db, "A1", "CK", "govlist", 25)
    db.add(UnsoldHistory(apartment_id="A1", base_month="202609", unsold_count=25, recorded_at=date(2026, 10, 1)))
    db.commit()
    add_bundle(db, "CK", ["A1"], source="govlist", unsold=25, listed_as_of=date(2026, 10, 31))


def _assert_degraded(client):
    res = client.get("/api/mb/unsold", params={"region": "광주"})
    assert res.status_code == 503
    assert "미분양 자료를 잠시 읽지 못했습니다" in res.json()["detail"]
    assert 1 <= int(res.headers["Retry-After"]) <= 600
    assert "cache-control" not in res.headers
    body = _get(client, "/api/mb/apartments", sort_by="unsold_desc")
    assert (body["total"], [_fields(x) for x in body["apartments"]]) == (1, [BLANK])
    assert _fields(client.get("/api/mb/apartments/A1").json()) == BLANK
    assert client.get("/api/mb/unsold/A1/history").json()["items"] == []


def test_never_read_view_answers_503_not_empty_list(client, db):
    """성공한 적이 없으면 「미분양만」은 503 — 단지 목록·상세는 수 없이 200, 추이는 빈 목록"""
    _listed(db)
    drop_flat_view(db)
    _assert_degraded(client)


def test_failed_view_keeps_last_values_then_degrades(client, db):
    """읽은 적이 있으면 실패해도 마지막 값, 24시간을 넘기면 503"""
    _listed(db)
    assert _get(client, "/api/mb/unsold")["total"] == 1
    drop_flat_view(db)
    _age(600)
    body = _get(client, "/api/mb/unsold")
    assert [_fields(x) for x in body["unsold"]] == [(25, "listed", "2026-10-31", False, "2026-10-31")]
    assert len(client.get("/api/mb/unsold/A1/history").json()["items"]) == 1
    _age(24 * 3600)
    _assert_degraded(client)


# ── 추이 ──────────────────────────────────────────────────────


def _history(client, id_):
    return [(x["apartment_id"], x["unsold_count"]) for x in client.get(f"/api/mb/unsold/{id_}/history").json()["items"]]


def _add_point(db, id_, count):
    db.add(UnsoldHistory(apartment_id=id_, base_month="202609", unsold_count=count, recorded_at=date(2026, 10, 1)))
    db.commit()


def test_history_comes_from_the_one_listed_row(client, db):
    """묶음의 명단 수(25)를 낸 줄이 하나면 어느 구성원을 물어도 그 줄의 이력"""
    _add(db, "A1", "CK", "kosis", 25)  # 수만 같은 추정
    _add(db, "A2", "CK", "govlist", 25)
    _add(db, "A3", "CK", "govlist", 7)  # 수가 다른 명단
    _add(db, "O1", "CK", "govlist", 25, name="단지(오)")  # 구성원 아님
    for id_, n in (("A1", 101), ("A2", 102), ("A3", 103), ("O1", 104)):
        _add_point(db, id_, n)
    add_bundle(db, "CK", ["A1", "A2", "A3"], source="govlist", unsold=25)
    assert [_history(client, i) for i in ("A1", "A2", "A3")] == [[("A2", 102)]] * 3
    assert _history(client, "O1") == []


@pytest.mark.parametrize(
    "rows, source, unsold",
    [
        ([("govlist", 25), ("govlist", 25)], "govlist", 25),  # 후보 둘 — 어느 것인지 모른다
        ([("govlist", 7), ("kosis", 25)], "govlist", 25),  # 후보 없음
        ([("govlist", 25), ("kosis", 1)], "applyhome", 25),  # 묶음은 청약홈
        ([("govlist", 0), ("kosis", 1)], "govlist", 0),
    ],
)
def test_history_empty_when_unsure(client, db, rows, source, unsold):
    for i, (s, n) in enumerate(rows, 1):
        _add(db, f"A{i}", "CK", s, n)
        _add_point(db, f"A{i}", 100 + i)
    add_bundle(db, "CK", ["A1", "A2"], source=source, unsold=unsold)
    assert _history(client, "A1") == []


# ── 묻는 횟수 ─────────────────────────────────────────────────


def test_view_read_once_for_many_requests(client, db, monkeypatch):
    """요청이 이어져도 VIEW 는 10분에 한 번만 읽는다"""
    calls = []
    real = mb_bundle_units._read_bundles
    monkeypatch.setattr(mb_bundle_units, "_read_bundles", lambda s: calls.append(1) or real(s))
    _add_cards(db)
    for _ in range(3):
        _get(client, "/api/mb/apartments")
        _get(client, "/api/mb/unsold")
    assert len(calls) == 1
    assert mb_queries.count_apartments(db, region="광주") == len(CARDS)
