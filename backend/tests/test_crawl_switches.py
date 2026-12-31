"""닫힌 네이버 수집 끄기(NAVER_CRAWL_ENABLED) · 자동 일감 안 켜기(SCHEDULER_ENABLED) — 세션 581
실행: python -m pytest tests/test_crawl_switches.py -v

conftest 가 두 스위치를 켬으로 못박으므로(기존 시험 보호), "꺼짐" 은 이 파일에서 만든다.
코드 기본값은 환경 변수를 지운 새 프로세스로 본다 — 같은 프로세스에서는 conftest 값에 가려진다.
"""

import asyncio
import os
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from sqlalchemy import select

from config import crawl_switches as sw
from crawler import scheduler as sched_mod
from crawler.monitor import detect_issues, run_monitor
from crawler.plain_words import job_words
from db.models import Article, Complex, ComplexPriceHistory, CrawlJob, MonitorAlert
from routers.admin.freshness import compute_freshness
from scripts.gen_restart_schedule_table import _ENABLE_TOGGLES, _ID_TO_JOB_TYPE
from tests.conftest import make_auth_headers

# 지시서 표를 그대로 옮긴 목록 — 코드 상수에서 가져오면 상수가 틀려도 통과한다.
NAVER_15 = {
    "discover_regions", "crawl_articles", "crawl_details", "collect_prices",
    "popular_1030", "popular_1430", "popular_1900", "backfill_detail_dawn", "backfill_detail_noon",
    "complex_detail_APT", "complex_detail_OPST", "complex_detail_JGC", "complex_detail_ABYG", "complex_detail_OBYG",
    "field_drift_monitor",
}
PAUSED_CARDS = {"complexes", "articles", "article_detail", "complex_detail_apt", "complex_detail_opst"}
OFF_SENTENCE = "네이버 주소가 닫혀 이 수집을 꺼 두었어요. 앞으로 이 자료는 알리지 않아요."


def _now():
    return datetime.now(timezone.utc)


@pytest.fixture
def all_toggles(monkeypatch):
    """개별 스위치를 전부 켠다(코드 기본값이 꺼짐인 것이 많다) — 등록 쪽 상수와 관리자 표가 읽는 환경 변수 둘 다."""
    for name in _ENABLE_TOGGLES:
        monkeypatch.setattr(sched_mod, name, True)
        if name != "RONE_API_KEY_SET":
            monkeypatch.setenv(name, "true")
    monkeypatch.setenv("RONE_API_KEY", "test")


@pytest.fixture
def naver_off(monkeypatch):
    monkeypatch.setenv("NAVER_CRAWL_ENABLED", "false")
    monkeypatch.setattr(sched_mod, "NAVER_CRAWL_ENABLED", False)


@pytest.fixture
def telegram(monkeypatch):
    """감시기가 보내는 글을 모은다(실제 발송 없음)."""
    sent: list[str] = []

    def _send(msg, **_kw):
        sent.append(msg)
        return True

    monkeypatch.setattr("crawler.monitor.send_telegram", _send)
    return sent


def _registered() -> set[str]:
    return {j.id for j in sched_mod.create_scheduler().get_jobs()}


def _completed(db, job_type):
    at = _now() - timedelta(minutes=1)
    db.add(CrawlJob(job_type=job_type, status="completed", started_at=at, completed_at=at, created_at=at))
    db.commit()


def _failed(db, job_type, n=1, minutes_ago=5):
    at = _now() - timedelta(minutes=minutes_ago)
    for _ in range(n):
        db.add(CrawlJob(job_type=job_type, status="failed", error_message="네이버 404",
                        started_at=at, completed_at=at, created_at=at))
    db.commit()


def _active(db, key, detail):
    db.add(MonitorAlert(alert_key=key, status="active", detail=detail, last_notified=_now() - timedelta(hours=1)))
    db.commit()


def _status_of(db, key) -> str:
    return db.execute(select(MonitorAlert.status).where(MonitorAlert.alert_key == key)).scalar_one()


# ── 값 읽기·기본값 ──


