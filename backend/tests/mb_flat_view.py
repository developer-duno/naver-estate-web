"""시험용 VIEW `apartments_flat` — 미분양 레포의 VIEW 를 SQLite 표로 흉내 낸다 (세션 599)

읽는 칸만 둔다. `"memberIds"` 는 SQLite 에 배열이 없어 PostgreSQL 배열 글자 꼴 `{a,b}` 로 넣는다.
표와 묶음 기억은 시험마다 conftest `setup_db` 가 지운다. 줄을 넣을 때마다 기억을 비워 다음 읽기가 새로 본다.
"""

from sqlalchemy import text

from db import mb_bundle_units


def make_flat_view(db):
    db.execute(text(
        'CREATE TABLE IF NOT EXISTS apartments_flat (id TEXT, "complexKey" TEXT, "materialId" TEXT, units INTEGER, '
        'unsold INTEGER, "unsoldSource" TEXT, "unsoldListedHidden" BOOLEAN, "unsoldListedAsOf" DATE, "memberIds" TEXT)'
    ))
    db.commit()


def drop_flat_view(db):
    """VIEW 를 못 읽게 만든다(no such table). 기억은 그대로 둔다."""
    db.execute(text("DROP TABLE IF EXISTS apartments_flat"))
    db.commit()


def add_bundle(db, key, members, *, material=None, unsold=None, source=None, hidden=False, listed_as_of=None,
               units=None, member_ids="default"):
    """묶음 한 줄. members[0] = 대표 줄, material(기본 = 대표) = 재료 줄."""
    make_flat_view(db)
    db.execute(text(
        "INSERT INTO apartments_flat VALUES (:rep, :key, :mat, :units, :unsold, :source, :hidden, :listed, :members)"
    ), {
        "rep": members[0], "key": key, "mat": material or members[0], "units": units, "unsold": unsold,
        "source": source, "hidden": hidden, "listed": listed_as_of.isoformat() if listed_as_of else None,
        "members": "{" + ",".join(members) + "}" if member_ids == "default" else member_ids,
    })
    db.commit()
    mb_bundle_units._reset_cache()


def add_single(db, apt):
    """혼자인 단지 — VIEW 는 그 줄의 값을 그대로 낸다(명단 비공개는 유효 기간 안으로 본다)."""
    listed = apt.unsold_source == "govlist"
    add_bundle(
        db, apt.complex_key or apt.id, [apt.id], units=apt.units, unsold=apt.unsold, source=apt.unsold_source,
        hidden=listed and apt.unsold is None, listed_as_of=apt.unsold_listed_as_of if listed else None,
    )
