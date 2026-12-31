"""미분양 수·묶음 판정을 VIEW 에서 읽는지 (세션 599 · db/mb_bundle_units.py · db/mb_unsold_view.py)

재료는 모두 줄 값과 묶음 값이 다르다 — 같으면 줄을 읽어도 통과한다.
실행: python -m pytest tests/test_mb_unsold_view.py -q
"""

import threading
from datetime import date

import pytest

from db import mb_bundle_units
from db.mb_models import Apartment
from db.mb_unsold_view import UnsoldView, UnsoldViewUnavailable, card_rows, unsold_view
from tests.mb_flat_view import add_bundle, drop_flat_view, make_flat_view

BLANK = UnsoldView()


def _add(db, id_, key="CK", source=None, unsold=None, name=None, **kw):
    fields = dict(region="광주", gu="북구", dong="운암동")
    fields.update(kw)
    a = Apartment(id=id_, name=name or f"단지{id_}", complex_key=key, unsold_source=source, unsold=unsold, **fields)
    db.add(a)
    db.commit()
    return a


@pytest.fixture
def clock(monkeypatch):
    now = {"t": 1000.0}
    monkeypatch.setattr(mb_bundle_units.time, "monotonic", lambda: now["t"])
    return now


# ── 판정 — 줄 값이 아니라 묶음 값 ─────────────────────────────


@pytest.mark.parametrize(
    "source, unsold, hidden, listed_as_of, expected",
    [
        ("applyhome", 5, False, None, UnsoldView(5, "recruit", None)),
        ("applyhome", 1, False, None, UnsoldView(1, "recruit", None)),
        ("govlist", 25, False, date(2026, 10, 31),
         UnsoldView(25, "listed", date(2026, 10, 31), False, date(2026, 10, 31))),
        ("govlist", None, True, date(2026, 10, 31), UnsoldView(None, None, None, True, date(2026, 10, 31))),
        # 만료된 비공개 — 줄은 govlist·빈칸 그대로여도 VIEW 가 아니라고 답한다
        ("govlist", None, False, date(2026, 3, 31), UnsoldView(None, None, None, False, date(2026, 3, 31))),
        ("applyhome", 0, False, None, BLANK),
        ("govlist", 0, False, None, BLANK),
        ("applyhome", None, False, None, BLANK),
        ("kosis", 659, False, None, BLANK),
        ("hold", 6, False, None, BLANK),
        (None, 6, False, None, BLANK),
        ("새값", 6, False, None, BLANK),
    ],
)
@pytest.mark.parametrize("row", [("applyhome", 187), ("govlist", None), ("kosis", 40)])
def test_view_value_decides_not_row_value(db, row, source, unsold, hidden, listed_as_of, expected):
    """줄이 무엇이든(실제 수·비공개·추정) 묶음 값으로만 정해진다. 0 과 실제 자료가 아닌 출처는 빈칸"""
    a = _add(db, "A1", source=row[0], unsold=row[1])
    add_bundle(db, "CK", ["A1"], source=source, unsold=unsold, hidden=hidden, listed_as_of=listed_as_of)
    assert unsold_view(db, [a]) == {"A1": expected}


def test_all_members_share_bundle_value_and_outsider_is_blank(db):
    """구성원은 모두 같은 묶음 값 · 아파트 묶음에 섞인 (오) 줄(구성원 아님)과 VIEW 에 없는 줄은 빈칸"""
    rows = [_add(db, "A1", source="kosis", unsold=40), _add(db, "A2", source="applyhome", unsold=5),
            _add(db, "O1", source="applyhome", unsold=9, name="단지(오)"), _add(db, "N1", key="CK-없음", source="applyhome", unsold=9)]
    add_bundle(db, "CK", ["A2", "A1"], source="applyhome", unsold=5)
    shown = {i: v.shown for i, v in unsold_view(db, rows).items()}
    assert shown == {"A1": 5, "A2": 5, "O1": None, "N1": None}


