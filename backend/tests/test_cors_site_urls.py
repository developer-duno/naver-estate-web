"""손님 홈페이지 주소의 CORS 허용 — 대표 주소·옛 주소는 되고 비슷한 가짜 주소는 안 된다 (세션 569).

왜 있나: 대표 주소를 그집얼마.com 으로 바꾸면 브라우저가 새 Origin 으로 집 서버를 부른다. 허용 목록에
없으면 화면은 열려도 자료가 하나도 안 나온다. 환경값(FRONTEND_URL)을 안 고쳐도 되게 코드 상수로 허용한다.

실행: python -m pytest tests/test_cors_site_urls.py -q
"""

import pytest
from fastapi.testclient import TestClient

from config.site_urls import OLD_SITE_URLS, SITE_URL
from main import allowed_origins, app


def _preflight(origin: str):
    """브라우저가 실제 요청 전에 보내는 사전 확인(OPTIONS)."""
    return TestClient(app).options(
        "/health",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )


def test_site_url_is_the_korean_domain():
    """영문 꼴(xn--…)이 정말 「그집얼마.com」 인지 — 한 글자만 틀려도 남의 주소가 된다."""
    assert SITE_URL == "https://" + "그집얼마.com".encode("idna").decode("ascii")


@pytest.mark.parametrize("origin", ["https://xn--2i0b17tjtjo6d.com", "https://2u.pe.kr", "https://www.2u.pe.kr"])
def test_preflight_allows_new_and_old_site(origin):
    res = _preflight(origin)
    assert res.status_code == 200
    assert res.headers["access-control-allow-origin"] == origin
    assert res.headers["access-control-allow-credentials"] == "true"


@pytest.mark.parametrize(
    "origin",
    [
        "https://xn--2i0b17tjtjo6d.com.evil.com",  # 뒤에 덧붙임
        "https://evil-xn--2i0b17tjtjo6d.com",  # 앞에 덧붙임
        "https://evil.xn--2i0b17tjtjo6d.com",  # 하위 주소
        "http://xn--2i0b17tjtjo6d.com",  # 암호화 안 된 주소
        "https://xn--2i0b17tjtjo6d.com:8443",  # 다른 문(포트)
        "https://xn--2i0b17tjtjo6d.co",  # 끝이 다름
        "https://2u.pe.kr.evil.com",
        "null",
    ],
)
def test_preflight_rejects_lookalikes(origin):
    res = _preflight(origin)
    assert res.status_code == 400
    assert "access-control-allow-origin" not in res.headers


def test_allow_list_has_no_wildcard():
    assert "*" not in allowed_origins
    assert {SITE_URL, *OLD_SITE_URLS} <= set(allowed_origins)
