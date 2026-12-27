"""관리비 단지 연결(kapt_match) — 부푼 세대수 칸 피하기 + 대량 삭제 멈춤 (세션 572).

2026-12-21 회차가 K-apt `kaptdaCnt`(겹치는 면적 구간의 합)를 세대수로 믿어 맞는 연결을 게이트에서
떨어뜨리고, 회차 끝 정리가 8,443건을 지운 뒤 completed 로 끝난 사고의 회귀 가드.
"""

import logging
from datetime import timedelta

import pytest

from crawler import service_kapt
from crawler.kapt_api import KaptApiError
from crawler.plain_words import explain_error, explain_stored_error
from crawler.service_kapt import _purge_brake_trips, household_from_basis, match_kapt_complexes
from db.models import Complex, CrawlJob, KaptComplexMap, KaptManagementCost
from utils import utcnow

_BJD = "1111011800"
_NEW_LINKS = 10   # 회차 중 새로 붙는 연결 — 분모를 "회차 끝" 에 세면 1,010 이 돼 101건 경계가 뒤집힌다


@pytest.mark.parametrize(("basis", "expected"), [
    ({"hoCnt": 1153, "kaptdaCnt": 2306.0}, 1153),   # 실측 109805 — 구간이 겹쳐 두 배
    ({"hoCnt": "158", "kaptdaCnt": 247.0}, 158),    # 실측 118518
    ({"hoCnt": 1000, "kaptdaCnt": 920}, 920),       # 호수가 세대수보다 큰 단지 — 순서가 아니라 작은 쪽
    ({"hoCnt": 741, "kaptdaCnt": 0.0}, None),       # 실측 151197 — 주상복합의 호수는 혼자 안 믿는다
    ({"hoCnt": 1153}, None),
    ({"hoCnt": 1153, "kaptdaCnt": ""}, None),
    ({"hoCnt": 0, "kaptdaCnt": 300}, 300),
    ({"kaptdaCnt": "1200"}, 1200),
    ({"hoCnt": None, "kaptdaCnt": 520.0}, 520),
    ({"hoCnt": "", "kaptdaCnt": "520.0"}, 520),
    ({"hoCnt": 0, "kaptdaCnt": 520.0}, 520),
    ({"hoCnt": -1, "kaptdaCnt": 520}, 520),
    ({"hoCnt": 1, "kaptdaCnt": 520}, 520),          # 1 은 빈 값 취급 — 작은 쪽으로 뽑히면 안 된다
    ({"hoCnt": 520, "kaptdaCnt": 1.0}, None),
    ({"hoCnt": 2, "kaptdaCnt": 520}, 2),            # 1 바로 위는 값이다
    ({"hoCnt": 520, "kaptdaCnt": 2}, 2),
    ({"hoCnt": float("inf"), "kaptdaCnt": 520}, 520),
    ({"hoCnt": 520, "kaptdaCnt": "inf"}, None),
    ({"hoCnt": float("nan"), "kaptdaCnt": 520}, 520),
    ({"hoCnt": 0, "kaptdaCnt": 0}, None),
    ({"hoCnt": 1, "kaptdaCnt": 1}, None),
    ({"hoCnt": "없음", "kaptdaCnt": ""}, None),
    ({}, None),
])
def test_household_from_basis(basis, expected):
    """kaptdaCnt 가 1보다 크지 않으면 None, 크면 hoCnt(1보다 클 때)와 견줘 작은 쪽."""
    assert household_from_basis(basis) == expected


@pytest.mark.parametrize(("stale", "linked", "trips"), [
    (101, 1000, True),
    (100, 1000, False),      # 정확히 10% 는 초과가 아니다
    (100, 999, True),        # 정확히 100건은 하한에 든다
    (99, 200, False),        # 비율은 넘지만 100건 미만
    (8443, 14816, True),     # 12-21 사고 크기
])
def test_purge_brake_boundaries(stale, linked, trips):
    """100건 이상이면서 10% 초과일 때만 멈춘다."""
    assert _purge_brake_trips(stale, linked) is trips


