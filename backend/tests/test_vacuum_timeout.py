"""매일 정비 잡의 표 정리(VACUUM) — 문장 제한 늘림·되돌림과 일부 실패 기록 (세션 584).

연결 기본 제한 8초 때문에 articles 정리가 매일 잘렸는데 기록은 completed 에 사유도 없었다.
늘린 제한이 연결 창고로 새면 다음 요청이 10분짜리 제한을 들고 가므로 「되돌림 또는 버림」도 지킨다.

SQLite 에서는 정리 갈래가 안 돌아 PostgreSQL 인 척하는 가짜 엔진으로 실행된 문장 순서를 본다
(선례: test_field_drift_monitor.py). 제한 숫자는 상수를 끌어 쓰지 않고 글자로 적는다.
"""

import sys
from types import SimpleNamespace

import pytest

from crawler import vacuum_maintenance as vm
from crawler.plain_words import explain_stored_error
from db.models import CrawlJob

_RAISE = "SET statement_timeout = 600000"
_RESTORE = "SET statement_timeout = 7000"  # 기본값 8000 과 다르게 둬 「설정값을 읽는가」를 본다
_ARTICLES = "VACUUM (ANALYZE) articles"
_TRADES = "VACUUM (ANALYZE) trades"
_CLOSE = "<창고로 반납>"
_INVALIDATE = "<연결 버림>"


class _FakeConn:
    def __init__(self, errors: dict[str, BaseException]):
        self.errors = errors
        self.log: list[str] = []
        self.isolation: list[str] = []

    def _run(self, sql: str):
        self.log.append(sql)
        if sql in self.errors:
            raise self.errors[sql]

    def execute(self, stmt):
        self._run(str(stmt))

    def exec_driver_sql(self, sql: str):
        self._run(sql)

    def execution_options(self, **kw):
        self.isolation.append(kw.get("isolation_level", ""))
        return self

    def invalidate(self):
        self.log.append(_INVALIDATE)

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        self.log.append(_CLOSE)


@pytest.fixture
def run(db, monkeypatch):
    """run(오류 표) → (실행 순서, 결과, 잡 기록)."""

    def _run(errors=None, timeout_ms=7000):
        conn = _FakeConn(errors or {})
        engine = SimpleNamespace(dialect=SimpleNamespace(name="postgresql"), connect=lambda: conn)
        fake_db = sys.modules["db.database"]
        monkeypatch.setattr(fake_db, "engine", engine)
        monkeypatch.setattr(fake_db, "STATEMENT_TIMEOUT_MS", timeout_ms, raising=False)
        monkeypatch.setattr("services.telegram_health.check_telegram_channel", lambda: None)
        result = vm.run_vacuum_maintenance()
        # 트랜잭션 안이면 VACUUM 은 둘 다 실패한다 — 설정을 통째로 빼도 순서 기록만으로는 안 보인다
        assert conn.isolation == ["AUTOCOMMIT"]
        job = db.query(CrawlJob).filter(CrawlJob.job_type == "vacuum_maintenance").one()
        return conn.log, result, job

    return _run


def test_raise_vacuum_restore_in_order(run):
    """늘림 → 두 표 정리 → 되돌림 → 반납. 전부 성공이면 사유가 없다."""
    log, result, job = run()
    assert log == [_RAISE, _ARTICLES, _TRADES, _RESTORE, _CLOSE]
    assert result["vacuumed"] == ["articles", "trades"]
    assert (job.status, job.processed_items, job.total_items, job.error_message) == ("completed", 2, 2, None)


def test_partial_failure_restores_and_leaves_plain_reason(run):
    """한 표만 실패 — 나머지는 정리하고 되돌리며, 화면에 보일 우리말 사유가 원문 그대로 남는다."""
    log, result, job = run({_ARTICLES: RuntimeError("canceling statement due to statement timeout")})
    assert log == [_RAISE, _ARTICLES, _TRADES, _RESTORE, _CLOSE]
    assert result["vacuumed"] == ["trades"]
    assert (job.status, job.processed_items) == ("completed", 1)
    assert job.error_message == "표 2개 중 1개를 정리하지 못했어요 (articles)"
    assert explain_stored_error(job.error_message) == job.error_message


def test_all_failed_stays_failed_and_restores(run):
    """두 표 모두 실패 — 지금처럼 failed, 제한은 되돌린다."""
    log, _result, job = run({_ARTICLES: RuntimeError("x"), _TRADES: RuntimeError("x")})
    assert log[-2:] == [_RESTORE, _CLOSE]
    assert (job.status, job.processed_items) == ("failed", 0)
    assert job.error_message == "VACUUM 전체 실패: ['articles', 'trades']"


def test_restores_even_when_interrupted():
    """표별 except 가 못 잡는 중단(서버 끄기 등)이어도 되돌린 뒤에 나간다."""
    conn = _FakeConn({_ARTICLES: KeyboardInterrupt()})
    with pytest.raises(KeyboardInterrupt):
        vm._vacuum_tables(conn, 7000)
    assert conn.log == [_RAISE, _ARTICLES, _RESTORE]


def test_restore_failure_discards_connection(run):
    """되돌리기가 실패하면 반납 전에 연결을 버린다 — 정리 결과와 잡 기록은 그대로다."""
    log, result, job = run({_RESTORE: RuntimeError("connection lost")})
    assert log == [_RAISE, _ARTICLES, _TRADES, _RESTORE, _INVALIDATE, _CLOSE]
    assert result["vacuumed"] == ["articles", "trades"]
    assert (job.status, job.error_message) == ("completed", None)


def test_raise_failure_still_vacuums(run, caplog):
    """늘리기가 실패해도 정리는 해 보고, 경고를 남기고, 되돌리기도 한다."""
    log, result, _job = run({_RAISE: RuntimeError("denied")})
    assert log == [_RAISE, _ARTICLES, _TRADES, _RESTORE, _CLOSE]
    assert result["vacuumed"] == ["articles", "trades"]
    assert "문장 제한 늘리기 실패" in caplog.text


def test_disabled_timeout_resets_to_server_default(run):
    """STATEMENT_TIMEOUT_MS=0(안 거는 설정)이면 0(무제한)을 넣지 않고 서버 기본값으로 돌린다."""
    log, _result, _job = run(timeout_ms=0)
    assert log == [_RAISE, _ARTICLES, _TRADES, "RESET statement_timeout", _CLOSE]
