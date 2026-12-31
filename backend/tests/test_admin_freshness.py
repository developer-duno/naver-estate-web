"""관리자 데이터 신선도 엔드포인트 테스트

실행: python -m pytest tests/test_admin_freshness.py -v
"""
from datetime import date, datetime, timedelta, timezone

import jwt
import pytest

from db.mb_models import MBTrade, OfficetelPresaleSchedule, RentalScheduleOfficial
from db.models import Article, Complex, ComplexOfficialPrice, CrawlJob, RegionStats, UserProfile
from routers.admin.freshness import invalidate_freshness_cache

JWT_SECRET = "test-secret-key-for-testing-only"


def _token(sub):
    return jwt.encode({"sub": sub, "aud": "authenticated", "email": f"{sub}@test.com"}, JWT_SECRET, algorithm="HS256")


def _make_admin(db, uid="a1"):
    db.add(UserProfile(user_id=uid, email=f"{uid}@test.com", role="admin", status="approved"))
    db.commit()


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def _get_item(items, key):
    return next(i for i in items if i["key"] == key)


# ── 인증 ──

def test_freshness_no_auth_401(client):
    """인증 없이 → 401"""
    assert client.get("/api/admin/data-freshness").status_code == 401


# ── 빈 DB ──

def test_freshness_empty_db_unknown(client, db):
    """빈 테이블 → count=0, last_updated=None, status='unknown'"""
    _make_admin(db)
    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    assert res.status_code == 200
    body = res.json()
    assert len(body["items"]) == 19  # 세션 359 신규 8종 + V051 K-apt 2종(단지매칭·관리비) 편입 − 세션604 대기질 + 세션 581 전세 신고 + 세션 582 새 소식
    for item in body["items"]:
        assert item["count"] == 0
        assert item["last_updated"] is None
        assert item["status"] == "unknown"


# ── 신호등 분기 ──

def test_freshness_status_thresholds(client, db):
    """green / yellow / red 분기 — 단지(주1회=604800초) 기준 시각 주입.

    green: now - 1일 (1.0×, ≤1.5x)
    yellow: now - 9일 (1.29x, ≤1.5x → green) ❌ → 9일은 1.286x 라 green.
            10.5일=1.5x 경계, 12일=1.71x → yellow 진입
    red: now - 22일 (3.14x → red)
    """
    _make_admin(db)
    now = datetime.now(timezone.utc)

    # 단지 1: green 후보 (1일 전)
    db.add(Complex(complex_no="C_GREEN", complex_name="green", last_crawled_at=now - timedelta(days=1)))
    # 동네 공식 통계 행: 31일 주기에서 100일 전 = 3.2x → red (세션 473 — 옛 범죄통계 카드 자리)
    db.add(RegionStats(region_code="44131", period="202601", stat_code="reb_apt_jeonse_ratio_median",
                       value=79.4, source="시험", loaded_at=now - timedelta(days=100)))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    assert res.status_code == 200
    items = res.json()["items"]

    complexes = _get_item(items, "complexes")
    assert complexes["count"] == 1
    assert complexes["status"] == "green", f"1일 전이면 green: {complexes}"

    region = _get_item(items, "region_stats")
    assert region["count"] == 1
    # 월 작업(31일 주기)에서 100일 전 = 3.2x → red
    assert region["status"] == "red", f"100일 전이면 red: {region}"


def test_freshness_status_yellow_boundary(client, db):
    """노랑 경계: 단지 주기 7일 → 1.5x=10.5일 ~ 3x=21일 사이 = yellow"""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(Complex(complex_no="C_Y", complex_name="y", last_crawled_at=now - timedelta(days=15)))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "complexes")
    # 15일 / 7일 = 2.14x → yellow (1.5x ~ 3x)
    assert item["status"] == "yellow", item


