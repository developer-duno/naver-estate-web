"""크롤링 모니터 테스트 — 장애 감지 + 쿨다운
실행: python -m pytest tests/test_monitor.py -v
"""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from sqlalchemy import select

from crawler.monitor import _job_stats, detect_issues, run_monitor
from crawler.plain_words import job_words
from db.models import Article, CrawlJob, MonitorAlert
from tests.conftest import TestSession


def _utcnow():
    return datetime.now(timezone.utc)


def test_detect_issues_empty_db_no_issues():
    """정상: 빈 DB 면 장애 0건"""
    db = TestSession()
    try:
        issues = detect_issues(db)
        assert issues == []
    finally:
        db.close()


def test_detect_issues_failed_job():
    """정상: status=failed 작업이 있으면 crawl_failed 장애 1건"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="네이버 502", started_at=_utcnow(),
            completed_at=_utcnow(), created_at=_utcnow(),
        ))
        db.commit()
        issues = detect_issues(db)
        keys = [i["alert_key"] for i in issues]
        assert "crawl_failed:complex_articles" in keys
    finally:
        db.close()


def test_detect_issues_stale_running_job():
    """정상: running 상태로 1시간 넘게 멈춘 작업 → crawl_stale 장애"""
    db = TestSession()
    try:
        old = _utcnow() - timedelta(hours=2)
        db.add(CrawlJob(
            job_type="crawl_details", status="running",
            started_at=old, created_at=old,
        ))
        db.commit()
        issues = detect_issues(db)
        keys = [i["alert_key"] for i in issues]
        assert "crawl_stale:crawl_details" in keys
    finally:
        db.close()


def test_detect_issues_recent_running_not_stale():
    """엣지: 방금 시작한 running 작업은 마비 아님 (장애 아님)"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="crawl_details", status="running",
            started_at=_utcnow(), created_at=_utcnow(),
        ))
        db.commit()
        issues = detect_issues(db)
        keys = [i["alert_key"] for i in issues]
        assert "crawl_stale:crawl_details" not in keys
    finally:
        db.close()


def test_detect_issues_running_just_under_stale_boundary():
    """엣지: 59분 전 시작 running 은 마비 아님 (1h 경계 직전)"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="crawl_details", status="running",
            started_at=_utcnow() - timedelta(minutes=59),
            created_at=_utcnow() - timedelta(minutes=59),
        ))
        db.commit()
        assert "crawl_stale:crawl_details" not in [i["alert_key"] for i in detect_issues(db)]
    finally:
        db.close()


def test_detect_issues_running_just_over_stale_boundary():
    """엣지: 61분 전 시작 running 은 마비 (1h 경계 직후)"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="crawl_details", status="running",
            started_at=_utcnow() - timedelta(minutes=61),
            created_at=_utcnow() - timedelta(minutes=61),
        ))
        db.commit()
        assert "crawl_stale:crawl_details" in [i["alert_key"] for i in detect_issues(db)]
    finally:
        db.close()


def test_detect_issues_public_trade_under_type_threshold_not_stale():
    """엣지(세션266): public_trade_data 는 정상 80분 도므로 1h 초과여도 마비 아님.

    기본 임계 1h 면 오탐(5/29 가짜 경보)이지만 job_type 임계 3h 미만이라 skip.
    """
    db = TestSession()
    try:
        started = _utcnow() - timedelta(minutes=80)
        db.add(CrawlJob(
            job_type="public_trade_data", status="running",
            started_at=started, created_at=started,
        ))
        db.commit()
        keys = [i["alert_key"] for i in detect_issues(db)]
        assert "crawl_stale:public_trade_data" not in keys
    finally:
        db.close()


def test_detect_issues_public_trade_over_type_threshold_stale():
    """정상: public_trade_data 가 job_type 임계를 넘으면 진짜 마비.

    ⚠ 임계를 테스트에 **하드코딩하지 않는다** — 2026-09-14 에 3h → 8h 로 올렸더니
    3h 를 박아둔 이 테스트가 깨졌다(prod 관측 최대 262분이라 3h 는 오탐 구간이었다).
    임계는 운영 실측에 따라 바뀌는 값이므로 source 에서 읽어 쓴다.
    """
    from crawler.monitor import _STALE_HOURS_BY_TYPE

    threshold = _STALE_HOURS_BY_TYPE["public_trade_data"]
    db = TestSession()
    try:
        started = _utcnow() - timedelta(hours=threshold + 1)
        db.add(CrawlJob(
            job_type="public_trade_data", status="running",
            started_at=started, created_at=started,
        ))
        db.commit()
        issue = next(
            (i for i in detect_issues(db) if i["alert_key"] == "crawl_stale:public_trade_data"),
            None,
        )
        assert issue is not None
        assert issue["data"]["stale_hours"] == threshold
    finally:
        db.close()


def test_detect_issues_official_price_under_type_threshold_not_stale():
    """엣지(2026-08-15): official_price 는 정상 3~7시간 도므로 10h 여도 마비 아님.

    기본 임계 1h 면 오탐(8/15 job 43010 이 07:31 sweep 당하고 텔레그램 실발화)이지만
    job_type 임계 16h 미만이라 skip.
    """
    db = TestSession()
    try:
        started = _utcnow() - timedelta(hours=10)
        db.add(CrawlJob(
            job_type="official_price", status="running",
            started_at=started, created_at=started,
        ))
        db.commit()
        keys = [i["alert_key"] for i in detect_issues(db)]
        assert "crawl_stale:official_price" not in keys
    finally:
        db.close()


def test_detect_issues_official_price_over_type_threshold_stale():
    """정상(2026-08-15): official_price 가 16h(job_type 임계) 넘으면 진짜 마비."""
    db = TestSession()
    try:
        started = _utcnow() - timedelta(hours=17)
        db.add(CrawlJob(
            job_type="official_price", status="running",
            started_at=started, created_at=started,
        ))
        db.commit()
        issue = next(
            (i for i in detect_issues(db) if i["alert_key"] == "crawl_stale:official_price"),
            None,
        )
        assert issue is not None
        assert issue["data"]["stale_hours"] == 16
    finally:
        db.close()


def test_detect_issues_old_failed_job_outside_window():
    """엣지: 25시간 전 실패 작업은 24h 윈도 밖 — 감지 안 됨"""
    db = TestSession()
    try:
        old = _utcnow() - timedelta(hours=25)
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="오래된 실패", started_at=old,
            completed_at=old, created_at=old,
        ))
        db.commit()
        assert "crawl_failed:complex_articles" not in [i["alert_key"] for i in detect_issues(db)]
    finally:
        db.close()


def test_detect_issues_failed_includes_data_fields():
    """정상: crawl_failed 장애에 kind·data 구조화 필드가 붙는다"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="네이버 502", started_at=_utcnow(),
            completed_at=_utcnow(), created_at=_utcnow(),
        ))
        db.commit()
        issue = next(i for i in detect_issues(db) if i["kind"] == "crawl_failed")
        assert issue["data"]["job_type"] == "complex_articles"
        assert issue["data"]["count"] == 1
        assert issue["data"]["error"] == "네이버 502"
        assert "detail" in issue  # 평문 detail 유지
    finally:
        db.close()


def test_detect_issues_stale_data_fields():
    """정상: crawl_stale 장애 data 에 stale_hours·started_at 포함"""
    db = TestSession()
    try:
        old = _utcnow() - timedelta(hours=2)
        db.add(CrawlJob(
            job_type="crawl_details", status="running",
            started_at=old, created_at=old,
        ))
        db.commit()
        issue = next(i for i in detect_issues(db) if i["kind"] == "crawl_stale")
        assert issue["data"]["job_type"] == "crawl_details"
        assert issue["data"]["stale_hours"] == 1
        assert issue["data"]["started_at"] is not None
    finally:
        db.close()


def test_job_stats_no_completed_returns_none():
    """엣지: completed 작업이 없으면 _job_stats 는 None"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            started_at=_utcnow(), created_at=_utcnow(),
        ))
        db.commit()
        assert _job_stats(db, "complex_articles") is None
    finally:
        db.close()


def test_job_stats_returns_last_completed():
    """정상: completed 작업이 있으면 마지막 1건의 처리 통계 반환"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="complex_articles", status="completed",
            processed_items=40, total_items=50,
            started_at=_utcnow(), completed_at=_utcnow(), created_at=_utcnow(),
        ))
        db.commit()
        stats = _job_stats(db, "complex_articles")
        assert stats is not None
        assert stats["processed"] == 40
        assert stats["total"] == 50
    finally:
        db.close()


def test_detect_issues_freshness_data_fields():
    """정상: 매물 데이터가 36시간 넘게 안 갱신 → freshness red 장애 + data 필드"""
    db = TestSession()
    try:
        # articles 신선도 기준 = 12h, red = 36h 초과 → 40시간 전 매물 1건
        stale = _utcnow() - timedelta(hours=40)
        db.add(Article(
            article_no="test-art-1", complex_no="test-cx-1",
            created_at=stale, updated_at=stale,
        ))
        db.commit()
        freshness = [i for i in detect_issues(db) if i["kind"] == "freshness"]
        articles_issue = next(
            (i for i in freshness if i["alert_key"] == "freshness:articles"), None
        )
        assert articles_issue is not None
        data = articles_issue["data"]
        assert data["label"] == "매물"
        assert data["status"] == "red"
        assert data["age_hours"] is not None and data["age_hours"] >= 36
        assert data["link_path"] == "/admin#freshness"
    finally:
        db.close()


def test_policy_news_never_ran_does_not_alert():
    """엣지: 새 소식 받기가 한 번도 정상으로 안 끝났으면 「알 수 없음」이라 자료 오래됨 알림이 안 간다."""
    db = TestSession()
    try:
        old = _utcnow() - timedelta(days=30)
        db.add(CrawlJob(job_type="policy_news", status="failed", started_at=old, completed_at=old, created_at=old))
        db.commit()
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_send:
            run_monitor(db)
        mock_send.assert_not_called()
    finally:
        db.close()


def test_policy_news_stopped_sends_plain_telegram():
    """정상: 새 소식 받기가 나흘째 안 돌면 우리말 이름으로 알린다 — 영어 이름·사실과 다른 안내 없이."""
    db = TestSession()
    try:
        old = _utcnow() - timedelta(days=4)
        db.add(CrawlJob(
            job_type="policy_news", status="completed", started_at=old, completed_at=old, created_at=old,
            processed_items=3, total_items=60,
        ))
        db.commit()
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_send:
            run_monitor(db)
        mock_send.assert_called_once()
        msg = mock_send.call_args.args[0]
        assert "<b>정부 새 소식 받기</b> 자료가 새로 안 들어오고 있어요 (한참 안 들어옴, 96시간째)" in msg
        # 이 일은 건수를 세고, 집 서버 예약표에 없는 다른 컴퓨터의 일이다
        for wrong in ("policy_news", "건수를 세지 않는", "이번에 처리한 양", "서버를 다시"):
            assert wrong not in msg, msg
        alert = db.scalar(select(MonitorAlert).where(MonitorAlert.alert_key == "freshness:policy_news"))
        assert alert.status == "active" and "policy_news" not in alert.detail
    finally:
        db.close()


def test_run_monitor_new_issue_sends_telegram():
    """정상: 새 장애 → 텔레그램 발송 + monitor_alerts active 행 생성"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="네이버 502", started_at=_utcnow(),
            completed_at=_utcnow(), created_at=_utcnow(),
        ))
        db.commit()
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)
        assert mock_tg.called
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_articles")
        ).scalar_one()
        assert alert.status == "active"
        assert alert.last_notified is not None
    finally:
        db.close()


