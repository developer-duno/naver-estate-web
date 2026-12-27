"""방문 통계(구글 애널리틱스) 그만두기 — 이미 보낸 기록을 구글에 지워 달라고 요청한다 (세션 584).

- POST /api/visit-stats/forget  {client_id: "숫자.숫자"} → 204
  꼴이 틀리면 422 · 설정이 없거나 동시 요청이 차면 503 · 구글이 받아들이지 않으면 502 · 한 IP 가 5분에 5번을 넘기면 429(auth/rate_limiter.py)

로그인하지 않은 손님도 쓴다. 화면은 204 를 받을 때까지 번호를 그 브라우저에 두고 다음 방문에 다시 보낸다.
"""

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

from services.ga_deletion import DeletionBusy, DeletionFailed, DeletionNotConfigured, request_user_deletion

router = APIRouter()


class ForgetIn(BaseModel):
    client_id: str = Field(pattern=r"^[0-9]{1,20}\.[0-9]{1,20}$")


# async 로 바꾸지 말 것 — 구글을 기다리는 동안 서버 전체가 멈춘다(def 라야 스레드에서 돈다)
@router.post("/forget", status_code=204)
def forget_visitor(body: ForgetIn):
    try:
        request_user_deletion(body.client_id)
    except (DeletionNotConfigured, DeletionBusy):
        raise HTTPException(status_code=503, detail="방문 통계 삭제 요청을 아직 받을 수 없습니다") from None
    except DeletionFailed:
        raise HTTPException(status_code=502, detail="구글에 삭제를 요청하지 못했습니다") from None
    return Response(status_code=204)