@pytest.mark.parametrize("today", [
    {"status": "completed", "processed_items": 0},   # 창구가 빈 응답만 준 회차
    {"status": "failed", "processed_items": 40},     # 조금 저장하고 실패한 회차
])
def test_public_rents_는_저장이_있는_정상_회차만_센다(client, db, today):
    """전세 신고 카드(주 1회): 22일 전 정상 회차 뒤 오늘 0건·실패 회차가 있어도 빨강 그대로(세션 581)."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    good = now - timedelta(days=22)
    db.add_all([
        CrawlJob(job_type="public_rent_data", scheduler_job_id="collect_public_rents", status="completed",
                 processed_items=1200, started_at=good, completed_at=good),
        CrawlJob(job_type="public_rent_data", scheduler_job_id="collect_public_rents",
                 started_at=now, completed_at=now, **today),
    ])
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "public_rents")
    assert item["status"] == "red", item
    assert item["count"] == 1200
    assert item["last_updated"].startswith(good.date().isoformat())


# ── public_trades = mibunyang 외부 월간 테이블 (거짓경보 회귀 가드, 세션 343) ──
#
# trades 는 mibunyang 이 매월 6일 단독 write 하는 외부 소유 테이블이고 naver-estate 는
# read-only 다. 예전엔 이 종목이 7일 주기 + collect_public_trades 잡으로 잘못 붙어, 매월
# 하순 trades age 가 21일(7일×3)을 넘겨 red → 텔레그램 가짜 경보를 냈다. 30일 주기로
# 바꿔 red 임계를 90일로 올려 진짜 3개월+ 장기 단절만 잡히게 한다. MBTrade.recorded_at
# 은 Date 타입이라 주입값은 date(datetime 아님) — freshness._to_utc 가 자정 UTC 로 승격.

def test_public_trades_25days_green(client, db):
    """trades 최신이 25일 전이면 green — 매월 하순 거짓경보 안 남 (25/30=0.83×, ≤1.5×)."""
    _make_admin(db)
    db.add(MBTrade(region="서울", recorded_at=date.today() - timedelta(days=25)))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "public_trades")
    assert item["status"] == "green", f"25일 전이면 green(0.83×): {item}"


def test_public_trades_100days_red(client, db):
    """trades 최신이 100일 전이면 red — 진짜 장기단절(3개월+)은 여전히 잡힘 (3.33×)."""
    _make_admin(db)
    db.add(MBTrade(region="서울", recorded_at=date.today() - timedelta(days=100)))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "public_trades")
    assert item["status"] == "red", f"100일 전이면 red(3.33×): {item}"


def test_public_trades_meta_is_external(client, db):
    """public_trades 는 외부 월간 테이블 동형 메타 — 주기 30일 + 정기작업 없음(unsold 동형).

    이 단언이 깨지면 누군가 7일/collect_public_trades 로 되돌려 거짓경보를 재도입한 것.
    """
    _make_admin(db)
    db.add(MBTrade(region="서울", recorded_at=date.today() - timedelta(days=10)))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "public_trades")
    assert item["expected_interval_seconds"] == 86400 * 30, item
    assert item["last_job"] is None, f"외부 테이블이라 정기작업 메타 없어야: {item}"


# ── 신규 3종(오피스텔·민간임대·공시가격) "조용한 실패" 감시 (세션 359) ──
#
# 배경: 세 수집기는 API 가 예외 없이 빈 응답을 줘도 job.status="completed"/
# total_items=0 으로 정상 기록된다(설계 의도 — 스케줄러를 안 죽임). monitor.py 의
# "작업 실패"(status=failed) 감지는 status 가 completed 라 이 상황을 못 잡는다.
# 이 신선도 카드가 "데이터 미축적"(테이블의 실제 최신 시각) 축으로 그 사각지대를
# 메운다 — 아래 테스트가 실제로 red 로 격상되는지 직접 재현해 회귀를 막는다.

def test_officetel_presale_fresh_green(client, db):
    """오피스텔 청약 최신 fetched_at 이 1일 전이면 green(주간 7일 주기, 0.14×)."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(OfficetelPresaleSchedule(
        house_manage_no="H1", house_nm="테스트오피스텔", fetched_at=now - timedelta(days=1),
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "officetel_presale")
    assert item["count"] == 1
    assert item["status"] == "green", f"1일 전이면 green: {item}"


def test_officetel_presale_stale_goes_red(client, db):
    """핵심 회귀 가드: 오피스텔 청약이 3주(21일=3×) 넘게 안 갱신되면 red —
    수집이 '조용히 실패'(0건인데 completed)해도 이 신호로 잡힌다는 증거."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(OfficetelPresaleSchedule(
        house_manage_no="H1", house_nm="테스트오피스텔", fetched_at=now - timedelta(days=25),
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "officetel_presale")
    assert item["status"] == "red", f"25일 전(3.57×)이면 red: {item}"


def test_rental_presale_fresh_green(client, db):
    """민간임대 청약도 오피스텔과 동일 주간(7일) 주기 — 1일 전이면 green."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(RentalScheduleOfficial(
        house_manage_no="R1", house_nm="테스트임대", fetched_at=now - timedelta(days=1),
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "rental_presale")
    assert item["count"] == 1
    assert item["status"] == "green", f"1일 전이면 green: {item}"


@pytest.mark.parametrize("days_ago, status", [(100, "green"), (540, "green"), (555, "yellow"), (1090, "yellow"), (1100, "red")])
def test_official_price_yearly_meta(client, db, days_ago, status):
    """공시가격은 해마다 한 번(365일 · 세션 600) — 547일(1.5×)까지 green, 1,095일(3×)까지 yellow, 그 뒤 red."""
    _make_admin(db)
    db.add(ComplexOfficialPrice(
        complex_no="1", stdr_year="2026", prvuse_ar="84.00",
        price_median=500000000, ho_count=10,
        collected_at=datetime.now(timezone.utc) - timedelta(days=days_ago),
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "official_price")
    assert item["count"] == 1
    assert item["expected_interval_seconds"] == 86400 * 365, item
    assert item["status"] == status, item


# ── 전수조사로 발견된 사각지대 2종: 매물 상세 보강·응급의료기관 (세션 359) ──
#
# 배경: crawl_details(매물 상세 보강)와 collect_emergency(응급의료기관) 는 몇 시간이고
# 매번 0건만 처리해도 status="completed"로 정상 종료돼 monitor.py 의 "작업 실패"·
# "작업 마비" 축 어디도 못 잡는 사각지대였다(17개 스케줄러 잡 전수조사로 발견).
# air_quality/childcare/(옛)범죄통계 는 이미 있는데 emergency 만 등록 누락이었고,
# crawl_details 는 애초에 전용 카드가 없었다 — CrawlJob.completed_at 경유(childcare 패턴).

def test_article_detail_fresh_green(client, db):
    """매물 상세 보강 최신 완료가 30분 전이면 green(90분 주기, 0.33×)."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="article_detail", scheduler_job_id="crawl_details", status="completed",
        started_at=now - timedelta(minutes=31), completed_at=now - timedelta(minutes=30),
        processed_items=100, total_items=100,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "article_detail")
    assert item["status"] == "green", f"30분 전이면 green: {item}"


def test_article_detail_completed_zero_items_still_stale_goes_red(client, db):
    """핵심 회귀 가드: '완료(completed)로 기록되지만 매번 0건만 처리'하며 5시간
    넘게 안 갱신되면 red — 사장님이 지적한 '조용히 뻗어도 아무도 모른다' 시나리오를
    직접 재현. status가 completed 인데도(작업실패 축은 못 잡음) 이 축이 잡는다."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="article_detail", scheduler_job_id="crawl_details", status="completed",
        started_at=now - timedelta(hours=5, minutes=1), completed_at=now - timedelta(hours=5),
        processed_items=0, total_items=0,  # 0건 처리 — "완료"지만 사실상 무동작
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "article_detail")
    assert item["status"] == "red", f"5시간 전(90분×3.33)이면 red: {item}"