def test_run_monitor_same_issue_within_cooldown_suppressed():
    """정상: 같은 장애가 쿨다운 내 재발 → 텔레그램 재발송 안 함"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="네이버 502", started_at=_utcnow(),
            completed_at=_utcnow(), created_at=_utcnow(),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_articles", status="active",
            detail="이전", last_notified=_utcnow(),
        ))
        db.commit()
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)
        assert not mock_tg.called
    finally:
        db.close()


# ── stale running 잡 감지 즉시 cancelled 정리 (세션 269) ──


def test_run_monitor_sweeps_stale_running_to_cancelled():
    """정상: 1시간 넘게 running 인 잡 → run_monitor 가 cancelled + completed_at 정리"""
    db = TestSession()
    try:
        old = _utcnow() - timedelta(hours=2)
        job = CrawlJob(
            job_type="crawl_details", status="running",
            started_at=old, created_at=old,
        )
        db.add(job)
        db.commit()
        job_id = job.id

        with patch("crawler.monitor.send_telegram", return_value=True):
            run_monitor(db)

        swept = db.execute(
            select(CrawlJob).where(CrawlJob.id == job_id)
        ).scalar_one()
        assert swept.status == "cancelled"
        assert swept.completed_at is not None
        assert swept.error_message == "stale running — swept by monitor"
    finally:
        db.close()


def test_run_monitor_does_not_sweep_recent_running():
    """경계: stale 임계 미만(방금 시작) running 잡은 정리 안 됨 (running 유지)"""
    db = TestSession()
    try:
        recent = _utcnow() - timedelta(minutes=10)
        job = CrawlJob(
            job_type="crawl_details", status="running",
            started_at=recent, created_at=recent,
        )
        db.add(job)
        db.commit()
        job_id = job.id

        with patch("crawler.monitor.send_telegram", return_value=True):
            run_monitor(db)

        still = db.execute(
            select(CrawlJob).where(CrawlJob.id == job_id)
        ).scalar_one()
        assert still.status == "running"
        assert still.completed_at is None
    finally:
        db.close()


def test_run_monitor_respects_job_type_threshold():
    """경계: public_trade_data 는 3h 임계 — 80분 running 은 정리 안 됨 (오탐 방지)"""
    db = TestSession()
    try:
        eighty_min = _utcnow() - timedelta(minutes=80)
        job = CrawlJob(
            job_type="public_trade_data", status="running",
            started_at=eighty_min, created_at=eighty_min,
        )
        db.add(job)
        db.commit()
        job_id = job.id

        with patch("crawler.monitor.send_telegram", return_value=True):
            run_monitor(db)

        still = db.execute(
            select(CrawlJob).where(CrawlJob.id == job_id)
        ).scalar_one()
        assert still.status == "running"
    finally:
        db.close()


def test_run_monitor_does_not_sweep_official_price_under_threshold():
    """경계(2026-08-15): official_price 는 16h 임계 — 10h running 은 정리 안 됨.

    실사고 재현 가드: 8/15 job 43010 이 06:30 시작 → 07:31 에 status='cancelled',
    error_message='stale running — swept by monitor' 로 오탐 sweep 당했으나 실제로는
    07:55 까지 44,621행 수집 중이었다. 이 테스트가 그 sweep 을 차단한다.
    """
    db = TestSession()
    try:
        ten_hours = _utcnow() - timedelta(hours=10)
        job = CrawlJob(
            job_type="official_price", status="running",
            started_at=ten_hours, created_at=ten_hours,
        )
        db.add(job)
        db.commit()
        job_id = job.id

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        still = db.execute(
            select(CrawlJob).where(CrawlJob.id == job_id)
        ).scalar_one()
        assert still.status == "running"
        assert still.completed_at is None
        # 알림 경로도 함께 확인 — 오탐 텔레그램이 발화하지 않아야 한다
        assert not mock_tg.called
    finally:
        db.close()


def test_run_monitor_sweeps_official_price_over_threshold():
    """정상(2026-08-15): official_price 도 16h 넘으면 진짜 마비 — sweep 은 계속 동작."""
    db = TestSession()
    try:
        seventeen_hours = _utcnow() - timedelta(hours=17)
        job = CrawlJob(
            job_type="official_price", status="running",
            started_at=seventeen_hours, created_at=seventeen_hours,
        )
        db.add(job)
        db.commit()
        job_id = job.id

        with patch("crawler.monitor.send_telegram", return_value=True):
            run_monitor(db)

        swept = db.execute(
            select(CrawlJob).where(CrawlJob.id == job_id)
        ).scalar_one()
        assert swept.status == "cancelled"
        assert swept.completed_at is not None
    finally:
        db.close()


def test_run_monitor_does_not_sweep_articles_batch_under_threshold():
    """경계(B26): 매물 배치 회차 행(articles_batch)은 2h 임계 — 1.5h running 은 정리·알림 안 됨."""
    db = TestSession()
    try:
        ninety_min = _utcnow() - timedelta(minutes=90)
        job = CrawlJob(
            job_type="articles_batch", status="running",
            started_at=ninety_min, created_at=ninety_min,
        )
        db.add(job)
        db.commit()
        job_id = job.id

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        still = db.execute(
            select(CrawlJob).where(CrawlJob.id == job_id)
        ).scalar_one()
        assert still.status == "running"
        assert not mock_tg.called
    finally:
        db.close()


def test_run_monitor_sweep_preserves_existing_error_message():
    """엣지: 기존 error_message 는 보존하되 스윕 마커를 append 한다.

    세션 391 정정: 옛 구현은 COALESCE 라 값이 있으면 마커를 아예 안 붙였는데,
    진행 상황을 error_message 에 남기는 잡(official_price)이 그 탓에 해소 사유
    판정에서 'swept' 가 아니라 '수동 취소' 로 오분류됐다. 원문 보존 + 마커 보장.
    """
    db = TestSession()
    try:
        old = _utcnow() - timedelta(hours=2)
        job = CrawlJob(
            job_type="crawl_details", status="running",
            error_message="이미 있던 에러", started_at=old, created_at=old,
        )
        db.add(job)
        db.commit()
        job_id = job.id

        with patch("crawler.monitor.send_telegram", return_value=True):
            run_monitor(db)

        swept = db.execute(
            select(CrawlJob).where(CrawlJob.id == job_id)
        ).scalar_one()
        assert swept.status == "cancelled"
        assert "이미 있던 에러" in (swept.error_message or "")  # 원문 보존
        assert "swept" in (swept.error_message or "")  # 마커 보장
    finally:
        db.close()


def test_run_monitor_resolved_issue_sends_recovery():
    """정상: 이전 active 장애가 이번 스캔에 없음 → 복구 알림 + resolved"""
    db = TestSession()
    try:
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_articles", status="active",
            detail="이전", last_notified=_utcnow() - timedelta(hours=12),
        ))
        db.commit()
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)
        assert mock_tg.called
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_articles")
        ).scalar_one()
        assert alert.status == "resolved"
    finally:
        db.close()


def test_run_monitor_send_failure_does_not_record_notified():
    """버그 가드: 텔레그램 발송 실패 시 last_notified 를 찍지 않는다 (다음 스캔 재시도 가능)"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="네이버 502", started_at=_utcnow(),
            completed_at=_utcnow(), created_at=_utcnow(),
        ))
        db.commit()
        with patch("crawler.monitor.send_telegram", return_value=False):
            run_monitor(db)
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_articles")
        ).scalar_one()
        assert alert.status == "active"
        assert alert.last_notified is None  # 발송 실패 → 미기록
    finally:
        db.close()


