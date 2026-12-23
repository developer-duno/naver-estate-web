"""마지막 확인이 30일 넘은 매물은 손님·중개사 읽기에서만 빠진다 (사장님 결정 2026-12-24 · 세션 576).

시각은 NOW 로 고정한다. 단지 H1 = 보임 2 · 숨김 3 · 내려감 1, H2 = 보임 3 · 숨김 1 — 두 축이 같은 수가 되지 않게.
「내려감」 = 어제 확인했지만 is_active 가 거짓인 매물 — 숨김 조건만 남고 is_active 조건이 빠지면 여기서 걸린다.
층별 집계·태그 SQL 은 PostgreSQL 전용이라 SQLite 가 못 돌린다 → 보내는 SQL 글자와 값만 본다.
"""
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import select, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.elements import TextClause

import db.article_visibility as vis
from db import queries
from db.complex_queries import get_complexes_for_article_crawl, get_complexes_for_popular_crawl
from db.models import Article, Complex, RateLimitCounter
from routers.live import _detail_worker
from routers.live.search import _get_article_counts
from services.upsert import deactivate_complex_articles, delete_missing_articles
from shared.constants import LISTING_HIDE_AFTER_DAYS

NOW = datetime(2026, 12, 24, 0, 0, tzinfo=timezone.utc)
CUTOFF = datetime(2026, 11, 24, 0, 0, tzinfo=timezone.utc)
# (매물, 단지, 거래, 가격, 동, 방향, 마지막 확인이 며칠 전)
ROWS = [
    ("V1", "H1", "매매", 100, "101동", "남향", 1),
    ("V2", "H1", "전세", 50, "102동", "동향", 29),
    ("X1", "H1", "매매", 900, "201동", "북향", 31),
    ("X2", "H1", "매매", 800, "202동", "북향", 40),
    ("X3", "H1", "월세", 700, "203동", "서향", 31),
    ("OFF", "H1", "전세", 600, "301동", "남서향", 1),
    ("V3", "H2", "매매", 10, "1동", "남향", 0),
    ("V4", "H2", "매매", 10, "1동", "남향", 0),
    ("V5", "H2", "월세", 10, "1동", "남향", 0),
    ("X4", "H2", "단기임대", 10, "9동", "북향", 31),
]


@pytest.fixture
def listings(db, monkeypatch):
    """시각을 NOW 로 멈추고 두 단지에 매물을 심는다."""
    monkeypatch.setattr(vis, "utcnow", lambda: NOW)
    # articles_crawled_at 이 찍혀 있어야 수집 대상 고르기의 「발굴」 몫으로는 못 뽑힌다
    db.add_all(Complex(complex_no=no, complex_name=no, articles_crawled_at=NOW) for no in ("H1", "H2"))
    db.add_all(
        Article(article_no=no, complex_no=cno, trade_type_name=trade, numeric_price=price, area2_m2=80,
                building_name=dong, direction=direction, is_active=no != "OFF", price_changed_at=NOW,
                last_seen_at=NOW - timedelta(days=days))
        for no, cno, trade, price, dong, direction, days in ROWS
    )
    db.commit()
    return db


class _PgSession:
    """PostgreSQL 인 척하는 세션 — 원문 SQL 은 적어만 두고 빈 결과를, ORM 문장은 진짜 SQLite 결과를 준다."""

    bind = SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))

    def __init__(self, db):
        self._db, self.texts = db, []
        self.query = db.query

    def execute(self, stmt):
        if not isinstance(stmt, TextClause):
            return self._db.execute(stmt)
        self.texts.append(stmt.compile(dialect=postgresql.dialect()))
        return SimpleNamespace(all=lambda: [], fetchall=lambda: [])


def _assert_hides(compiled):
    where = re.search(r"WHERE(.+?)(GROUP BY|ORDER BY)", str(compiled), re.S).group(1)
    where = " ".join(where.split())
    assert "is_active = true" in where.lower()
    assert "AND last_seen_at >= %(visible_since)s" in where
    assert compiled.params["visible_since"] == CUTOFF


def test_기준은_30일이고_화면_상수와_같다():
    assert LISTING_HIDE_AFTER_DAYS == 30
    assert vis.visible_since(NOW) == CUTOFF
    front = Path(__file__).resolve().parents[2] / "frontend/src/lib/constants.ts"
    assert f"export const LISTING_HIDE_AFTER_DAYS = {LISTING_HIDE_AFTER_DAYS};" in front.read_text(encoding="utf-8")


@pytest.mark.parametrize("now", [NOW, NOW + timedelta(microseconds=500000)])
def test_경계_30일_정각은_보이고_1초_넘으면_숨긴다(db, now):
    """ORM 조건과 원문 SQL 조건이 같은 답을 낸다. 소수 초가 있는 시각도 본다(SQLite 는 글자로 견준다)."""
    edge = now - timedelta(days=30)
    for no, seen in (("ON", edge), ("OVER", edge - timedelta(seconds=1))):
        db.add(Article(article_no=no, complex_no="B", last_seen_at=seen))
    db.commit()
    assert db.execute(select(Article.article_no).where(vis.article_visible(now))).scalars().all() == ["ON"]
    raw = text(f"SELECT article_no FROM articles WHERE {vis.VISIBLE_SQL}").bindparams(vis.visible_since_param(now))
    assert db.execute(raw).scalars().all() == ["ON"]


def test_매물_목록과_전체_수(listings):
    articles, total = queries.get_articles_by_complex(listings, "H1")
    assert {a.article_no for a in articles} == {"V1", "V2"}
    assert total == 2


def test_단지_매물_수(listings):
    assert queries.get_complex_article_count(listings, "H1") == 2


