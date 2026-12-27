"""방문 통계 그만두기(POST /api/visit-stats/forget) — 구글은 모두 가짜다 (세션 584)

응답 모양의 출처 = services/ga_deletion.py 머리에 적은 구글 공식 문서 두 쪽.
실행: python -m pytest tests/test_visit_stats_forget.py -v
"""

import inspect
import json
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import MagicMock

import jwt
import pytest
import requests
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from routers import visit_stats
from services import ga_deletion

URL = "/api/visit-stats/forget"
CID = "987221654.1798396710"
TOKEN = "ya29.fake-token"
EMAIL = "forget@fake-project.iam.gserviceaccount.com"


@pytest.fixture(scope="module")
def key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def account(key, tmp_path, monkeypatch):
    """설정이 다 된 서버 — 열쇠는 시험 때 새로 만든 가짜."""
    pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode()
    f = tmp_path / "ga.json"
    f.write_text(json.dumps({"client_email": EMAIL, "private_key": pem}), encoding="utf-8")
    monkeypatch.setenv("GA_PROPERTY_ID", "123456789")
    monkeypatch.setenv("GA_SERVICE_ACCOUNT_FILE", str(f))
    return pem


def _res(status: int, body: object) -> requests.Response:
    r = requests.Response()
    r.status_code = status
    r._content = json.dumps(body).encode()
    return r


@pytest.fixture
def google(monkeypatch):
    """구글 두 창구 — 기본은 둘 다 성공. side_effect 를 바꿔 실패를 만든다."""
    post = MagicMock(side_effect=[
        _res(200, {"access_token": TOKEN, "token_type": "Bearer", "expires_in": 3600}),
        _res(200, {"deletionRequestTime": "2026-12-28T00:00:00Z"}),
    ])
    monkeypatch.setattr(ga_deletion.requests, "post", post)
    return post


def test_success_asks_google_to_delete_that_visitor(client, account, google, key):
    res = client.post(URL, json={"client_id": CID})
    assert res.status_code == 204
    assert res.content == b""
    token_call, delete_call = google.call_args_list
    assert token_call.args[0] == "https://oauth2.googleapis.com/token"
    assert token_call.kwargs["data"]["grant_type"] == "urn:ietf:params:oauth:grant-type:jwt-bearer"
    claims = jwt.decode(token_call.kwargs["data"]["assertion"], key.public_key(), algorithms=["RS256"],
                        audience="https://oauth2.googleapis.com/token")
    assert claims["iss"] == EMAIL
    assert claims["scope"] == "https://www.googleapis.com/auth/analytics.edit"
    assert 0 < claims["exp"] - claims["iat"] <= 3600
    assert delete_call.args[0] == (
        "https://analyticsadmin.googleapis.com/v1alpha/properties/123456789:submitUserDeletion")
    assert delete_call.kwargs["json"] == {"clientId": CID}
    assert delete_call.kwargs["headers"] == {"Authorization": f"Bearer {TOKEN}"}
    assert all(c.kwargs["timeout"] for c in google.call_args_list)
    # 넘겨 주기를 따라가면 서명과 토큰이 다른 주소로 갈 수 있다
    assert all(c.kwargs["allow_redirects"] is False for c in google.call_args_list)


@pytest.mark.parametrize("bad", ["", "123", "123.", ".456", "12a.456", "1.2.3", "123.456\n", "1" * 21 + ".1", "１.２", None, 5])
def test_wrong_shape_is_refused_before_google(client, account, google, bad):
    assert client.post(URL, json={"client_id": bad}).status_code == 422
    google.assert_not_called()


@pytest.mark.parametrize("prop,file", [("", "x"), ("G-ABC123", "x"), ("123", "")])
def test_missing_settings_503(client, google, monkeypatch, account, prop, file):
    monkeypatch.setenv("GA_PROPERTY_ID", prop)
    if not file:
        monkeypatch.setenv("GA_SERVICE_ACCOUNT_FILE", "")
    assert client.post(URL, json={"client_id": CID}).status_code == 503
    google.assert_not_called()