@pytest.mark.parametrize("raw,expected", [
    ("true", True), (" TRUE ", True), ("True\t", True), ("1", True), ("on", True),
    ("false", False), (" False ", False), ("0", False), ("off", False),
    ("", None), ("   ", None), ("뭐지", None),
])
def test_switch_values_ignore_spaces_and_case(monkeypatch, raw, expected):
    """앞뒤 공백·대소문자에 안 흔들리고, 비었거나 모르는 글자면 기본값(None = 기본값)."""
    monkeypatch.setenv("NAVER_CRAWL_ENABLED", raw)
    monkeypatch.setenv("SCHEDULER_ENABLED", raw)
    assert sw.naver_crawl_enabled() is (False if expected is None else expected)
    assert sw.scheduler_enabled() is (True if expected is None else expected)


def test_code_defaults_in_fresh_process():
    """환경 변수가 없으면 네이버 잡 15개만 빠지고 자동 일감은 켜진다 — 운영 설정 파일을 안 고쳐도 꺼져야 한다."""
    env = {k: v for k, v in os.environ.items() if k not in ("NAVER_CRAWL_ENABLED", "SCHEDULER_ENABLED")}
    env.update(DATABASE_URL="sqlite:///:memory:", PYTHONIOENCODING="utf-8")
    env.update({t: "true" for t in _ENABLE_TOGGLES if t not in ("NAVER_CRAWL_ENABLED", "RONE_API_KEY_SET")})
    code = (
        "import dotenv; dotenv.load_dotenv = lambda *a, **k: False\n"  # 라이브 폴더에서 돌려도 설정 파일을 안 읽게
        "from config import crawl_switches as sw\n"
        "from crawler import scheduler as s\n"
        "ids = {j.id for j in s.create_scheduler().get_jobs()}\n"
        "print('RESULT', sw.naver_crawl_enabled(), sw.scheduler_enabled(), len(ids & sw.NAVER_JOB_IDS), "
        "'collect_public_trades' in ids, 'crawler_monitor' in ids)\n"
    )
    out = subprocess.run([sys.executable, "-c", code], env=env, cwd=Path(__file__).resolve().parents[1],
                         capture_output=True, text=True, encoding="utf-8", timeout=200)
    assert "RESULT False True 0 True True" in out.stdout, out.stdout[-500:] + out.stderr[-1500:]


# ── 목록 대조 ──


def test_naver_lists_match_brief_and_job_type_map():
    """잡 목록 = 지시서 15개, job_type 목록 = 그 잡들이 남기는 값 + 자식 행. 정부 잡과 겹치지 않는다."""
    assert sw.NAVER_JOB_IDS == NAVER_15
    naver_types = {_ID_TO_JOB_TYPE[i] for i in NAVER_15}
    assert sw.NAVER_JOB_TYPES == naver_types | {"complex_articles"}
    others = {t for i, t in _ID_TO_JOB_TYPE.items() if i not in NAVER_15}
    assert not (sw.NAVER_JOB_TYPES & others)


# ── 예약 등록 · 관리자 예약표 ──


def test_naver_off_removes_exactly_the_15_jobs(monkeypatch, all_toggles, caplog):
    """켬과 끔의 차이가 정확히 15개 — 정부 잡은 하나도 안 빠진다."""
    on = _registered()
    monkeypatch.setattr(sched_mod, "NAVER_CRAWL_ENABLED", False)
    with caplog.at_level("INFO", logger="crawler.scheduler"):
        off = _registered()
    assert on - off == NAVER_15
    assert off < on
    assert any("네이버 수집 꺼 둠" in r.getMessage() for r in caplog.records)


def test_naver_on_still_respects_individual_toggles(monkeypatch):
    """켜도 잡마다의 개별 스위치는 그대로 함께 본다."""
    monkeypatch.setattr(sched_mod, "NAVER_CRAWL_ENABLED", True)
    monkeypatch.setattr(sched_mod, "POPULAR_CRAWL_ENABLED", False)
    assert not {i for i in _registered() if i.startswith("popular_")}


def _status_jobs(client, db) -> list[dict]:
    resp = client.get("/api/admin/scheduler-status", headers=make_auth_headers(db, "sw-admin", role="admin"))
    assert resp.status_code == 200
    return resp.json()["jobs"]


def _enabled_ids(client, db) -> set[str]:
    return {j["scheduler_job_id"] for j in _status_jobs(client, db) if j["enabled"]}


