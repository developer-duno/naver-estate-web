"""정부 공시가격 파일 길 — 읽기(crawler/official_price_file.py)·저장(scripts/load_official_price_file.py)·예약에서 뺌 (세션 600)
실행: python -m pytest tests/test_official_price_file.py -v

시험 자료는 전부 팩토리로 만든 작은 CSV 다(진짜 파일을 읽지 않는다). 단지 수와 줄 수는 늘 다르게 만든다 —
같으면 둘을 뒤바꿔 세도 통과한다.
"""

import csv
import hashlib
import io
import os
import subprocess
import sys
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

import pytest

from crawler import official_price_file as opf
from db.models import Complex, ComplexOfficialPrice, CrawlJob
from scripts import load_official_price_file as loader
from tests.conftest import make_auth_headers
from utils import utcnow

_DONG = "1168010600"
_OTHER_DONG = "1168010700"
_MYEON = "4377032000"        # 읍·면 번호로만 적힌 우리 단지
_RI = "4377032099"           # 같은 면의 리(RI_CODE_MAP 에 없는 번호)
_OTHER_MYEON_RI = "4377033099"


# ── 팩토리 ──

def _ho(dong, code, name, ho, area, price, *, building="101동", year="2026", month="01") -> list[str]:
    """CSV 한 줄(21칸) — 진짜 파일의 칸 순서 그대로."""
    return [year, month, dong, "시험로 1", "시험도", "시험시", "", "시험동", "0", "1", "0", "", name,
            building, str(ho), area, str(price), code, "1", str(ho), "1000000000"]


def _hos(dong, code, name, count, *, area="84.9854", price=500_000_000, start=1) -> list[list[str]]:
    return [_ho(dong, code, name, start + i, area, price) for i in range(count)]


def _write(tmp_path, lines, *, header=None, **spec):
    """CSV 를 쓰고 그 파일과 딱 맞는 발표값을 함께 돌려준다. spec 으로 발표값을 어긋나게 만들 수 있다."""
    buf = io.StringIO()
    writer = csv.writer(buf, quoting=csv.QUOTE_ALL, lineterminator="\r\n")
    writer.writerow(header or opf.HEADER)
    writer.writerows(lines)
    data = buf.getvalue().encode("utf-8")
    path = tmp_path / "price.csv"
    path.write_bytes(data)
    values = {"year": "2026", "base_date": "20260101", "rows": len(lines),
              "sha256": hashlib.sha256(data).hexdigest().upper(), **spec}
    return path, opf.PriceFile(**values)


def _groups(tmp_path, lines) -> dict:
    return opf.read_file_groups(*_write(tmp_path, lines))


def _add_complex(db, complex_no, name, households, *, dong=_DONG):
    db.add(Complex(complex_no=complex_no, complex_name=name, cortar_no=dong,
                   real_estate_type_code="APT", total_household_count=households))
    db.commit()


def _add_stored(db, complex_no, *, area="84.99", price=400_000_000, code="1", year="2026"):
    db.add(ComplexOfficialPrice(
        complex_no=complex_no, stdr_year=year, prvuse_ar=Decimal(area), price_median=price, ho_count=9,
        aphus_code=code, aphus_nm="옛 이름", collected_at=utcnow() - timedelta(days=30),
    ))
    db.commit()


def _stored(db) -> dict:
    db.expire_all()
    return {(r.complex_no, r.stdr_year, str(r.prvuse_ar)): (r.price_median, r.ho_count)
            for r in db.query(ComplexOfficialPrice)}


def _run(db, tmp_path, lines, *, apply=False, delete_uncovered=False) -> int:
    path, spec = _write(tmp_path, lines)
    return loader.run(db, spec, opf.read_file_groups(path, spec), apply=apply, delete_uncovered=delete_uncovered)


# ── 1. 파일 읽기 ──

@pytest.mark.parametrize("raw, expected", [
    ("84.985", "84.99"),      # 5 는 올림 — 짝수 쪽 반올림이면 84.98
    ("59.9854", "59.99"), ("84.994", "84.99"), ("60", "60.00"), ("", None), ("없음", None),
])
def test_area_rounds_half_up(raw, expected):
    assert opf.round_area(raw) == expected