def test_run_monitor_sends_html_parse_mode():
    """정상: 새 장애 발송 시 parse_mode='HTML' + <b> 태그 포함 메시지"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="네이버 502", started_at=_utcnow(),
            completed_at=_utcnow(), created_at=_utcnow(),
        ))
        db.commit()
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)
        mock_tg.assert_called_once()
        text, kwargs = mock_tg.call_args[0][0], mock_tg.call_args[1]
        assert kwargs["parse_mode"] == "HTML"
        assert "<b>" in text
        # 세션 407 — 알림은 영문 job_type 이 아니라 우리말 이름으로 나간다.
        assert "단지 매물 가져오기" in text
        assert "complex_articles" not in text
    finally:
        db.close()


def test_run_monitor_cooldown_expired_resends():
    """정상: 쿨다운(6h) 지난 진행 중 장애는 텔레그램 재발송"""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="네이버 502", started_at=_utcnow(),
            completed_at=_utcnow(), created_at=_utcnow(),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_articles", status="active",
            detail="이전", last_notified=_utcnow() - timedelta(hours=7),
        ))
        db.commit()
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)
        assert mock_tg.called  # 쿨다운 만료 → 재발송
    finally:
        db.close()


def test_detect_issues_skips_failed_with_later_completed():
    """버그 가드: 옛 failed + 그 후 completed = 자가 복구로 간주, 발화 skip

    배경: 24h 윈도 안에 옛 failed 가 있으면 매 스캔마다 active 유지되어
    monitor_alerts auto-resolve 가 영구 차단되던 결함 정정 (사용자 보고 2026-05-24).
    """
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="complex_list", status="failed",
            error_message="SSL 끊김",
            started_at=now - timedelta(hours=5),
            completed_at=now - timedelta(hours=5),
            created_at=now - timedelta(hours=5),
        ))
        db.add(CrawlJob(
            job_type="complex_list", status="completed",
            started_at=now - timedelta(hours=1),
            completed_at=now - timedelta(hours=1),
            created_at=now - timedelta(hours=1),
        ))
        db.commit()
        issues = detect_issues(db)
        assert not any(i["alert_key"] == "crawl_failed:complex_list" for i in issues)
    finally:
        db.close()


def test_detect_issues_still_fires_when_latest_is_failed():
    """버그 가드: completed 이후 다시 failed 가 발생하면 정상 발화 (skip 로직 과적용 방지)"""
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="complex_list", status="completed",
            started_at=now - timedelta(hours=3),
            completed_at=now - timedelta(hours=3),
            created_at=now - timedelta(hours=3),
        ))
        db.add(CrawlJob(
            job_type="complex_list", status="failed",
            error_message="다시 실패",
            started_at=now - timedelta(hours=1),
            completed_at=now - timedelta(hours=1),
            created_at=now - timedelta(hours=1),
        ))
        db.commit()
        issues = detect_issues(db)
        keys = [i["alert_key"] for i in issues]
        assert "crawl_failed:complex_list" in keys
    finally:
        db.close()


def test_run_monitor_recovered_failed_sends_resolved_alert():
    """버그 가드 (통합): 옛 failed + 그 후 completed + active alert 존재 →
    detect_issues 에서 빠짐 → run_monitor line 215 분기 → '✅ 문제가 풀렸어요' 발송 + status='resolved'.

    사용자 인사이트 (2026-05-24): "텔레그램은 현재 상태의 정확한 지표 — 잘 되면 잘 되었다고 알려줘야 함"
    """
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="complex_list", status="failed",
            error_message="SSL 끊김",
            started_at=now - timedelta(hours=5),
            completed_at=now - timedelta(hours=5),
            created_at=now - timedelta(hours=5),
        ))
        db.add(CrawlJob(
            job_type="complex_list", status="completed",
            started_at=now - timedelta(hours=1),
            completed_at=now - timedelta(hours=1),
            created_at=now - timedelta(hours=1),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_list", status="active",
            detail="complex_list 작업 1건 실패 — SSL 끊김",
            last_notified=now - timedelta(hours=4),
        ))
        db.commit()
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)
        assert mock_tg.called  # 복구 알림 발송됨
        # 메시지 본문 = "상태 먼저, 문제는 뒤에" (2026-10-06 사장님 결정)
        sent_msg = mock_tg.call_args[0][0]
        assert f"✅ {job_words('complex_list')} 작업이 정상으로 돌아왔어요 (최근 실행 성공 확인)" in sent_msg
        assert "문제였던 것: 1건 실패, SSL 끊김" in sent_msg
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_list")
        ).scalar_one()
        assert alert.status == "resolved"
    finally:
        db.close()


# ── 세션 342: compute_freshness timeout 트랜잭션 격리 회귀 ──
# 배경: monitor 가 compute_freshness(종목마다 풀스캔)를 메인 db 로 호출하다 8초
# statement_timeout 을 넘기면 트랜잭션이 aborted → 그 뒤 monitor_alerts SELECT/UPDATE 가
# InFailedSqlTransaction 으로 연쇄 실패, 매 10분 크래시. 수정 = freshness 를 별도 세션으로
# 격리. 아래 테스트는 compute_freshness 가 raise 해도 메인 트랜잭션이 살아있음을 단언.


def test_detect_issues_freshness_raise_does_not_poison_main_tx():
    """compute_freshness 가 예외(timeout 모사)를 던져도 detect_issues 는 정상 반환하고
    메인 db 세션은 오염되지 않아 이후 쿼리가 살아있다."""
    from sqlalchemy.exc import OperationalError

    db = TestSession()
    try:
        now = _utcnow()
        # 감지될 failed 잡 1건 (freshness 이전 단계에서 이미 issues 에 담김)
        db.add(CrawlJob(
            job_type="complex_list", status="failed",
            created_at=now - timedelta(hours=1),
            error_message="SSL 끊김",
        ))
        db.commit()

        # compute_freshness 가 timeout 처럼 raise — 별도 세션에서 실패해도 메인 무손상이어야
        with patch(
            "crawler.monitor.compute_freshness",
            side_effect=OperationalError("SELECT ...", {}, Exception("statement timeout")),
        ):
            issues = detect_issues(db)

        # freshness 신호는 빠지지만 failed 신호는 정상 감지 (예외가 전파되지 않음)
        keys = {i["alert_key"] for i in issues}
        assert "crawl_failed:complex_list" in keys
        assert not any(k.startswith("freshness:") for k in keys)

        # ★ 핵심: 메인 db 트랜잭션이 살아있어 이후 쿼리가 성공해야 한다
        #   (격리 실패 시 여기서 InFailedSqlTransaction 이 났었음)
        row = db.execute(select(CrawlJob).where(CrawlJob.job_type == "complex_list")).scalar_one()
        assert row is not None
    finally:
        db.close()


def test_run_monitor_completes_alerts_when_freshness_times_out():
    """run_monitor 전체가 compute_freshness timeout 후에도 monitor_alerts 를 정상
    기록/발송한다(트랜잭션 격리 덕에 alert 처리가 통째로 실패하지 않음)."""
    from sqlalchemy.exc import OperationalError

    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="complex_list", status="failed",
            created_at=now - timedelta(hours=1),
            error_message="SSL 끊김",
        ))
        db.commit()

        with patch(
            "crawler.monitor.compute_freshness",
            side_effect=OperationalError("SELECT ...", {}, Exception("statement timeout")),
        ), patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        # 알림이 발송되고 monitor_alerts 행이 기록됨 (트랜잭션 안 죽음)
        assert mock_tg.called
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_list")
        ).scalar_one()
        assert alert.status == "active"
    finally:
        db.close()


# ── 세션 391: 가짜 복구 3경로 구분 (§5-C) ──
# "이번 스캔에 키가 없다" 를 전부 '✅ 정상으로 돌아왔습니다' 로 통지하던 결함.
# ① 스윕 강제 cancelled ② 24h 창 이탈(성공 미확인) ③ 신선도 계산 실패로 키 소멸.
# 사유(reason) 는 문구에만 영향 — status 전환(resolved)은 전부 기존과 동일해야 한다.


def _is_resolved_message(msg: str) -> bool:
    """해소 알림인가 — 사유(reason)에 따라 헤더가 '문제가 풀렸어요'/'알림 종료' 로 갈린다.

    셀렉터를 특정 헤더 문구에 묶으면, 헤더가 사유별로 갈리는 순간 '해소 알림을
    못 찾음' 으로 오탐한다. 두 헤더를 모두 인정해 사유와 무관하게 고른다.
    """
    return "문제가 풀렸어요" in msg or "알림 종료" in msg


def _resolved_message(mock_tg) -> str:
    """발송된 메시지 중 해소 알림 1건을 골라 반환 (사유 무관)."""
    msgs = [c[0][0] for c in mock_tg.call_args_list if _is_resolved_message(c[0][0])]
    assert msgs, f"해소 알림이 발송되지 않았다: {[c[0][0] for c in mock_tg.call_args_list]}"
    return msgs[0]


def test_run_monitor_resolved_after_sweep_says_swept():
    """경로 ①: 직전 스캔 스윕(cancelled + 'swept' 마커) → 다음 스캔 해소는 swept 문구.

    스윕은 '멈춘 잡을 강제로 끊은 것' 이지 복구가 아니다 — 복구라고 통지하면
    사장님이 원인 미해결 상태를 정상으로 오인한다.
    """
    db = TestSession()
    try:
        now = _utcnow()
        # 직전 스캔에서 스윕당한 잡 (monitor 스윕 마커)
        db.add(CrawlJob(
            job_type="crawl_details", status="cancelled",
            error_message="stale running — swept by monitor",
            started_at=now - timedelta(hours=3), completed_at=now - timedelta(minutes=10),
            created_at=now - timedelta(hours=3),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_stale:crawl_details", status="active",
            detail="crawl_details 작업 1건이 1시간 넘게 running 상태 — 마비 의심",
            last_notified=now - timedelta(hours=1),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "강제 정리" in msg and "원인은 아직 안 풀렸으니" in msg
        assert "정상으로 돌아왔" not in msg
        # 헤더도 본문과 같은 결이어야 한다 — "✅ 문제가 풀렸어요" 헤더가 붙으면
        # 헤더만 본 사장님이 원인 미해결을 정상으로 오인한다(헤더·본문 모순 가드).
        assert "복구" not in msg, f"swept 인데 헤더에 '복구' 가 남음: {msg}"
        assert "알림 종료" in msg
        # 상태 전환 자체는 기존과 동일하게 resolved
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_stale:crawl_details")
        ).scalar_one()
        assert alert.status == "resolved"
    finally:
        db.close()


def test_run_monitor_resolved_after_boot_sweep_also_says_swept():
    """경로 ①-b: 부팅 스윕 마커('swept on startup')도 같은 swept 문구여야 한다.

    마커 문구가 둘(monitor / main.py 부팅)인데 한쪽만 보면 나머지가 가짜 복구로 샌다.
    """
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="crawl_details", status="cancelled",
            error_message="stale running — swept on startup",
            started_at=now - timedelta(hours=3), completed_at=now - timedelta(minutes=5),
            created_at=now - timedelta(hours=3),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_stale:crawl_details", status="active",
            detail="이전 마비", last_notified=now - timedelta(hours=1),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        assert "강제 정리" in _resolved_message(mock_tg)
    finally:
        db.close()


def test_run_monitor_resolved_swept_job_with_prior_error_message_says_swept():
    """경로 ①-c: 스윕 전부터 error_message 가 있던 잡도 swept 로 분류돼야 한다.

    official_price 처럼 진행 상황을 error_message 에 남기는 잡이 대표 사례.
    스윕 마커가 COALESCE 로 안 붙던 시절엔 이런 잡이 '수동 취소' 로 오분류됐다.
    """
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="official_price", status="cancelled",
            error_message="진행: 1234동 처리 중 | stale running — swept by monitor",
            started_at=now - timedelta(hours=20), completed_at=now - timedelta(minutes=10),
            created_at=now - timedelta(hours=20),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_stale:official_price", status="active",
            detail="이전 마비", last_notified=now - timedelta(hours=1),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "강제 정리" in msg
        assert "취소됨" not in msg, f"기존 error_message 탓에 수동 취소로 오분류: {msg}"
    finally:
        db.close()


def test_run_monitor_resolved_stale_with_failed_omits_window_wording():
    """Med-4: crawl_stale 해소는 24h 관찰 창과 무관 — 그 문구를 붙이면 거짓 설명."""
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="crawl_details", status="failed", error_message="네이버 502",
            started_at=now - timedelta(hours=2), completed_at=now - timedelta(hours=2),
            created_at=now - timedelta(hours=2),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_stale:crawl_details", status="active",
            detail="이전 마비", last_notified=now - timedelta(hours=1),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "마지막 실행은 실패" in msg
        assert "지켜보는 기간" not in msg, f"crawl_stale 인데 24h 창 문구가 붙음: {msg}"
    finally:
        db.close()


def test_run_monitor_resolved_other_status_reports_status_verbatim():
    """Med-4: pending·paused 등은 '실패' 로 뭉개지 않고 상태를 그대로 표기."""
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="complex_list", status="paused",
            started_at=now - timedelta(hours=2), created_at=now - timedelta(hours=2),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_list", status="active",
            detail="이전 장애", last_notified=now - timedelta(hours=2),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "마지막 실행이 아직 끝나지 않은 상태" in msg
        assert "paused" not in msg, msg
        assert "실패" not in msg, f"paused 를 실패로 오표기: {msg}"
    finally:
        db.close()


def test_run_monitor_resolution_reason_failure_falls_back_to_legacy_wording():
    """High-1: 사유 판정이 죽어도 스캔 전체가 죽지 않고 기존 문구로 폴백한다.

    사유는 부가 정보다 — 여기서 예외가 새면 alert 처리 트랜잭션이 통째로
    되돌아가 monitor 가 매 주기 크래시한다(세션 342 재현 위험).
    """
    db = TestSession()
    try:
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_list", status="active",
            detail="이전 장애", last_notified=_utcnow() - timedelta(hours=12),
        ))
        db.commit()

        with patch(
            "crawler.monitor._resolution_reason",
            side_effect=RuntimeError("판정 폭발"),
        ), patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)  # raise 하면 이 줄에서 테스트 실패

        msg = _resolved_message(mock_tg)
        # 사유 판정 실패 폴백 — 상태를 단정하지 않는 "알림 조건이 사라졌어요" (2026-10-06)
        assert "▸ " in msg and "알림 조건이 사라졌어요 — 문제였던 것: 이전 장애" in msg
        assert "정상으로 돌아왔" not in msg
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_list")
        ).scalar_one()
        assert alert.status == "resolved"
    finally:
        db.close()


def test_run_monitor_resolved_after_completed_says_recovered():
    """정상: 마지막 실행이 completed 면 진짜 복구 — '최근 실행 성공 확인' 문구."""
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="complex_list", status="completed",
            started_at=now - timedelta(hours=1), completed_at=now - timedelta(hours=1),
            created_at=now - timedelta(hours=1),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_list", status="active",
            detail="complex_list 작업 1건 실패 — SSL 끊김",
            last_notified=now - timedelta(hours=2),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "최근 실행 성공 확인" in msg
        assert "강제 정리" not in msg
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_list")
        ).scalar_one()
        assert alert.status == "resolved"
    finally:
        db.close()


def test_run_monitor_resolved_only_failed_says_unconfirmed_expired():
    """경로 ②: 24h 창을 벗어난 failed 만 있고 성공은 없음 → unconfirmed + 실패 detail.

    조건(24h 윈도)은 해소됐지만 그 작업이 성공한 적은 한 번도 없다 —
    '정상으로 돌아왔습니다' 는 거짓말이 된다.
    """
    db = TestSession()
    try:
        now = _utcnow()
        old = now - timedelta(hours=30)  # 24h 관찰 창 밖
        db.add(CrawlJob(
            job_type="complex_list", status="failed", error_message="SSL 끊김",
            started_at=old, completed_at=old, created_at=old,
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_list", status="active",
            detail="complex_list 작업 1건 실패 — SSL 끊김",
            last_notified=now - timedelta(hours=25),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "성공한 실행은 아직 확인되지 않았어요 (마지막 실행은 실패, 24시간 지켜보는 기간이 지남)" in msg
        assert "문제였던 것: 1건 실패, SSL 끊김" in msg
        assert "정상으로 돌아왔" not in msg
    finally:
        db.close()


def test_run_monitor_resolved_manual_cancel_says_unconfirmed_cancelled():
    """엣지: 'swept' 마커 없는 cancelled(수동 취소·토글 off) 는 swept 도 복구도 아니다.

    v1 설계가 이걸 '24h 경과' 로 뭉뚱그렸던 결함 — 마지막 실행이 취소됨을 명시한다.
    """
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="complex_list", status="cancelled",
            error_message="관리자 수동 취소",
            started_at=now - timedelta(hours=2), completed_at=now - timedelta(hours=1),
            created_at=now - timedelta(hours=2),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_list", status="active",
            detail="이전 장애", last_notified=now - timedelta(hours=2),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "성공한 실행은 아직 확인되지 않았어요" in msg
        assert "취소됨" in msg
        assert "강제 정리" not in msg
    finally:
        db.close()


def test_run_monitor_resolved_no_history_says_unconfirmed_no_runs():
    """엣지: 그 job_type 의 실행 이력이 아예 없으면 '실행한 기록이 없음' 으로 명시."""
    db = TestSession()
    try:
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_articles", status="active",
            detail="이전", last_notified=_utcnow() - timedelta(hours=12),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "실행한 기록이 없음" in msg
        # 기존 계약: 상태는 여전히 resolved 로 전환된다
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_articles")
        ).scalar_one()
        assert alert.status == "resolved"
    finally:
        db.close()


def test_run_monitor_keeps_freshness_alert_when_freshness_computation_fails():
    """경로 ③: 신선도 계산이 실패한 스캔에서는 freshness:* 알림을 해소하지 않는다.

    계산이 죽으면 freshness:* 키가 통째로 사라진다 — 그걸 '복구' 로 읽으면
    데이터 미축적이 계속되는데 정상 통지가 나간다.
    """
    from sqlalchemy.exc import OperationalError

    db = TestSession()
    try:
        db.add(MonitorAlert(
            alert_key="freshness:articles", status="active",
            detail="매물 데이터 미축적", last_notified=_utcnow() - timedelta(hours=12),
        ))
        db.commit()

        with patch(
            "crawler.monitor.compute_freshness",
            side_effect=OperationalError("SELECT ...", {}, Exception("statement timeout")),
        ), patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "freshness:articles")
        ).scalar_one()
        assert alert.status == "active", "신선도 계산 실패 스캔에서 가짜 복구로 해소됨"
        assert not any(_is_resolved_message(c[0][0]) for c in mock_tg.call_args_list)
    finally:
        db.close()


def test_run_monitor_resolves_freshness_alert_once_computation_recovers():
    """경로 ③ 대칭: 신선도 계산이 정상인 스캔에서는 freshness 알림이 제대로 해소된다.

    위 가드가 '영영 해소 안 됨' 으로 과적용되지 않았는지 확인 (미해소 고착 방지).
    """
    db = TestSession()
    try:
        db.add(MonitorAlert(
            alert_key="freshness:articles", status="active",
            detail="매물 데이터 미축적", last_notified=_utcnow() - timedelta(hours=12),
        ))
        db.commit()

        # 빈 DB → compute_freshness 는 정상 동작하고 articles red 신호가 없다
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "freshness:articles")
        ).scalar_one()
        assert alert.status == "resolved"
        # freshness 는 계산 성공 스캔에서만 해소되므로 recovered 문구
        assert "최근 실행 성공 확인" in _resolved_message(mock_tg)
    finally:
        db.close()


# ── 세션 393 §5-J: 알림 조율 4건 회귀 가드 ──
# ① monitor 자기실패 무알림 → 예외 재던지기(리스너 경유 텔레그램)
# ② crawl_failed 대표 에러 = 사전순 max → 최신 실패의 error_message
# ④ 해소 알림 여러 건 → 1통 묶음


def test_run_monitor_job_reraises_so_scheduler_listener_fires():
    """① monitor 자신이 죽으면 예외를 삼키지 않고 위로 던진다.

    삼키면 APScheduler EVENT_JOB_ERROR 가 안 떠서 job_error_listener 텔레그램이
    영영 발화하지 못한다 — 감시자의 사망이 무알림이 되는 사각지대.

    ⚠ 뮤테이션 검증(세션 393): run_monitor_job 의 raise 를 지워 옛 코드
    (logger.warning + rollback 후 흡수)로 되돌리면 pytest.raises 가
    "DID NOT RAISE <class 'RuntimeError'>" 로 실패함을 확인 후 복원.
    """
    import pytest

    from crawler.monitor import run_monitor_job

    fake_db = TestSession()
    try:
        with patch("db.database.SessionLocal", return_value=fake_db), patch(
            "crawler.monitor.run_monitor", side_effect=RuntimeError("모니터 폭발")
        ):
            with pytest.raises(RuntimeError, match="모니터 폭발"):
                run_monitor_job()
    finally:
        fake_db.close()


def test_run_monitor_reraises_detect_failure():
    """① detect 단계 실패도 흡수하지 않고 전파 — run_monitor_job 이 받아 재던진다."""
    import pytest

    db = TestSession()
    try:
        with patch(
            "crawler.monitor.detect_issues_ex", side_effect=RuntimeError("감지 폭발")
        ), patch("crawler.monitor.send_telegram", return_value=True):
            with pytest.raises(RuntimeError, match="감지 폭발"):
                run_monitor(db)
    finally:
        db.close()


def test_detect_issues_failed_uses_latest_error_not_alphabetical_max():
    """② 대표 에러는 '가장 최근 실패' — 사전순 최대가 아니다.

    fixture 는 시간축과 사전순이 **서로 반대**가 되도록 설계했다:
      먼저 실패(옛)   = "zzz 옛 에러"   (사전순으로는 최대)
      나중 실패(최신) = "aaa 최신 에러" (사전순으로는 최소)
    → func.max(error_message) 로 되돌리면 "zzz 옛 에러" 가 뽑혀 실패한다.

    ⚠ 뮤테이션 검증(세션 393): _latest_failure_error 호출을 옛
    func.max(CrawlJob.error_message) 로 되돌리면 이 단언이
    "assert 'zzz 옛 에러' == 'aaa 최신 에러'" 로 실패함을 확인 후 복원.
    """
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="complex_list", status="failed", error_message="zzz 옛 에러",
            started_at=now - timedelta(hours=10), completed_at=now - timedelta(hours=10),
            created_at=now - timedelta(hours=10),
        ))
        db.add(CrawlJob(
            job_type="complex_list", status="failed", error_message="aaa 최신 에러",
            started_at=now - timedelta(hours=1), completed_at=now - timedelta(hours=1),
            created_at=now - timedelta(hours=1),
        ))
        db.commit()

        issue = next(i for i in detect_issues(db) if i["kind"] == "crawl_failed")
        assert issue["data"]["error"] == "aaa 최신 에러"
        assert issue["data"]["count"] == 2  # 집계(건수)는 그대로 유지
        # ⚠ detail 에는 이제 원문이 안 실린다(세션 410 — explain_error 가 모르는 원문을
        #    고정 문장으로 바꾼다). "최신 것을 골랐나" 를 지키는 단언은 위의 data["error"]
        #    이고, 원문은 crawl_jobs.error_message 에 그대로 남는다(monitor_alerts 엔 detail 만).
        #    사전순 max 로 되돌리면 위 단언이 "zzz 옛 에러" 로 FAIL 한다(뮤테이션 불변).
        assert "zzz 옛 에러" not in issue["detail"]
    finally:
        db.close()


def test_detect_issues_failed_error_null_message_is_empty_string():
    """② error_message 가 NULL 인 최신 실패도 안전하게 빈 문자열로 처리."""
    db = TestSession()
    try:
        now = _utcnow()
        db.add(CrawlJob(
            job_type="complex_list", status="failed", error_message=None,
            created_at=now - timedelta(hours=1),
        ))
        db.commit()

        issue = next(i for i in detect_issues(db) if i["kind"] == "crawl_failed")
        assert issue["data"]["error"] == ""
    finally:
        db.close()


def _seed_three_resolvable_alerts(db, now):
    """해소 대상 3건 (전부 마지막 실행 completed = recovered) 심기.

    ⚠ 세션 407: job_type 은 DB 값이어야 한다. 옛 픽스처는 crawl_details·collect_prices
    라는 **스케줄러 잡 id** 를 넣고 있었는데, 실제 CrawlJob.job_type 에 그 값이 저장될
    일은 없다(infra.md §잡 이름 ≠ job_type). 알림이 우리말로 나가는지 검증하려면
    실제로 오는 값(article_detail·price_history)을 써야 한다.
    """
    for job_type in ("complex_list", "article_detail", "price_history"):
        db.add(CrawlJob(
            job_type=job_type, status="completed",
            started_at=now - timedelta(hours=1), completed_at=now - timedelta(hours=1),
            created_at=now - timedelta(hours=1),
        ))
        db.add(MonitorAlert(
            alert_key=f"crawl_failed:{job_type}", status="active",
            detail=f"{job_type} 작업 1건 실패 — 옛 원인",
            last_notified=now - timedelta(hours=2),
        ))
    db.commit()


def test_run_monitor_batches_multiple_resolved_into_one_message():
    """④ 3건 동시 해소 → 텔레그램 1통 + 3행 모두 resolved.

    DB 장애 복구 직후처럼 여러 건이 한 스캔에 해소되면 건당 1통이 알림 폭탄이
    됐다(세션 381 배경).

    ⚠ 뮤테이션 검증(세션 393): run_monitor 의 묶음 분기를 옛 '건마다 발송'
    루프로 되돌리면 "발송 3통 — 묶이지 않음" 으로 이 단언이 실패함을 확인 후 복원.
    """
    db = TestSession()
    try:
        now = _utcnow()
        _seed_three_resolvable_alerts(db, now)

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        resolved_msgs = [c[0][0] for c in mock_tg.call_args_list if _is_resolved_message(c[0][0])]
        assert len(resolved_msgs) == 1, f"발송 {len(resolved_msgs)}통 — 묶이지 않음"
        msg = resolved_msgs[0]
        assert "해소 3건" in msg
        # ⚠ 세션 407: 저장된 detail 은 발송 직전 우리말로 바뀐다(plainify_detail).
        #   그래서 영문 job_type 이 아니라 **우리말 이름**이 메시지에 있어야 한다.
        #   영문이 다시 보이면 사장님이 못 읽는 알림으로 되돌아간 것이므로 같이 막는다.
        for job_type in ("complex_list", "article_detail", "price_history"):
            # 2026-10-06: 해소 줄은 "상태 먼저, 문제는 뒤에" — 이름 뒤에 상태, 문제는 꼬리로.
            assert (
                f"✅ {job_words(job_type)} 작업이 정상으로 돌아왔어요 (최근 실행 성공 확인)"
                " — 문제였던 것: 1건 실패, 옛 원인"
            ) in msg, f"{job_type} detail 누락: {msg}"
            assert job_type not in msg, f"영문 작업명이 그대로 노출됐다: {msg}"

        rows = db.execute(select(MonitorAlert)).scalars().all()
        assert all(r.status == "resolved" for r in rows), [(r.alert_key, r.status) for r in rows]
    finally:
        db.close()


def test_run_monitor_batch_send_failure_keeps_all_active():
    """④ 묶음 발송이 실패하면 아무도 resolved 로 전이하지 않는다 (다음 스캔 재시도).

    단건 경로의 '발송 성공 시에만 전이' 의미를 묶음에서도 그대로 보존.
    """
    db = TestSession()
    try:
        now = _utcnow()
        _seed_three_resolvable_alerts(db, now)

        with patch("crawler.monitor.send_telegram", return_value=False):
            run_monitor(db)

        rows = db.execute(select(MonitorAlert)).scalars().all()
        assert all(r.status == "active" for r in rows), [(r.alert_key, r.status) for r in rows]
    finally:
        db.close()


def test_run_monitor_batch_header_warns_when_reason_mixed():
    """④ 사유가 섞이면(복구 + 강제정리) 헤더는 '⚠️ 알림 종료' — '복구' 라 하면 안 된다."""
    db = TestSession()
    try:
        now = _utcnow()
        # 1) 진짜 복구
        db.add(CrawlJob(
            job_type="complex_list", status="completed",
            started_at=now - timedelta(hours=1), completed_at=now - timedelta(hours=1),
            created_at=now - timedelta(hours=1),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed:complex_list", status="active",
            detail="complex_list 작업 1건 실패 — SSL 끊김",
            last_notified=now - timedelta(hours=2),
        ))
        # 2) 스윕당한 잡 (원인 미해결)
        db.add(CrawlJob(
            job_type="crawl_details", status="cancelled",
            error_message="stale running — swept by monitor",
            started_at=now - timedelta(hours=3), completed_at=now - timedelta(minutes=10),
            created_at=now - timedelta(hours=3),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_stale:crawl_details", status="active",
            detail="crawl_details 작업 1건이 1시간 넘게 running 상태 — 마비 의심",
            last_notified=now - timedelta(hours=1),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msgs = [c[0][0] for c in mock_tg.call_args_list if _is_resolved_message(c[0][0])]
        assert len(msgs) == 1
        msg = msgs[0]
        assert "알림 종료" in msg
        assert "문제가 풀렸어요" not in msg, f"원인 미해결이 섞였는데 헤더가 '복구': {msg}"
        # 각 줄은 자기 사유대로 표기 — 복구는 성공확인, 스윕은 강제 정리 문구
        assert "최근 실행 성공 확인" in msg
        assert "강제 정리" in msg and "원인은 아직 안 풀렸으니" in msg
    finally:
        db.close()


def test_run_monitor_batch_header_ok_when_all_recovered():
    """④ 전부 recovered 면 헤더는 '✅ 문제가 풀렸어요' 유지."""
    db = TestSession()
    try:
        now = _utcnow()
        _seed_three_resolvable_alerts(db, now)

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "문제가 풀렸어요" in msg
        assert "알림 종료" not in msg
    finally:
        db.close()


# ── 세션 396: 실패 버스트 — 배치 부분 실패가 job_type 단위 자가복구에 은폐되던 사각 ──
#
# 2026-09-09 14:45~14:47 인기 단지 크롤(부모 popular, 50단지)의 자식
# complex_articles 잡 13건이 statement_timeout 으로 failed 했는데, 같은 배치의
# 나머지 37건이 그 뒤 completed 되면서 "1-a. 자가 복구" 선필터가 통째로 삼켜
# 경보가 0건이었다. 아래 테스트들이 그 조합을 직접 재현한다.


def _add_jobs(db, job_type, status, count, *, base, step_min, error=None, target_prefix=None):
    """같은 job_type 잡 N건을 base 시각부터 1분 간격으로 적재하는 팩토리."""
    for i in range(count):
        ts = base + timedelta(minutes=i * step_min)
        db.add(CrawlJob(
            job_type=job_type, status=status, error_message=error,
            target_id=f"{target_prefix}{i}" if target_prefix else None,
            started_at=ts, completed_at=ts, created_at=ts,
        ))


def test_detect_issues_burst_not_hidden_by_recovered():
    """핵심 가드: failed 13건 + 그 뒤 completed 37건 → 기존 crawl_failed 는 여전히
    자가복구로 침묵하지만(기존 동작 불변), crawl_failed_burst 가 대신 발화한다."""
    db = TestSession()
    try:
        now = _utcnow()
        # 14:45~14:47 사건 재현: failed 가 먼저, completed 가 더 늦게 끝난다
        _add_jobs(db, "complex_articles", "failed", 13,
                  base=now - timedelta(minutes=10), step_min=0,
                  error="statement timeout", target_prefix="c")
        _add_jobs(db, "complex_articles", "completed", 37,
                  base=now - timedelta(minutes=7), step_min=0)
        db.commit()
        issues = detect_issues(db)
        keys = [i["alert_key"] for i in issues]
        # 기존 동작 불변 — 자가복구 선필터가 crawl_failed 는 계속 억제
        assert "crawl_failed:complex_articles" not in keys
        # 신설 신호가 사각을 메운다
        assert "crawl_failed_burst:complex_articles" in keys
        burst = next(i for i in issues if i["kind"] == "crawl_failed_burst")
        assert burst["data"]["count"] == 13
        assert burst["data"]["window_min"] == 60
        assert burst["data"]["targets"] == 13
        assert "statement timeout" in burst["data"]["error"]
    finally:
        db.close()


def test_detect_issues_burst_below_threshold():
    """엣지: 임계 미만(4건)이면 버스트 아님 — 평시 0~2건 실패로 알림 폭탄 방지."""
    db = TestSession()
    try:
        now = _utcnow()
        _add_jobs(db, "complex_articles", "failed", 4,
                  base=now - timedelta(minutes=10), step_min=0, error="타임아웃")
        _add_jobs(db, "complex_articles", "completed", 10,
                  base=now - timedelta(minutes=5), step_min=0)
        db.commit()
        keys = [i["alert_key"] for i in detect_issues(db)]
        assert "crawl_failed_burst:complex_articles" not in keys
    finally:
        db.close()


def test_detect_issues_burst_outside_window():
    """엣지: 90분 전 실패 13건은 60분 창 밖 → 버스트 아님 (창 이탈 시 자동 해소)."""
    db = TestSession()
    try:
        now = _utcnow()
        _add_jobs(db, "complex_articles", "failed", 13,
                  base=now - timedelta(minutes=90), step_min=0, error="타임아웃")
        _add_jobs(db, "complex_articles", "completed", 37,
                  base=now - timedelta(minutes=80), step_min=0)
        db.commit()
        keys = [i["alert_key"] for i in detect_issues(db)]
        assert "crawl_failed_burst:complex_articles" not in keys
    finally:
        db.close()


def test_detect_issues_burst_skipped_when_crawl_failed_active():
    """중복 방지: 자가복구가 아니어서 crawl_failed 가 이미 발화 중이면 버스트는 생략."""
    db = TestSession()
    try:
        now = _utcnow()
        _add_jobs(db, "complex_articles", "failed", 6,
                  base=now - timedelta(minutes=10), step_min=0, error="타임아웃")
        db.commit()
        keys = [i["alert_key"] for i in detect_issues(db)]
        assert "crawl_failed:complex_articles" in keys
        assert "crawl_failed_burst:complex_articles" not in keys
    finally:
        db.close()


def test_run_monitor_resolved_burst_says_window_exit():
    """경로 ①-c: crawl_failed_burst 해소는 "60분 안에 몰리던 실패만 멈춤" 문구.

    세션 396 사후검증(mut-2): _resolution_reason 의 crawl_failed_burst 분기가 어떤
    테스트에서도 실행되지 않아, 이 문구가 "정상 복구" 로 잘못 나가도 CI 가 못 잡았다.
    버스트는 "실패가 60분 창을 벗어난 것"이지 복구가 아니므로, 복구 문구가 붙으면
    사장님이 원인 미해결을 정상으로 오인한다(swept 케이스와 같은 결).
    """
    db = TestSession()
    try:
        now = _utcnow()
        # 90분 전 실패 다수 → 60분 창 밖이라 이번 스캔의 버스트 발화는 없다.
        for i in range(6):
            db.add(CrawlJob(
                job_type="complex_articles", status="failed",
                error_message="statement timeout",
                started_at=now - timedelta(minutes=95 - i),
                completed_at=now - timedelta(minutes=94 - i),
                created_at=now - timedelta(minutes=95 - i),
            ))
        db.add(MonitorAlert(
            alert_key="crawl_failed_burst:complex_articles", status="active",
            detail="complex_articles 작업 최근 60분 내 6건 실패",
            last_notified=now - timedelta(hours=1),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "몰리던 실패만 멈춤" in msg, msg
        assert "정상으로 돌아왔습니다" not in msg, msg
        # 몰린 실패 경보도 작업 갈래 문장(상태 먼저, 문제는 뒤에)으로 나가야 한다
        # (2026-10-06 검사관 변이 M8 — 작업 종류에서 burst 를 빼도 잡히지 않던 빈틈).
        assert f"ℹ️ {job_words('complex_articles')} 작업 — 알림은 끝났지만" in msg, msg
        assert "— 문제였던 것: " in msg, msg
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed_burst:complex_articles")
        ).scalar_one()
        assert alert.status == "resolved"
    finally:
        db.close()


def test_run_monitor_resolved_burst_superseded_by_crawl_failed():
    """경로 ①-d: 버스트가 같은 job_type 의 crawl_failed 로 승계되면 "이어짐" 문구.

    세션 396 사후검증 → 세션 397: 버스트 경보가 떠 있는 상태에서 실패가 한 건 더 나면
    1-a 가 그 job_type 을 crawl_failed 로 올리고, 1-b 는 already_failed 로 버스트를
    생략한다. 그 결과 버스트 키가 사라져 해소로 판정되는데, 옛 코드는 이걸 "60분 창
    이탈 — 추가 실패만 멈춤" 으로 통지했다. 실패는 오히려 계속·증가하는 중이라 정반대의
    거짓 안심 문구다.

    ⚠ "crawl_failed 가 같이 떠 있는가" 만으로는 판별되지 않는다 — 진짜 창 이탈일 때도
    24h 관찰 창에는 옛 failed 가 남아 crawl_failed 가 함께 뜬다(위 window_exit 테스트가
    바로 그 상태다). 갈리는 지점은 "버스트 조건(60분 내 5건)이 아직 성립하는가" 뿐이라,
    이 테스트는 실패를 전부 창 **안**에 두어 위 테스트와 대비시킨다.
    """
    db = TestSession()
    try:
        now = _utcnow()
        # 60분 창 안 6건 — 버스트 조건 성립 유지.
        for i in range(6):
            db.add(CrawlJob(
                job_type="complex_articles", status="failed",
                error_message="statement timeout",
                started_at=now - timedelta(minutes=50 - i),
                completed_at=now - timedelta(minutes=49 - i),
                created_at=now - timedelta(minutes=50 - i),
            ))
        # 방금 한 건 더 실패 — 뒤에 completed 가 없어 1-a 가 crawl_failed 를 올린다.
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="statement timeout",
            started_at=now - timedelta(minutes=2),
            completed_at=now - timedelta(minutes=1),
            created_at=now - timedelta(minutes=2),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed_burst:complex_articles", status="active",
            detail="complex_articles 작업 최근 60분 내 6건 실패",
            last_notified=now - timedelta(hours=1),
        ))
        db.commit()

        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        # 이 스캔은 crawl_failed 신규 알림도 함께 보낸다 — 헬퍼가 해소 알림만 고른다.
        msg = _resolved_message(mock_tg)
        assert "이어짐" in msg, msg
        assert "몰리던 실패만 멈춤" not in msg, msg
        assert "몰리던 실패만 멈춤" not in msg, msg
        assert "정상으로 돌아왔습니다" not in msg, msg

        burst = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed_burst:complex_articles")
        ).scalar_one()
        assert burst.status == "resolved"

        # 승계한 쪽(crawl_failed)은 새로 active 로 떠 있어야 한다 — 실패는 진행 중이다.
        failed_alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_articles")
        ).scalar_one()
        assert failed_alert.status == "active"
    finally:
        db.close()


def test_run_monitor_burst_still_true_query_failure_degrades_to_window_exit():
    """경로 ①-e: 승계 판정용 집계(burst_still_true)가 죽어도 스캔은 살고 문구만 폴백.

    세션 397 독립 리뷰 MEDIUM: run_monitor 의 burst_still_true 집계는 사유 판정용 부가
    쿼리인데 예외 가드 밖에 있었다 — statement_timeout 류로 죽으면 스캔 전체(다른 종류의
    해소·sweep 커밋까지)가 동반 사망한다(세션 342 재현 유형). 가드 후 기대 동작 =
    ① run_monitor 가 예외를 던지지 않고 ② 버스트 경보는 여전히 resolved 로 전이하며
    ③ 문구는 "몰리던 실패만 멈춤" 으로 폴백(부정확하지만 스캔 사망보다 낫다).
    _burst_rows 는 1-b(detect_issues_ex)와 run_monitor 가 한 번씩 부르므로 두 번째
    호출만 죽여 "판정용 집계만 실패" 를 재현한다. 가드를 지우면 RuntimeError 가 새어
    이 테스트가 FAIL 한다(뮤테이션 검증).
    """
    from crawler import monitor as monitor_mod

    real_burst_rows = monitor_mod._burst_rows
    calls = {"n": 0}

    def flaky_burst_rows(db_, cutoff):
        calls["n"] += 1
        if calls["n"] >= 2:  # 1회차 = 1-b 발화(정상), 2회차 = run_monitor 판정용 → 실패
            raise RuntimeError("simulated statement_timeout")
        return real_burst_rows(db_, cutoff)

    db = TestSession()
    try:
        now = _utcnow()
        for i in range(6):
            db.add(CrawlJob(
                job_type="complex_articles", status="failed",
                error_message="statement timeout",
                started_at=now - timedelta(minutes=50 - i),
                completed_at=now - timedelta(minutes=49 - i),
                created_at=now - timedelta(minutes=50 - i),
            ))
        db.add(CrawlJob(
            job_type="complex_articles", status="failed",
            error_message="statement timeout",
            started_at=now - timedelta(minutes=2),
            completed_at=now - timedelta(minutes=1),
            created_at=now - timedelta(minutes=2),
        ))
        db.add(MonitorAlert(
            alert_key="crawl_failed_burst:complex_articles", status="active",
            detail="complex_articles 작업 최근 60분 내 6건 실패",
            last_notified=now - timedelta(hours=1),
        ))
        db.commit()

        with patch("crawler.monitor._burst_rows", side_effect=flaky_burst_rows), \
                patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)  # 예외가 새면 여기서 터진다

        assert calls["n"] == 2, calls
        msg = _resolved_message(mock_tg)
        assert "몰리던 실패만 멈춤" in msg, msg  # 폴백 문구
        assert "이어짐" not in msg, msg
        burst = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed_burst:complex_articles")
        ).scalar_one()
        assert burst.status == "resolved"
        failed_alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "crawl_failed:complex_articles")
        ).scalar_one()
        assert failed_alert.status == "active"
    finally:
        db.close()


# ── 세션 427: 관리비 받기 실패 알림은 "연속 두 회차 실패"일 때만 ──
#
# 사장님 결정(2026-10-02): 관리비 받기(kapt_costs)는 하루 세 회차(06:20·12:40·21:00)라
# 한 번 실패는 다음 회차가 받아 준다. 그런데 한 회차만 실패해도 "실패 → 계속 → 복구" 3통,
# 21:00 회차가 실패하면 새벽 3시쯤 "계속" 알림이 갔다. 끝난 회차(completed·failed)를
# 최신순으로 봤을 때 맨 위 2개가 모두 failed 일 때만 crawl_failed:kapt_costs 를 낸다.
# 다른 작업은 옛 그대로 한 번 실패하면 바로 알린다.
# 뮤테이션(전부 FAIL 확인): 문턱 표를 1로 · 문턱 확인 건너뛰기 · 기본 문턱을 2로 ·
# cancelled 를 성공처럼 세기 · running 을 실패로 세기 · 헬퍼에 24시간 창 걸기.

_KAPT_KEY = "crawl_failed:kapt_costs"


def _kapt_run(db, status, hours_ago, *, error=None):
    """관리비 받기 회차 1건을 "지금으로부터 hours_ago 시간 전"에 만든 것으로 적재하는 팩토리.

    running 은 아직 안 끝난 회차라 completed_at 을 비운다.
    """
    ts = _utcnow() - timedelta(hours=hours_ago)
    db.add(CrawlJob(
        job_type="kapt_costs", status=status,
        error_message=error if error is not None else ("창구 오류 04" if status == "failed" else None),
        started_at=ts,
        completed_at=None if status == "running" else ts,
        created_at=ts,
    ))
    db.commit()


def _failed_keys(db):
    """이번 스캔이 낸 장애 키 목록."""
    return [i["alert_key"] for i in detect_issues(db)]


def test_kapt_costs_single_failure_then_success_sends_no_alert():
    """예시 1 — 06:20 실패 → 12:40 성공: 알림 0통.

    06:20 실패 직후 스캔에도 키가 없어야 하고(문턱 미달), 12:40 성공 뒤에도 켜진 알림이
    없으니 해소 알림도 없다. run_monitor 를 두 시점에 돌려 발송이 한 번도 없음을 단언.
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 6)
        assert _KAPT_KEY not in _failed_keys(db)
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)          # 06:20 회차 실패 직후 스캔
            _kapt_run(db, "completed", 0.1)
            run_monitor(db)          # 12:40 회차 성공 뒤 스캔
        assert mock_tg.call_count == 0, [c[0][0] for c in mock_tg.call_args_list]
        assert db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == _KAPT_KEY)
        ).scalar_one_or_none() is None
    finally:
        db.close()