@pytest.mark.parametrize("value", ["true", "false"])
def test_admin_enabled_equals_registered_for_naver_switch(client, db, monkeypatch, all_toggles, value):
    """관리자 표의 켜짐 집합 == 실제 등록된 잡 집합."""
    monkeypatch.setenv("NAVER_CRAWL_ENABLED", value)
    monkeypatch.setattr(sched_mod, "NAVER_CRAWL_ENABLED", sw.naver_crawl_enabled())
    enabled = _enabled_ids(client, db)
    assert enabled == _registered()
    assert (enabled & NAVER_15) == (NAVER_15 if value == "true" else set())


def test_admin_enabled_all_false_when_scheduler_off(client, db, monkeypatch, all_toggles):
    """이 컴퓨터에서 자동 일감을 안 켜면 전부 꺼짐으로 보인다."""
    monkeypatch.setenv("SCHEDULER_ENABLED", "false")
    assert _enabled_ids(client, db) == set()


@pytest.mark.parametrize("scheduler,naver", [("false", "false"), ("false", "true"), ("true", "false")])
def test_admin_elsewhere_is_what_other_computer_runs(client, db, monkeypatch, all_toggles, scheduler, naver):
    """예약을 끈 컴퓨터: 다른 컴퓨터가 맡은 일만 elsewhere — 꺼 둔 네이버 일은 빠진다. 예약을 켠 컴퓨터: 하나도 없음."""
    from routers.admin import scheduler as admin_sched

    monkeypatch.setenv("SCHEDULER_ENABLED", scheduler)
    monkeypatch.setenv("NAVER_CRAWL_ENABLED", naver)
    jobs = _status_jobs(client, db)
    got = {j["scheduler_job_id"] for j in jobs if j["elsewhere"]}
    if scheduler == "true":
        assert got == set()
        return
    # 사람이 손으로 돌리는 일(공시가격 — 세션 600)은 어느 컴퓨터의 예약도 아니다
    everything = {i for i, meta in admin_sched.SCHEDULER_JOB_META.items() if not meta.get("manual")}
    assert everything == set(admin_sched.SCHEDULER_JOB_META) - {"official_price"}
    assert got == (everything if naver == "true" else everything - NAVER_15)
    assert not any(j["enabled"] for j in jobs)
    # 따로 꺼 둔 일(결제)은 맥미니가 맡은 일이 아니다
    monkeypatch.setenv("PAYMENT_ENABLED", "false")
    assert "billing_charge" not in {j["scheduler_job_id"] for j in _status_jobs(client, db) if j["elsewhere"]}


# ── lifespan ──


def _run_lifespan(monkeypatch) -> dict[str, MagicMock]:
    import main

    mocks = {"sweep": MagicMock(return_value=0), "create": MagicMock(), "lock": MagicMock()}
    monkeypatch.setattr(main, "_sweep_stale_running_jobs", mocks["sweep"])
    monkeypatch.setattr("crawler.scheduler.create_scheduler", mocks["create"])
    monkeypatch.setattr("crawler.scheduler_lock.acquire_scheduler_lock", mocks["lock"])
    monkeypatch.setattr("crawler.job_error_listener.register_job_listener", MagicMock())
    monkeypatch.setattr("deps._check_jwks_reachable", MagicMock())

    async def _go():
        async with main.lifespan(main.app):
            pass

    asyncio.run(_go())
    return mocks


def test_lifespan_scheduler_off_skips_sweep_lock_and_schedule(monkeypatch, caplog):
    """꺼짐: 다른 컴퓨터가 돌리는 일을 취소하지 않고(정리 안 함) 자물쇠·예약표도 안 만든다."""
    monkeypatch.setenv("SCHEDULER_ENABLED", " False ")
    with caplog.at_level("INFO", logger="main"):
        mocks = _run_lifespan(monkeypatch)
    for name, m in mocks.items():
        assert m.call_count == 0, name
    assert any("이 컴퓨터에서는 자동 일감을 켜지 않습니다" in r.getMessage() for r in caplog.records)


def test_lifespan_scheduler_on_runs_all_three(monkeypatch):
    """켜짐(기본): 정리 → 자물쇠 → 예약표 시작이 옛 그대로."""
    monkeypatch.setenv("SCHEDULER_ENABLED", "true")
    mocks = _run_lifespan(monkeypatch)
    for name, m in mocks.items():
        assert m.call_count == 1, name
    assert mocks["create"].return_value.start.call_count == 1


