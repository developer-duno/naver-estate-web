"""새 소식 목록 — 정부 게시판에서 고른 부동산 글의 제목·날짜·기관·원문 주소 (세션 582).

인증 없음. 200 에만 `public, max-age=600`(main.py 미들웨어의 기본 머리를 라우트에서 먼저 정한다).
DB 를 못 읽으면(표가 아직 없는 경우 포함) 503 — 빈 목록으로 바꾸지 않는다.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.exc import OperationalError, ProgrammingError
from sqlalchemy.orm import Session

from db.news_queries import list_policy_news
from deps import get_db

router = APIRouter()

_PUBLIC_CACHE = "public, max-age=600"
_BUSY = "잠시 자료를 읽지 못했습니다. 조금 뒤 다시 시도해 주세요"


@router.get("/news")
def get_news(
    response: Response,
    kind: Literal["규제", "대출", "세금", "임대", "공급", "거래", "정책"] | None = None,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0, le=10000),
    db: Session = Depends(get_db),
):
    try:
        result = list_policy_news(db, kind, limit, offset)
    except (OperationalError, ProgrammingError):
        raise HTTPException(status_code=503, detail=_BUSY)
    response.headers["Cache-Control"] = _PUBLIC_CACHE
    return result