def test_same_rounded_area_becomes_one_row(tmp_path):
    """84.985 와 84.9871 은 한 평형(84.99)이다 — 반올림이 어긋나면 두 줄로 갈라진다."""
    groups = _groups(tmp_path, [
        _ho(_DONG, "7", "가나", 1, "84.985", 300), _ho(_DONG, "7", "가나", 2, "84.9871", 500),
        _ho(_DONG, "7", "가나", 3, "59.9", 200),
    ])
    assert groups[_DONG]["7"]["areas"] == [(Decimal("59.90"), 200, 1), (Decimal("84.99"), 400, 2)]


def test_duplicate_ho_counts_once_and_bad_first_row_is_skipped(tmp_path):
    """같은 (동, 호)는 한 번만 — 첫 줄의 값이 못 쓸 것이면 뒤의 멀쩡한 줄을 쓴다. 동이 다르면 다른 호다."""
    groups = _groups(tmp_path, [
        _ho(_DONG, "7", " 가나 ", 1, "84.99", 0), _ho(_DONG, "7", "가나", 1, "84.99", 700),
        _ho(_DONG, "7", "가나", 1, "84.99", 900),
        _ho(_DONG, "7", "가나", 1, "84.99", 100, building="102동"),
        _ho(_DONG, "7", "가나", 2, "84.99", 300),
    ])
    group = groups[_DONG]["7"]
    assert group["name"] == "가나"
    assert len(group["ho_keys"]) == 3
    assert group["areas"] == [(Decimal("84.99"), 300, 3)]


def test_dong_split_into_two_pieces_is_merged(tmp_path):
    """한 법정동이 두 토막으로 떨어져 나와도 한 단지로 합친다 — 앞 토막이 덮이거나 버려지면 안 된다."""
    groups = _groups(tmp_path, [
        *_hos(_DONG, "7", "가나", 2, price=100),
        *_hos(_OTHER_DONG, "8", "다라", 1),
        *_hos(_DONG, "7", "가나", 3, price=400, start=3), *_hos(_DONG, "9", "마바", 1),
    ])
    assert set(groups) == {_DONG, _OTHER_DONG}
    assert set(groups[_DONG]) == {"7", "9"}
    assert len(groups[_DONG]["7"]["ho_keys"]) == 5
    assert groups[_DONG]["7"]["areas"] == [(Decimal("84.99"), 400, 5)]


@pytest.mark.parametrize("broken", [
    {"rows": 3}, {"rows": 1}, {"sha256": "0" * 64},
    {"header": opf.HEADER[:-1]}, {"header": [*opf.HEADER[:-1], "다른칸"]},
    {"year": "2027"},
], ids=["줄이 모자람", "줄이 많음", "해시", "머리줄 20칸", "머리줄 이름", "연도"])
def test_file_that_differs_from_published_values_stops(tmp_path, broken):
    with pytest.raises(opf.FileCheckError):
        opf.read_file_groups(*_write(tmp_path, _hos(_DONG, "7", "가나", 2), **broken))


@pytest.mark.parametrize("bad_line", [
    _ho(_DONG, "7", "가나", 9, "84.99", 100, year="2025"),
    _ho(_DONG, "7", "가나", 9, "84.99", 100, month="06"),
    _ho(_DONG, "7", "가나", 9, "84.99", 100)[:-1],
], ids=["연도 섞임", "기준월 섞임", "칸 모자람"])
def test_one_bad_line_stops(tmp_path, bad_line):
    with pytest.raises(opf.FileCheckError):
        _groups(tmp_path, [*_hos(_DONG, "7", "가나", 2), bad_line])


def test_known_file_is_the_published_2026_one():
    """포털 설명 글의 값(2026-10-01 등록분) — 해시는 zip 이 아니라 CSV 의 것."""
    spec = opf.KNOWN_FILES["2026"]
    assert (spec.rows, spec.sha256) == (
        15_851_336, "BBDFE3E103AA1C439F987F8B2E63B52F43E14E328CB4D4AA62DAECF11BDD27DA")
    assert spec.target_id == "file:3073746:20260101"


# ── 2. 짝짓기 ──

def _picked(db, tmp_path, lines) -> dict[str, str]:
    from crawler.service_official_price import _load_stored_aphus_codes

    picked, _ = loader.match_complexes(
        db.query(Complex).all(), _groups(tmp_path, lines), _load_stored_aphus_codes(db), "2026")
    return {complex_no: code for complex_no, (code, _) in picked.items()}


