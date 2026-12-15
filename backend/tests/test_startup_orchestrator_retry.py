"""오케스트레이터 "겹쳐 띄우기" 방지 회귀 가드 (세션 421, 2026-09-27)

사고: 재부팅 직후 첫 백엔드(37336)가 30초 안에 포트를 못 잡자 main() 이 곧바로 둘째(35716)를
띄웠다. 첫 프로세스는 포트를 아직 안 잡아 _kill_port 가 놓쳤고, 01:03:21 에 포트를 잡아
둘째의 health 성공으로 오인됐다 → 둘째는 10048(포트 충돌)로 종료코드 3 → watchdog 재시작.

이 테스트는 scripts/startup_orchestrator.py(레포 루트 scripts/, 패키지 아님)를 불러와
① 살아 있으면 더 기다리고 ② 다시 띄우기 전엔 내 프로세스부터 끝내며 ③ watchdog 도 같다는 것을 본다.

⚠ 그 모듈은 import 순간 운영 startup.log(D:\\naver-estate-web\\scripts\\startup.log 절대경로)에
FileHandler 를 연다. 그대로 import 하면 운영 로그에 핸들러가 붙고 리눅스 CI 에선 이상한 파일이
생기므로, logging.FileHandler 를 NullHandler 로 바꿔 둔 채 importlib 로 불러온다.
telegram_notify 도 import 때 backend/.env 를 읽으므로 가짜 모듈로 대체한다.

실행: cd backend && python -m pytest tests/test_startup_orchestrator_retry.py -v
"""

import importlib.util
import logging
import os
import subprocess
import sys
import threading
import types
from datetime import datetime, timedelta
from pathlib import Path

import pytest

_SCRIPTS = Path(__file__).resolve().parents[2] / "scripts"
_MODULE_PATH = _SCRIPTS / "startup_orchestrator.py"


class _StopLoop(Exception):
    """watchdog 무한 루프를 한 바퀴 뒤 끊기 위한 신호."""


class FakeProc:
    """subprocess.Popen 흉내 — poll·kill·wait·pid·returncode 만."""

    def __init__(self, pid, poll_value=None, wait_exc=None, calls=None):
        self.pid = pid
        self._poll_value = poll_value
        self.returncode = poll_value
        self.kill_count = 0
        self.wait_timeouts = []
        self._wait_exc = wait_exc
        self._calls = calls

    def poll(self):
        return self._poll_value

    def kill(self):
        self.kill_count += 1
        if self._calls is not None:
            self._calls.append(("kill", self.pid))
        self._poll_value = -9
        self.returncode = -9

    def wait(self, timeout=None):
        self.wait_timeouts.append(timeout)
        if self._wait_exc is not None:
            raise self._wait_exc
        return self.returncode


class Clock:
    """가짜 시계 — 가짜 sleep 이 앞으로 돌리고, 모듈의 time.monotonic 이 이것을 읽는다(실제 기다림 0)."""

    def __init__(self):
        self.now = 0.0

    def monotonic(self):
        return self.now


class SimProc(FakeProc):
    """가짜 시계 위에서 사는 백엔드. 띄운 뒤 ready_after 초부터 health 에 답하고, hang_after 초부터
    다시 못 답하며, die_after 초에 스스로 종료된다(None = 그런 일 없음)."""

    def __init__(self, pid, clock, ready_after=None, hang_after=None, die_after=None):
        super().__init__(pid, poll_value=None)
        self.clock = clock
        self.born = clock.now
        self.ready_after = ready_after
        self.hang_after = hang_after
        self.die_after = die_after
        self.killed_at = None

    def age(self):
        return self.clock.now - self.born

    def poll(self):
        if self._poll_value is None and self.die_after is not None and self.age() >= self.die_after:
            self._poll_value = 1
            self.returncode = 1
        return self._poll_value

    def kill(self):
        self.killed_at = self.clock.now
        super().kill()

    def healthy(self):
        if self.poll() is not None or self.ready_after is None or self.age() < self.ready_after:
            return False
        return self.hang_after is None or self.age() < self.hang_after


@pytest.fixture
def orch(monkeypatch, tmp_path):
    """운영 로그·.env 를 건드리지 않고 startup_orchestrator 모듈을 새로 불러온다."""
    startup_logger = logging.getLogger("startup")
    handlers_before = list(startup_logger.handlers)
    real_file_handler = logging.FileHandler  # 패치 전 진짜 클래스(아래 isinstance 판정용)

    opened_paths = []

    def fake_file_handler(path, *args, **kwargs):
        opened_paths.append(path)
        return logging.NullHandler()

    monkeypatch.setattr(logging, "FileHandler", fake_file_handler)
    monkeypatch.syspath_prepend(str(_SCRIPTS))
    fake_tg = types.ModuleType("telegram_notify")
    fake_tg.notify = lambda text: False
    monkeypatch.setitem(sys.modules, "telegram_notify", fake_tg)

    spec = importlib.util.spec_from_file_location(
        "startup_orchestrator_under_test", _MODULE_PATH
    )
    mod = importlib.util.module_from_spec(spec)
    # STARTUP_LOG 는 모듈 상수라 로드 전엔 모른다 — 경로 문자열은 모듈과 같은 식으로 계산
    expected_log = os.path.join(r"D:\naver-estate-web", "scripts", "startup.log")
    startup_log_existed = os.path.exists(expected_log)
    spec.loader.exec_module(mod)

    # 운영 startup.log 를 진짜로 열지 않았다: 가짜로만 열렸고, 진짜 FileHandler 는 붙지 않았다
    assert opened_paths == [mod.STARTUP_LOG]
    assert not any(
        isinstance(h, real_file_handler) for h in startup_logger.handlers
    )
    # 원래 없던 파일(리눅스 CI 는 항상 이 경우)이 로드 때문에 생기지 않았다
    if not startup_log_existed:
        assert not os.path.exists(mod.STARTUP_LOG)

    # 이 PC 는 운영 서버가 8002 에서 돈다 — 시험이 진짜 /health 를 부르지 않게 막는다(T8 만 따로 가짜를 꽂음)
    def _no_network(*args, **kwargs):
        raise OSError("시험 중 실제 네트워크 호출 금지")

    monkeypatch.setattr(mod.urllib.request, "urlopen", _no_network)
    # 세션 555: 다운 표시 파일은 tmp 로 — 다운·시작 실패를 흉내 내는 시험이 운영 scripts/ 에 파일을 만들지 않게
    monkeypatch.setattr(mod, "DOWN_MARKER", str(tmp_path / "backend_down.marker"))

    # 세션 536: 감시 고리 알림은 뒷일꾼 스레드가 보낸다 — 시험에선 「바로 부르기」로 바꿔 순서 단언을 그대로 쓴다
    # (부를 때마다 mod.notify 를 찾으므로 각 시험이 꽂은 가짜 notify 로 간다). T16 만 진짜(_real_notify_bg)를 쓴다.
    mod._real_notify_bg = mod._notify_bg
    monkeypatch.setattr(mod, "_notify_bg", lambda text: mod.notify(text))

    yield mod

    # 모듈이 붙인 StreamHandler·NullHandler 를 떼어 다른 테스트에 흔적을 남기지 않는다
    for h in list(startup_logger.handlers):
        if h not in handlers_before:
            startup_logger.removeHandler(h)


