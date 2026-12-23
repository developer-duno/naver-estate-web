"""매물을 화면에 보일지 정하는 기준 한 곳 — 마지막 확인이 30일 넘은 매물은 뺀다 (사장님 결정 2026-12-24).

손님·중개사가 보는 읽기(목록·엑셀·매물 수·호가 통계·필터 후보)에만 쓴다. 자료를 지우거나 is_active 를 바꾸지 않으므로
매물을 다시 받으면(services/upsert.py 가 last_seen_at 을 지금으로) 저절로 다시 보인다.
수집 대상 고르기·관리자 집계·매물 하나 보기(get_article_by_no)·전체 매물 수(get_db_stats)에는 쓰지 않는다.
"""

from datetime import datetime, timedelta

from sqlalchemy import DateTime, bindparam

from db.models import Article
from shared.constants import LISTING_HIDE_AFTER_DAYS
from utils import utcnow

# 원문 SQL 용 조건 — visible_since_param() 과 늘 짝으로 쓴다(DB 의 now() 는 SQLite 시험이 못 돈다).
VISIBLE_SQL = "last_seen_at >= :visible_since"


def visible_since(now: datetime | None = None) -> datetime:
    """이 시각까지 확인된 매물만 보인다 — 정확히 30일 전은 보임, 그보다 오래되면 숨김."""
    return (now or utcnow()) - timedelta(days=LISTING_HIDE_AFTER_DAYS)


def article_visible(now: datetime | None = None):
    """ORM 조건 — is_active 조건 옆에 같이 건다."""
    return Article.last_seen_at >= visible_since(now)


def visible_since_param(now: datetime | None = None):
    """VISIBLE_SQL 의 값 — 칸과 같은 형으로 적어 SQLite 에서도 저장된 글자와 같은 꼴로 견준다."""
    return bindparam("visible_since", visible_since(now), DateTime(timezone=True))