def test_emergency_fresh_green(client, db):
    """응급의료기관 최신 완료가 1일 전이면 green(월간 30일 주기, 0.033×)."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="emergency", scheduler_job_id="collect_emergency", status="completed",
        started_at=now - timedelta(days=1, minutes=1), completed_at=now - timedelta(days=1),
        processed_items=500, total_items=500,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "emergency")
    assert item["status"] == "green", f"1일 전이면 green: {item}"


def test_emergency_stale_goes_red(client, db):
    """응급의료기관이 100일(3.33×) 넘게 안 갱신되면 red — air_quality/childcare/
    (옛)범죄통계 는 이미 카드가 있는데 emergency 만 누락됐던 사각지대 회귀 가드."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="emergency", scheduler_job_id="collect_emergency", status="completed",
        started_at=now - timedelta(days=100, minutes=1), completed_at=now - timedelta(days=100),
        processed_items=500, total_items=500,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "emergency")
    assert item["status"] == "red", f"100일 전(3.33×)이면 red: {item}"


def _policy_job(status: str, ago: timedelta, processed: int = 0, job_type: str = "policy_news") -> CrawlJob:
    """새 소식 회차 하나 — 스케줄러 밖이라 scheduler_job_id 는 비어 있다(service_policy_news 와 같은 꼴)."""
    end = datetime.now(timezone.utc) - ago
    return CrawlJob(job_type=job_type, status=status, started_at=end - timedelta(minutes=2),
                    completed_at=end, processed_items=processed, total_items=60)


@pytest.mark.parametrize(("ago", "expected"), [
    (timedelta(hours=35), "green"), (timedelta(hours=37), "yellow"),
    (timedelta(hours=71), "yellow"), (timedelta(hours=73), "red"),
])
def test_policy_news_signal_by_age(client, db, ago, expected):
    """새 소식 받기 — 매일 주기: 1.5일(36시간) 넘으면 노랑, 3일(72시간) 넘으면 빨강. 새 글 0건 회차도 정상으로 센다."""
    _make_admin(db)
    db.add(_policy_job("completed", ago, processed=0))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "policy_news")
    assert item["status"] == expected, item
    assert (item["label"], item["spinning"], item["last_job"]) == ("정부 새 소식 받기", False, None)


def test_policy_news_counts_only_its_own_completed_runs(client, db):
    """실패 회차·다른 작업이 방금 돌았어도 새 소식의 마지막 정상 회차(4일 전)로 잰다 — 빨강."""
    _make_admin(db)
    db.add_all([
        _policy_job("completed", timedelta(days=4), processed=7),
        _policy_job("failed", timedelta(hours=1), processed=9),
        _policy_job("completed", timedelta(hours=1), processed=500, job_type="emergency"),
    ])
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "policy_news")
    assert (item["status"], item["count"]) == ("red", 7), item


def test_policy_news_cancelled_or_running_is_not_a_good_run(client, db):
    """취소된 회차·도는 중인 회차만 있으면 아직 한 번도 정상으로 안 끝난 것이다 — 알 수 없음, 처리 0건."""
    _make_admin(db)
    running = _policy_job("running", timedelta(minutes=1), processed=5)
    running.completed_at = None
    db.add_all([_policy_job("cancelled", timedelta(hours=1), processed=4), running])
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "policy_news")
    assert (item["status"], item["last_updated"], item["count"]) == ("unknown", None, 0), item