def _good_basis(code):
    return {"codeHallNm": "계단식", "hoCnt": 1153, "kaptdaCnt": 2306.0}


def _run_match(db, monkeypatch, *, stale: int, linked: int, basis=_good_basis):
    """옛 연결 linked 건(그중 stale 건이 정리 대상) + 이번에 새로 붙을 단지 10곳으로 회차를 돌린다.

    정리 대상이 아닌 옛 연결은 matched_at 을 회차보다 뒤로 심어 "이번에 재확인됨" 으로 둔다.
    기본정보는 부푼 kaptdaCnt 와 맞는 hoCnt 를 함께 준다(실측 모양).
    """
    now = utcnow()
    for i in range(linked):
        old = i < stale
        db.add(KaptComplexMap(
            complex_no=f"S{i}", kapt_code=f"KS{i}", kapt_name="옛단지", match_score=1.0,
            matched_at=now - timedelta(days=30) if old else now + timedelta(days=1),
        ))
        if old:
            db.add(KaptManagementCost(complex_no=f"S{i}", cost_month="202608", total_cost=1000))
    rows = []
    for i in range(_NEW_LINKS):
        bjd = f"1111{i:04d}00"
        db.add(Complex(
            complex_no=f"N{i}", complex_name="경희궁의아침", cortar_no=bjd,
            real_estate_type_code="APT", total_household_count=1153,
        ))
        rows.append({"kaptCode": f"KN{i}", "kaptName": "경희궁의아침", "bjdCode": bjd})
    db.commit()
    return _match_with(db, monkeypatch, rows, basis)


def _match_with(db, monkeypatch, rows, basis=_good_basis, list_complete=True):
    monkeypatch.setattr(service_kapt, "_fetch_all_kapt", lambda *a, **k: (rows, list_complete))
    monkeypatch.setattr(service_kapt, "fetch_apt_basis_info", basis)
    result = match_kapt_complexes()
    db.expire_all()
    job = db.query(CrawlJob).filter(CrawlJob.job_type == "kapt_match").one()
    return result, job


def test_inflated_kaptdacnt_keeps_existing_link(db, monkeypatch):
    """우리 1,153 · hoCnt 1,153 · kaptdaCnt 2,306 → 기존 연결·관리비가 남고 저장값도 1,153."""
    db.add(Complex(
        complex_no="109805", complex_name="경희궁의아침", cortar_no=_BJD,
        real_estate_type_code="APT", total_household_count=1153,
    ))
    db.add(KaptComplexMap(
        complex_no="109805", kapt_code="K1", kapt_name="경희궁의아침", match_score=1.0,
        kapt_household_count=1153, matched_at=utcnow() - timedelta(days=30),
    ))
    db.add(KaptManagementCost(complex_no="109805", cost_month="202608", total_cost=1000))
    db.commit()
    monkeypatch.setattr(
        service_kapt, "_fetch_all_kapt",
        lambda *a, **k: ([{"kaptCode": "K1", "kaptName": "경희궁의아침", "bjdCode": _BJD}], True),
    )
    monkeypatch.setattr(
        service_kapt, "fetch_apt_basis_info",
        lambda code: {"codeHallNm": "계단식", "hoCnt": 1153, "kaptdaCnt": 2306.0},
    )

    result = match_kapt_complexes()

    assert (result["matched"], result["purged"]) == (1, 0)
    db.expire_all()
    assert db.query(KaptComplexMap).one().kapt_household_count == 1153
    assert db.query(KaptManagementCost).count() == 1


