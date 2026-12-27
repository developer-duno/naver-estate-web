"""공인중개사 인증 신청 잠금 — AGENT_VERIFY_ENABLED 꺼짐이면 새 신청을 받지 않는다 (세션 583)

- 신청 길 둘(신청 · 자격증 올리기): 403 + 우리말 안내 · 바깥 호출 0 · 파일 저장 0 · DB 줄 그대로
- 비로그인·깨진 토큰은 지금처럼 401 (로그인 확인이 잠금보다 먼저)
- 그대로 되는 것: 내 상태 보기 · 관리자 심사 · 이미 승인된 회원의 권한
- 코드 기본값은 꺼짐

⚠ conftest.py 가 AGENT_VERIFY_ENABLED=true 로 못박아 옛 인증 시험(test_verify_router.py)은 켜진 채 돈다.
꺼진 상태는 이 파일의 closed 고정물이 만든다.

실행: python -m pytest tests/test_verify_disabled.py -v
"""

import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import func, select

from config import agent_verify_flags
from db.models import AgentVerification, AuditLog, UserProfile
from routers import verify as verify_mod
from services.email import build_rejection_email
from tests.conftest import make_auth_headers

DETAIL = "지금은 공인중개사 인증을 받지 않습니다"

SUBMIT = "/api/verify/submit"
UPLOAD = "/api/verify/upload-license"
# 막혀야 하는 요청 — 통과했다면 자동 승인·저장까지 되는 올바른 내용이다
REQUESTS = {
    SUBMIT: {"json": {
        "business_number": "1234567890", "representative_name": "홍길동",
        "office_name": "길동부동산", "start_date": "19990602",
    }},
    UPLOAD: {"files": {"file": ("license.jpg", b"fake-image", "image/jpeg")}},
}


@pytest.fixture
def closed(monkeypatch):
    """스위치를 끄고, 바깥 확인·저장 함수를 「불리면 전부 성공하는」 가짜로 바꿔 불린 횟수를 센다."""
    monkeypatch.setattr(agent_verify_flags, "AGENT_VERIFY_ENABLED", False)
    fakes = {
        "verify_business_registration": MagicMock(return_value={"valid": True, "message": "확인"}),
        "check_business_status": MagicMock(return_value="01"),
        "search_broker_office": MagicMock(return_value={
            "matched": True, "active": True, "status_code": "1",
            "status_name": "영업중", "jurirno": "나92200000-51", "office_name": "길동부동산",
        }),
        "upload_license_doc": MagicMock(return_value={"success": True, "message": "업로드 완료"}),
    }
    for name, fake in fakes.items():
        monkeypatch.setattr(verify_mod, name, fake)
    return fakes


def _profile(db, uid, role="user", status="pending"):
    db.add(UserProfile(user_id=uid, email=f"{uid}@test.com", role=role, status=status))
    db.commit()


def _application(db, uid, status="pending"):
    v = AgentVerification(user_id=uid, business_number="0000000000", representative_name="옛이름",
                          verification_status=status, rejection_reason="옛 사유" if status == "rejected" else None)
    db.add(v)
    db.commit()
    return v


def _row(v):
    return {c.name: getattr(v, c.name) for c in AgentVerification.__table__.columns}


def _count(db, model):
    return db.execute(select(func.count()).select_from(model)).scalar()


# ── 닫히는 것 ──


@pytest.mark.parametrize("path", [SUBMIT, UPLOAD])
def test_new_applicant_403_without_side_effects(client, db, closed, path):
    """처음 신청하는 회원 → 403 · 바깥 호출 0 · 새 줄 0 · 승인 0"""
    _profile(db, "u1")

    res = client.post(path, headers=make_auth_headers(db, "u1"), **REQUESTS[path])

    assert res.status_code == 403
    assert res.json()["detail"] == DETAIL
    assert {name: fake.call_count for name, fake in closed.items()} == dict.fromkeys(closed, 0)
    assert _count(db, AgentVerification) == 0
    assert _count(db, AuditLog) == 0
    db.expire_all()
    profile = db.get(UserProfile, "u1")
    assert (profile.role, profile.status) == ("user", "pending")


@pytest.mark.parametrize("path,status", [(SUBMIT, "rejected"), (SUBMIT, "pending"), (UPLOAD, "pending")])
def test_existing_applicant_403_and_row_untouched(client, db, closed, path, status):
    """이미 낸 신청이 있어도(거부 뒤 재신청 · 자격증 더 올리기) 403 · 받아 둔 자료는 한 칸도 안 바뀜"""
    _profile(db, "u1")
    v = _application(db, "u1", status)
    before = _row(v)

    res = client.post(path, headers=make_auth_headers(db, "u1"), **REQUESTS[path])

    assert res.status_code == 403
    assert res.json()["detail"] == DETAIL
    assert {name: fake.call_count for name, fake in closed.items()} == dict.fromkeys(closed, 0)
    db.expire_all()
    assert _row(db.get(AgentVerification, v.id)) == before
    assert _count(db, AuditLog) == 0