def test_row_without_complex_key_uses_its_id(db):
    """묶음 열쇠가 빈 줄은 id 가 열쇠다(VIEW 의 COALESCE(complex_key, id))"""
    a = _add(db, "A1", key=None, source="kosis", unsold=40)
    add_bundle(db, "A1", ["A1"], source="govlist", unsold=3)
    assert unsold_view(db, [a])["A1"].shown == 3


def test_officetel_only_bundle_card_gets_value(db):
    """(오)뿐인 묶음은 VIEW 의 구성원이 대표 하나라 재료 줄(카드)이 빠져 있다 — 그 카드도 묶음 값을 받는다"""
    rows = [_add(db, i, source="kosis", unsold=1, name="단지(오)") for i in ("O1", "O2", "O3")]
    add_bundle(db, "CK", ["O1"], material="O2", source="applyhome", unsold=7)
    assert {i: v.shown for i, v in unsold_view(db, rows).items()} == {"O1": 7, "O2": 7, "O3": None}


# ── 청약홈 공고 기준일 ────────────────────────────────────────


def test_notice_date_is_newest_row_with_same_number(db, monkeypatch):
    """묶음 수와 같은 수를 가진 청약홈 구성원 가운데 가장 새 기준일(오늘 포함, 뒤는 뺌)"""
    monkeypatch.setattr(mb_bundle_units, "_today_kst", lambda: date(2026, 12, 4))
    a = _add(db, "A1", source="kosis", unsold=40, unsold_as_of=date(2026, 12, 3))  # 추정 줄의 날짜
    _add(db, "A2", source="applyhome", unsold=187, unsold_as_of=date(2026, 9, 22))
    _add(db, "A3", source="applyhome", unsold=187, unsold_as_of=date(2026, 12, 4))  # 답 = 오늘
    _add(db, "A4", source="applyhome", unsold=187, unsold_as_of=date(2026, 12, 5))  # 내일
    _add(db, "A5", source="applyhome", unsold=20, unsold_as_of=date(2026, 12, 2))  # 수가 다름
    _add(db, "O1", source="applyhome", unsold=187, unsold_as_of=date(2026, 12, 4), name="단지(오)")
    _add(db, "B1", key="CK-2", source="applyhome", unsold=187, unsold_as_of=date(2026, 12, 3))  # 다른 묶음
    add_bundle(db, "CK", ["A1", "A2", "A3", "A4", "A5"], source="applyhome", unsold=187)
    assert unsold_view(db, [a])["A1"] == UnsoldView(187, "recruit", date(2026, 12, 4))


def test_notice_date_blank_without_matching_member(db):
    """같은 수가 구성원 밖((오))이나 다른 수에만 있으면 기준일은 빈칸 — 수는 그대로"""
    a = _add(db, "A1", source="applyhome", unsold=20, unsold_as_of=date(2026, 9, 22))
    _add(db, "O1", source="applyhome", unsold=5, unsold_as_of=date(2026, 9, 22), name="단지(오)")
    add_bundle(db, "CK", ["A1"], source="applyhome", unsold=5)
    assert unsold_view(db, [a])["A1"] == UnsoldView(5, "recruit", None)


def test_listed_number_does_not_take_notice_date(db):
    """명단 수가 이긴 묶음의 기준일은 명단 기준월 — 수가 같은 청약홈 공고일이 섞이지 않는다"""
    a = _add(db, "A1", source="applyhome", unsold=25, unsold_as_of=date(2026, 11, 20))
    add_bundle(db, "CK", ["A1"], source="govlist", unsold=25, listed_as_of=date(2026, 10, 31))
    assert unsold_view(db, [a])["A1"].as_of == date(2026, 10, 31)


# ── 카드 줄 ───────────────────────────────────────────────────


def _card_ids(db, rows):
    return [r.id for r in card_rows(mb_bundle_units.current_bundles(db), rows)]