def test_myeon_complex_is_found_in_ri_with_same_first_8_digits(db, tmp_path):
    """읍·면 번호로 적힌 단지는 앞 8자리가 같은 리에서 찾는다 — 옆 면의 같은 이름은 안 집는다."""
    from crawler.cortar_ri_map import expand_to_ri_codes

    assert _RI not in expand_to_ri_codes(_MYEON)   # 정적 맵으로는 못 찾는 리다
    _add_complex(db, "100", "가나", 10, dong=_MYEON)
    _add_complex(db, "200", "다라", 10, dong=_MYEON)
    assert _picked(db, tmp_path, [
        *_hos(_RI, "7", "가나", 10), *_hos(_OTHER_MYEON_RI, "8", "다라", 10)]) == {"100": "7"}


def test_stored_code_is_searched_nationwide(db, tmp_path):
    """동도 이름도 다른데 저장 번호가 파일에 있으면 전국에서 잇는다."""
    _add_complex(db, "100", "새이름", 10)
    _add_stored(db, "100", code="7")
    assert _picked(db, tmp_path, _hos(_OTHER_DONG, "7", "옛이름", 10)) == {"100": "7"}


def test_myeon_complex_already_found_is_not_looked_up_again(db, tmp_path):
    """앞 리에서 붙은 단지는 뒤 리의 같은 이름이 덮지 않는다."""
    _add_complex(db, "100", "가나", 10, dong=_MYEON)
    earlier_ri = _MYEON[:8] + "98"
    assert earlier_ri < _RI
    assert _picked(db, tmp_path, [*_hos(earlier_ri, "7", "가나", 10), *_hos(_RI, "8", "가나", 10)]) == {"100": "7"}


@pytest.mark.parametrize("case", ["세대수 문 밖", "파일에 둘", "이미 가져감"])
def test_nationwide_search_keeps_the_gates(db, tmp_path, case):
    _add_complex(db, "100", "새이름", 10)
    _add_stored(db, "100", code="7")
    lines = _hos(_OTHER_DONG, "7", "옛이름", 12 if case == "세대수 문 밖" else 10)
    expected = {}
    if case == "파일에 둘":
        lines += _hos(_RI, "7", "옛이름", 10)
    if case == "이미 가져감":
        _add_complex(db, "200", "옛이름", 10, dong=_OTHER_DONG)
        expected = {"200": "7"}
    assert _picked(db, tmp_path, lines) == expected


def test_contested_group_goes_to_closest_household_count(db, tmp_path):
    """이름이 둘 다 「푸르지오」를 품고 세대수 문도 둘 다 지난다 — 세대수가 꼭 맞는 쪽이 가져간다.

    앞 번호(100)가 먼저 보이고 지금 짝도 쥐고 있지만 세대수가 더 멀다(2026 파일의 부천중동역·송내역 푸르지오 꼴).
    """
    _add_complex(db, "100", "송내역푸르지오센트비엔", 104)
    _add_complex(db, "200", "부천중동역푸르지오", 100)
    _add_stored(db, "100", code="7")
    assert _picked(db, tmp_path, _hos(_DONG, "7", "푸르지오", 100)) == {"200": "7"}


def test_contested_group_with_equal_household_stays_with_current_holder(db, tmp_path):
    _add_complex(db, "100", "역삼리치웰빌라트", 18)
    _add_complex(db, "200", "리치웰빌라트", 18)
    _add_stored(db, "200", code="7")
    assert _picked(db, tmp_path, _hos(_DONG, "7", "리치웰", 18)) == {"200": "7"}


# ── 3. 저장 스크립트 ──

def _two_complexes_three_rows(db) -> list[list[str]]:
    """단지 2곳 · 파일 줄 3개(100 은 면적 둘, 200 은 하나). 지금 저장된 것은 100 의 한 줄(값이 다름)."""
    _add_complex(db, "100", "가나", 10)
    _add_complex(db, "200", "다라", 4)
    _add_stored(db, "100", code="7", price=400_000_000)
    return [*_hos(_DONG, "7", "가나", 6), *_hos(_DONG, "7", "가나", 4, area="59.91", price=300_000_000, start=7),
            *_hos(_DONG, "8", "다라", 4, price=100_000_000)]


def test_default_only_counts_and_writes_nothing(db, tmp_path, capsys):
    lines = _two_complexes_three_rows(db)
    before = _stored(db)
    assert _run(db, tmp_path, lines) == 0
    assert _stored(db) == before
    assert db.query(CrawlJob).count() == 0
    out = capsys.readouterr().out
    assert "대상 단지 2 · 짝 단지 2 · 줄 3" in out
    assert "지금 저장된 단지 1 · 새로 붙는 단지 1 · 못 붙는 단지 0" in out
    assert "값이 다른 줄 1" in out and "새 줄 2" in out
    assert "쓰기 0" in out