def _wire_main(monkeypatch, mod, procs, wait_results, calls):
    """main() 의 바깥 의존을 전부 가짜로 — 호출 순서는 calls 에 기록."""
    procs = list(procs)
    wait_results = list(wait_results)
    wait_timeouts = []
    watchdog_args = []
    clock = Clock()

    def fake_start():
        proc = procs.pop(0)
        calls.append(("start", proc.pid))
        return proc

    def fake_wait(timeout=None, proc=None):
        wait_timeouts.append(timeout)
        calls.append(("wait", timeout))
        ok = wait_results.pop(0)
        if not ok:
            clock.now += timeout or 0  # 실패 = 끝까지 기다린 것(가짜 시계를 그만큼 앞으로)
        return ok

    monkeypatch.setattr(mod.time, "monotonic", clock.monotonic)

    monkeypatch.setattr(mod, "start_backend", fake_start)
    monkeypatch.setattr(mod, "wait_for_backend", fake_wait)
    monkeypatch.setattr(mod, "_kill_port", lambda port: calls.append(("kill_port", port)))
    monkeypatch.setattr(mod, "kill_existing_processes", lambda: None)
    monkeypatch.setattr(mod, "_check_already_running", lambda: False)
    monkeypatch.setattr(mod, "_raise_own_priority", lambda: None)  # 시험 프로세스의 우선순위를 안 바꾼다
    monkeypatch.setattr(mod, "notify", lambda text: calls.append(("notify", text)))
    monkeypatch.setattr(mod, "watchdog", lambda proc: watchdog_args.append(proc))
    monkeypatch.setattr(mod.time, "sleep", lambda s: None)
    return wait_timeouts, watchdog_args


def _count(calls, name):
    return sum(1 for c in calls if c[0] == name)


def test_s1_alive_after_first_wait_waits_more_without_second_launch(orch, monkeypatch):
    """S1: 첫 대기 실패 + 프로세스 생존 + 추가 대기 성공 → 겹쳐 띄우지 않는다.

    start_backend 1회 · kill 0회 · _kill_port 0회 · 추가 대기 = 부팅 상한까지 남은 시간.

    세션 531(B44)에 기대를 바꿨다: 옛 규칙은 「60초(BACKEND_HEALTH_GRACE) 더」였는데, 과부하 날 부팅이
    61~206초 걸려(11-30 실측) 그 안에 못 끝나 겹쳐 띄우기가 됐다 → 「살아 있으면 BACKEND_BOOT_MAX 까지」."""
    calls = []
    p1 = FakeProc(pid=37336, poll_value=None, calls=calls)
    wait_timeouts, watchdog_args = _wire_main(
        monkeypatch, orch, [p1], [False, True], calls
    )

    orch.main()

    assert _count(calls, "start") == 1
    assert p1.kill_count == 0
    assert _count(calls, "kill_port") == 0
    assert wait_timeouts == [
        orch.BACKEND_HEALTH_TIMEOUT,
        orch.BACKEND_BOOT_MAX - orch.BACKEND_HEALTH_TIMEOUT,
    ]
    # 상한은 실측 최장 부팅 206초(2026-11-30)보다 길어야 뜻이 있다 — 상수끼리만 비교하면
    # 상한을 0 으로 바꿔도 통과한다(적대 검사관 X1 변이와 같은 이유). 값 자체를 고정한다.
    assert orch.BACKEND_BOOT_MAX >= 206
    assert watchdog_args == [p1]


def test_s2_alive_but_never_healthy_kills_own_proc_then_retries(orch, monkeypatch):
    """S2: 첫·추가 대기 모두 실패 + 생존 → 내 프로세스를 끝낸 뒤 재시도, 두 번째 성공.

    kill 1회(그리고 재시작보다 먼저) · start_backend 2회 · watchdog 은 둘째 프로세스를 감시."""
    calls = []
    p1 = FakeProc(pid=37336, poll_value=None, calls=calls)
    p2 = FakeProc(pid=35716, poll_value=None, calls=calls)
    wait_timeouts, watchdog_args = _wire_main(
        monkeypatch, orch, [p1, p2], [False, False, True], calls
    )

    orch.main()

    assert p1.kill_count == 1
    assert p1.wait_timeouts == [10]
    assert _count(calls, "start") == 2
    assert calls.index(("kill", 37336)) < calls.index(("start", 35716))
    assert watchdog_args == [p2]


def test_s3_already_dead_retries_immediately_without_grace(orch, monkeypatch):
    """S3: 첫 대기 실패 + 프로세스 이미 종료(poll()→3) → 추가 대기 없이 곧바로 재시도.

    wait_for_backend 2회(첫 대기 + 재시도 대기) · kill 0회(이미 죽었으니 no-op) · start_backend 2회."""
    calls = []
    p1 = FakeProc(pid=37336, poll_value=3, calls=calls)
    p2 = FakeProc(pid=35716, poll_value=None, calls=calls)
    wait_timeouts, watchdog_args = _wire_main(
        monkeypatch, orch, [p1, p2], [False, True], calls
    )

    orch.main()

    # 세션 531(B44): 옛 단언 「GRACE 가 대기 목록에 없음」 → GRACE 상수가 없어졌으므로 「30초 대기 두 번뿐」으로
    assert wait_timeouts == [orch.BACKEND_HEALTH_TIMEOUT, orch.BACKEND_HEALTH_TIMEOUT]
    assert p1.kill_count == 0
    assert _count(calls, "start") == 2
    assert watchdog_args == [p2]


def test_s4_terminate_proc_unit(orch):
    """S4: _terminate_proc 단위 — 살아 있으면 kill+wait(10), wait 가 TimeoutExpired 를 던져도
    예외가 밖으로 안 나가고, 이미 죽은 프로세스는 건드리지 않는다."""
    alive = FakeProc(pid=1, poll_value=None)
    orch._terminate_proc(alive)
    assert alive.kill_count == 1
    assert alive.wait_timeouts == [10]

    stuck = FakeProc(
        pid=2,
        poll_value=None,
        wait_exc=subprocess.TimeoutExpired(cmd="uvicorn", timeout=10),
    )
    orch._terminate_proc(stuck)  # 예외가 새면 여기서 테스트 실패
    assert stuck.kill_count == 1

    dead = FakeProc(pid=3, poll_value=3)
    orch._terminate_proc(dead)
    assert dead.kill_count == 0
    assert dead.wait_timeouts == []


def test_s5_watchdog_hang_terminates_own_proc_before_port_cleanup(orch, monkeypatch):
    """S5: watchdog 한 바퀴 — 프로세스는 살아 있는데 health 3회 연속 실패(hang)면
    추적 중인 프로세스를 _kill_port 보다 먼저 끝낸다(호출 순서 기록으로 단언)."""
    calls = []
    hung = FakeProc(pid=100, poll_value=None, calls=calls)
    fresh = FakeProc(pid=200, poll_value=None, calls=calls)

    real_terminate = orch._terminate_proc

    def recording_terminate(proc):
        calls.append(("terminate", proc.pid))
        real_terminate(proc)

    sleeps = []

    def fake_sleep(s):
        sleeps.append(s)
        # health 실패 3바퀴 + 재시작 뒤 한 바퀴 → 4번째 sleep 에서 루프를 끊는다
        if len(sleeps) >= 4:
            raise _StopLoop

    monkeypatch.setattr(orch, "_terminate_proc", recording_terminate)
    monkeypatch.setattr(orch, "_check_health", lambda: False)
    monkeypatch.setattr(orch, "_kill_port", lambda port: calls.append(("kill_port", port)))
    monkeypatch.setattr(orch, "start_backend", lambda: calls.append(("start", 200)) or fresh)
    # 세션 531(B44): watchdog 이 새 프로세스를 함께 넘기므로(wait_for_backend(30, proc)) 가짜도 그 인자를 받는다
    monkeypatch.setattr(orch, "wait_for_backend", lambda timeout=None, proc=None: True)
    monkeypatch.setattr(orch, "notify", lambda text: calls.append(("notify", text)))
    monkeypatch.setattr(orch.time, "sleep", fake_sleep)

    with pytest.raises(_StopLoop):
        orch.watchdog(hung)

    names = [c[0] for c in calls]
    assert "terminate" in names
    assert names.index("terminate") < names.index("kill_port")
    assert names.index("kill_port") < names.index("start")
    assert hung.kill_count == 1


