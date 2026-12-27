"""구글 애널리틱스에 「이 방문자의 기록을 지워 달라」고 요청한다 (세션 584 방문 통계 동의 띠).

구글 공식 문서(2026-12-28 확인):
- 요청 꼴: POST https://analyticsadmin.googleapis.com/v1alpha/properties/{번호}:submitUserDeletion, 본문 {"clientId": "…"}
  https://developers.google.com/analytics/devguides/config/admin/v1/rest/v1alpha/properties/submitUserDeletion
- 권한 범위: https://www.googleapis.com/auth/analytics.edit
- 서비스 계정으로 토큰 받기: https://developers.google.com/identity/protocols/oauth2/service-account

설정 둘 다 있어야 돈다 — GA_PROPERTY_ID(속성 번호) · GA_SERVICE_ACCOUNT_FILE(서비스 계정 열쇠 파일 자리).
⛔ 로그와 오류 글자에 열쇠·토큰·방문자 번호를 넣지 않는다. 구글이 답한 상태 번호와 오류 종류 이름만 남긴다.
"""

import json
import logging
import os
import re
import threading
import time
from pathlib import Path

import jwt
import requests

logger = logging.getLogger(__name__)

TOKEN_URL = "https://oauth2.googleapis.com/token"
DELETE_URL = "https://analyticsadmin.googleapis.com/v1alpha/properties/{property_id}:submitUserDeletion"
SCOPE = "https://www.googleapis.com/auth/analytics.edit"
# (연결, 응답) 초 — 두 번 부르므로 길어야 30초. 화면은 15초에서 끊고 다음 방문에 다시 보낸다
TIMEOUT = (5, 10)
# 구글이 느릴 때 이 창구가 서버의 스레드를 다 차지해 다른 창구를 밀어내지 않게 한다
MAX_CONCURRENT = 5
_slots = threading.BoundedSemaphore(MAX_CONCURRENT)


class DeletionNotConfigured(Exception):
    """설정이 없거나 열쇠 파일을 읽을 수 없다."""


class DeletionBusy(Exception):
    """구글을 기다리는 요청이 이미 MAX_CONCURRENT 건이다."""


class DeletionFailed(Exception):
    """구글이 거절했거나 답하지 않았다."""


def _load_settings() -> tuple[str, dict]:
    property_id = os.getenv("GA_PROPERTY_ID", "").strip()
    key_file = os.getenv("GA_SERVICE_ACCOUNT_FILE", "").strip()
    if not re.fullmatch(r"[0-9]+", property_id) or not key_file:
        raise DeletionNotConfigured
    try:
        info = json.loads(Path(key_file).read_text(encoding="utf-8"))
        return property_id, {"email": info["client_email"], "key": info["private_key"]}
    except (OSError, ValueError, KeyError, TypeError) as e:
        logger.error("방문 통계 삭제: 서비스 계정 파일을 읽지 못함 (%s)", type(e).__name__)
        raise DeletionNotConfigured from None


def _signed_assertion(account: dict) -> str:
    now = int(time.time())
    claims = {"iss": account["email"], "scope": SCOPE, "aud": TOKEN_URL, "iat": now, "exp": now + 600}
    try:
        return jwt.encode(claims, account["key"], algorithm="RS256")
    except (jwt.PyJWTError, ValueError, TypeError) as e:
        logger.error("방문 통계 삭제: 서비스 계정 열쇠로 서명하지 못함 (%s)", type(e).__name__)
        raise DeletionNotConfigured from None


def _post(step: str, url: str, **kwargs) -> requests.Response:
    try:
        res = requests.post(url, timeout=TIMEOUT, allow_redirects=False, **kwargs)
    except requests.RequestException as e:
        logger.warning("방문 통계 삭제: %s 실패 (%s)", step, type(e).__name__)
        raise DeletionFailed from None
    if res.status_code != 200:
        logger.warning("방문 통계 삭제: %s 실패 (응답 %d)", step, res.status_code)
        raise DeletionFailed
    return res


def request_user_deletion(client_id: str) -> None:
    """방문자 번호 하나를 지워 달라고 요청한다. 구글이 받아들이면 조용히 끝난다."""
    property_id, account = _load_settings()
    if not _slots.acquire(blocking=False):
        logger.warning("방문 통계 삭제: 동시 %d건이 차서 돌려보냄", MAX_CONCURRENT)
        raise DeletionBusy
    try:
        token_res = _post("토큰 받기", TOKEN_URL, data={
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": _signed_assertion(account),
        })
        try:
            token = token_res.json()["access_token"]
        except (ValueError, KeyError, TypeError):
            logger.warning("방문 통계 삭제: 토큰 응답 모양이 다름")
            raise DeletionFailed from None
        _post("삭제 요청", DELETE_URL.format(property_id=property_id),
              json={"clientId": client_id}, headers={"Authorization": f"Bearer {token}"})
    finally:
        _slots.release()