def test_card_is_material_row(db):
    """이름이 달라도 열쇠가 같으면 카드 하나(= 재료 줄), 이름이 같아도 열쇠가 다르면 카드 둘"""
    rows = [_add(db, "A1", name="한빛(1차)"), _add(db, "A2", name="두빛"), _add(db, "A3", name="세빛"),
            _add(db, "B1", key="CK-1BL", name="같은이름"), _add(db, "B2", key="CK-2BL", name="같은이름")]
    add_bundle(db, "CK", ["A1", "A2", "A3"], material="A2")
    add_bundle(db, "CK-1BL", ["B1"])
    add_bundle(db, "CK-2BL", ["B2"])
    assert _card_ids(db, rows) == ["A2", "B1", "B2"]


def test_degraded_card_groups_by_complex_key(db):
    """VIEW 를 읽은 적이 없으면 표의 열쇠로 묶고 (오) 아닌 것 → id 작은 것. 열쇠가 빈 줄은 저마다 한 장"""
    rows = [_add(db, "A0", name="단지(오)"), _add(db, "A3"), _add(db, "A2"),
            _add(db, "N1", key=None), _add(db, "N2", key=None)]
    assert _card_ids(db, rows) == ["A2", "N1", "N2"]


# ── 못 읽었을 때 ──────────────────────────────────────────────


def test_stale_bundles_kept_for_24_hours_then_blank(db, clock, caplog):
    """성공한 적이 있으면 24시간까지 마지막 값, 넘기면 빈칸, 다시 읽히면 새 값"""
    a = _add(db, "A1", source="kosis", unsold=40)
    add_bundle(db, "CK", ["A1"], source="applyhome", unsold=5)
    assert unsold_view(db, [a])["A1"].shown == 5
    drop_flat_view(db)

    with caplog.at_level("WARNING", logger="db.mb_bundle_units"):
        for _ in range(3):  # 10분에 한 번 — 600초 뒤 첫 요청만 다시 묻고 경고도 1줄
            clock["t"] = 1000.0 + 600
            assert unsold_view(db, [a])["A1"].shown == 5
    assert sum("미분양 VIEW 조회 실패" in r.getMessage() for r in caplog.records) == 1

    clock["t"] = 1000.0 + 24 * 3600
    assert unsold_view(db, [a])["A1"].shown == 5
    clock["t"] += 1
    assert unsold_view(db, [a])["A1"] == BLANK
    assert mb_bundle_units.current_bundles(db) is None

    make_flat_view(db)
    add_bundle(db, "CK", ["A1"], source="applyhome", unsold=6)
    assert unsold_view(db, [a])["A1"].shown == 6


def test_never_read_is_blank_and_retry_after_counts_down(db, clock):
    """성공한 적이 없으면 전부 빈칸 — 다시 묻는 때(30초 뒤)까지 남은 초를 알려 준다"""
    a = _add(db, "A1", source="applyhome", unsold=187)
    assert unsold_view(db, [a]) == {"A1": BLANK}
    clock["t"] += 10
    assert UnsoldViewUnavailable().retry_after == 20


@pytest.fixture
def view_reads(monkeypatch):
    """VIEW 읽기를 흉내 — answer 가 None 이면 실패. at = 읽은 시각들"""
    fake = {"answer": None, "at": []}

    def read(_db):
        fake["at"].append(mb_bundle_units.time.monotonic())
        if fake["answer"] is None:
            raise RuntimeError("못 읽음")
        return fake["answer"]

    monkeypatch.setattr(mb_bundle_units, "_read_bundles", read)
    return fake


def test_first_failure_is_retried_after_30_seconds(db, clock, view_reads):
    """부팅 직후 첫 읽기가 실패하면 30초 뒤 다시 읽는다 — 29초에는 안 읽는다"""
    assert mb_bundle_units.current_bundles(db) is None
    view_reads["answer"] = {"CK": "읽은 값"}
    clock["t"] = 1029.0
    assert mb_bundle_units.current_bundles(db) is None
    clock["t"] = 1031.0
    assert mb_bundle_units.current_bundles(db) == {"CK": "읽은 값"}
    assert view_reads["at"] == [1000.0, 1031.0]