# ── 세션 531(B44): 과부하 날 부팅 중인 백엔드를 되풀이해 죽이던 고리 끊기 ──────────────────
# 11-19 48번·11-30 13번: 새로 띄운 백엔드가 대답까지 61~206초 걸리는데 감시기는 약 90초 뒤 또 죽였다.

_DOWN = "⚠ 백엔드 다운"
_FAIL = "⚠ 백엔드 재시작 실패"
_OK = "✅ 백엔드 복구 완료"
_CRIT = "\U0001f6a8 백엔드 5회 연속 재시작 실패"


def _n(notes, prefix):
    return sum(1 for t in notes if t.startswith(prefix))


def _wire_watchdog(monkeypatch, mod, clock, first, later, stop_after_ticks):
    """watchdog 의 바깥 의존을 가짜로. 진짜 wait_for_backend·_terminate_proc 를 그대로 쓰고,
    health 는 지금 감시 중인 SimProc 이 답한다. 감시 간격 sleep 이 stop_after_ticks 번을 넘으면 끊는다."""
    later = list(later)
    state = {"current": first}
    notes, starts, sleeps = [], [], []
    ticks = [0]

    def fake_start():
        proc = later.pop(0)
        proc.born = clock.now
        state["current"] = proc
        starts.append(proc)
        return proc

    def fake_sleep(s):
        sleeps.append(s)
        if s == mod.WATCHDOG_INTERVAL:
            ticks[0] += 1
            if ticks[0] > stop_after_ticks:
                raise _StopLoop
        clock.now += s

    monkeypatch.setattr(mod.time, "sleep", fake_sleep)
    monkeypatch.setattr(mod.time, "monotonic", clock.monotonic)
    monkeypatch.setattr(mod.time, "time", clock.monotonic)  # 옛 코드(시험 먼저 단계)가 time.time 으로 재도 가짜 시계
    monkeypatch.setattr(mod, "_check_health", lambda: state["current"].healthy())
    monkeypatch.setattr(mod, "_kill_port", lambda port: None)
    monkeypatch.setattr(mod, "start_backend", fake_start)
    monkeypatch.setattr(mod, "notify", notes.append)
    return notes, starts, sleeps


def _run_watchdog(mod, first):
    with pytest.raises(_StopLoop):
        mod.watchdog(first)


def _hang_then(clock, later):
    """처음 프로세스: 0초부터 정상, 100초부터 hang → 120·150·180초 감시에서 3번 실패 → 180초에 재시작."""
    return SimProc(1, clock, ready_after=0, hang_after=100), later


def test_t1_slow_boot_after_restart_is_not_killed_or_reported(orch, monkeypatch, caplog):
    """T1: hang 재시작 뒤 30초 대기 실패 + 새 프로세스 살아 있음 → 「재시작 실패」 0 · 두 번째 재시작 0 ·
    그 뒤 health 가 계속 실패해도 나이 < 300 이면 안 죽인다(나이 270초까지 본다)."""
    clock = Clock()
    p1 = SimProc(2, clock)  # 끝까지 대답 못 하지만 살아 있는 부팅 중 프로세스
    first, later = _hang_then(clock, [p1])
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=14)

    with caplog.at_level(logging.INFO, logger="startup"):
        _run_watchdog(orch, first)

    assert starts == [p1]
    assert p1.age() == 270
    assert p1.kill_count == 0
    assert _n(notes, _FAIL) == 0
    assert _n(notes, _DOWN) == 1
    boot_logs = [r for r in caplog.records if "부팅 중" in r.getMessage()]
    assert len(boot_logs) == 1  # 프로세스당 1번만


def test_t2_never_healthy_proc_killed_only_after_boot_max(orch, monkeypatch):
    """T2 경계: 한 번도 대답 못 한 프로세스는 나이 270초 hang 판정에선 살고, 300초 판정에서 죽고
    다시 띄워진다 + 「재시작 실패」 1통(다음 「다운」보다 먼저)."""
    clock = Clock()
    p1 = SimProc(2, clock)
    p2 = SimProc(3, clock, ready_after=0)
    first, later = _hang_then(clock, [p1, p2])
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=15)

    _run_watchdog(orch, first)

    assert starts == [p1, p2]
    assert p1.killed_at - p1.born == orch.BACKEND_BOOT_MAX  # 270초 판정은 넘기고 300초 판정에서
    assert _n(notes, _FAIL) == 1
    assert _n(notes, _DOWN) == 2
    assert notes.index(_FAIL) < [i for i, t in enumerate(notes) if t.startswith(_DOWN)][1]
    assert _n(notes, _OK) == 1  # p2 는 바로 대답


def test_t2_still_booting_boundary_unit(orch, monkeypatch):
    """T2 보조: 부팅 중 판정의 경계 — 299.9초는 기다리고 300초부터는 안 기다린다. 한 번 성공한 프로세스는 안 기다린다."""
    clock = Clock()
    monkeypatch.setattr(orch.time, "monotonic", clock.monotonic)
    clock.now = 299.9
    assert orch._still_booting(False, 0.0) is True
    clock.now = 300.0
    assert orch._still_booting(False, 0.0) is False
    clock.now = 10.0
    assert orch._still_booting(True, 0.0) is False


def test_t3_once_healthy_hang_restarts_regardless_of_age(orch, monkeypatch):
    """T3: 한 번 대답한 뒤(ever_healthy)에는 나이가 300초보다 한참 어려도(90초) 연속 3번 실패 = 재시작."""
    clock = Clock()
    p1 = SimProc(2, clock, ready_after=0, hang_after=10)  # 재시작 대기 안에 바로 대답 → 10초 뒤 hang
    p2 = SimProc(3, clock, ready_after=0)
    first, later = _hang_then(clock, [p1, p2])
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=9)

    _run_watchdog(orch, first)

    assert starts == [p1, p2]
    assert p1.killed_at - p1.born == 90
    assert _n(notes, _FAIL) == 0
    assert _n(notes, _OK) == 2


def test_t4_booting_proc_that_dies_is_restarted_at_once(orch, monkeypatch):
    """T4: 부팅 중(성공 0번)이라도 프로세스가 죽으면 상한을 기다리지 않고 다음 감시에서 바로 재시작 + 「재시작 실패」 1통."""
    clock = Clock()
    p1 = SimProc(2, clock, die_after=50)  # 30초 대기 끝(나이 30)엔 살아 있고 나이 50에 죽음
    p2 = SimProc(3, clock, ready_after=0)
    first, later = _hang_then(clock, [p1, p2])
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=7)

    _run_watchdog(orch, first)

    assert starts == [p1, p2]
    assert p2.born - p1.born == 60  # 다음 감시(나이 60)에서 바로
    assert p1.kill_count == 0  # 이미 죽어 있었다
    assert _n(notes, _FAIL) == 1


def test_t5_wait_for_backend_returns_early_when_proc_dies(orch, monkeypatch):
    """T5: wait_for_backend(…, proc) 는 대기 중 프로세스가 죽으면 남은 시간을 안 기다리고 False.
    proc 를 안 주면(옛 호출 꼴) 끝까지 기다린다."""
    clock = Clock()
    monkeypatch.setattr(orch.time, "monotonic", clock.monotonic)
    monkeypatch.setattr(orch.time, "time", clock.monotonic)
    monkeypatch.setattr(orch.time, "sleep", lambda s: setattr(clock, "now", clock.now + s))
    monkeypatch.setattr(orch, "_check_health", lambda: False)

    dying = SimProc(9, clock, die_after=5)
    assert orch.wait_for_backend(30, dying) is False
    assert clock.now < 10

    clock.now = 0.0
    assert orch.wait_for_backend(30) is False
    assert clock.now >= 30