def test_kapt_costs_two_consecutive_failures_alert_once_then_resolved():
    """예시 2 — 06:20 실패 → 12:40 실패: 새 알림 1통 → 21:00 성공이면 해소 1통.

    ⚠ 이 시험은 쿨다운 6시간을 흉내 내지 않은 "스캔 2번" 기준이다(두 번째 실패 직후 1번,
    성공 직후 1번). 실제 운영에서는 스캔이 10분마다 돌고 쿨다운이 그대로라, 12:40 실패로
    새 알림이 간 뒤 약 6시간 뒤(대개 21:00 회차가 끝나기 전) "계속" 1통이 더 가고 21:00
    성공이면 "풀렸어요" — 대개 3통이다. 문턱은 "한 번 실패로는 안 울린다"만 바꾼다.
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 7)
        _kapt_run(db, "failed", 1)
        with patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)          # 두 번째 실패 뒤 첫 스캔
            assert mock_tg.call_count == 1
            first = mock_tg.call_args_list[0][0][0]
            assert job_words("kapt_costs") in first
            assert not _is_resolved_message(first)
            alert = db.execute(
                select(MonitorAlert).where(MonitorAlert.alert_key == _KAPT_KEY)
            ).scalar_one()
            assert alert.status == "active"
            # 실패 건수·문구는 옛 그대로(24시간 안 실패 2건)
            issue = next(i for i in detect_issues(db) if i["alert_key"] == _KAPT_KEY)
            assert issue["data"]["count"] == 2
            assert "2건 실패" in issue["detail"]

            _kapt_run(db, "completed", 0.1)
            run_monitor(db)          # 21:00 회차 성공 뒤 스캔
            assert mock_tg.call_count == 2
            assert _is_resolved_message(mock_tg.call_args_list[1][0][0])
        db.refresh(alert)
        assert alert.status == "resolved"
    finally:
        db.close()


def test_kapt_costs_consecutive_failures_across_night_alert():
    """예시 3 — 21:00 실패 → 다음 날 06:20 실패: 알림.

    코드에 "날짜" 개념이 없어 회차 사이가 9시간 20분(밤을 넘김)이어도 연속으로 센다.
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 9.5)   # 전날 21:00 회차
        assert _KAPT_KEY not in _failed_keys(db)   # 밤사이엔 조용
        _kapt_run(db, "failed", 0.2)   # 오늘 06:20 회차
        assert _KAPT_KEY in _failed_keys(db)
    finally:
        db.close()