def test_bad_form_also_gets_closed_message(client, db, closed):
    """칸을 잘못 채워도 「고쳐서 다시 내세요」(422)가 아니라 안 받는다고 답한다"""
    _profile(db, "u1")
    res = client.post(SUBMIT, json={"business_number": "1"}, headers=make_auth_headers(db, "u1"))
    assert res.status_code == 403
    assert res.json()["detail"] == DETAIL


@pytest.mark.parametrize("path", [SUBMIT, UPLOAD])
@pytest.mark.parametrize("headers", [None, {"Authorization": "Bearer not-a-real-token"}])
def test_not_logged_in_stays_401(client, closed, path, headers):
    """로그인하지 않은 요청은 꺼져 있어도 401 그대로"""
    assert client.post(path, headers=headers, **REQUESTS[path]).status_code == 401


def test_every_write_route_under_verify_is_covered():
    """/api/verify 에 새 쓰기 길이 생기면 여기서 걸린다 — 잠금과 위 시험을 함께 더할 것"""
    writes = {r.path for r in verify_mod.router.routes if r.methods - {"GET", "HEAD", "OPTIONS"}}
    assert writes == {"/submit", "/upload-license"}


# ── 그대로인 것 ──


def test_status_still_readable(client, db, closed):
    """내 인증 상태 보기는 꺼져도 된다 — 낸 적 없는 회원·낸 회원 둘 다"""
    _profile(db, "u1")
    _profile(db, "u2")
    _application(db, "u2", "rejected")

    none = client.get("/api/verify/status", headers=make_auth_headers(db, "u1"))
    mine = client.get("/api/verify/status", headers=make_auth_headers(db, "u2"))

    assert (none.status_code, none.json()) == (200, {"submitted": False})
    assert mine.status_code == 200
    assert (mine.json()["verification_status"], mine.json()["rejection_reason"]) == ("rejected", "옛 사유")


def test_admin_can_still_review(client, db, closed):
    """관리자는 받아 둔 신청을 보고 승인·거부할 수 있다"""
    _profile(db, "a1", role="admin", status="approved")
    _profile(db, "u1")
    _profile(db, "u2")
    v1, v2 = _application(db, "u1"), _application(db, "u2")
    admin = make_auth_headers(db, "a1")

    assert client.get("/api/admin/verifications", headers=admin).json()["total"] == 2
    assert client.patch(f"/api/admin/verifications/{v1.id}/approve", headers=admin).status_code == 200
    assert client.patch(f"/api/admin/verifications/{v2.id}/reject", headers=admin,
                        json={"reason": "서류 불일치"}).status_code == 200

    db.expire_all()
    assert db.get(UserProfile, "u1").role == "expert"
    assert db.get(AgentVerification, v2.id).verification_status == "rejected"


def test_approved_member_keeps_permission(client, db, closed):
    """이미 승인된 회원은 꺼져도 승인 회원이다"""
    _profile(db, "e1", role="expert", status="approved")
    me = client.get("/api/users/me", headers=make_auth_headers(db, "e1")).json()
    assert (me["role"], me["is_approved_broker"]) == ("expert", True)


@pytest.mark.parametrize("enabled,shown,hidden", [
    (False, "지금은 공인중개사 인증을 받지 않습니다.", "재신청"),
    (True, "사유 확인 후 재신청이 가능합니다.", "받지 않습니다"),
])
def test_rejection_mail_does_not_point_to_closed_door(enabled, shown, hidden):
    """반려 메일이 막힌 재신청을 안내하지 않는다 — 켜져 있을 때만 재신청 글"""
    with patch.object(agent_verify_flags, "AGENT_VERIFY_ENABLED", enabled):
        _, html = build_rejection_email("a@example.com", "사유")
    assert shown in html
    assert hidden not in html


# ── 코드 기본값 ──


@pytest.mark.parametrize("value,expected", [(None, "False"), ("", "False"), ("false", "False"), ("1", "False"), ("true", "True"), ("True", "True")])
def test_default_is_closed(value, expected):
    """환경 변수가 없으면 꺼짐 — conftest 의 켜짐이 안 닿는 새 프로세스에서 본다"""
    env = {k: v for k, v in os.environ.items() if k != "AGENT_VERIFY_ENABLED"}
    if value is not None:
        env["AGENT_VERIFY_ENABLED"] = value
    out = subprocess.run(
        [sys.executable, "-c", "from config import agent_verify_flags as f; print(f.AGENT_VERIFY_ENABLED)"],
        env=env, cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, timeout=60,
    )
    assert out.stdout.strip() == expected, out.stderr[-800:]