def _dying(pid, clock):
    """대답 없이 30초 대기는 넘기고 80초에 죽는 프로세스 — 대기 끝(30초)과 죽음(80초) 사이에
    「아무 일 없는 감시 바퀴」(60초째)가 한 번 끼어, 옛 무조건 초기화가 실패 수를 지우는지 드러난다."""
    return SimProc(pid, clock, die_after=80)


def _five_dying_restarts(clock):
    """처음 프로세스는 40초에 죽고, 그 뒤 띄우는 다섯도 대답 없이 죽는다."""
    first = SimProc(1, clock, ready_after=0, die_after=40)
    return first, [_dying(10 + i, clock) for i in range(5)]


def test_t6_five_failed_restarts_count_up_and_rest_once(orch, monkeypatch, caplog):
    """T6: 재시작이 다섯 번 이어서 실패하면 연속 실패가 1→5 로 오르고, 60초 쉬기 1번 + 🚨 1통.
    (옛 코드는 실패 없는 감시 바퀴마다 0 으로 되돌려 5에 닿지 못했다.)"""
    clock = Clock()
    first, later = _five_dying_restarts(clock)
    later.append(_dying(99, clock))
    # 감시 바퀴 = 30(정상)·60(재시작)·120·150·210·240·300·330·390·420·480·510초 →
    # 510초에 5번째 실패를 알리고 60초 쉰 뒤 다시 띄움 = 바퀴 12개
    notes, starts, sleeps = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=12)

    with caplog.at_level(logging.INFO, logger="startup"):
        _run_watchdog(orch, first)

    counts = [
        int(r.getMessage().rsplit("연속 실패: ", 1)[1].rstrip(")"))
        for r in caplog.records
        if "백엔드 다운 감지" in r.getMessage()
    ]
    assert counts == [1, 2, 3, 4, 5, 1]
    assert sleeps.count(60) == 1
    assert _n(notes, _CRIT) == 1
    assert _n(notes, _FAIL) == 5


def test_t7_self_recovery_sends_one_ok_and_rearms_critical(orch, monkeypatch):
    """T7: 「다운」 뒤 스스로 살아나면 「복구 완료」 1통(성공이 두 번 이어져도 1통) · 🚨 를 되돌려
    다시 다섯 번 실패하면 🚨 가 또 나간다."""
    clock = Clock()
    first, later = _five_dying_restarts(clock)
    later.append(SimProc(50, clock, ready_after=50, die_after=100))  # 느린 부팅 → 스스로 대답 → 나중에 죽음
    later += [_dying(60 + i, clock) for i in range(5)]
    later.append(_dying(99, clock))
    # 바퀴 12개(T6) → 570초에 느린 프로세스 → 630초 스스로 대답(✅) · 660초 또 성공 · 670초 죽음 →
    # 690초 재시작 → 780·870·960·1050·1140초에 실패 알림, 1140초가 다섯 번째(🚨) = 바퀴 25개
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=25)

    _run_watchdog(orch, first)

    kinds = ["🚨" if t.startswith(_CRIT) else "✅" for t in notes if t.startswith((_CRIT, _OK))]
    assert kinds == ["🚨", "✅", "🚨"]


def test_t8_health_calls_use_ipv4_and_10s_timeout(orch, monkeypatch):
    """T8: _check_health 와 wait_for_backend 가 http://127.0.0.1:8002/health 를 타임아웃 10초로 부른다."""
    seen = []

    class _Resp:
        status = 200

    def fake_urlopen(url, timeout=None):
        seen.append((url, timeout))
        return _Resp()

    monkeypatch.setattr(orch.urllib.request, "urlopen", fake_urlopen)
    assert orch._check_health() is True
    assert orch.wait_for_backend(5) is True
    assert len(seen) == 2
    assert set(seen) == {(f"http://127.0.0.1:{orch.BACKEND_PORT}/health", orch.HEALTH_CHECK_TIMEOUT)}
    assert orch.HEALTH_CHECK_TIMEOUT == 10


def test_t9_watchdog_start_log_shows_constants(orch, monkeypatch, caplog):
    """T9: 감시기 시작 로그에 health 타임아웃·부팅 상한이 찍힌다(재시작 뒤 새 코드가 도는지 가리는 지표)."""

    def stop(s):
        raise _StopLoop

    monkeypatch.setattr(orch.time, "sleep", stop)
    with caplog.at_level(logging.INFO, logger="startup"):
        _run_watchdog(orch, FakeProc(pid=1))
    text = "\n".join(r.getMessage() for r in caplog.records)
    assert "health 타임아웃 10초" in text
    assert "부팅 상한 300초" in text
    # 세션 536 표식 — #869 표식 「부팅 상한 300초)」가 줄 끝에 그대로 남은 채 그 앞에 끼운다
    assert "쉰 뒤 다시 판정 · 부팅 상한 300초)" in text


def test_t10a_retry_path_also_waits_while_alive(orch, monkeypatch):
    """T10: main() 재시도 경로도 같은 규칙 — 첫 프로세스가 죽어 재시도한 둘째가 30초 안에 못 대답해도
    살아 있으면 상한까지 기다리고(세 번째 start 0), 그 안에 대답하면 정상 진행."""
    calls = []
    p1 = FakeProc(pid=1, poll_value=3, calls=calls)
    p2 = FakeProc(pid=2, poll_value=None, calls=calls)
    wait_timeouts, watchdog_args = _wire_main(monkeypatch, orch, [p1, p2], [False, False, True], calls)

    orch.main()

    assert _count(calls, "start") == 2
    assert wait_timeouts == [30, 30, orch.BACKEND_BOOT_MAX - 30]
    assert watchdog_args == [p2]


def test_t10b_both_alive_but_never_healthy_exits_after_boot_max(orch, monkeypatch):
    """T10: 둘 다 살아 있는데 상한까지 대답 못 하면 — 첫째는 상한 뒤에 끝내고 재시도, 둘째도 상한까지 본 뒤 🚨 + 종료."""
    calls = []
    p1 = FakeProc(pid=1, poll_value=None, calls=calls)
    p2 = FakeProc(pid=2, poll_value=None, calls=calls)
    wait_timeouts, _ = _wire_main(monkeypatch, orch, [p1, p2], [False, False, False, False], calls)

    with pytest.raises(SystemExit):
        orch.main()

    rest = orch.BACKEND_BOOT_MAX - 30
    assert wait_timeouts == [30, rest, 30, rest]
    assert p1.kill_count == 1
    assert calls.index(("kill", 1)) < calls.index(("start", 2))
    assert any(c[0] == "notify" and "시작 실패" in c[1] for c in calls)
    # 세션 536(⑤): 종료 전에 둘째도 끝낸다 — 포트를 아직 못 잡은 채 살아 있으면 다음 기동의 _kill_port 가 놓친다
    assert p2.kill_count == 1
    fail_note = next(i for i, c in enumerate(calls) if c[0] == "notify" and "시작 실패" in c[1])
    assert calls.index(("kill", 2)) < fail_note


class _FakeLog:
    def __init__(self):
        self.closed = 0

    def close(self):
        self.closed += 1


def test_t12_terminate_warns_if_still_alive_and_closes_log(orch, caplog):
    """W11·W12: kill 뒤 10초에도 살아 있으면 「아직 살아 있음」 경고 · 붙여 둔 로그 핸들은 산 프로세스든
    이미 죽은 프로세스든 닫는다 · 핸들이 없어도 조용히 넘어간다."""

    class _Stubborn(FakeProc):
        def kill(self):
            self.kill_count += 1  # 죽지 않는다

    stubborn = _Stubborn(pid=7)
    stubborn._log_file = _FakeLog()
    with caplog.at_level(logging.INFO, logger="startup"):
        orch._terminate_proc(stubborn)
    assert any("아직 살아 있음" in r.getMessage() for r in caplog.records)
    assert stubborn._log_file.closed == 1

    dead = FakeProc(pid=8, poll_value=3)
    dead._log_file = _FakeLog()
    orch._terminate_proc(dead)
    assert dead.kill_count == 0
    assert dead._log_file.closed == 1

    orch._terminate_proc(FakeProc(pid=9))  # _log_file 없음 → 예외 없이