def test_kapt_costs_fail_success_fail_no_alert():
    """예시 4 — 실패 → 성공 → 실패: 알림 0통(가운데 성공이 연속을 끊는다).

    마지막이 실패라 "자가 복구" 선필터는 안 타고, 문턱 확인만이 이 알림을 막는다.
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 15)
        _kapt_run(db, "completed", 8)
        _kapt_run(db, "failed", 1)
        assert _KAPT_KEY not in _failed_keys(db)
    finally:
        db.close()


def test_kapt_costs_fail_cancelled_fail_counts_as_two():
    """예시 5 — 실패 → (cancelled) → 실패: 연속 2로 센다 → 알림.

    강제 정리·수동 취소된 회차는 성공이 아니므로 연속을 끊지 않는다(건너뛴다).
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 15)
        _kapt_run(db, "cancelled", 8, error="stale running — swept by monitor")
        _kapt_run(db, "failed", 1)
        assert _KAPT_KEY in _failed_keys(db)
    finally:
        db.close()


def test_kapt_costs_failure_then_running_round_no_alert():
    """한 번 실패 뒤 다음 회차가 도는 중: 알림 없음 — 끝난 회차만 센다.

    도는 중인 회차를 실패로 세면 12:40 회차가 시작하자마자 알림이 울린다.
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 6.5)
        _kapt_run(db, "running", 0.2)   # 임계 3h 미만이라 마비 신호도 아님
        keys = _failed_keys(db)
        assert _KAPT_KEY not in keys
        assert "crawl_stale:kapt_costs" not in keys
    finally:
        db.close()


def test_kapt_costs_active_alert_stays_when_first_failure_leaves_24h_window():
    """연속 실패는 24시간 창 밖까지 센다 — 헬퍼에 창을 걸면 생기는 "새" 꺼짐 길을 막는다.

    21:00 실패 → 다음 날 06:20 실패로 알림이 켜진 뒤, 그날 21:00 에 첫 실패가 24시간
    창을 빠져나간다. 연속 실패를 창 안에서만 세면 그 순간 꼬리가 1로 줄어 키가 사라지고
    "성공 미확인" 해소 알림이 옛 동작보다 일찍 나간다.
    (마지막 실패가 창을 나가면 성공 없이도 꺼지는 옛 길은 그대로다 — 이 시험이 막는 것은
    문턱 때문에 새로 생길 수 있는 길 하나뿐이다.)
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 25)    # 창 밖으로 나간 첫 실패
        _kapt_run(db, "failed", 15)    # 창 안에 남은 두 번째 실패
        assert _KAPT_KEY in _failed_keys(db)
    finally:
        db.close()