def test_mass_purge_stops_without_deleting(db, monkeypatch, caplog):
    """시작 1,000건 · 정리 대상 101건 → 삭제 0 · failed · 이번에 붙은 10건은 남는다."""
    caplog.set_level(logging.INFO, logger="crawler.service_kapt")
    result, job = _run_match(db, monkeypatch, stale=101, linked=1000)

    assert result["error"] == "purge_too_many"
    assert (result["matched"], result["purge_blocked"]) == (_NEW_LINKS, 101)
    assert db.query(KaptComplexMap).count() == 1000 + _NEW_LINKS
    assert db.query(KaptManagementCost).count() == 101
    assert job.status == "failed"
    assert job.error_message == (
        "관리비 단지 연결 101건이 한꺼번에 지워질 뻔해 멈췄어요 — 기존 연결은 그대로 두었어요 · 연결 10건"
    )
    # 텔레그램·관리자 화면 모두 숫자가 든 원문 그대로
    assert explain_error(job.error_message) == job.error_message
    assert explain_stored_error(job.error_message) == job.error_message
    targets = _brake_log_lines(caplog)
    assert len(targets) == 101
    assert "[kapt_match] 멈춤 대상: 단지 S0 ↔ KS0(옛단지)" in targets


def _brake_log_lines(caplog):
    return [r.getMessage() for r in caplog.records if "멈춤 대상" in r.getMessage()]


def test_mass_purge_words_carry_basis_failures(db, monkeypatch):
    """같은 회차에 기본정보를 못 받은 단지가 있으면 멈춤 문구에 그 사유도 붙고, 알림에도 그대로 간다."""
    def basis(code):
        if code == "KN0":
            raise KaptApiError("시험", code="04")
        return _good_basis(code)

    result, job = _run_match(db, monkeypatch, stale=101, linked=1000, basis=basis)

    assert (result["error"], result["basis_failed"]) == ("purge_too_many", 1)
    assert job.error_message == (
        "관리비 단지 연결 101건이 한꺼번에 지워질 뻔해 멈췄어요 — 기존 연결은 그대로 두었어요"
        " · 단지 기본정보 1건 받기 실패 — 그 단지들은 기존 연결을 그대로 두었어요(다음 달 다시 시도)"
        " · 연결 9건"
    )
    assert explain_error(job.error_message) == job.error_message


def test_infinite_count_does_not_kill_the_round(db, monkeypatch):
    """무한대로 읽히는 값이 와도 회차는 끝까지 돌고, 그 칸만 빈 값으로 본다."""
    result, job = _run_match(
        db, monkeypatch, stale=0, linked=0,
        basis=lambda code: {"hoCnt": float("inf"), "kaptdaCnt": 1153.0},
    )

    assert (result["matched"], job.status) == (_NEW_LINKS, "completed")
    assert {r.kapt_household_count for r in db.query(KaptComplexMap)} == {1153}


@pytest.mark.parametrize(("stale", "linked"), [
    (100, 1000),   # 정확히 10%
    (99, 200),     # 49.5% 지만 100건 미만
])
def test_normal_purge_still_deletes(db, monkeypatch, stale, linked):
    """멈춤 조건 둘 중 하나라도 어긋나면 지금처럼 지우고 completed."""
    result, job = _run_match(db, monkeypatch, stale=stale, linked=linked)

    assert "error" not in result
    assert result["purged"] == stale
    assert db.query(KaptComplexMap).count() == linked - stale + _NEW_LINKS
    assert db.query(KaptManagementCost).count() == 0
    assert job.status == "completed"


def test_mass_purge_words_with_thousands_comma_kept_in_alert():
    """천 단위 쉼표가 든 문구(12-21 크기)도 알림에서 "처음 보는 문제" 로 뭉개지지 않는다."""
    words = "관리비 단지 연결 8,443건이 한꺼번에 지워질 뻔해 멈췄어요 — 기존 연결은 그대로 두었어요 · 연결 6476건"
    assert explain_error(words) == words


# ───────────── 번호 대량 변경 멈춤 — 기본정보를 부르기 전 ─────────────


