"""세션 574 — 네이버가 HTTP 404 로 막히면 다섯 번에서 멈추기 (사장님 결정 2026-12-24 "5번 막히면 멈추기")

2026-12-23 저녁 네이버가 옛 주소를 닫아 모든 요청이 404 인데, 옛 규칙("404 = 그 자료가 없다는 답")은 세지 않아
매물 상세가 회차마다 500번을 다 부르고 0건인데도 completed 로 끝났다. 잡 7곳에서 본다:
  (1) 전부 404 → 대상 5개에서 멈춤(호출 횟수 정확히) · failed · 이미 있는 우리말 문장 · 간격은 안 늘림
  (2) 404 넷 · 성공 하나 · 404 넷 → 안 멈춤
  (3) 404 하나뿐이고 나머지 성공 → completed
  (4) 매물·단지 자료와 detail_fail_count 는 그대로
  (6) 네이버가 다시 열리면 다음 회차가 저절로 받는다

네이버 호출 0 — 가짜 응답·대기 끔은 B24·B25·B26 시험 도우미를 그대로 쓴다.
"""

from unittest.mock import MagicMock, patch

import pytest

from crawler import service_discover
from db.models import Article, Complex, CrawlJob
from tests import test_b23_b24_blocked_as_failure as b24
from tests import test_b25_blocked_as_failure as b25
from tests import test_b26_small_failures_batch_round as b26
from tests.test_b25_blocked_as_failure import F404, OK, _assert_plain

# (잡, 단위, 대상 하나에 쓰는 네이버 호출 수) — 주간 시세만 단지마다 매매·전세 두 번 부른다
_JOBS = [
    pytest.param("popular", "단지", 1, id="인기단지"),
    pytest.param("batch", "단지", 1, id="매물배치"),
    pytest.param("complex_detail", "단지", 1, id="단지상세"),
    pytest.param("article_detail", "매물", 1, id="매물상세"),
    pytest.param("article_backfill", "매물", 1, id="상세백필"),
    pytest.param("price", "단지", 2, id="주간시세"),
]
_DETAIL = {
    "article_detail": ("crawl_article_details", False, "article_detail"),
    "article_backfill": ("backfill_article_details", True, "article_detail_backfill"),
}


def _run(db, monkeypatch, job_kind: str, kinds: list[str]):
    """잡을 한 번 돌리고 (잡 행, 네이버를 부른 대상 번호 목록, 대상 번호 목록)"""
    if job_kind == "popular":
        return b25._run_popular(db, monkeypatch, kinds)
    if job_kind == "batch":
        return b26._run_batch(db, monkeypatch, kinds)
    if job_kind == "complex_detail":
        return b25._run_complex_detail(db, monkeypatch, kinds)[:3]
    if job_kind == "price":
        return b24._run_price(db, kinds)[:3]
    return b25._run_detail(db, monkeypatch, *_DETAIL[job_kind], kinds)[:3]


@pytest.mark.parametrize("job_kind, unit, per_target", _JOBS)
def test_1_전부_404면_다섯에서_멈추고_failed(db, monkeypatch, job_kind, unit, per_target):
    job, seen, nos = _run(db, monkeypatch, job_kind, [F404] * 30)

    assert len(seen) == 5 * per_target
    assert set(seen) == set(nos[:5])
    assert job.status == "failed"
    assert job.processed_items == 0
    assert job.error_message == f"네이버가 막거나 오류를 내서 30개 {unit} 중 하나도 못 받고 멈췄어요(연속 5개 {unit} 실패)."
    _assert_plain(job.error_message)


@pytest.mark.parametrize("job_kind, unit, per_target", _JOBS)
def test_2_사이에_성공이_있으면_안_멈춘다(db, monkeypatch, job_kind, unit, per_target):
    kinds = [F404] * 4 + [OK] + [F404] * 4 + [OK] * 9
    job, seen, _ = _run(db, monkeypatch, job_kind, kinds)

    assert len(seen) == len(kinds) * per_target, "끝까지 불렀어야 한다"
    assert job.status == "completed"
    assert job.processed_items == 10


@pytest.mark.parametrize("job_kind, unit, per_target", _JOBS)
def test_3_하나만_404면_completed(db, monkeypatch, job_kind, unit, per_target):
    job, seen, _ = _run(db, monkeypatch, job_kind, [OK] * 5 + [F404] + [OK] * 4)

    assert len(seen) == 10 * per_target
    assert job.status == "completed"
    assert job.processed_items == 9