def test_other_job_single_failure_alerts_without_tail_query():
    """문턱 표에 없는 작업은 옛 그대로 — 한 번 실패하면 바로 알리고, 추가 조회도 없다."""
    db = TestSession()
    try:
        db.add(CrawlJob(
            job_type="article_detail_backfill", status="failed", error_message="네이버 502",
            started_at=_utcnow(), completed_at=_utcnow(), created_at=_utcnow(),
        ))
        db.commit()
        with patch(
            "crawler.monitor._tail_failed_count",
            side_effect=AssertionError("문턱 1 인 작업에 연속 실패 조회가 나갔다"),
        ) as mock_tail:
            keys = _failed_keys(db)
        assert "crawl_failed:article_detail_backfill" in keys
        assert mock_tail.call_count == 0
    finally:
        db.close()


# ── 세션 427 보완(검사관 지적): 위 시험들은 행 배치가 앞뒤 대칭이거나 관리비 행만 있어
#    아래 세 변이가 살아남았다 → 비대칭 배치·다른 작업 행·그 밖의 상태 행을 섞어 고정한다.
#    변이(전부 FAIL 확인): 헬퍼 정렬을 오래된 순으로 · 헬퍼에서 job_type 조건 삭제 ·
#    pending·paused 행을 "끝난 회차"로 세기.