def test_t12_start_backend_attaches_log_file(orch, monkeypatch, tmp_path, caplog):
    """W12: start_backend 가 연 로그 파일을 프로세스에 붙여 둔다(나중에 _terminate_proc 가 닫도록)."""
    made = []
    flags = []

    class _Popen:
        def __init__(self, *args, **kwargs):
            self.pid = 4242
            made.append(kwargs["stdout"])
            flags.append(kwargs["creationflags"])

    monkeypatch.setattr(orch, "rotate_backend_log", lambda d: str(tmp_path / "backend.log"))
    monkeypatch.setattr(orch.subprocess, "Popen", _Popen)
    monkeypatch.setattr(orch.subprocess, "CREATE_NO_WINDOW", 0, raising=False)  # 리눅스 CI 엔 없는 상수

    with caplog.at_level(logging.INFO, logger="startup"):
        proc = orch.start_backend()
    # 세션 555 🟡2: 백엔드 우선순위는 실제로 띄운 줄에 적는다(줄 머리는 그대로 — boot_probe 가 이 글자로 찾음)
    assert "백엔드 프로세스 시작됨 (PID: 4242 · 우선순위 보통보다 높음)" in caplog.text
    assert proc._log_file is made[0]
    assert flags == [0x8000]  # 윈도 ABOVE_NORMAL_PRIORITY_CLASS — 빠지면 CPU 가 밀린 날 서버가 줄 뒤에 선다(12-14 사고)
    exited = FakeProc(pid=1, poll_value=0)
    exited._log_file = proc._log_file
    orch._terminate_proc(exited)
    assert proc._log_file.closed


# ── 세션 536(B44 후속): 쉰 뒤 다시 판정 · 복구 뒤 🚨 되돌림 시험 · 알림을 감시 고리 밖으로 ──────────
# 바퀴 셈(T13·T14): 처음 프로세스 hang → 30·60·…·180초 6바퀴 뒤 재시작. 대답 못 하는 프로세스 하나는
# 띄운 뒤 30초 대기 + 바퀴 9개(나이 60·90·…·300)에 끝난다 → 다섯 개 = 바퀴 45개 → 1680초(바퀴 51)에
# 다섯째 「재시작 실패」 + 60초 쉬기 → 1770초가 바퀴 52.


def _five_silent_restarts(clock, fifth):
    """처음 프로세스는 180초에 hang 재시작, 그 뒤 넷은 살아 있지만 끝내 대답 못 함, 다섯째는 fifth."""
    first = SimProc(1, clock, ready_after=0, hang_after=100)
    return first, [SimProc(10 + i, clock) for i in range(4)] + [fifth, SimProc(99, clock, ready_after=0)]


def test_t13_rest_then_rejudge_spares_proc_that_answers_while_resting(orch, monkeypatch):
    """T13: 다섯째 「재시작 실패」로 60초 쉬는 동안(나이 330) 다섯째가 대답하기 시작하면, 쉰 뒤 죽이지 않고
    다음 바퀴에 다시 본다 → 「복구 완료」. (1차 수리는 쉰 직후 그대로 죽였다 — 검사 🟡1.)"""
    clock = Clock()
    p5 = SimProc(14, clock, ready_after=330)
    first, later = _five_silent_restarts(clock, p5)
    notes, starts, sleeps = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=52)

    _run_watchdog(orch, first)

    assert len(starts) == 5
    assert starts[-1] is p5
    assert p5.kill_count == 0
    assert sleeps.count(60) == 1
    assert _n(notes, _FAIL) == 5
    kinds = ["🚨" if t.startswith(_CRIT) else "✅" for t in notes if t.startswith((_CRIT, _OK))]
    assert kinds == ["🚨", "✅"]


def test_t14_rest_then_rejudge_kills_still_silent_proc_once_more_without_second_fail_alert(orch, monkeypatch):
    """T14: 쉰 뒤에도 다섯째가 끝내 대답 못 하면 다음 바퀴(나이 390)에 끝내고 다시 띄운다 ·
    「재시작 실패」는 프로세스당 한 번이라 5통 그대로 · 🚨 1통 · 60초 쉬기 1번."""
    clock = Clock()
    p5 = SimProc(14, clock)
    first, later = _five_silent_restarts(clock, p5)
    notes, starts, sleeps = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=52)

    _run_watchdog(orch, first)

    assert len(starts) == 6
    assert p5.killed_at - p5.born == 390
    assert _n(notes, _FAIL) == 5
    assert _n(notes, _CRIT) == 1
    assert sleeps.count(60) == 1


def test_t15_recovery_inside_restart_wait_rearms_critical_and_ok_once(orch, monkeypatch):
    """T15: 🚨 뒤 다음 재시작이 30초 대기 안에 대답(복구 갈래)하면 🚨 를 되돌리고 「다운」 표시도 꺼서 —
    그 뒤 성공 바퀴가 이어져도 「복구 완료」는 1통 · 다시 다섯 번 실패하면 🚨 가 또 나간다(검사 🟡2 · M10)."""
    clock = Clock()
    first, later = _five_dying_restarts(clock)
    # 510초 🚨 + 60초 쉬기 → 570초 띄움 → 576초 대답(재시작 대기 안 복구) · 606·636·666초 성공 바퀴 · 670초 죽음
    later.append(SimProc(50, clock, ready_after=5, die_after=100))
    # 696초 재시작 → 786·876·966·1056·1146초 실패 알림, 1146초가 다섯 번째(🚨) = 바퀴 26
    later += [_dying(60 + i, clock) for i in range(5)]
    later.append(_dying(99, clock))
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=26)

    _run_watchdog(orch, first)

    kinds = ["🚨" if t.startswith(_CRIT) else "✅" for t in notes if t.startswith((_CRIT, _OK))]
    assert kinds == ["🚨", "✅", "🚨"]
    assert _n(notes, _OK) == 1


_RECOVERY_LOG = "백엔드 복구 완료 — 다운 판정부터 "


def _recovery_logs(caplog):
    return [r.getMessage() for r in caplog.records if r.getMessage().startswith(_RECOVERY_LOG)]


def test_t15b_recovery_inside_restart_wait_logs_seconds_since_first_down(orch, monkeypatch, caplog):
    """T15b(B56 ②): 재시작 대기 안에서 살아나도 로그에 「다운 판정부터 N초 (재시작 k번)」 1줄 — 텔레그램이 못 나가도 잰다.
    180초 첫 다운 → p1 이 190초에 죽음 → 220초 다시 띄움(시각은 180초 그대로) → 226초 대답 = 46초 · 2번."""
    clock = Clock()
    p1 = SimProc(2, clock, die_after=10)
    p2 = SimProc(3, clock, ready_after=6)
    first, later = _hang_then(clock, [p1, p2])
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=8)

    with caplog.at_level(logging.INFO, logger="startup"):
        _run_watchdog(orch, first)

    assert starts == [p1, p2]
    assert _recovery_logs(caplog) == [f"{_RECOVERY_LOG}46초 (재시작 2번)"]
    assert _n(notes, _OK) == 1  # 텔레그램 문구·횟수는 그대로