def test_apply_writes_rows_and_closes_job(db, tmp_path, monkeypatch):
    monkeypatch.setattr(loader, "CHUNK", 2)   # 3줄이 두 묶음으로 나뉘어도 다 들어간다
    lines = _two_complexes_three_rows(db)
    assert _run(db, tmp_path, lines, apply=True) == 0
    assert _stored(db) == {
        ("100", "2026", "59.91"): (300_000_000, 4),
        ("100", "2026", "84.99"): (500_000_000, 6),
        ("200", "2026", "84.99"): (100_000_000, 4),
    }
    row = db.query(ComplexOfficialPrice).filter_by(complex_no="100", prvuse_ar=Decimal("84.99")).one()
    assert (row.aphus_code, row.aphus_nm) == ("7", "가나")
    assert row.collected_at.replace(tzinfo=None) > (utcnow() - timedelta(hours=1)).replace(tzinfo=None)
    job = db.query(CrawlJob).one()
    assert (job.job_type, job.scheduler_job_id, job.target_id) == (
        "official_price", "official_price", "file:3073746:20260101")
    assert (job.status, job.processed_items) == ("completed", 2)
    assert job.completed_at is not None


def _name(i: int) -> str:
    return f"시험단지{chr(ord('가') + i * 28)}"


@pytest.mark.parametrize("stored, matched, code", [
    (20, 18, 3), (20, 19, 0),
    (79, 75, 3), (80, 76, 0),   # 94.9% · 95.0% — 문 바로 양옆
])
def test_apply_refuses_below_95_percent(db, tmp_path, stored, matched, code):
    """저장된 단지 가운데 95% 이상이 이번에도 붙으면 쓰고, 그보다 적으면 안 쓴다."""
    lines = []
    for i in range(stored):
        _add_complex(db, str(100 + i), _name(i), 5)
        _add_stored(db, str(100 + i), code=str(i))
        if i < matched:
            lines += _hos(_DONG, str(i), _name(i), 5)
    before = _stored(db)
    assert _run(db, tmp_path, lines, apply=True) == code
    changed = sum(before[key] != value for key, value in _stored(db).items())
    assert changed == (0 if code else matched)
    assert db.query(CrawlJob).count() == (0 if code else 1)


def test_95_percent_counts_complexes_stored_for_other_years(db, tmp_path):
    """바탕은 표 전체의 단지다 — 새 해 파일에는 그해 줄이 아직 없어, 그해만 세면 문이 사라진다.

    2026년 줄이 든 6단지는 다 붙고 2025년 줄만 든 4단지는 하나도 안 붙는다 → 6/10.
    """
    lines = []
    for i in range(10):
        _add_complex(db, str(100 + i), _name(i), 5)
        _add_stored(db, str(100 + i), code=str(i), year="2026" if i < 6 else "2025")
        if i < 6:
            lines += _hos(_DONG, str(i), _name(i), 5)
    before = _stored(db)
    assert _run(db, tmp_path, lines, apply=True) == 3
    assert _stored(db) == before


def test_same_number_of_other_complexes_does_not_pass(db, tmp_path, capsys):
    """짝 수가 같아도 지금 표의 단지와 하나도 안 겹치면 안 쓰고 안 지운다."""
    lines = []
    for i in range(5):
        _add_complex(db, str(100 + i), _name(i), 5)
        _add_stored(db, str(100 + i), code=str(i))
        _add_complex(db, str(200 + i), _name(50 + i), 5)
        lines += _hos(_DONG, str(50 + i), _name(50 + i), 5)
    before = _stored(db)
    assert _run(db, tmp_path, lines, apply=True, delete_uncovered=True) == 3
    assert _stored(db) == before
    assert db.query(CrawlJob).count() == 0
    out = capsys.readouterr().out
    assert "짝 단지 5 " in out and "지금 저장된 단지 5 가운데 이번에도 붙은 단지가 0곳" in out


@pytest.mark.parametrize("name, code", [("가나", 0), ("다라", 3)])
def test_empty_table_needs_at_least_one_match(db, tmp_path, name, code):
    _add_complex(db, "100", "가나", 5)
    assert _run(db, tmp_path, _hos(_DONG, "7", name, 5), apply=True) == code
    assert len(_stored(db)) == (0 if code else 1)


def _codes(db) -> dict:
    db.expire_all()
    return {str(r.prvuse_ar): (r.aphus_code, r.aphus_nm) for r in db.query(ComplexOfficialPrice).filter_by(complex_no="100")}