@pytest.mark.parametrize("content", [None, "글자", "[]", '{"client_email": "a"}', '{"client_email": "a", "private_key": "b"}'])
def test_unusable_key_file_503(client, google, account, monkeypatch, tmp_path, content):
    f = tmp_path / "broken.json"
    if content is not None:
        f.write_text(content, encoding="utf-8")
    monkeypatch.setenv("GA_SERVICE_ACCOUNT_FILE", str(f))
    assert client.post(URL, json={"client_id": CID}).status_code == 503
    google.assert_not_called()


OK_TOKEN = _res(200, {"access_token": TOKEN})


@pytest.mark.parametrize("answers", [
    [_res(400, {"error": "invalid_grant"})],
    [_res(200, {"error": "?"})],
    [requests.ConnectTimeout("끊김")],
    [OK_TOKEN, _res(403, {"error": {"status": "PERMISSION_DENIED"}})],
    [OK_TOKEN, requests.ReadTimeout("끊김")],
])
def test_google_failure_502(client, account, google, answers):
    google.side_effect = answers
    assert client.post(URL, json={"client_id": CID}).status_code == 502


def test_logs_have_no_key_token_or_visitor_number(client, account, google, caplog):
    caplog.set_level(logging.DEBUG)
    google.side_effect = [OK_TOKEN, requests.ConnectionError(f"{CID} {TOKEN}")]
    assert client.post(URL, json={"client_id": CID}).status_code == 502
    assert "방문 통계 삭제" in caplog.text
    for secret in (CID, TOKEN, EMAIL, account.splitlines()[1]):
        assert secret not in caplog.text


def test_sixth_request_in_five_minutes_429(client, account, google):
    google.side_effect = [OK_TOKEN, _res(200, {})] * 6
    codes = [client.post(URL, json={"client_id": CID}).status_code for _ in range(6)]
    assert codes == [204] * 5 + [429]


@pytest.mark.parametrize("method,path,limited", [
    ("POST", "/api/auth/login", True),
    ("POST", "/api/signup", True),
    ("POST", URL, True),
    ("GET", "/api/signup", False),
    ("GET", URL, False),
])
def test_five_in_five_minutes_only_for_these(client, google, method, path, limited):
    """로그인·가입의 제한이 그대로이고, 이 창구는 보내기(POST)만 묶인다."""
    codes = [client.request(method, path, json={}).status_code for _ in range(6)]
    assert 429 not in codes[:5]
    assert (codes[5] == 429) is limited


def test_only_five_wait_for_google_at_once(client, account, google):
    """구글이 느려도 여섯째부터는 기다리지 않고 503 — 다른 창구가 쓸 스레드를 남긴다."""
    waiting, let_go = threading.Semaphore(0), threading.Event()

    def slow(url, **_):
        waiting.release()
        assert let_go.wait(20)
        return OK_TOKEN if url == ga_deletion.TOKEN_URL else _res(200, {})

    google.side_effect = slow
    with ThreadPoolExecutor(5) as pool:
        five = [pool.submit(ga_deletion.request_user_deletion, CID) for _ in range(5)]
        try:
            assert all(waiting.acquire(timeout=20) for _ in range(5))
            assert client.post(URL, json={"client_id": CID}).status_code == 503
            assert google.call_count == 5
        finally:
            let_go.set()
        assert [f.result() for f in five] == [None] * 5
    assert client.post(URL, json={"client_id": CID}).status_code == 204


def test_full_is_refused_without_waiting(client, account, google, monkeypatch):
    """자리가 날 때까지 기다리면 그동안 스레드를 쥐고 있어 묶는 뜻이 없다."""
    slots = MagicMock()
    slots.acquire.return_value = False
    monkeypatch.setattr(ga_deletion, "_slots", slots)
    assert client.post(URL, json={"client_id": CID}).status_code == 503
    slots.acquire.assert_called_once_with(blocking=False)
    slots.release.assert_not_called()
    google.assert_not_called()


def test_failure_gives_the_place_back(account, google):
    google.side_effect = requests.ConnectTimeout("끊김")
    for _ in range(ga_deletion.MAX_CONCURRENT + 1):
        with pytest.raises(ga_deletion.DeletionFailed):
            ga_deletion.request_user_deletion(CID)


def test_route_runs_in_a_thread():
    """async 로 바뀌면 구글을 기다리는 동안 서버 전체가 멈춘다."""
    assert not inspect.iscoroutinefunction(visit_stats.forget_visitor)