def test_t7b_self_recovery_next_tick_logs_seconds_since_first_down(orch, monkeypatch, caplog):
    """T7b(B56 ②): 재시작 대기는 넘기고 다음 바퀴에 스스로 살아나도 같은 로그 1줄(뒤 성공 바퀴에선 또 안 찍음).
    180초 첫 다운 → p1 이 190초에 죽음 → 220초 다시 띄움 → 250초 대기 실패(살아 있음) → 280초 바퀴에 대답 = 100초 · 2번."""
    clock = Clock()
    p1 = SimProc(2, clock, die_after=10)
    p2 = SimProc(3, clock, ready_after=50)
    first, later = _hang_then(clock, [p1, p2])
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=9)

    with caplog.at_level(logging.INFO, logger="startup"):
        _run_watchdog(orch, first)

    assert starts == [p1, p2]
    assert _recovery_logs(caplog) == [f"{_RECOVERY_LOG}100초 (재시작 2번)"]
    assert _n(notes, _OK) == 1


def test_t7c_second_down_case_restarts_clock_and_count(orch, monkeypatch, caplog):
    """T7c(B56 ② · 검사 rv-c 🟡): 복구 뒤 새 다운 건이 오면 시각·횟수를 새로 잡는다(옛 시각·누적 횟수가 남지 않음).
    첫 건: 180초 다운 → p1 이 5초 뒤 대답 = 6초 · 1번 / 둘째 건: p1 이 100초 뒤 hang → 다시 띄운 p2 가 7초 뒤 대답 = 8초 · 1번."""
    clock = Clock()
    p1 = SimProc(2, clock, ready_after=5, hang_after=100)
    p2 = SimProc(3, clock, ready_after=7)
    first, later = _hang_then(clock, [p1, p2])
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=16)

    with caplog.at_level(logging.INFO, logger="startup"):
        _run_watchdog(orch, first)

    assert starts == [p1, p2]
    assert _recovery_logs(caplog) == [f"{_RECOVERY_LOG}6초 (재시작 1번)", f"{_RECOVERY_LOG}8초 (재시작 1번)"]


def test_t16_alert_worker_returns_at_once_keeps_order_and_survives_errors(orch, monkeypatch):
    """T16: 감시 고리의 알림(_notify_bg)은 보내기가 막혀 있어도 곧바로 돌아오고, 뒷일꾼이 넣은 순서대로 보낸다 ·
    한 통이 예외를 내도 뒷일꾼은 죽지 않고 다음 알림을 보낸다. (텔레그램 실패 한 통이 감시를 62~193초 붙잡던 것)"""
    gate = threading.Event()
    finished = threading.Event()
    got = []

    def blocked_notify(text):
        gate.wait(5)  # 풀어 주기 전까지 막힌 텔레그램 흉내
        got.append(text)
        if text == "boom":
            raise RuntimeError("보내기 실패 흉내")
        if text == "b":
            finished.set()
        return True

    monkeypatch.setattr(orch, "notify", blocked_notify)
    send = orch._real_notify_bg
    send("a")
    send("boom")
    send("b")
    assert got == []  # 셋 다 보내기 전에 돌아왔다(감시 고리가 안 기다림)

    gate.set()
    assert finished.wait(5)
    assert got == ["a", "boom", "b"]
    assert orch._alert_worker.is_alive()
    # daemon 이어야 감시기가 예외로 끝날 때 queue.get 에 걸린 뒷일꾼을 기다리며 영영 안 끝나는 일이 없다(검사 🟡2)
    assert orch._alert_worker.daemon


def _must_not_call(text):
    raise AssertionError(f"이 길로 오면 안 되는 알림: {text}")


def test_t17_watchdog_alerts_go_only_through_alert_queue(orch, monkeypatch):
    """T17(검사 🟠1 가): 감시 고리의 알림 다섯 자리(다운·재시작 실패·🚨·스스로 복구 ✅·재시작 대기 안 복구 ✅)가
    전부 _notify_bg(줄)로만 온다 — 하나라도 notify(막히는 바로 보내기)로 되돌리면 실패."""
    clock = Clock()
    first, later = _five_dying_restarts(clock)
    later.append(SimProc(50, clock, ready_after=50, die_after=100))  # T7 과 같은 스스로 복구
    later += [_dying(60 + i, clock) for i in range(5)]
    later.append(SimProc(99, clock, ready_after=0))  # 1140초 🚨 + 쉬기 뒤 띄움 → 재시작 대기 안 복구
    _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=25)
    queued = []
    monkeypatch.setattr(orch, "notify", _must_not_call)
    monkeypatch.setattr(orch, "_notify_bg", queued.append)

    _run_watchdog(orch, first)

    kinds = ["🚨" if t.startswith(_CRIT) else "✅" for t in queued if t.startswith((_CRIT, _OK))]
    assert kinds == ["🚨", "✅", "🚨", "✅"]
    assert _n(queued, _DOWN) >= 1
    assert _n(queued, _FAIL) >= 1


def test_t18_final_start_failure_alert_is_sent_directly(orch, monkeypatch):
    """T18(검사 🟠1 나): main() 이 끝내 실패할 때 「시작 실패」는 줄이 아니라 notify 로 바로 보낸다 —
    줄의 뒷일꾼은 daemon 이라 sys.exit(1) 때 버려진다."""
    calls = []
    p1 = FakeProc(pid=1, poll_value=None, calls=calls)
    p2 = FakeProc(pid=2, poll_value=None, calls=calls)
    _wire_main(monkeypatch, orch, [p1, p2], [False, False, False, False], calls)
    monkeypatch.setattr(orch, "_notify_bg", _must_not_call)

    with pytest.raises(SystemExit):
        orch.main()

    assert sum(1 for c in calls if c[0] == "notify" and "시작 실패" in c[1]) == 1


def test_t19_final_start_failure_alert_survives_terminate_error(orch, monkeypatch, caplog):
    """T19(검사 🟡1): 종료 직전 둘째 끝내기가 예외(OSError)를 내도 「시작 실패」 알림 1통은 나가고 종료한다."""
    calls = []
    p1 = FakeProc(pid=1, poll_value=None, calls=calls)
    p2 = FakeProc(pid=2, poll_value=None, calls=calls)
    _wire_main(monkeypatch, orch, [p1, p2], [False, False, False, False], calls)
    real_terminate = orch._terminate_proc

    def flaky_terminate(proc):
        if proc is p2:
            raise OSError("끝내기 실패 흉내")
        real_terminate(proc)

    monkeypatch.setattr(orch, "_terminate_proc", flaky_terminate)

    with caplog.at_level(logging.INFO, logger="startup"), pytest.raises(SystemExit):
        orch.main()

    assert sum(1 for c in calls if c[0] == "notify" and "시작 실패" in c[1]) == 1
    assert any("끝내기 실패: OSError" in r.getMessage() for r in caplog.records)


# ── 세션 555: CPU 가 밀린 날 서버가 줄 뒤에 서지 않게 우선순위 「보통보다 높음」 ──────────


def _priority_class():
    """지금 프로세스의 윈도 우선순위 값(GetPriorityClass)."""
    import ctypes

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.GetCurrentProcess.restype = ctypes.c_void_p
    k32.GetPriorityClass.argtypes = [ctypes.c_void_p]
    return k32, k32.GetPriorityClass(k32.GetCurrentProcess())


@pytest.mark.skipif(sys.platform != "win32", reason="윈도 우선순위 API")
def test_t20_raise_own_priority_really_changes_windows_priority(orch, caplog):
    """가짜 없이 진짜 윈도 값이 바뀌는지 본다 — 끝나면 원래 값으로 되돌린다."""
    import ctypes

    k32, before = _priority_class()
    k32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
    try:
        k32.SetPriorityClass(k32.GetCurrentProcess(), 0x20)  # 보통에서 시작
        with caplog.at_level(logging.INFO, logger="startup"):
            orch._raise_own_priority()
        assert _priority_class()[1] == 0x8000
        assert "실패" not in caplog.text
    finally:
        k32.SetPriorityClass(k32.GetCurrentProcess(), before)