@pytest.mark.parametrize("job_kind", list(_DETAIL))
def test_3_매물_상세_하나만_404면_사유가_남는다(db, monkeypatch, job_kind):
    job, _, _ = _run(db, monkeypatch, job_kind, [OK] * 5 + [F404] + [OK] * 4)
    assert job.error_message == "네이버가 막거나 오류를 내서 10개 매물 중 1개를 못 받았어요."


@pytest.mark.parametrize("job_kind", list(_DETAIL))
def test_4_매물_상세_404는_매물을_건드리지_않는다(db, monkeypatch, job_kind):
    _run(db, monkeypatch, job_kind, [F404] * 8)

    was_crawled = _DETAIL[job_kind][1]
    rows = db.query(Article).all()
    assert len(rows) == 8
    assert {(a.is_active, a.detail_crawled, a.detail_fail_count) for a in rows} == {(True, was_crawled, 0)}


def test_4_목록_404는_그_단지_매물을_지우지_않는다(db, monkeypatch):
    """부르는 단지에 원래 있던 활성 매물이 그대로 남고, 매물 수집 시각도 안 찍힌다"""
    for i in range(6):
        db.add(Article(article_no=f"old{i}", complex_no=f"b26b{i:02d}", trade_type_name="매매", is_active=True))
    db.commit()

    _, seen, nos = _run(db, monkeypatch, "batch", [F404] * 6)

    assert seen == nos[:5]
    assert db.query(Article).filter(Article.is_active.is_(True)).count() == 6
    assert db.query(Complex).filter(Complex.articles_crawled_at.isnot(None)).count() == 0


def test_4_단지_상세_404는_받은_것으로_찍지_않는다(db, monkeypatch):
    _run(db, monkeypatch, "complex_detail", [F404] * 6)
    assert db.query(Complex).count() == 6
    assert db.query(Complex).filter(Complex.detail_crawled_at.isnot(None)).count() == 0


def test_5_새_단지_찾기도_404_다섯_지역에서_멈춘다(db):
    """원래부터 검색 1쪽 실패를 세던 잡 — 404 에서도 그대로인지 붙잡아 둔다"""
    keywords, jobs = b24._run_all_regions_real(db, 8, lambda i: {"error": b24._ERRORS[F404]})

    assert len(keywords) == 5
    assert [j.status for j in jobs] == ["failed"] * 5
    assert jobs[4].error_message == (
        "네이버가 막거나 오류를 내서 이 지역 단지 검색 첫 쪽을 못 받았어요(남은 지역 3곳은 이번 회차에서 멈췄어요)."
    )


@pytest.mark.parametrize("job_kind", list(_DETAIL))
def test_6_다시_열리면_다음_회차가_저절로_받는다(db, monkeypatch, job_kind):
    fn_name, _, job_type = _DETAIL[job_kind]
    _run(db, monkeypatch, job_kind, [F404] * 8)

    monkeypatch.setattr(
        service_discover.NaverEstateAPI, "get_article_detail",
        staticmethod(lambda no: {"articleDetail": {"articleNo": no, "aptHeatMethodTypeName": "개별난방"}}),
    )
    getattr(service_discover, fn_name)(batch_size=50)

    job = b25._last_job(db, job_type)
    assert db.query(CrawlJob).filter(CrawlJob.job_type == job_type).count() == 2
    assert (job.status, job.processed_items, job.error_message) == ("completed", 8, None)


def test_6_주간_시세도_다시_열리면_이어서_받는다(db, monkeypatch):
    from crawler import service_price

    _run(db, monkeypatch, "price", [F404] * 7)
    with (
        patch("crawler.service_price._throttle", MagicMock()),
        patch("crawler.service_price.NaverEstateAPI.get_complex_prices", return_value={"marketPrices": []}),
    ):
        service_price.collect_price_history(batch_size=50, scheduler_job_id="collect_prices")

    job = b25._last_job(db, "price_history")
    assert (job.status, job.processed_items) == ("completed", 7)


@pytest.mark.parametrize("job_kind", list(_DETAIL))
def test_7_매물_상세_404에는_간격을_늘리지_않는다(db, monkeypatch, job_kind):
    throttle = b26._detail_with_fake_throttle(db, monkeypatch, *_DETAIL[job_kind], [F404] * 6)
    throttle.on_rate_limit.assert_not_called()


def test_7_단지_상세와_주간_시세도_404에는_간격을_늘리지_않는다(db, monkeypatch):
    detail_throttle = b25._run_complex_detail(db, monkeypatch, [F404] * 6)[3]
    price_throttle = b24._run_price(db, [F404] * 6)[3]
    detail_throttle.on_rate_limit.assert_not_called()
    price_throttle.on_rate_limit.assert_not_called()
