"""추정 미분양 수(unsold_source='kosis') 가림 시험 (세션 596 · 👤 2026-12-31 결정 U1)

kosis 출처 값은 구 합계를 단지에 나눠 적은 추정이라 2u 는 이 수를 내지 않는다.
① 응답의 unsold·unsold_rate 는 null ② 「미분양만」 목록·전체 수에서 빠짐 ③ 정렬은 값 없음(맨 뒤) ④ 추이는 빈 목록.
출처 빈칸(NULL)은 추정이 아니다 — SQL 에서 NULL 행이 빠지지 않는지도 같이 본다.
실행: python -m pytest tests/test_mb_unsold_estimated.py -q
"""

from datetime import date

import pytest
from sqlalchemy import select

from db import mb_queries
from db.mb_models import Apartment, UnsoldHistory
from db.mb_query_helpers import _build_mb_order_clause, is_unsold_estimated

# ── 팩토리 ──────────────────────────────────────────────────


def _add(db, id_, name, source, unsold, rate=None, **kw):
    fields = dict(region="광주", gu="북구", dong="운암동", presale_stage="분양중", presale_type="민간분양")
    fields.update(kw)
    db.add(Apartment(id=id_, name=name, unsold_source=source, unsold=unsold, unsold_rate=rate, **fields))
    db.commit()


def _four(db):
    """추정·실제·비공개·출처 빈칸 네 단지 — 추정의 수와 률이 가장 크다(안 가리면 맨 앞에 온다)"""
    _add(db, "E1", "가추정", "kosis", 659, 33.6)
    _add(db, "R1", "나실제", "applyhome", 187, 12.5)
    _add(db, "H1", "다비공개", "govlist", None)
    _add(db, "B1", "라빈칸", None, 40, 20.0)


# ── 판정 함수 ───────────────────────────────────────────────


@pytest.mark.parametrize(
    "source, expected",
    [("kosis", True), ("applyhome", False), ("govlist", False), ("hold", False), (None, False)],
)
def test_is_unsold_estimated(source, expected):
    assert is_unsold_estimated(source) is expected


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
def test_every_response_hides_estimated_only(client, db, path, key):
    """단지를 싣는 응답 다섯 곳 모두: 추정은 null, 실제·빈칸 출처는 그대로, 비공개 표시는 지금 뜻 그대로"""
    _four(db)
    if key:
        got = {x["id"]: x for x in client.get(path).json()[key]}
    else:
        got = {i: client.get(path.format(id=i)).json() for i in ("E1", "R1", "H1", "B1")}
    shown = {i: (x["unsold"], x["unsold_rate"], x["unsold_hidden"]) for i, x in got.items()}
    assert shown == {
        "E1": (None, None, False),
        "R1": (187, 12.5, False),
        "H1": (None, None, True),
        "B1": (40, 20.0, False),
    }


# ── 「미분양만」 목록 ───────────────────────────────────────


def test_unsold_list_drops_estimated_from_rows_and_total(client, db):
    """추정 단지는 목록과 전체 수에서 빠지고, 실제·출처 빈칸·비공개는 남는다(비공개는 맨 뒤)"""
    _four(db)
    body = client.get("/api/mb/unsold", params={"region": "광주"}).json()
    assert [x["id"] for x in body["unsold"]] == ["R1", "B1", "H1"]
    assert body["total"] == 3


# ── 정렬 — 추정은 값 없음으로 맨 뒤 ─────────────────────────

SORT_CASES = [
    # 실제 0(Z1)은 값이 있는 것이라 추정보다 앞
    ("unsold_desc", ["R1", "B1", "Z1"]),
    ("unsold_asc", ["Z1", "B1", "R1"]),
    ("unsold_rate_desc", ["B1", "R1", "Z1"]),
]


def _six(db):
    """네 단지 + 실제 0(Z1) + 수가 작은 추정(E0) — 적은순에서도 안 가리면 추정이 앞으로 온다"""
    _four(db)
    _add(db, "Z1", "마영", "applyhome", 0, 0.0)
    _add(db, "E0", "바추정", "kosis", 5, 1.0)


@pytest.mark.parametrize("sort_by, head", SORT_CASES)
def test_python_sort_puts_estimated_last(db, sort_by, head):
    """파이썬 길(_sort_apartments) — 일반 단지 목록"""
    _six(db)
    rows, total = mb_queries.get_apartments_page(db, region="광주", sort_by=sort_by)
    ids = [a.id for a in rows]
    assert total == 6
    assert ids[:3] == head
    assert set(ids[3:]) == {"E0", "E1", "H1"}


@pytest.mark.parametrize("sort_by, head", SORT_CASES)
def test_sql_sort_puts_estimated_last(db, sort_by, head):
    """SQL 길(_build_mb_order_clause) — 운영이 쓰는 ORDER BY 를 직접 돌려 같은 차례인지 본다"""
    _six(db)
    ids = list(db.scalars(select(Apartment.id).order_by(_build_mb_order_clause(sort_by), Apartment.id)))
    assert ids == head + ["E0", "E1", "H1"]


# ── 추이 ────────────────────────────────────────────────────


@pytest.mark.parametrize("source, months", [("kosis", []), ("applyhome", ["202609"]), (None, ["202609"])])
def test_history_empty_only_for_estimated(client, db, source, months):
    """이력이 있어도 추정 단지는 빈 목록, 나머지는 그대로"""
    _add(db, "A1", "단지", source, 60)
    db.add(UnsoldHistory(apartment_id="A1", base_month="202609", unsold_count=60, recorded_at=date(2026, 10, 1)))
    db.commit()
    body = client.get("/api/mb/unsold/A1/history").json()
    assert [x["base_month"] for x in body["items"]] == months