def _fake_ctypes(set_result):
    """가짜 ctypes — kernel32.SetPriorityClass 가 set_result 를 돌려준다(리눅스 CI 에서도 같은 길을 탄다)."""
    k32 = types.SimpleNamespace(GetCurrentProcess=lambda: -1, SetPriorityClass=lambda h, p: set_result)
    return types.SimpleNamespace(WinDLL=lambda *a, **k: k32, c_void_p=object, c_uint32=object, get_last_error=lambda: 5)


def _boom(*args, **kwargs):
    raise OSError("거절")


_PRIO_OK = "우선순위 「보통보다 높음」 — 감시기"


@pytest.mark.parametrize(
    "fake",
    [types.SimpleNamespace(WinDLL=_boom), _fake_ctypes(0), types.SimpleNamespace()],
    ids=["windll-oserror", "refused-0", "no-windll"],  # 거절(0) = 검사 M6 · WinDLL 없음(AttributeError) = 검사 M9
)
def test_t21_priority_failure_only_warns(orch, monkeypatch, caplog, fake):
    """우선순위를 못 올려도 예외가 새지 않는다 — 서버 시작이 막히면 안 된다 · 성공 줄은 찍지 않는다."""
    monkeypatch.setattr(orch, "ctypes", fake)
    with caplog.at_level(logging.INFO, logger="startup"):
        orch._raise_own_priority()
    assert "감시기 우선순위 올리기 실패" in caplog.text
    assert _PRIO_OK not in caplog.text


def test_t21b_priority_success_log_names_only_watchdog(orch, monkeypatch, caplog):
    """세션 555 🟡2: 성공 줄은 「감시기」만 — 이때 백엔드는 아직 안 띄웠다."""
    monkeypatch.setattr(orch, "ctypes", _fake_ctypes(1))
    with caplog.at_level(logging.INFO, logger="startup"):
        orch._raise_own_priority()
    assert [r.getMessage() for r in caplog.records] == [_PRIO_OK]


def test_t22_main_raises_priority_before_starting_backend(orch, monkeypatch):
    """main() 이 백엔드를 띄우기 전에 자기 우선순위부터 올린다."""
    calls = []
    proc = FakeProc(pid=111)
    _wire_main(monkeypatch, orch, [proc], [True], calls)
    monkeypatch.setattr(orch, "_raise_own_priority", lambda: calls.append(("priority",)))
    orch.main()
    names = [c[0] for c in calls]
    assert names.count("priority") == 1
    assert names.index("priority") < names.index("start")


# ── 세션 555 후속(🟡1): 윈도 명령 3개도 「보통보다 높음」 · 시간 초과는 경고 한 줄 ──────────


def test_t23_cmd_flags_by_platform(orch, monkeypatch):
    """윈도면 0x8000, 아니면 0 — POSIX subprocess 는 creationflags 가 0 이 아니면 ValueError(CPython Popen.__init__)."""
    monkeypatch.setattr(orch, "sys", types.SimpleNamespace(platform="linux"))
    assert orch._cmd_creationflags() == 0
    monkeypatch.setattr(orch, "sys", types.SimpleNamespace(platform="win32"))
    assert orch._cmd_creationflags() == 0x8000


def _fake_cmds(monkeypatch, orch, tmp_path, timeout_cmd=None):
    """netstat(8002 LISTENING PID 4242)·taskkill·tasklist 가짜 — (명령, creationflags) 기록. timeout_cmd 는 시간 초과."""
    seen = []

    def run(args, **kwargs):
        seen.append((args[0], kwargs.get("creationflags")))
        if args[0] == timeout_cmd:
            raise subprocess.TimeoutExpired(args, kwargs["timeout"])
        return types.SimpleNamespace(stdout="  TCP  0.0.0.0:8002  0.0.0.0:0  LISTENING  4242\n" if args[0] == "netstat" else "")

    monkeypatch.setattr(orch.subprocess, "run", run)
    monkeypatch.setattr(orch, "sys", types.SimpleNamespace(platform="win32"))
    in_use = iter([True])
    monkeypatch.setattr(orch, "_is_port_in_use", lambda port: next(in_use, False))
    monkeypatch.setattr(orch, "PID_FILE", str(tmp_path / "orchestrator.pid"))
    Path(orch.PID_FILE).write_text("4242")
    return seen


def test_t24_windows_commands_run_above_normal(orch, monkeypatch, tmp_path):
    seen = _fake_cmds(monkeypatch, orch, tmp_path)
    orch._kill_port(8002)
    orch._check_already_running()
    assert seen == [("netstat", 0x8000), ("taskkill", 0x8000), ("tasklist", 0x8000)]


@pytest.mark.parametrize("cmd, warn", [
    ("tasklist", "중복 실행 확인 tasklist 5초 초과 — 확인 못 함(진행)"),
    ("netstat", "포트 8002 점유 확인 netstat 10초 초과 — 확인 못 함(진행)"),
    ("taskkill", "포트 8002 점유 PID 4242 종료 taskkill 10초 초과 — 확인 못 함(진행)"),
])
def test_t25_command_timeout_warns_then_goes_on(orch, monkeypatch, tmp_path, caplog, cmd, warn):
    """시간 초과를 조용히 넘기지 않는다(경고 한 줄) · 그 뒤 동작은 그대로 — 중복 확인은 진행해 내 PID 를 적는다."""
    _fake_cmds(monkeypatch, orch, tmp_path, timeout_cmd=cmd)
    with caplog.at_level(logging.INFO, logger="startup"):
        orch._kill_port(8002)
        assert orch._check_already_running() is False
    assert warn in caplog.text
    assert Path(orch.PID_FILE).read_text() == str(os.getpid())
    assert ("오케스트레이터가 아님" in caplog.text) == (cmd != "tasklist")


# ── 세션 555 후속: 재시작으로 살아난 날도 복구 알림(다운 표시 파일) ──────────


class _Wall(datetime):
    """가짜 벽시계(다운 표시 파일 내용·복구 초 계산용)."""

    at = datetime(2026, 12, 15, 0, 10, 0)

    @classmethod
    def now(cls, tz=None):
        return cls.at


def _marker(orch):
    p = Path(orch.DOWN_MARKER)
    return p.read_text(encoding="utf-8") if p.is_file() else None


@pytest.mark.parametrize("later, ticks, left", [
    (lambda c: [SimProc(2, c)], 7, "2026-12-15T00:10:00"),  # 다운 → 아직 부팅 중: 표시가 남는다
    (lambda c: [SimProc(2, c, ready_after=5)], 8, None),  # 재시작 대기 안 복구 → 지움
    (lambda c: [SimProc(2, c, die_after=10), SimProc(3, c, ready_after=50)], 9, None),  # 다음 바퀴 스스로 복구 → 지움
], ids=["down", "recover-in-wait", "recover-next-tick"])
def test_t26_watchdog_writes_marker_on_down_and_clears_on_recovery(orch, monkeypatch, later, ticks, left):
    clock = Clock()
    monkeypatch.setattr(orch, "datetime", _Wall)
    first, procs = _hang_then(clock, later(clock))
    _wire_watchdog(monkeypatch, orch, clock, first, procs, stop_after_ticks=ticks)
    _run_watchdog(orch, first)
    assert _marker(orch) == left