def _other_run(db, job_type, status, hours_ago):
    """관리비가 아닌 작업의 회차 1건을 hours_ago 시간 전에 끝난 것으로 적재하는 팩토리."""
    ts = _utcnow() - timedelta(hours=hours_ago)
    db.add(CrawlJob(
        job_type=job_type, status=status,
        error_message="네이버 502" if status == "failed" else None,
        started_at=ts, completed_at=ts, created_at=ts,
    ))
    db.commit()


def test_kapt_costs_old_success_then_two_failures_alerts():
    """비대칭 배치 ① — (시간순) 옛 성공 → 실패 → 실패: 알림.

    "최신순 맨 위 2개"를 봐야 한다. 오래된 순으로 읽으면 [성공, 실패] 가 잡혀 조용해진다.
    """
    db = TestSession()
    try:
        _kapt_run(db, "completed", 20)
        _kapt_run(db, "failed", 7)
        _kapt_run(db, "failed", 1)
        assert _KAPT_KEY in _failed_keys(db)
    finally:
        db.close()


def test_kapt_costs_two_old_failures_then_success_then_failure_quiet():
    """비대칭 배치 ② — (시간순) 실패 → 실패 → 성공 → 실패: 조용.

    가장 최근 두 회차는 [실패, 성공] 이다. 오래된 순으로 읽으면 [실패, 실패] 가 잡혀 울린다.
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 20)
        _kapt_run(db, "failed", 15)
        _kapt_run(db, "completed", 8)
        _kapt_run(db, "failed", 1)
        assert _KAPT_KEY not in _failed_keys(db)
    finally:
        db.close()


def test_kapt_costs_other_job_success_does_not_break_streak():
    """다른 작업의 성공은 관리비 연속 실패를 끊지 못한다 — 같은 작업의 회차만 센다.

    관리비 실패 두 개 사이와 뒤에 다른 작업 성공 행을 끼운다. 작업 구분 없이 최신 2개를
    읽으면 [다른 작업 성공, 관리비 실패] 가 잡혀 조용해진다.
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 7)
        _other_run(db, "article_detail", "completed", 4)
        _kapt_run(db, "failed", 1)
        _other_run(db, "article_detail", "completed", 0.5)
        assert _KAPT_KEY in _failed_keys(db)
    finally:
        db.close()