def test_api_answers_when_scheduler_off(monkeypatch, db):
    """꺼져 있어도 상태 확인 주소는 정상."""
    from fastapi.testclient import TestClient

    from main import app

    monkeypatch.setenv("SCHEDULER_ENABLED", "false")
    with TestClient(app) as c:
        assert c.get("/health").status_code == 200


# ── 신선도 카드 ──


def _seed_old_naver_data(db):
    old = _now() - timedelta(days=60)
    db.add(Complex(complex_no="1", complex_name="가", last_crawled_at=old))
    db.add(Article(article_no="a1", complex_no="1", created_at=old, updated_at=old))
    db.commit()
    return old


def _cards(db) -> dict[str, dict]:
    return {i["key"]: i for i in compute_freshness(db)["items"]}


def test_paused_cards_keep_values_and_never_spin(db, naver_off):
    """네이버에만 기대는 카드 다섯만 꺼 둠 — 마지막 시각·행 수는 그대로, 빈손 표시 없음."""
    old = _seed_old_naver_data(db)
    # 처리 0건 회차 — 켜져 있으면 "빈손 의심" 이 되는 모양
    db.add(CrawlJob(job_type="complex_articles", scheduler_job_id="crawl_articles", status="completed",
                    started_at=old, completed_at=old, processed_items=0, total_items=0))
    db.commit()
    cards = _cards(db)
    assert {k for k, c in cards.items() if c["status"] == "paused"} == PAUSED_CARDS
    assert not any(cards[k]["spinning"] for k in PAUSED_CARDS)
    assert cards["articles"]["count"] == 1
    assert cards["articles"]["last_updated"].startswith(old.strftime("%Y-%m-%d"))


def test_cards_unchanged_when_naver_on(db):
    """켜져 있으면 옛 그대로 빨강 — paused 는 나오지 않는다."""
    _seed_old_naver_data(db)
    cards = _cards(db)
    assert cards["articles"]["status"] == "red"
    assert all(c["status"] != "paused" for c in cards.values())


def _price_history(db, at):
    db.add(ComplexPriceHistory(complex_no="1", trade_type="A1", area_no="84", base_month="2026-10",
                               price_avg=1, recorded_at=at))
    db.commit()


def test_price_history_card_follows_government_job(db, naver_off):
    """시세 이력은 정부 매매 주간 회차 기준으로 계속 본다 — 멈추면 빨강이고 경보도 난다."""
    old = _now() - timedelta(days=60)
    _price_history(db, old)
    for sched_id, processed in (("collect_prices", 111), ("collect_public_trades", 222)):
        db.add(CrawlJob(job_type=_ID_TO_JOB_TYPE[sched_id], scheduler_job_id=sched_id, status="completed",
                        started_at=old - timedelta(hours=1), completed_at=old,
                        processed_items=processed, total_items=processed))
    db.commit()
    card = _cards(db)["complex_price_history"]
    assert card["status"] == "red"
    assert card["last_job"]["processed_items"] == 222
    assert "freshness:complex_price_history" in {i["alert_key"] for i in detect_issues(db)}


# ── 감시기·텔레그램 ──


def test_paused_is_not_an_alert_but_government_failure_is(db, naver_off):
    """꺼 둔 수집의 신선도·실패·한꺼번에 실패는 안 알리고, 정부 잡 실패는 그대로 알린다."""
    _seed_old_naver_data(db)
    _failed(db, "article_detail", n=6)
    _failed(db, "complex_articles", n=6)
    _failed(db, "public_trade_data")
    assert {i["alert_key"] for i in detect_issues(db)} == {"crawl_failed:public_trade_data"}


def test_burst_of_paused_job_is_not_an_alert(db, naver_off):
    """몰려서 실패한 뒤 성공 1건(단독 실패 경보는 안 나는 모양) — 꺼 둔 잡은 조용하고 정부 잡은 그대로 알린다."""
    for job_type in ("complex_articles", "public_trade_data"):
        _failed(db, job_type, n=6)
        _completed(db, job_type)
    assert {i["alert_key"] for i in detect_issues(db)} == {"crawl_failed_burst:public_trade_data"}


def test_naver_failures_alert_when_on(db):
    """켜져 있으면 네이버 실패도 옛 그대로 알린다."""
    _failed(db, "article_detail", n=2)  # 이 작업은 두 번 잇달아 실패해야 알린다
    assert "crawl_failed:article_detail" in {i["alert_key"] for i in detect_issues(db)}


