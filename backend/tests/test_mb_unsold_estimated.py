"""추정 미분양 수 가림 시험 (세션 596 · 👤 2026-12-31 결정 U1)

실제 자료 출처(applyhome·govlist)의 수만 낸다. kosis 는 구 합계를 나눈 추정, hold·빈칸·모르는 값은 입증되지 않은 수다.
① 응답의 unsold·unsold_rate 는 null ② 「미분양만」 목록·전체 수에서 빠짐 ③ 정렬은 값 없음(맨 뒤) ④ 추이는 govlist + 수 공개 단지만.
실행: python -m pytest tests/test_mb_unsold_estimated.py -q
"""

from datetime import date

import pytest
from sqlalchemy import select

from db import mb_queries
from db.mb_models import Apartment, UnsoldHistory
from db.mb_query_helpers import _build_mb_order_clause, is_unsold_real

# ── 팩토리 ──────────────────────────────────────────────────


def _add(db, id_, name, source, unsold, rate=None, **kw):
    fields = dict(region="광주", gu="북구", dong="운암동", presale_stage="분양중", presale_type="민간분양")
    fields.update(kw)
    db.add(Apartment(id=id_, name=name, unsold_source=source, unsold=unsold, unsold_rate=rate, **fields))
    db.commit()


def _five(db):
    """추정·실제 둘·비공개·출처 빈칸 — 추정과 빈칸의 수와 률이 가장 크다(안 가리면 맨 앞에 온다)"""
    _add(db, "E1", "가추정", "kosis", 659, 33.6)
    _add(db, "R1", "나실제", "applyhome", 187, 12.5)
    _add(db, "H1", "다비공개", "govlist", None)
    _add(db, "G1", "라명단", "govlist", 25, 20.0)
    _add(db, "B1", "마빈칸", None, 300, 30.0)


# ── 판정 함수 ───────────────────────────────────────────────


@pytest.mark.parametrize(
    "source, expected",
    [("applyhome", True), ("govlist", True), ("kosis", False), ("hold", False), (None, False), ("새값", False)],
)
def test_is_unsold_real(source, expected):
    assert is_unsold_real(source) is expected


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
    """단지를 싣는 응답 다섯 곳 모두: 추정·출처 빈칸은 null, 실제 둘은 그대로, 비공개 표시는 지금 뜻 그대로"""
    _five(db)
    if key:
        got = {x["id"]: x for x in client.get(path).json()[key]}
    else:
        got = {i: client.get(path.format(id=i)).json() for i in ("E1", "R1", "H1", "G1", "B1")}
    shown = {i: (x["unsold"], x["unsold_rate"], x["unsold_hidden"]) for i, x in got.items()}
    assert shown == {
        "E1": (None, None, False),
        "R1": (187, 12.5, False),
        "H1": (None, None, True),
        "G1": (25, 20.0, False),
        "B1": (None, None, False),
    }


# ── 「미분양만」 목록 ───────────────────────────────────────


def test_unsold_list_keeps_real_and_hidden_only(client, db):
    """추정·출처 빈칸은 목록과 전체 수에서 빠지고, 실제 둘과 비공개는 남는다(비공개는 맨 뒤)"""
    _five(db)
    body = client.get("/api/mb/unsold", params={"region": "광주"}).json()
    assert [x["id"] for x in body["unsold"]] == ["R1", "G1", "H1"]
    assert body["total"] == 3


# ── 정렬 — 가린 수는 값 없음으로 맨 뒤 ─────────────────────────

SORT_CASES = [
    # 실제 0(Z1)은 값이 있는 것이라 가린 단지보다 앞
    ("unsold_desc", ["R1", "G1", "Z1"]),
    ("unsold_asc", ["Z1", "G1", "R1"]),
    ("unsold_rate_desc", ["G1", "R1", "Z1"]),
]


def _seven(db):
    """다섯 단지 + 실제 0(Z1) + 수가 작은 추정(E0) — 적은순에서도 안 가리면 추정이 앞으로 온다"""
    _five(db)
    _add(db, "Z1", "바영", "applyhome", 0, 0.0)
    _add(db, "E0", "사추정", "kosis", 5, 1.0)


@pytest.mark.parametrize("sort_by, head", SORT_CASES)
def test_python_sort_puts_estimated_last(db, sort_by, head):
    """파이썬 길(_sort_apartments) — 일반 단지 목록"""
    _seven(db)
    rows, total = mb_queries.get_apartments_page(db, region="광주", sort_by=sort_by)
    ids = [a.id for a in rows]
    assert total == 7
    assert ids[:3] == head
    assert set(ids[3:]) == {"B1", "E0", "E1", "H1"}


@pytest.mark.parametrize("sort_by, head", SORT_CASES)
def test_sql_sort_puts_estimated_last(db, sort_by, head):
    """SQL 길(_build_mb_order_clause) — 운영이 쓰는 ORDER BY 를 직접 돌려 같은 차례인지 본다"""
    _seven(db)
    ids = list(db.scalars(select(Apartment.id).order_by(_build_mb_order_clause(sort_by), Apartment.id)))
    assert ids == head + ["B1", "E0", "E1", "H1"]


# ── 추이 ────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "source, unsold, months",
    [
        ("govlist", 60, ["202609"]),
        ("govlist", 0, ["202609"]),  # 0 도 공개된 수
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