def test_kapt_costs_other_job_failure_does_not_fill_streak():
    """다른 작업의 실패는 관리비 연속 실패를 채우지 못한다.

    관리비 실패는 1개뿐이고 더 최신에 다른 작업 실패가 있다. 작업 구분 없이 세면
    [다른 작업 실패, 관리비 실패] = 2 로 관리비 알림이 헛울린다. 다른 작업 자신은
    문턱 1 이라 옛 그대로 바로 알린다.
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 6)
        _other_run(db, "article_detail_backfill", "failed", 1)
        keys = _failed_keys(db)
        assert _KAPT_KEY not in keys
        assert "crawl_failed:article_detail_backfill" in keys
    finally:
        db.close()


def test_kapt_costs_pending_and_paused_rows_are_skipped():
    """실패 → paused → pending → 실패: 연속 2 → 알림.

    끝난 회차는 completed·failed 뿐이다. paused·pending 은 running·cancelled 처럼
    건너뛴다 — "실패가 아닌 행"으로 읽어 연속을 끊으면 조용해진다.
    """
    db = TestSession()
    try:
        _kapt_run(db, "failed", 15)
        _kapt_run(db, "paused", 10)
        _kapt_run(db, "pending", 5)
        _kapt_run(db, "failed", 1)
        assert _KAPT_KEY in _failed_keys(db)
    finally:
        db.close()


# ── 2026-10-06: 신선도 해소 알림은 "지금 값"으로 새로 쓴다 ──
# 배경: 해소 알림이 monitor_alerts.detail(문제 생겼을 때 저장한 문장)을 그대로 다시 보내
#   "✅ 매물 자료가 새로 안 들어오고 있어요 (빨강, 마지막으로 들어온 때 <그때 시각>) — 정상으로
#   돌아왔습니다" 처럼 앞뒤가 안 맞고 그때 시각이 지금처럼 읽혔다(사장님 결정으로 수정).
# ⚠ 옛 시각과 새 시각은 일부러 다른 값으로 둔다 — 같으면 옛 문장을 그대로 보내도 통과한다.
# ⚠ 뮤테이션 검증(2026-10-06): run_monitor 의 _freshness_resolved_detail 호출을 빼고 저장 문장을
#   그대로 넘기면 아래 세 시험이 전부 실패함을 확인 후 복원.

_OLD_STAMP = "10-04 05:00"


def _fresh_item(key: str, label: str, last_updated: str | None, status: str = "green") -> dict:
    return {
        "key": key, "label": label, "count": 1, "last_updated": last_updated,
        "expected_interval_seconds": 3600, "status": status, "spinning": False,
        "last_job": None, "new_rows": None,
    }


def _stored_fresh_detail(label: str) -> str:
    """detect_issues_ex 3번이 문제 때 저장하는 문장과 같은 꼴(옛 시각)."""
    return f"{label} 자료가 새로 안 들어오고 있어요 (빨강, 마지막으로 들어온 때 {_OLD_STAMP})"


def test_run_monitor_freshness_resolved_uses_current_scan_time():
    """1. 단건 해소 — 지금 스캔의 마지막으로 들어온 때(KST)가 나오고 옛 시각·옛 문장은 없다.
    저장된 DB 값(alert.detail)은 바꾸지 않는다."""
    db = TestSession()
    try:
        stored = _stored_fresh_detail("매물")
        db.add(MonitorAlert(
            alert_key="freshness:articles", status="active",
            detail=stored, last_notified=_utcnow() - timedelta(hours=12),
        ))
        db.commit()

        fresh = {"items": [_fresh_item("articles", "매물", "2026-10-05T17:10:00+00:00")]}
        with patch("crawler.monitor.compute_freshness", return_value=fresh), \
                patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "✅ 매물 자료가 다시 들어오고 있어요 (마지막으로 들어온 때 10-06 02:10)." in msg, msg
        assert _OLD_STAMP not in msg, msg
        assert "새로 안 들어오고" not in msg, msg
        assert "2026-10-05T17:10" not in msg, msg  # UTC 원문 금지
        alert = db.execute(
            select(MonitorAlert).where(MonitorAlert.alert_key == "freshness:articles")
        ).scalar_one()
        assert alert.status == "resolved"
        assert alert.detail == stored, "저장된 문장은 바꾸지 않는다(보낼 때만 바꾼다)"
    finally:
        db.close()


def test_run_monitor_freshness_resolved_batch_uses_current_scan_time():
    """2. 묶음 해소(2건) — 단건과 같은 문장이 항목마다 나온다."""
    db = TestSession()
    try:
        for key, label in (("articles", "매물"), ("complexes", "단지")):
            db.add(MonitorAlert(
                alert_key=f"freshness:{key}", status="active",
                detail=_stored_fresh_detail(label), last_notified=_utcnow() - timedelta(hours=12),
            ))
        db.commit()

        fresh = {"items": [
            _fresh_item("articles", "매물", "2026-10-05T17:10:00+00:00"),
            _fresh_item("complexes", "단지", "2026-10-05T16:40:00+00:00", status="yellow"),
        ]}
        with patch("crawler.monitor.compute_freshness", return_value=fresh), \
                patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msgs = [c[0][0] for c in mock_tg.call_args_list if _is_resolved_message(c[0][0])]
        assert len(msgs) == 1, msgs
        msg = msgs[0]
        assert "해소 2건" in msg, msg
        assert "✅ 매물 자료가 다시 들어오고 있어요 (마지막으로 들어온 때 10-06 02:10)." in msg, msg
        assert "✅ 단지 자료가 다시 들어오고 있어요 (마지막으로 들어온 때 10-06 01:40)." in msg, msg
        assert _OLD_STAMP not in msg, msg
        assert "새로 안 들어오고" not in msg, msg
    finally:
        db.close()


def test_run_monitor_freshness_resolved_without_current_item_drops_time():
    """3. 지금 스캔에 그 항목이 없으면(라벨 삭제 등) 확인 못 함 갈래(ℹ️)로 — 시각·안심 문장 없이."""
    db = TestSession()
    try:
        db.add(MonitorAlert(
            alert_key="freshness:gone_card", status="active",
            detail=_stored_fresh_detail("없어진 카드"), last_notified=_utcnow() - timedelta(hours=12),
        ))
        db.commit()

        fresh = {"items": [_fresh_item("articles", "매물", "2026-10-05T17:10:00+00:00")]}
        with patch("crawler.monitor.compute_freshness", return_value=fresh), \
                patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert "ℹ️ 없어진 카드 자료 — 알림은 끝났지만 지금 자료가 들어오는지는 확인할 값이 없어요." in msg, msg
        assert "성공 실행" not in msg, msg  # 신선도엔 "실행"이 안 맞는다(2026-10-06)
        assert "다시 들어오고" not in msg, msg
        assert "새로 안 들어오고" not in msg, msg
        assert _OLD_STAMP not in msg, msg
        assert "빨강" not in msg, msg
        assert "마지막으로 들어온 때" not in msg, msg
    finally:
        db.close()


def test_run_monitor_crawl_failed_resolved_not_rewritten_as_freshness():
    """4. 문장 재작성은 신선도 알림에만 — 작업 이름과 신선도 항목 이름이 겹쳐도(article_detail 등)
    작업 실패 경보의 해소 문장은 그대로다(2026-10-06 검사관 변이 M10 생존 → 추가)."""
    db = TestSession()
    try:
        stored = f"{job_words('article_detail')} 작업 2건 실패 — 네이버 응답 없음"
        db.add(MonitorAlert(
            alert_key="crawl_failed:article_detail", status="active",
            detail=stored, last_notified=_utcnow() - timedelta(hours=12),
        ))
        db.commit()

        fresh = {"items": [_fresh_item("article_detail", "매물 상세", "2026-10-05T17:10:00+00:00")]}
        with patch("crawler.monitor.compute_freshness", return_value=fresh), \
                patch("crawler.monitor._resolution_reason", return_value=("recovered", "")), \
                patch("crawler.monitor.send_telegram", return_value=True) as mock_tg:
            run_monitor(db)

        msg = _resolved_message(mock_tg)
        assert (
            f"✅ {job_words('article_detail')} 작업이 정상으로 돌아왔어요 (최근 실행 성공 확인)"
            " — 문제였던 것: 2건 실패, 네이버 응답 없음"
        ) in msg, msg
        assert "다시 들어오고" not in msg, msg
        assert "10-06 02:10" not in msg, msg
    finally:
        db.close()
