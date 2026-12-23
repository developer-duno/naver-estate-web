"""매물 조회 쿼리 (필터 + 정렬 + 페이지네이션)"""

from typing import Optional

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from db.article_visibility import article_visible
from db.models import Article
from db.query_helpers import _build_filter_conditions, _build_order_clause


def _listing_conditions(complex_no: str, filters: Optional[dict]) -> list:
    """목록에 보일 매물의 조건 — 목록·전체 수·있는지 보기가 같이 쓴다."""
    conditions = [
        Article.complex_no == complex_no,
        Article.is_active == True,  # noqa: E712
        article_visible(),
    ]
    if filters:
        conditions.extend(_build_filter_conditions(filters))
    return conditions


def has_articles_by_complex(
    db: Session,
    complex_no: str,
    filters: Optional[dict] = None,
    article_nos: Optional[set[str]] = None,
) -> bool:
    """조건에 맞는 매물이 하나라도 있나 — 세지도 정렬하지도 않고 한 건만 찾는다.

    article_nos 를 주면 그 매물들 가운데서만 본다(엑셀 「선택 N건 내보내기」).
    """
    conditions = _listing_conditions(complex_no, filters)
    if article_nos is not None:
        conditions.append(Article.article_no.in_(article_nos))
    return db.execute(select(Article.article_no).where(and_(*conditions)).limit(1)).first() is not None


def get_articles_by_complex(
    db: Session,
    complex_no: str,
    filters: Optional[dict] = None,
    sort_by: str = "rank",
    page: int = 1,
    page_size: int = 50,
) -> tuple[list[Article], int]:
    """단지별 매물 조회 (필터링 + 정렬 + 페이지네이션)

    Returns:
        (articles, total_count)
    """
    conditions = _listing_conditions(complex_no, filters)

    count_stmt = (
        select(func.count())
        .select_from(Article)
        .where(and_(*conditions))
    )
    total_count = db.execute(count_stmt).scalar() or 0

    order_clause = _build_order_clause(sort_by)

    stmt = (
        select(Article)
        .where(and_(*conditions))
        .order_by(*order_clause)
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    articles = db.execute(stmt).scalars().all()

    return articles, total_count


def get_article_by_no(db: Session, article_no: str) -> Optional[Article]:
    """매물번호로 매물 상세 조회"""
    return db.get(Article, article_no)
