"""새 소식(policy_news, V078) 조회 — routers/news.py 가 쓴다 (세션 582)."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from db.models import PolicyNews

_COLUMNS = (
    PolicyNews.id, PolicyNews.agency, PolicyNews.title, PolicyNews.published_on, PolicyNews.url,
    PolicyNews.kind, PolicyNews.is_big, PolicyNews.notice_no, PolicyNews.area,
)


def list_policy_news(db: Session, kind: str | None, limit: int, offset: int) -> dict:
    """숨기지 않은 글 — 최신 게시일 먼저, 같은 날은 큰 규제 먼저, 그다음 id 순."""
    where = [PolicyNews.hidden.is_(False)]
    if kind is not None:
        where.append(PolicyNews.kind == kind)
    rows = db.execute(
        select(*_COLUMNS).where(*where)
        .order_by(PolicyNews.published_on.desc(), PolicyNews.is_big.desc(), PolicyNews.id)
        .limit(limit).offset(offset)
    ).mappings().all()
    total = db.scalar(select(func.count()).select_from(PolicyNews).where(*where))
    return {"items": [dict(r) for r in rows], "total": total}