def test_stale_running_is_still_reported_when_paused(db, naver_off):
    """멈춘 채 남은 작업 정리 신호는 그대로다."""
    at = _now() - timedelta(hours=5)
    db.add(CrawlJob(job_type="article_detail", status="running", started_at=at, created_at=at))
    db.commit()
    assert "crawl_stale:article_detail" in {i["alert_key"] for i in detect_issues(db)}


def test_single_freshness_alert_closes_as_turned_off(db, naver_off, telegram):
    """울리던 매물 신선도 경보 — 「꺼 두었어요」 한 번 뒤 닫히고 다시 안 울린다."""
    _seed_old_naver_data(db)
    _active(db, "freshness:articles", "매물 자료가 새로 안 들어오고 있어요 (빨강, 마지막으로 들어온 때 12-23 17:00)")
    run_monitor(db)
    assert len(telegram) == 1
    assert f"ℹ️ 매물 자료 — {OFF_SENTENCE}" in telegram[0]
    assert "다시 들어오" not in telegram[0] and "풀렸" not in telegram[0]
    assert "ℹ️ <b>알림 종료</b>" in telegram[0]
    assert _status_of(db, "freshness:articles") == "resolved"
    run_monitor(db)
    assert len(telegram) == 1


@pytest.mark.parametrize("kind", ["crawl_failed", "crawl_failed_burst"])
def test_single_job_alert_closes_as_turned_off(db, naver_off, telegram, kind):
    """작업 실패 경보 — 방금도 실패가 이어졌어도 같은 뜻으로 닫힌다(영문 이름 없이)."""
    _failed(db, "article_detail", n=6)
    _active(db, f"{kind}:article_detail", "article_detail 작업 6건 실패 — 네이버 404")
    run_monitor(db)
    assert len(telegram) == 1
    assert f"ℹ️ {job_words('article_detail')} 작업 — {OFF_SENTENCE}" in telegram[0]
    assert "article_detail" not in telegram[0] and "이어짐" not in telegram[0]
    assert _status_of(db, f"{kind}:article_detail") == "resolved"


def test_batch_all_paused_uses_info_header(db, naver_off, telegram):
    """여러 건이 함께 닫히면 한 통 — 전부 우리가 끈 것이면 경고가 아니라 안내."""
    _seed_old_naver_data(db)
    _active(db, "freshness:articles", "매물 자료가 새로 안 들어오고 있어요 (빨강, 마지막으로 들어온 때 12-23 17:00)")
    _active(db, "crawl_failed:popular_crawl", "popular_crawl 작업 1건 실패 — 네이버 404")
    run_monitor(db)
    assert len(telegram) == 1
    assert "ℹ️ <b>알림 종료</b>" in telegram[0]
    assert telegram[0].count(OFF_SENTENCE) == 2
    assert "다시 들어오" not in telegram[0]


def test_batch_mixed_with_real_recovery_keeps_each_line(db, naver_off, telegram):
    """진짜 회복과 섞이면 줄마다 제 문장 — 머리말은 「풀렸어요」가 아니다."""
    at = _now() - timedelta(hours=1)
    db.add(CrawlJob(job_type="public_trade_data", status="completed", started_at=at, completed_at=at, created_at=at))
    db.commit()
    _active(db, "crawl_failed:public_trade_data", "public_trade_data 작업 1건 실패 — 시간 초과")
    _active(db, "crawl_failed:popular_crawl", "popular_crawl 작업 1건 실패 — 네이버 404")
    run_monitor(db)
    assert len(telegram) == 1
    assert telegram[0].count(OFF_SENTENCE) == 1
    assert "정상으로 돌아왔어요" in telegram[0]
    assert "문제가 풀렸어요" not in telegram[0]


def test_freshness_alert_waits_when_freshness_check_failed(db, naver_off, telegram, monkeypatch):
    """신선도 계산이 실패한 스캔에서는 꺼 둔 카드 경보도 건드리지 않고 다음 스캔에 넘긴다."""
    def _boom(_db):
        raise RuntimeError("계산 실패")

    monkeypatch.setattr("crawler.monitor.compute_freshness", _boom)
    _active(db, "freshness:articles", "매물 자료가 새로 안 들어오고 있어요 (빨강, 마지막으로 들어온 때 12-23 17:00)")
    run_monitor(db)
    assert telegram == []
    assert _status_of(db, "freshness:articles") == "active"