def test_complex_metric_fresh_green(client, db):
    """단지 가치지표 최신 완료가 1시간 전이면 green(36시간 주기, 0.028×)."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="complex_metric", scheduler_job_id="collect_metrics", status="completed",
        started_at=now - timedelta(hours=1, minutes=1), completed_at=now - timedelta(hours=1),
        processed_items=200, total_items=200,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "complex_metric")
    assert item["status"] == "green", f"1시간 전이면 green: {item}"


def test_complex_metric_completed_zero_items_still_stale_goes_red(client, db):
    """'완료로 기록되지만 시세이력 없는 단지가 소진돼 매번 0건만 처리'하며
    6일(144시간, 36시간×4) 넘게 안 갱신되면 red — 전수조사에서 '시급하지
    않다'고 미뤘던 사각지대를 마저 메운 회귀 가드 (사장님 지시: 전체 적용).
    red 임계는 주기의 3배(108시간=4.5일) — 여유를 두고 6일로 확실히 넘긴다."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="complex_metric", scheduler_job_id="collect_metrics", status="completed",
        started_at=now - timedelta(days=6, minutes=1), completed_at=now - timedelta(days=6),
        processed_items=0, total_items=0,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "complex_metric")
    assert item["status"] == "red", f"6일 전(144h/36h=4×, red임계 3×초과)이면 red: {item}"


# ── 단지 상세 보강 APT·OPST (세션 359, CI 커버리지 검사가 발견) ──
#
# 배경: test_scheduler_monitoring_coverage.py 가 complex_detail_APT/OPST(4시간
# interval, 대량 단지 4.6만/1.5만개)가 신선도 카드에도 예외 목록에도 없는
# 사각지대임을 실제로 찾아냈다 — article_detail·complex_metric과 동일 유형.

def test_complex_detail_apt_fresh_green(client, db):
    """단지 상세 보강(APT) 최신 완료가 1시간 전이면 green(12시간 주기, 0.083×)."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="complex_detail_APT", scheduler_job_id="complex_detail_APT", status="completed",
        started_at=now - timedelta(hours=1, minutes=1), completed_at=now - timedelta(hours=1),
        processed_items=500, total_items=1000,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "complex_detail_apt")
    assert item["status"] == "green", f"1시간 전이면 green: {item}"


def test_complex_detail_apt_completed_zero_items_still_stale_goes_red(client, db):
    """'완료로 기록되지만 detail_crawled_at IS NULL 후보가 소진돼 매번 0건만
    처리'하며 2일(48시간, 12시간×4) 넘게 안 갱신되면 red — 4.6만 단지 규모라
    사장님이 지적한 '조용히 죽어도 아무도 모른다' 시나리오가 여기서도 재현
    가능함을 회귀 가드로 고정."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="complex_detail_APT", scheduler_job_id="complex_detail_APT", status="completed",
        started_at=now - timedelta(days=2, minutes=1), completed_at=now - timedelta(days=2),
        processed_items=0, total_items=0,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "complex_detail_apt")
    assert item["status"] == "red", f"2일 전(48h/12h=4×, red임계 3×초과)이면 red: {item}"


def test_complex_detail_opst_fresh_green(client, db):
    """단지 상세 보강(OPST)도 APT와 동일 주기(12시간) — 1시간 전이면 green."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="complex_detail_OPST", scheduler_job_id="complex_detail_OPST", status="completed",
        started_at=now - timedelta(hours=1, minutes=1), completed_at=now - timedelta(hours=1),
        processed_items=200, total_items=500,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "complex_detail_opst")
    assert item["status"] == "green", f"1시간 전이면 green: {item}"


def test_complex_detail_opst_stale_goes_red(client, db):
    """단지 상세 보강(OPST)이 2일 넘게 안 갱신되면 red — APT와 완전히 독립된
    잡(별도 job_type)이라 서로 다른 상태가 정확히 구분되는지 확인."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    db.add(CrawlJob(
        job_type="complex_detail_OPST", scheduler_job_id="complex_detail_OPST", status="completed",
        started_at=now - timedelta(days=2, minutes=1), completed_at=now - timedelta(days=2),
        processed_items=500, total_items=500,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "complex_detail_opst")
    assert item["status"] == "red", f"2일 전(48h/12h=4×, red임계 3×초과)이면 red: {item}"


# ── 응답 스키마 ──

def test_freshness_response_schema(client, db):
    """응답에 generated_at + 종목마다 필수 필드 모두 포함"""
    _make_admin(db)
    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    assert res.status_code == 200
    body = res.json()
    assert "generated_at" in body
    # 손으로 적는 기준금리(config/legal_rates.py) — 화면에 날짜와 함께 보인다(세션 473)
    assert body["legal_rates"] == {"bok_base_rate": 3.25, "bok_base_rate_date": "2026-11-26", "legal_rent_conversion_cap": 5.25}
    keys = {item["key"] for item in body["items"]}
    expected_keys = {
        "complexes", "articles", "complex_price_history", "unsold",
        "childcare", "region_stats", "public_trades",  # air_quality 는 세션604 폐지 · 범죄통계 → 동네 공식 통계(세션 473)
        "officetel_presale", "rental_presale", "official_price",
        "emergency", "article_detail", "complex_metric",
        "complex_detail_apt", "complex_detail_opst",
        # V051: K-apt 관리비 연동 2종
        "kapt_match", "kapt_costs",
        "public_rents",  # 세션 581 정부 전세 신고
        "policy_news",  # 세션 582 정부 새 소식(스케줄러 밖)
    }
    assert keys == expected_keys
    for item in body["items"]:
        for field in (
            "key", "label", "count", "last_updated", "expected_interval_seconds",
            "status", "spinning", "last_job", "new_rows",
        ):
            assert field in item, f"{field} missing in {item}"
        assert item["status"] in {"green", "yellow", "red", "unknown"}


