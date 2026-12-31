"""보이는 미분양 수 시험 (세션 596 · 👤 2026-12-31 결정 — 추정 수·0세대·미분양률은 내지 않는다)

실제 자료 출처(applyhome·govlist)이고 0 보다 큰 수만 낸다. kosis 는 구 합계를 나눈 추정, hold·빈칸·모르는 값은 입증되지 않은 수다.
① 응답의 unsold 는 null, unsold_rate 는 늘 null ② 수의 종류·기준일 칸 ③ 「미분양만」 목록·전체 수에서 빠짐
④ 정렬은 맨 뒤에 단지명순 ⑤ 추이는 govlist + 수 공개 단지만.
여기 단지는 모두 혼자인 묶음이다(VIEW 값 = 줄 값). 묶음 값과 줄 값이 다른 경우는 test_mb_unsold_view.py·test_mb_unsold_list.py.
실행: python -m pytest tests/test_mb_unsold_estimated.py -q
"""

from datetime import date

import pytest

from db import mb_queries
from db.mb_models import Apartment, UnsoldHistory
from db.mb_unsold_view import unsold_view
from tests.mb_flat_view import add_single

# ── 팩토리 ──────────────────────────────────────────────────


def _add(db, id_, name, source, unsold, rate=None, **kw):
    fields = dict(region="광주", gu="북구", dong="운암동", presale_stage="분양중", presale_type="민간분양")
    fields.update(kw)
    a = Apartment(id=id_, name=name, unsold_source=source, unsold=unsold, unsold_rate=rate, **fields)
    db.add(a)
    db.commit()
    add_single(db, a)
    return a


def _six(db):
    """추정·실제 둘·비공개·출처 빈칸·실제 0 — 추정과 빈칸의 수와 률이 가장 크다(안 가리면 맨 앞에 온다)"""
    _add(db, "E1", "가추정", "kosis", 659, 33.6, unsold_as_of=date(2026, 8, 1))
    _add(db, "R1", "나실제", "applyhome", 187, 12.5, unsold_as_of=date(2026, 9, 11))
    _add(db, "H1", "다비공개", "govlist", None, unsold_as_of=date(2026, 10, 31))
    _add(db, "G1", "라명단", "govlist", 25, 20.0)  # 기준일이 빈 명단
    _add(db, "B1", "마빈칸", None, 300, 30.0)
    _add(db, "Z1", "바영", "applyhome", 0, 0.0, unsold_as_of=date(2026, 7, 3))


# ── 판정 ────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "source, unsold, shown, kind",
    [
        ("applyhome", 187, 187, "recruit"),
        ("govlist", 25, 25, "listed"),
        ("applyhome", 1, 1, "recruit"),
        ("applyhome", 0, None, None),
        ("govlist", 0, None, None),
        ("applyhome", None, None, None),
        ("govlist", None, None, None),
        ("kosis", 659, None, None),
        ("hold", 5, None, None),
        (None, 5, None, None),
        ("새값", 5, None, None),
    ],
)
def test_visible_unsold_and_kind(db, source, unsold, shown, kind):
    view = unsold_view(db, [_add(db, "A1", "단지", source, unsold)])["A1"]
    assert (view.shown, view.kind) == (shown, kind)


# ── 응답 칸 ─────────────────────────────────────────────────


@pytest.mark.parametrize(
    "path, key",
    [
        ("/api/mb/apartments?region=광주", "apartments"),
        ("/api/mb/presale?region=광주", "presale"),
        ("/api/mb/competition?region=광주", "competition"),
        ("/api/mb/apartments/{id}", None),
        ("/api/mb/presale/{id}", None),
    ],
)
def test_every_response_shows_real_only(client, db, path, key):
    """단지를 싣는 응답 다섯 곳 모두: 추정·출처 빈칸·0 은 null, 실제 둘은 수·종류·기준일, 비공개 표시는 지금 뜻 그대로"""
    _six(db)
    if key:
        got = {x["id"]: x for x in client.get(path).json()[key]}
    else:
        got = {i: client.get(path.format(id=i)).json() for i in ("E1", "R1", "H1", "G1", "B1", "Z1")}
    keys = ("unsold", "unsold_kind", "unsold_as_of", "unsold_hidden")
    assert {i: tuple(x[k] for k in keys) for i, x in got.items()} == {
        "E1": (None, None, None, False),
        "R1": (187, "recruit", "2026-09-11", False),
        "H1": (None, None, None, True),
        "G1": (25, "listed", None, False),
        "B1": (None, None, None, False),
        "Z1": (None, None, None, False),
    }
    # 미분양률은 DB 에 값이 있어도 늘 null — 칸은 남는다
    assert [x["unsold_rate"] for x in got.values()] == [None] * 6