def test_changed_link_is_listed_and_overwritten(db, tmp_path, capsys):
    """저장된 정부 단지 번호(55)와 이번 번호(7)가 다른 단지 — 목록에 찍히고, 덮은 줄의 번호·이름도 새것이 된다.

    옛 줄 3개 가운데 하나(84.99)만 덮인다. 짝이 그대로인 단지(200)는 목록에 없다.
    """
    _add_complex(db, "100", "스테이", 5)
    _add_complex(db, "200", "다라", 4)
    for area in ("84.99", "33.33", "44.44"):
        _add_stored(db, "100", area=area, code="55")
    _add_stored(db, "200", code="8")
    lines = [*_hos(_DONG, "7", "스테이", 5), *_hos(_DONG, "8", "다라", 4)]
    old, new = ("55", "옛 이름"), ("7", "스테이")
    listed = "짝 바뀜: 100 스테이 · 55 → 7 · 2026년 옛 줄 {}"
    warning = "옛 줄 2개는 --delete-uncovered 없이는 남아"

    assert _run(db, tmp_path, lines) == 0                      # 세기만
    out = capsys.readouterr().out
    assert "짝이 바뀐 단지 1\n" in out and listed.format(3) in out and warning in out
    assert "짝 바뀜: 200" not in out
    assert _codes(db) == {"84.99": old, "33.33": old, "44.44": old}

    assert _run(db, tmp_path, lines, apply=True) == 0          # 지우기 없이 저장 — 섞인다
    out = capsys.readouterr().out
    assert listed.format(3) in out and warning in out
    assert _codes(db) == {"84.99": new, "33.33": old, "44.44": old}

    assert _run(db, tmp_path, lines, apply=True, delete_uncovered=True) == 0   # 번호가 섞인 채여도 다시 찍힌다
    assert listed.format(2) in capsys.readouterr().out
    assert _codes(db) == {"84.99": new}

    assert _run(db, tmp_path, lines) == 0
    out = capsys.readouterr().out
    assert "짝이 바뀐 단지 0\n" in out and "없이는 남아" not in out


def test_changed_link_from_last_year_is_listed(db, tmp_path, capsys):
    """새 해 파일이라 그해 줄이 없어도 지난해 번호와 견준다."""
    _add_complex(db, "100", "스테이", 5)
    _add_stored(db, "100", code="55", year="2025")
    assert _run(db, tmp_path, _hos(_DONG, "7", "스테이", 5)) == 0
    out = capsys.readouterr().out
    assert "짝 바뀜: 100 스테이 · 55 → 7 · 2026년 옛 줄 0" in out
    assert "없이는 남아" not in out


@pytest.mark.parametrize("apply, delete, deleted", [
    (True, False, False), (False, True, False), (True, True, True),
], ids=["꺼짐", "켬 · 세기만", "켬 · 저장"])
def test_delete_uncovered_rows(db, tmp_path, capsys, apply, delete, deleted):
    """옵션과 --apply 가 둘 다 있을 때만, 그해 줄 가운데 파일이 안 덮는 줄만 지운다. 다른 해 줄은 그대로."""
    lines = _two_complexes_three_rows(db)
    _add_stored(db, "100", area="33.33", code="7")
    _add_stored(db, "100", area="33.33", code="7", year="2025")
    assert _run(db, tmp_path, lines, apply=apply, delete_uncovered=delete) == 0
    keys = set(_stored(db))
    assert (("100", "2026", "33.33") in keys) is not deleted
    assert ("100", "2025", "33.33") in keys
    assert ("100", "2026", "84.99") in keys
    out = capsys.readouterr().out
    assert "파일로 안 덮이는 옛 줄 1" in out
    assert ("안 덮임: 100 가나 33.33㎡" in out) is delete


def _break_second_chunk(monkeypatch, error):
    monkeypatch.setattr(loader, "CHUNK", 1)
    real, calls = loader._bulk_upsert, []

    def fail(db, values):
        calls.append(values)
        if len(calls) == 2:
            raise error
        real(db, values)

    monkeypatch.setattr(loader, "_bulk_upsert", fail)