def test_after_success_interval_stays_ten_minutes(db, clock, view_reads):
    """한 번 성공한 뒤에는 실패해도 10분 간격 그대로 — 24시간을 넘겨 강등된 뒤에도 같다"""
    view_reads["answer"] = {"CK": "읽은 값"}
    mb_bundle_units.current_bundles(db)
    view_reads["answer"] = None
    for t in (1031.0, 1599.0, 1600.0, 1631.0, 2199.0, 2200.0):
        clock["t"] = t
        assert mb_bundle_units.current_bundles(db) == {"CK": "읽은 값"}
    assert view_reads["at"] == [1000.0, 1600.0, 2200.0]

    for t in (90000.0, 90031.0, 90599.0, 90600.0):
        clock["t"] = t
        assert mb_bundle_units.current_bundles(db) is None
    assert view_reads["at"][3:] == [90000.0, 90600.0]
    assert UnsoldViewUnavailable().retry_after == 600


def test_failed_view_read_keeps_transaction_usable(db):
    """VIEW 조회가 실패해도 같은 세션의 뒤 조회가 된다(SAVEPOINT)"""
    a = _add(db, "A1")
    unsold_view(db, [a])
    assert db.get(Apartment, "A1") is not None


def test_first_read_makes_other_requests_wait(db, monkeypatch):
    """부팅 직후 두 요청이 겹치면 나중 요청은 첫 읽기를 기다린다 — 안 기다리면 강등(503)으로 답한다"""
    reading, finish, got = threading.Event(), threading.Event(), {}

    def slow_read(_db):
        reading.set()
        assert finish.wait(10)
        return {"CK": "읽은 값"}

    monkeypatch.setattr(mb_bundle_units, "_read_bundles", slow_read)

    def ask(name):
        got[name] = mb_bundle_units.current_bundles(db)

    first = threading.Thread(target=ask, args=("first",))
    first.start()
    assert reading.wait(10)
    second = threading.Thread(target=ask, args=("second",))
    second.start()
    second.join(0.2)
    waited = second.is_alive()
    finish.set()
    first.join(10)
    second.join(10)
    assert waited
    assert got == {"first": {"CK": "읽은 값"}, "second": {"CK": "읽은 값"}}


def test_waiting_for_first_read_has_limit(db, monkeypatch):
    """첫 읽기가 오래 걸리면 기다리던 요청은 상한(3초)까지만 기다리고 강등으로 답한다 — 연결을 쥔 채 줄 서지 않게"""
    assert mb_bundle_units._FIRST_WAIT_SEC == 3
    monkeypatch.setattr(mb_bundle_units, "_FIRST_WAIT_SEC", 0.1)
    reading, finish, got = threading.Event(), threading.Event(), {}

    def slow_read(_db):
        reading.set()
        assert finish.wait(30)
        return {"CK": "읽은 값"}

    monkeypatch.setattr(mb_bundle_units, "_read_bundles", slow_read)

    def ask(name):
        got[name] = mb_bundle_units.current_bundles(db)

    threads = [threading.Thread(target=ask, args=(name,)) for name in ("first", "second")]
    threads[0].start()
    assert reading.wait(10)
    threads[1].start()
    threads[1].join(5)
    answered_while_reading = dict(got)
    finish.set()
    for t in threads:
        t.join(10)
    assert answered_while_reading == {"second": None}
    assert got["first"] == mb_bundle_units.current_bundles(db) == {"CK": "읽은 값"}


def test_recheck_does_not_make_other_requests_wait(db, clock, monkeypatch):
    """10분 재확인 중에 온 요청은 기다리지 않고 직전 값을 받는다"""
    add_bundle(db, "CK", ["A1"], source="applyhome", unsold=5)
    before = mb_bundle_units.current_bundles(db)
    during = []

    def slow_read(_db):
        t = threading.Thread(target=lambda: during.append(mb_bundle_units.current_bundles(None)))
        t.start()
        t.join(10)
        return {}

    monkeypatch.setattr(mb_bundle_units, "_read_bundles", slow_read)
    clock["t"] += 600
    assert mb_bundle_units.current_bundles(db) == {}
    assert during == [before]