def _run_code_change(
    db, monkeypatch, *, linked: int, new_code_of, takers: bool = False, list_complete: bool = True,
):
    """연결 linked 건(코드 K0…, 관리비 1건씩)을 심고, i 번째 자리의 코드가 new_code_of(i) 인 목록으로 돌린다.

    takers=True 면 목록의 단지는 기존 연결의 단지(C…)가 아니라 연결 없던 새 단지(T…)다 — 기존 코드를
    다른 단지가 가져가는 길만 남는다. 기본정보를 부른 코드도 돌려준다.
    """
    old = utcnow() - timedelta(days=30)
    rows = []
    for i in range(linked):
        bjd = f"1111{i:04d}00"
        db.add(Complex(
            complex_no=f"{'T' if takers else 'C'}{i}", complex_name="경희궁의아침", cortar_no=bjd,
            real_estate_type_code="APT", total_household_count=1153,
        ))
        db.add(KaptComplexMap(
            complex_no=f"C{i}", kapt_code=f"K{i}", kapt_name="경희궁의아침", match_score=1.0, matched_at=old,
        ))
        db.add(KaptManagementCost(complex_no=f"C{i}", cost_month="202608", total_cost=1000))
        rows.append({"kaptCode": new_code_of(i), "kaptName": "경희궁의아침", "bjdCode": bjd})
    db.commit()
    calls = []

    def basis(code):
        calls.append(code)
        return _good_basis(code)

    return (*_match_with(db, monkeypatch, rows, basis, list_complete), calls)


@pytest.mark.parametrize(("new_code_of", "takers", "list_complete"), [
    (lambda i: f"NEW{i}", False, True),            # 전부 새 번호 — 가져간 단지는 없다
    (lambda i: f"NEW{i}", False, False),           # 목록을 일부만 받은 회차에도 선다(끝 정리와 다름)
    (lambda i: f"K{(i + 1) % 300}", False, True),  # 한 칸씩 밀림 — 두 조건에 다 걸려도 연결 하나는 한 번만 센다
    (lambda i: f"K{i}", True, True),               # 번호는 그대로인데 다른 단지가 가져감
])
def test_mass_code_change_stops_before_any_write(
    db, monkeypatch, caplog, new_code_of, takers, list_complete,
):
    """300건의 번호가 한꺼번에 바뀜 → 연결·관리비 300 그대로 · failed · 기본정보 호출 0."""
    caplog.set_level(logging.INFO, logger="crawler.service_kapt")
    result, job, calls = _run_code_change(
        db, monkeypatch, linked=300, new_code_of=new_code_of, takers=takers, list_complete=list_complete,
    )

    assert calls == []
    assert (result["error"], result["code_change_blocked"]) == ("codes_mass_changed", 300)
    links = {r.complex_no: r.kapt_code for r in db.query(KaptComplexMap)}
    assert links == {f"C{i}": f"K{i}" for i in range(300)}
    assert db.query(KaptManagementCost).count() == 300
    assert job.status == "failed"
    assert job.error_message == (
        "관리비 단지 번호 300건이 한꺼번에 바뀌어 멈췄어요 — 기존 연결은 그대로 두었어요"
    )
    assert explain_error(job.error_message) == job.error_message
    assert explain_stored_error(job.error_message) == job.error_message
    targets = _brake_log_lines(caplog)
    assert len(targets) == 300
    assert "[kapt_match] 멈춤 대상: 단지 C0 ↔ K0(경희궁의아침)" in targets


def test_small_code_change_proceeds_as_before(db, monkeypatch):
    """99건만 바뀌면 예전처럼 새 번호로 갈아 끼우고, 그 단지들의 옛 관리비만 지운다."""
    result, job, calls = _run_code_change(
        db, monkeypatch, linked=300, new_code_of=lambda i: f"NEW{i}" if i < 99 else f"K{i}",
    )

    assert (result["matched"], result["purged"], len(calls)) == (300, 0, 300)
    assert job.status == "completed"
    assert db.query(KaptComplexMap).filter_by(complex_no="C0").one().kapt_code == "NEW0"
    assert db.query(KaptManagementCost).count() == 201


def test_mass_code_change_words_with_thousands_comma_kept_in_alert():
    """천 단위 쉼표가 든 번호 변경 문구도 알림에서 원문 그대로."""
    words = "관리비 단지 번호 14,919건이 한꺼번에 바뀌어 멈췄어요 — 기존 연결은 그대로 두었어요"
    assert explain_error(words) == words