# ── 「미분양만」 목록 ───────────────────────────────────────


def test_unsold_list_keeps_real_and_hidden_only(client, db):
    """추정·출처 빈칸·0 은 목록과 전체 수에서 빠지고, 실제 둘과 비공개는 남는다(비공개는 맨 뒤에 단지명순)"""
    _six(db)
    _add(db, "H0", "하비공개", "govlist", None)  # id 는 H1 앞, 이름은 뒤
    body = client.get("/api/mb/unsold", params={"region": "광주"}).json()
    assert [x["id"] for x in body["unsold"]] == ["R1", "G1", "H1", "H0"]
    assert body["total"] == 4


# ── 정렬 — 수가 안 보이는 단지는 맨 뒤에 단지명순 ───────────────

NAME_TAIL = ["E1", "H1", "B1", "Z1", "E0"]  # 가 · 다 · 마 · 바 · 사 (id 순이면 B1 E0 E1 H1 Z1)
SORT_CASES = [
    # 같은 수(187)끼리는 id 순 그대로 — 이름순이면 R1(나)이 Q9(아)보다 앞이다
    ("unsold_desc", ["Q9", "R1", "G1", *NAME_TAIL]),
    ("unsold_asc", ["G1", "Q9", "R1", *NAME_TAIL]),
    # 화면에서 뺀 옛 정렬 키 — 단지명순으로 답한다
    ("unsold_rate_desc", ["E1", "R1", "H1", "G1", "B1", "Z1", "E0", "Q9"]),
]


def _eight(db):
    """여섯 단지 + 수가 작은 추정(E0, 적은순에서도 안 가리면 앞으로 온다) + 같은 수 단지(Q9)"""
    _six(db)
    _add(db, "E0", "사추정", "kosis", 5, 1.0)
    _add(db, "Q9", "아동률", "applyhome", 187, 1.0)


@pytest.mark.parametrize("sort_by, expected", SORT_CASES)
def test_sort_order(db, sort_by, expected):
    """일반 단지 목록의 차례"""
    _eight(db)
    rows, total = mb_queries.get_apartments_page(db, region="광주", sort_by=sort_by)
    assert total == 8
    assert [a.id for a in rows] == expected


@pytest.mark.parametrize("path", ["/api/mb/apartments", "/api/mb/unsold"])
def test_old_rate_sort_key_still_answers(client, db, path):
    """옛 주소에 남은 unsold_rate_desc 는 422 가 아니라 200"""
    _six(db)
    assert client.get(path, params={"region": "광주", "sort_by": "unsold_rate_desc"}).status_code == 200


def test_one_household_stays_in_list_and_history(client, db):
    """1세대도 미분양이다 — 「미분양만」 목록과 추이에서 빠지지 않는다"""
    _add(db, "A1", "단지", "govlist", 1)
    db.add(UnsoldHistory(apartment_id="A1", base_month="202609", unsold_count=1, recorded_at=date(2026, 10, 1)))
    db.commit()
    body = client.get("/api/mb/unsold", params={"region": "광주"}).json()
    assert [(x["id"], x["unsold"]) for x in body["unsold"]] == [("A1", 1)]
    assert [x["unsold_count"] for x in client.get("/api/mb/unsold/A1/history").json()["items"]] == [1]


# ── 추이 ────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "source, unsold, months",
    [
        ("govlist", 60, ["202609"]),
        ("govlist", 0, []),  # 0 은 미분양이 아니다
        ("govlist", None, []),
        ("applyhome", 60, []),  # 옛 추정 점이 남아 있다
        ("kosis", 60, []),
        (None, 60, []),
    ],
)
def test_history_only_for_published_govlist(client, db, source, unsold, months):
    """이력이 있어도 지자체 명단이 수를 공개한 단지만 점을 낸다"""
    _add(db, "A1", "단지", source, unsold)
    db.add(UnsoldHistory(apartment_id="A1", base_month="202609", unsold_count=60, recorded_at=date(2026, 10, 1)))
    db.commit()
    body = client.get("/api/mb/unsold/A1/history").json()
    assert [x["base_month"] for x in body["items"]] == months