# ── 헛바퀴 감지 (작업 메타 + new_rows) ──

def _make_completed_job(db, sched_id: str, *, started_at, completed_at, processed: int, total: int):
    db.add(CrawlJob(
        job_type="test",
        scheduler_job_id=sched_id,
        status="completed",
        started_at=started_at,
        completed_at=completed_at,
        processed_items=processed,
        total_items=total,
    ))
    db.commit()


def test_freshness_spinning_zero_processed(client, db):
    """processed=0, total>0 → 헛바퀴 빨강 격상"""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    # 어린이집 수집기가 막 끝났는데 0/100 처리
    _make_completed_job(
        db, "collect_childcare",
        started_at=now - timedelta(minutes=10), completed_at=now - timedelta(minutes=8),
        processed=0, total=100,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    items = res.json()["items"]
    childcare = _get_item(items, "childcare")
    assert childcare["spinning"] is True
    assert childcare["status"] == "red"
    assert childcare["last_job"]["processed_items"] == 0
    assert childcare["last_job"]["total_items"] == 100


def test_freshness_spinning_small_batch_not_flagged(client, db):
    """매물 상세(article_detail) processed=0, total=1(대상 1건) → 문턱 미달, 헛바퀴
    아님 (세션 421 04:13 헛경보 재현: 상한 재시도 매물 1건만 실패한 회차를 빨간
    경보로 오판하던 것을 방지 — 이 문턱은 article_detail 카드 전용, 세션 421 #612 보완)"""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    _make_completed_job(
        db, "crawl_details",
        started_at=now - timedelta(minutes=10), completed_at=now - timedelta(minutes=8),
        processed=0, total=1,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    items = res.json()["items"]
    item = _get_item(items, "article_detail")
    assert item["spinning"] is False
    assert item["status"] != "red"


def test_freshness_spinning_below_threshold_not_flagged(client, db):
    """매물 상세(article_detail) processed=0, total=4(문턱 5 미달) → 헛바퀴 아님"""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    _make_completed_job(
        db, "crawl_details",
        started_at=now - timedelta(minutes=10), completed_at=now - timedelta(minutes=8),
        processed=0, total=4,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    items = res.json()["items"]
    item = _get_item(items, "article_detail")
    assert item["spinning"] is False
    assert item["status"] != "red"


def test_freshness_spinning_at_threshold_flagged(client, db):
    """매물 상세(article_detail) processed=0, total=5(문턱 5 경계값) → 헛바퀴 빨강 격상"""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    _make_completed_job(
        db, "crawl_details",
        started_at=now - timedelta(minutes=10), completed_at=now - timedelta(minutes=8),
        processed=0, total=5,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    items = res.json()["items"]
    item = _get_item(items, "article_detail")
    assert item["spinning"] is True
    assert item["status"] == "red"


def test_freshness_spinning_other_card_no_threshold(client, db):
    """단지 상세(complex_detail_apt) processed=0, total=1 → 문턱 없음(기본 1)이라
    옛 동작대로 헛바퀴 빨강 격상 — 전역 문턱 5로는 이 카드의 감지가 꺼져 있었다
    (대상 중앙값 0·최대 50/11, 세션 421 #612 보완 · 검사관 C 지적)."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    _make_completed_job(
        db, "complex_detail_APT",
        started_at=now - timedelta(minutes=10), completed_at=now - timedelta(minutes=8),
        processed=0, total=1,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    items = res.json()["items"]
    item = _get_item(items, "complex_detail_apt")
    assert item["spinning"] is True
    assert item["status"] == "red"


def test_freshness_articles_new_rows_counted(client, db):
    """매물 크롤 작업 후 articles.created_at>=job_start 신규 행 수 카운트"""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    job_start = now - timedelta(minutes=30)
    job_end = now - timedelta(minutes=10)
    _make_completed_job(
        db, "crawl_articles",
        started_at=job_start, completed_at=job_end,
        processed=50, total=50,
    )
    # 작업 시작 전 기존 매물 1건
    db.add(Article(article_no="OLD1", complex_no="C1", created_at=now - timedelta(hours=2), updated_at=now - timedelta(hours=2)))
    # 작업 시작 후 신규 2건
    db.add(Article(article_no="NEW1", complex_no="C1", created_at=job_start + timedelta(minutes=5), updated_at=job_start + timedelta(minutes=5)))
    db.add(Article(article_no="NEW2", complex_no="C1", created_at=job_start + timedelta(minutes=10), updated_at=job_start + timedelta(minutes=10)))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    arts = _get_item(res.json()["items"], "articles")
    assert arts["new_rows"] == 2
    assert arts["spinning"] is False
    assert arts["last_job"]["processed_items"] == 50


def test_freshness_articles_spinning_no_new_rows(client, db):
    """매물 크롤 작업 돌았는데 new_rows=0 → 헛바퀴 빨강"""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    job_start = now - timedelta(minutes=30)
    _make_completed_job(
        db, "crawl_articles",
        started_at=job_start, completed_at=now - timedelta(minutes=10),
        processed=10, total=10,
    )
    # 작업 시작 전 매물만 존재 → 신규 0건
    db.add(Article(article_no="OLD", complex_no="C1", created_at=now - timedelta(hours=2), updated_at=now - timedelta(hours=2)))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    arts = _get_item(res.json()["items"], "articles")
    assert arts["new_rows"] == 0
    assert arts["spinning"] is True
    assert arts["status"] == "red"


def test_freshness_no_job_meta_fields_null(client, db):
    """정기 job 없는 종목(미분양) → last_job=None, new_rows=None, spinning=False"""
    _make_admin(db)
    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    unsold = _get_item(res.json()["items"], "unsold")
    assert unsold["last_job"] is None
    assert unsold["new_rows"] is None
    assert unsold["spinning"] is False


# ── batch 합산 (세션 219 false alarm 회귀 가드) ──
# 한 batch = 같은 scheduler_job_id 가 마지막 60분 윈도우 안에 연속 실행된 잡들의 묶음.
# crawl_articles_batch 가 50단지를 한 번에 도는 동안 단지별로 CrawlJob row N 개가 생기는데,
# 마지막 1건만 보면 dead 단지(proc=0/total=0)가 우연히 마지막이면 화면이 "처리 0/0" 으로
# 보여 사용자가 "헛바퀴" 로 오해. 세션 219 텔레그램 false alarm 7건의 root cause.


def test_freshness_batch_aggregates_processed_and_total(client, db):
    """같은 batch (마지막 60분) 의 잡들은 processed/total 을 합산해 노출."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    batch_start = now - timedelta(minutes=30)
    # 3개 잡 = 정상(20/20) + 정상(15/15) + dead 단지(0/0) — 마지막이 0/0
    _make_completed_job(
        db, "crawl_articles",
        started_at=batch_start, completed_at=batch_start + timedelta(seconds=5),
        processed=20, total=20,
    )
    _make_completed_job(
        db, "crawl_articles",
        started_at=batch_start + timedelta(seconds=10),
        completed_at=batch_start + timedelta(seconds=15),
        processed=15, total=15,
    )
    _make_completed_job(
        db, "crawl_articles",
        started_at=batch_start + timedelta(seconds=20),
        completed_at=batch_start + timedelta(seconds=21),
        processed=0, total=0,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    arts = _get_item(res.json()["items"], "articles")
    assert arts["last_job"]["processed_items"] == 35, arts["last_job"]
    assert arts["last_job"]["total_items"] == 35, arts["last_job"]


def test_freshness_batch_excludes_round_parent_row(client, db):
    """B26: 매물 배치 회차 부모 행(articles_batch, 단위 = 단지 수)은 자식 합(매물 수)에 섞지 않는다"""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    batch_start = now - timedelta(minutes=30)
    _make_completed_job(
        db, "crawl_articles",
        started_at=batch_start + timedelta(seconds=1), completed_at=batch_start + timedelta(seconds=5),
        processed=20, total=20,
    )
    _make_completed_job(
        db, "crawl_articles",
        started_at=batch_start + timedelta(seconds=6), completed_at=batch_start + timedelta(seconds=9),
        processed=15, total=15,
    )
    db.add(CrawlJob(
        job_type="articles_batch", scheduler_job_id="crawl_articles", status="completed",
        started_at=batch_start, completed_at=batch_start + timedelta(seconds=10),
        processed_items=2, total_items=3,
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    arts = _get_item(res.json()["items"], "articles")
    assert arts["last_job"]["processed_items"] == 35, arts["last_job"]
    assert arts["last_job"]["total_items"] == 35, arts["last_job"]


def test_freshness_batch_zero_total_only_not_spinning(client, db):
    """batch 안에 0/0 잡만 있어도 헛바퀴 판정 X — 단지에 매물 0건은 정상.

    세션 219 false alarm 의 root cause. 50단지 중 모두 매물 0건 케이스에
    sum_total=0 → spinning 조건 (sum_total>0 AND sum_processed==0) 미충족.
    """
    _make_admin(db)
    now = datetime.now(timezone.utc)
    batch_start = now - timedelta(minutes=20)
    for i in range(3):
        _make_completed_job(
            db, "crawl_articles",
            started_at=batch_start + timedelta(seconds=i * 2),
            completed_at=batch_start + timedelta(seconds=i * 2 + 1),
            processed=0, total=0,
        )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    arts = _get_item(res.json()["items"], "articles")
    assert arts["last_job"]["processed_items"] == 0
    assert arts["last_job"]["total_items"] == 0
    # 매물 1건 추가 (batch 시작 후) → new_rows=1 → spinning=False
    db.add(Article(
        article_no="N1", complex_no="C1",
        created_at=batch_start + timedelta(minutes=1),
        updated_at=batch_start + timedelta(minutes=1),
    ))
    db.commit()
    # data-freshness 5분 캐시(세션 260) — 실운영은 수집 후 invalidate 되므로 즉시 반영.
    # 테스트도 DB 변경 후 무효화해 둘째 GET 이 fresh compute 하도록.
    invalidate_freshness_cache()
    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    arts = _get_item(res.json()["items"], "articles")
    assert arts["new_rows"] == 1
    assert arts["spinning"] is False


def test_freshness_batch_new_rows_uses_batch_start(client, db):
    """new_rows 카운트는 batch 첫 잡의 started_at 기준 (마지막 잡 X)."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    batch_start = now - timedelta(minutes=40)
    last_job_start = now - timedelta(minutes=10)
    # 첫 잡 (batch 시작)
    _make_completed_job(
        db, "crawl_articles",
        started_at=batch_start, completed_at=batch_start + timedelta(seconds=5),
        processed=10, total=10,
    )
    # 마지막 잡 (batch 끝)
    _make_completed_job(
        db, "crawl_articles",
        started_at=last_job_start, completed_at=last_job_start + timedelta(seconds=5),
        processed=5, total=5,
    )
    # batch 시작 후, 마지막 잡 시작 전에 들어온 매물 1건 — batch 기준이면 카운트됨
    db.add(Article(
        article_no="MID", complex_no="C1",
        created_at=batch_start + timedelta(minutes=5),
        updated_at=batch_start + timedelta(minutes=5),
    ))
    db.commit()

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    arts = _get_item(res.json()["items"], "articles")
    # 마지막 잡만 기준이면 0, batch 첫 잡 기준이면 1
    assert arts["new_rows"] == 1, f"batch_start 기준이어야 함: {arts}"


def test_freshness_batch_window_separates_old_batch(client, db):
    """60분 윈도우 밖 잡은 다른 batch 로 취급 — 합산 안 됨."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    # 오래된 batch (3시간 전, 윈도우 밖)
    _make_completed_job(
        db, "crawl_articles",
        started_at=now - timedelta(hours=3),
        completed_at=now - timedelta(hours=3) + timedelta(seconds=5),
        processed=999, total=999,
    )
    # 최근 batch (20분 전, 윈도우 안)
    _make_completed_job(
        db, "crawl_articles",
        started_at=now - timedelta(minutes=20),
        completed_at=now - timedelta(minutes=20) + timedelta(seconds=5),
        processed=5, total=5,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    arts = _get_item(res.json()["items"], "articles")
    # 999 가 합산되면 버그. 최근 batch (5) 만 합산
    assert arts["last_job"]["processed_items"] == 5, arts["last_job"]
    assert arts["last_job"]["total_items"] == 5, arts["last_job"]


# ── 관리비 받기 두 회차(06:20 kapt_costs · 12:40 kapt_costs_noon, 세션 422) ──

def _add_kapt_costs_job(db, sched_id: str, status: str, *, started_at, completed_at, processed: int, total: int):
    db.add(CrawlJob(
        job_type="kapt_costs", scheduler_job_id=sched_id, status=status,
        started_at=started_at, completed_at=completed_at,
        processed_items=processed, total_items=total,
    ))
    db.commit()


def test_kapt_costs_card_counts_noon_run_when_morning_failed(client, db):
    """아침(06:20) 회차는 실패, 낮(12:40) 회차만 성공한 날 → 관리비 카드는 green 이고
    마지막 회차 = 낮 회차.

    아침 창구 장애(포털 04)로 06:20 만 계속 실패하는 날에도 카드와 monitor 의 "자료 오래됨"
    경보가 낮 회차 성공을 세야 한다. 뮤테이션: freshness.py 의 kapt_costs 집계를
    `== "kapt_costs"` 로 되돌리면 last_updated 가 10일 전 아침 성공이 되어 red → FAIL.
    """
    _make_admin(db)
    now = datetime.now(timezone.utc)
    # 10일 전 아침 회차 성공(옛 기록) — 아침만 세면 카드가 이 시각에 머문다(3일 주기의 3.3배 = red)
    _add_kapt_costs_job(
        db, "kapt_costs", "completed",
        started_at=now - timedelta(days=10, minutes=60), completed_at=now - timedelta(days=10),
        processed=500, total=500,
    )
    # 오늘 아침 회차 실패
    _add_kapt_costs_job(
        db, "kapt_costs", "failed",
        started_at=now - timedelta(hours=7), completed_at=now - timedelta(hours=7) + timedelta(seconds=12),
        processed=0, total=500,
    )
    # 오늘 낮 회차 성공
    noon_done = now - timedelta(hours=1)
    _add_kapt_costs_job(
        db, "kapt_costs_noon", "completed",
        started_at=noon_done - timedelta(minutes=60), completed_at=noon_done,
        processed=480, total=500,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "kapt_costs")
    assert item["status"] == "green", f"낮 회차 성공을 세면 green: {item}"
    assert datetime.fromisoformat(item["last_updated"]) == noon_done, item
    assert item["last_job"]["processed_items"] == 480, item["last_job"]
    assert item["last_job"]["total_items"] == 500, item["last_job"]
    assert datetime.fromisoformat(item["last_job"]["completed_at"]) == noon_done, item["last_job"]


def test_kapt_costs_card_last_run_is_morning_when_morning_is_newest(client, db):
    """어제 낮(12:40) 성공 + 오늘 아침(06:20) 성공 → 카드의 마지막 회차 = 오늘 아침.

    묶음에서 아침 id 가 빠져도(낮 회차만 세도) 어제 낮 기록으로 green 은 나오므로, 마지막
    회차가 **오늘 아침**인지로 구분한다. 뮤테이션: freshness.py `_CARD_SCHEDULER_IDS["kapt_costs"]`
    에서 "kapt_costs" 를 빼면 last_updated·last_job 이 어제 낮 회차가 되어 FAIL.
    """
    _make_admin(db)
    now = datetime.now(timezone.utc)
    yesterday_noon_done = now - timedelta(hours=20)
    _add_kapt_costs_job(
        db, "kapt_costs_noon", "completed",
        started_at=yesterday_noon_done - timedelta(minutes=60), completed_at=yesterday_noon_done,
        processed=300, total=320,
    )
    today_morning_done = now - timedelta(hours=2)
    _add_kapt_costs_job(
        db, "kapt_costs", "completed",
        started_at=today_morning_done - timedelta(minutes=60), completed_at=today_morning_done,
        processed=500, total=500,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "kapt_costs")
    assert item["status"] == "green", item
    assert datetime.fromisoformat(item["last_updated"]) == today_morning_done, item
    assert item["last_job"]["processed_items"] == 500, item["last_job"]
    assert datetime.fromisoformat(item["last_job"]["completed_at"]) == today_morning_done, item["last_job"]


def test_kapt_noon_run_does_not_leak_into_other_cards(client, db):
    """kapt_costs_noon 행은 관리비 받기 카드에만 들어간다 — 다른 카드(단일 id)는 옛 동작 그대로."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    _add_kapt_costs_job(
        db, "kapt_costs_noon", "completed",
        started_at=now - timedelta(hours=2), completed_at=now - timedelta(hours=1),
        processed=480, total=500,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    items = res.json()["items"]
    kapt_match = _get_item(items, "kapt_match")
    assert kapt_match["status"] == "unknown", kapt_match
    assert kapt_match["last_job"] is None, kapt_match
    assert _get_item(items, "kapt_costs")["status"] == "green"


def test_kapt_costs_card_counts_evening_run(client, db):
    """저녁(21:00, kapt_costs_evening — 세션 426) 회차만 성공한 날 → 관리비 카드가 그 회차를 센다.

    아침·낮 회차는 실패하고 저녁 회차만 성공해도 카드와 monitor 의 "자료 오래됨" 경보가
    "받았음"으로 봐야 한다. 뮤테이션: freshness.py `_CARD_SCHEDULER_IDS["kapt_costs"]` 에서
    "kapt_costs_evening" 을 빼면 last_updated 가 10일 전 아침 성공이 되어 red → FAIL.
    """
    _make_admin(db)
    now = datetime.now(timezone.utc)
    _add_kapt_costs_job(
        db, "kapt_costs", "completed",
        started_at=now - timedelta(days=10, minutes=60), completed_at=now - timedelta(days=10),
        processed=500, total=500,
    )
    _add_kapt_costs_job(
        db, "kapt_costs_noon", "failed",
        started_at=now - timedelta(hours=10), completed_at=now - timedelta(hours=10) + timedelta(seconds=12),
        processed=0, total=500,
    )
    evening_done = now - timedelta(hours=1)
    _add_kapt_costs_job(
        db, "kapt_costs_evening", "completed",
        started_at=evening_done - timedelta(minutes=110), completed_at=evening_done,
        processed=190, total=200,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "kapt_costs")
    assert item["status"] == "green", f"저녁 회차 성공을 세면 green: {item}"
    assert datetime.fromisoformat(item["last_updated"]) == evening_done, item
    assert item["last_job"]["processed_items"] == 190, item["last_job"]
    assert datetime.fromisoformat(item["last_job"]["completed_at"]) == evening_done, item["last_job"]


# ── 관리비 카드 헛바퀴 문턱 10 (세션 426 — 미공개 기록으로 작은 회차가 생김) ──

def test_kapt_costs_small_all_blank_run_not_spinning(client, db):
    """관리비 회차가 미공개 9곳만 훑고 0건 completed → 헛바퀴 아님(문턱 10 미만).

    미공개 기록(V068)으로 대기열이 줄면 미공개 1~9곳만 훑는 회차가 생기고, 그 회차는
    카나리 문턱(10) 밑이라 completed(0, 9) 로 끝난다. 문턱 없으면 거짓 헛바퀴 경보.
    뮤테이션: freshness_meta.py 의 kapt_costs `spinning_min_total` 줄을 빼면 FAIL.
    """
    _make_admin(db)
    now = datetime.now(timezone.utc)
    _add_kapt_costs_job(
        db, "kapt_costs", "completed",
        started_at=now - timedelta(minutes=10), completed_at=now - timedelta(minutes=8),
        processed=0, total=9,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "kapt_costs")
    assert item["spinning"] is False, item
    assert item["status"] != "red", item


def test_kapt_costs_ten_targets_zero_processed_is_spinning(client, db):
    """관리비 회차가 10곳 이상 훑고 처리 0 → 헛바퀴 빨강(문턱 경계값 10)."""
    _make_admin(db)
    now = datetime.now(timezone.utc)
    _add_kapt_costs_job(
        db, "kapt_costs", "completed",
        started_at=now - timedelta(minutes=10), completed_at=now - timedelta(minutes=8),
        processed=0, total=10,
    )

    res = client.get("/api/admin/data-freshness", headers=_auth(_token("a1")))
    item = _get_item(res.json()["items"], "kapt_costs")
    assert item["spinning"] is True, item
    assert item["status"] == "red", item
