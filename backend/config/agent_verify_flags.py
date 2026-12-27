"""공인중개사 인증 신청 온·오프 스위치 (세션 583, 사장님 결정 2026-12-27).

지금은 인증을 새로 받지 않는다. 코드와 받아 둔 신청 자료는 지우지 않고 **신청하는 길만** 막는다.
화면만 감추면 주소를 직접 불러 신청할 수 있고, 조건이 맞으면 관리자 손을 거치지 않고 자동 승인까지 된다.

기본값이 꺼짐이라 운영 .env 를 안 고쳐도 배포와 재시작만으로 닫힌다. 매물을 정식 제휴로 받게 되면
.env 에 `AGENT_VERIFY_ENABLED=true` 한 줄 + 재시작으로 옛 동작이 그대로 돌아온다.

막지 않는 것 = 내 인증 상태 보기(/api/verify/status) · 관리자의 신청 심사(/api/admin/verifications) · 이미 승인된 회원의 권한.
"""

import os

from fastapi import HTTPException

AGENT_VERIFY_ENABLED = os.getenv("AGENT_VERIFY_ENABLED", "false").lower() == "true"

# 꺼진 동안 신청 길이 돌려주는 글 (손님 화면에 그대로 보인다)
AGENT_VERIFY_DISABLED_DETAIL = "지금은 공인중개사 인증을 받지 않습니다"


def require_agent_verify_enabled() -> None:
    """신청 길 잠금 — 꺼져 있으면 403. 값은 부를 때마다 모듈에서 읽는다(시험이 patch.object 로 켜고 끈다)."""
    if not AGENT_VERIFY_ENABLED:
        raise HTTPException(status_code=403, detail=AGENT_VERIFY_DISABLED_DETAIL)