def test_여러_단지_매물_수(listings):
    assert queries.get_article_counts_by_complexes(listings, ["H1", "H2"]) == {"H1": 2, "H2": 3}


def test_검색_결과_매물_수(listings):
    assert _get_article_counts(listings, ["H1", "H2"]) == {"H1": 2, "H2": 3}


def test_거래유형별_매물_수(listings):
    assert queries.get_trade_type_counts(listings, "H1") == {"매매": 1, "전세": 1, "월세": 0, "단기임대": 0}


def test_여러_단지_거래유형별_매물_수(listings):
    assert queries.get_trade_type_counts_by_complexes(listings, ["H1", "H2"]) == {
        "H1": {"매매": 1, "전세": 1, "월세": 0, "단기임대": 0},
        "H2": {"매매": 2, "전세": 0, "월세": 1, "단기임대": 0},
    }


def test_면적별_호가_통계(listings):
    stats = queries.get_price_stats_aggregated(listings, "H1")
    assert stats["total_articles"] == 2
    assert stats["by_area"] == [{"label": "80m²", "maemae": 100, "maemae_count": 1, "jeonse": 50, "jeonse_count": 1}]


def test_층별_호가_통계_SQL_글자(listings):
    """층별 SQL 은 SQLite 가 못 돌려 결과는 못 본다 — 면적별·층별 두 문장 모두 조건과 값이 실리는지만."""
    pg = _PgSession(listings)
    queries.get_price_stats_aggregated(pg, "H1")
    assert ["floor_tier" in str(c) for c in pg.texts] == [False, True]
    for compiled in pg.texts:
        _assert_hides(compiled)


def test_가격_변동_매물(listings):
    assert {a.article_no for a in queries.get_price_changed_articles(listings, "H1")} == {"V1", "V2"}


def test_고유값_목록(listings):
    assert queries.get_distinct_values(listings, "H1", "building_name") == ["101동", "102동"]


def test_필터_후보(listings):
    """동·방향은 진짜 결과로, 태그(unnest — PostgreSQL 전용)는 SQL 글자로."""
    pg = _PgSession(listings)
    result = queries.get_filter_options(pg, "H1")
    assert result["building_names"] == ["101동", "102동"]
    assert result["directions"] == ["남향", "동향"]
    assert ["unnest(tags)" in str(c) for c in pg.texts] == [True]
    _assert_hides(pg.texts[0])


def test_자료는_그대로고_다시_확인되면_다시_보인다(listings):
    hidden = queries.get_article_by_no(listings, "X1")  # 하나 보기(즐겨찾기 링크)는 숨긴 매물도 연다
    assert hidden is not None and hidden.is_active is True
    hidden.last_seen_at = NOW
    listings.commit()
    assert queries.get_complex_article_count(listings, "H1") == 3


def test_수집_대상_고르기는_숨긴_매물만_있는_단지도_고른다(listings):
    """숨김이 수집까지 막으면 그 단지는 다시 확인될 길이 없다."""
    listings.query(Article).filter(Article.article_no.in_(["V1", "V2"])).delete()
    listings.query(Complex).filter(Complex.complex_no == "H2").delete()
    listings.commit()
    assert queries.get_complex_article_count(listings, "H1") == 0
    assert [c.complex_no for c in get_complexes_for_article_crawl(listings, limit=5)] == ["H1"]
    assert [c.complex_no for c in get_complexes_for_popular_crawl(listings, limit=5)] == ["H1"]


# ── 숨김이 정리·수집으로 번지지 않는다 — 숨긴 매물(X1~X3)도 보이는 매물과 똑같이 다룬다 ──


def test_네이버에서_사라진_매물_정리는_숨긴_매물도_지운다(listings):
    delete_missing_articles(listings, "H1", {"V1"})
    left = listings.execute(select(Article.article_no).order_by(Article.article_no)).scalars().all()
    assert left == ["V1", "V3", "V4", "V5", "X4"]


def test_빈_목록_단지_비활성화는_숨긴_매물도_내린다(listings):
    assert deactivate_complex_articles(listings, "H1") == 5  # 보임 2 + 숨김 3(이미 내려간 OFF 는 빼고)
    active = select(Article.article_no).where(Article.is_active == True).order_by(Article.article_no)  # noqa: E712
    assert listings.execute(active).scalars().all() == ["V3", "V4", "V5", "X4"]


def test_상세_받기는_숨긴_매물도_받는다(listings, monkeypatch):
    called, status = [], []
    monkeypatch.setattr(_detail_worker, "DETAIL_CRAWL_DELAY", 0)
    monkeypatch.setattr(_detail_worker, "record_call", lambda *a, **k: None)
    monkeypatch.setattr(_detail_worker, "_update_crawl_status", lambda cno, **kw: status.append(kw))
    monkeypatch.setattr(_detail_worker.NaverEstateAPI, "get_article_detail", staticmethod(called.append))
    _detail_worker._crawl_details_for_complex(listings, "H1")
    assert sorted(called) == ["V1", "V2", "X1", "X2", "X3"]
    assert status[0] == {"detail_total": 5, "detail_crawled_count": 0, "detail_skipped_count": 0}


def test_숨긴_매물만_남은_단지의_엑셀은_몫을_깎지_않는_404(client, listings, approved_headers):
    listings.query(Article).filter(Article.article_no.in_(["V1", "V2"])).delete()
    listings.commit()
    for query in ("", "&selected_articles=X1,X2"):
        res = client.post(f"/api/articles/export?complex_no=H1{query}", headers=approved_headers)
        assert res.status_code == 404
    assert listings.query(RateLimitCounter).count() == 0