def test_t27_main_reports_recovery_when_marker_left(orch, monkeypatch, caplog):
    """다운 중 감시기가 새로 뜬 뒤(12-15 00:26 PC 재시작) 서버가 살면 「✅ 백엔드 복구 완료」 1통 + 로그 + 표시 지움."""
    calls = []
    _wire_main(monkeypatch, orch, [FakeProc(pid=1)], [True], calls)
    Path(orch.DOWN_MARKER).write_text("2026-12-15T00:10:00", encoding="utf-8")
    monkeypatch.setattr(_Wall, "at", datetime(2026, 12, 15, 0, 26, 0))
    monkeypatch.setattr(orch, "datetime", _Wall)
    monkeypatch.setattr(orch, "_notify_bg", lambda text: calls.append(("bg", text)))  # 감시 고리처럼 줄로(바로 보내기 아님)
    with caplog.at_level(logging.INFO, logger="startup"):
        orch.main()
    assert [c for c in calls if c[0] in ("notify", "bg")] == [("bg", _OK)]
    assert calls.index(("start", 1)) < calls.index(("bg", _OK))
    assert "백엔드 복구 완료 — 첫 다운 2026-12-15T00:10:00부터 960초(감시기가 새로 뜬 뒤)" in caplog.text
    assert _marker(orch) is None


def test_t28_main_without_marker_or_unreadable_marker_sends_nothing_and_goes_on(orch, monkeypatch, caplog):
    """표시가 없으면 알림 0 · 못 읽어도(그 이름의 폴더) 경고만 남기고 감시로 넘어간다."""
    calls = []
    _, watchdog_args = _wire_main(monkeypatch, orch, [FakeProc(pid=1), FakeProc(pid=2)], [True, True], calls)
    orch.main()
    os.mkdir(orch.DOWN_MARKER)
    with caplog.at_level(logging.WARNING, logger="startup"):
        orch.main()
    assert _count(calls, "notify") == 0
    assert len(watchdog_args) == 2
    assert "다운 표시 파일 읽기 실패(시작은 계속)" in caplog.text


def test_t29_marker_write_failure_does_not_stop_restart(orch, monkeypatch, tmp_path, caplog):
    """표시 파일을 못 써도(폴더 없음) 경고만 — 감시 고리는 그대로 다시 띄우고 복구를 알린다."""
    monkeypatch.setattr(orch, "DOWN_MARKER", str(tmp_path / "없는폴더" / "backend_down.marker"))
    clock = Clock()
    first, later = _hang_then(clock, [SimProc(2, clock, ready_after=5)])
    notes, starts, _ = _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=8)
    with caplog.at_level(logging.WARNING, logger="startup"):
        _run_watchdog(orch, first)
    assert len(starts) == 1 and _n(notes, _OK) == 1
    assert "다운 표시 파일 쓰기 실패(계속)" in caplog.text


@pytest.mark.parametrize("before, after", [(None, "2026-12-15T00:10:00"), ("2026-12-14T23:00:00", "2026-12-14T23:00:00")])
def test_t30_main_start_failure_marks_before_alert_keeping_first_time(orch, monkeypatch, before, after):
    """main() 이 끝내 실패하면 「시작 실패」 알림 전에 표시 — 없으면 지금 시각, 있으면 첫 다운 시각 그대로."""
    calls = []
    _wire_main(monkeypatch, orch, [FakeProc(pid=1), FakeProc(pid=2)], [False] * 4, calls)
    monkeypatch.setattr(orch, "datetime", _Wall)
    monkeypatch.setattr(orch, "notify", lambda text: calls.append(("notify", _marker(orch))))
    if before:
        Path(orch.DOWN_MARKER).write_text(before, encoding="utf-8")
    with pytest.raises(SystemExit):
        orch.main()
    assert [c for c in calls if c[0] == "notify"] == [("notify", after)]



@pytest.mark.parametrize("raw, enc, secs", [
    ("2026-12-15T00:10:00", "utf-16", "알 수 없는 시간"),  # PowerShell 5.1 의 > 기본 인코딩
    ("2026-12-15T00:10:00", "cp949-bad", "알 수 없는 시간"),  # utf-8 로 못 읽는 바이트
    ("2026-12-15T00:10:00+09:00", "utf-8", "알 수 없는 시간"),  # 시간대가 붙으면 naive 와 빼기에서 TypeError
    ("2026-12-15T01:00:00", "utf-8", "알 수 없는 시간"),  # 시계가 뒤로 감 — 음수 초를 찍지 않는다
], ids=["utf16", "undecodable", "tz-aware", "negative"])
def test_t31_broken_marker_still_reports_and_clears_without_dying(orch, monkeypatch, caplog, raw, enc, secs):
    """#914 검사 🟠: 표시 파일이 깨져도 main() 이 죽지 않고(감시 고리로 넘어감) 알림 1통 + 지움."""
    calls = []
    _, watchdog_args = _wire_main(monkeypatch, orch, [FakeProc(pid=1)], [True], calls)
    data = b"\xb4\xd9\xbf\xee" if enc == "cp949-bad" else raw.encode(enc)
    Path(orch.DOWN_MARKER).write_bytes(data)
    monkeypatch.setattr(_Wall, "at", datetime(2026, 12, 15, 0, 26, 0))
    monkeypatch.setattr(orch, "datetime", _Wall)
    monkeypatch.setattr(orch, "_notify_bg", lambda text: calls.append(("bg", text)))
    with caplog.at_level(logging.INFO, logger="startup"):
        orch.main()
    assert len(watchdog_args) == 1
    assert [c for c in calls if c[0] == "bg"] == [("bg", _OK)]
    assert f"부터 {secs}(감시기가 새로 뜬 뒤)" in caplog.text
    assert _marker(orch) is None


class _TickWall(_Wall):
    """부를 때마다 1분씩 가는 가짜 벽시계 — 재시작이 이어져도 표시가 첫 다운 시각 그대로인지 본다."""

    calls = 0

    @classmethod
    def now(cls, tz=None):
        cls.calls += 1
        return datetime(2026, 12, 15, 0, 10, 0) + timedelta(minutes=cls.calls - 1)


def test_t32_repeated_restarts_keep_first_down_time_in_marker(orch, monkeypatch):
    """#914 검사 🟡4(N10): 같은 다운 건에서 재시작이 여러 번 이어져도 표시 내용은 첫 다운 시각."""
    monkeypatch.setattr(_TickWall, "calls", 0)
    monkeypatch.setattr(orch, "datetime", _TickWall)
    clock = Clock()
    first, later = _five_dying_restarts(clock)
    _wire_watchdog(monkeypatch, orch, clock, first, later, stop_after_ticks=8)
    _run_watchdog(orch, first)
    assert _marker(orch) == "2026-12-15T00:10:00"



@pytest.mark.parametrize("errno_", [5, 22], ids=["EIO", "EINVAL"])
def test_t33_marker_read_os_error_still_reports_and_goes_on(orch, monkeypatch, caplog, errno_):
    """#914 재검사 🟡2: 표시 파일을 읽다 디스크 오류(OSError 5·22)가 나도 main() 이 죽지 않고 알림 1통 + 감시 고리로."""
    calls = []
    _, watchdog_args = _wire_main(monkeypatch, orch, [FakeProc(pid=1)], [True], calls)
    Path(orch.DOWN_MARKER).write_text("2026-12-15T00:10:00", encoding="utf-8")
    real_open = open

    def _open(path, *args, **kwargs):
        if str(path) == orch.DOWN_MARKER and not (args and "w" in args[0]):
            raise OSError(errno_, "읽기 오류")
        return real_open(path, *args, **kwargs)

    monkeypatch.setattr("builtins.open", _open)
    monkeypatch.setattr(orch, "_notify_bg", lambda text: calls.append(("bg", text)))
    with caplog.at_level(logging.WARNING, logger="startup"):
        orch.main()
    assert len(watchdog_args) == 1
    assert [c for c in calls if c[0] == "bg"] == [("bg", _OK)]
    assert "다운 표시 파일 읽기 실패(시작은 계속 · 시각만 모름): OSError" in caplog.text