def test_failure_rolls_back_closes_job_and_hides_address(db, tmp_path, monkeypatch, capsys):
    """저장 도중 오류 — 앞 묶음까지 되돌리고 일감 줄은 실패로. 오류 종류 이름은 터미널(stderr)에만.

    일감 줄의 글은 관리자 화면에 우리말 그대로 나와야 한다(영어가 섞이면 「처음 보는 문제」로 바뀐다).
    """
    from crawler.plain_words import explain_stored_error

    path, spec = _write(tmp_path, _two_complexes_three_rows(db))
    monkeypatch.setitem(opf.KNOWN_FILES, "2026", spec)
    _break_second_chunk(monkeypatch, RuntimeError("postgresql://user:pw@db.example.com/x"))
    before = _stored(db)
    assert loader.main([str(path), "--apply"]) == 1
    assert _stored(db) == before
    job = db.query(CrawlJob).one()
    assert job.status == "failed" and job.completed_at is not None
    captured = capsys.readouterr()
    text = captured.out + captured.err + job.error_message
    assert "RuntimeError" in captured.err
    assert "RuntimeError" not in captured.out
    assert job.error_message == "정부 공시가격 파일을 저장하다 멈춤 — 전부 되돌림"
    assert explain_stored_error(job.error_message) == job.error_message
    assert "postgresql" not in text and "db.example.com" not in text


def test_ctrl_c_closes_job_too(db, tmp_path, monkeypatch):
    lines = _two_complexes_three_rows(db)
    _break_second_chunk(monkeypatch, KeyboardInterrupt())
    with pytest.raises(KeyboardInterrupt):
        _run(db, tmp_path, lines, apply=True)
    assert db.query(CrawlJob).one().status == "failed"


def test_main_counts_by_default_and_stops_on_wrong_file(db, tmp_path, monkeypatch, capsys):
    """명령 그대로 — 옵션 없이는 쓰기 0, 발표값과 다른 파일은 --apply 여도 끝 코드 1·쓰기 0."""
    path, spec = _write(tmp_path, _two_complexes_three_rows(db))
    before = _stored(db)
    assert loader.main([str(path), "--apply", "--year", "2026"]) == 1   # 발표값은 진짜 2026 파일의 것
    assert "줄 수가 발표값과 다릅니다" in capsys.readouterr().out
    monkeypatch.setitem(opf.KNOWN_FILES, "2026", spec)
    assert loader.main([str(path)]) == 0
    assert "쓰기 0" in capsys.readouterr().out
    assert _stored(db) == before
    assert db.query(CrawlJob).count() == 0


# ── 4. 예약에서 뺌 ──

def test_switch_left_on_does_not_register_job():
    """맥 설정에 OFFICIAL_PRICE_ENABLED=true 가 남아 있어도 예약되지 않는다 — 새 프로세스로 본다.

    짝이 되는 정부 실거래가 잡이 등록되는 것(양성 대조)까지 봐야 「아무것도 안 떴다」와 갈린다.
    """
    env = {**os.environ, "DATABASE_URL": "sqlite:///:memory:", "PYTHONIOENCODING": "utf-8",
           "OFFICIAL_PRICE_ENABLED": "true", "PUBLIC_DATA_ENABLED": "true"}
    code = (
        "import dotenv; dotenv.load_dotenv = lambda *a, **k: False\n"
        "from crawler import scheduler as s\n"
        "ids = {j.id for j in s.create_scheduler().get_jobs()}\n"
        "print('RESULT', 'official_price' in ids, 'collect_public_trades' in ids)\n"
    )
    out = subprocess.run([sys.executable, "-c", code], env=env, cwd=Path(__file__).resolve().parents[1],
                         capture_output=True, text=True, encoding="utf-8", timeout=200)
    assert "RESULT False True" in out.stdout, out.stdout[-500:] + out.stderr[-1500:]


@pytest.mark.parametrize("scheduler_on", ["true", "false"])
def test_admin_row_says_yearly_file(client, db, monkeypatch, scheduler_on):
    """관리자 예약표 — 스위치가 남아 있어도 켜짐·「맥미니가 맡음」이 아니고, 해마다 파일로 받는다고 적힌다."""
    monkeypatch.setenv("OFFICIAL_PRICE_ENABLED", "true")
    monkeypatch.setenv("SCHEDULER_ENABLED", scheduler_on)
    res = client.get("/api/admin/scheduler-status", headers=make_auth_headers(db, "of-admin", role="admin"))
    row = next(j for j in res.json()["jobs"] if j["scheduler_job_id"] == "official_price")
    assert (row["enabled"], row["elsewhere"], row["next_run_at"]) == (False, False, None)
    assert row["schedule"] == "해마다 10~11월에 정부 파일로 받음"
    assert "국토교통부" in row["source"]
    assert "WORLD" not in row["source"].upper()
