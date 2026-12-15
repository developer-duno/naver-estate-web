"""
Windows 시작 시 백엔드 서버 자동화 스크립트.

실행 흐름:
1. 기존 프로세스 정리 (port 8002)
2. 백엔드 서버 시작 → health check 대기
3. Watchdog (프로세스 생존 감시, 죽으면 재시작)

터널(api.2u.pe.kr)은 nssm 서비스 cloudflared-naver 가 전담한다 (2026-05-31 naver↔sangse
공유 터널 분리). 이 스크립트는 cloudflared 를 더 이상 건드리지 않는다 — taskkill /IM
cloudflared.exe 가 lawbrain·luxury·sangse 등 다른 프로젝트 터널까지 죽이던 크로스킬 해소.
"""

import ctypes
import logging
import os
import queue
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from datetime import datetime

from log_rotation import rotate_backend_log
from pid_util import pid_is_live_orchestrator
from telegram_notify import notify

# ── 경로 상수 ──────────────────────────────────────────────
PYTHON_EXE = r"C:\Users\user\AppData\Local\Programs\Python\Python312\python.exe"
PROJECT_ROOT = r"D:\naver-estate-web"
BACKEND_DIR = os.path.join(PROJECT_ROOT, "backend")
SCRIPTS_DIR = os.path.join(PROJECT_ROOT, "scripts")
BACKEND_PORT = 8002
STARTUP_LOG = os.path.join(SCRIPTS_DIR, "startup.log")
BACKEND_LOG = os.path.join(SCRIPTS_DIR, "backend.log")
PID_FILE = os.path.join(SCRIPTS_DIR, "orchestrator.pid")
# 다운 표시 파일(내용 = 첫 다운 벽시계 시각 ISO) — 감시 고리가 다운을 알리면 쓰고 복구하면 지운다. 서비스·PC 재시작 뒤
# main() 이 이 파일을 보면 「복구 완료」를 알린다(12-15 00:26 PC 재시작으로 살아났는데 복구 알림이 안 나간 날).
DOWN_MARKER = os.path.join(SCRIPTS_DIR, "backend_down.marker")

# ── 타임아웃 설정 ──────────────────────────────────────────
INITIAL_DELAY = 10  # 부팅 후 네트워크 안정화 대기 (초)
BACKEND_HEALTH_TIMEOUT = 30
# 새로 띄운 프로세스가 health 에 한 번도 성공하지 못한 채 살아 있을 때 기다려 주는 상한(초).
# 그 안에서는 부팅 중으로 보고 죽이지 않는다 — 2026-11-30 과부하 날 부팅 61~206초 실측 + 여유
# (옛 「30초 + 60초」는 그 안에 못 끝나 부팅 중인 프로세스를 되풀이해 죽였다: 11-19 48번·11-30 13번).
BACKEND_BOOT_MAX = 300
# health 한 번의 타임아웃(초). 옛 3초는 /health 가 21초 걸린 날(11-30 10:26) 3번 연속 실패 → 재시작의 계기였다.
HEALTH_CHECK_TIMEOUT = 10
HEALTH_URL = f"http://127.0.0.1:{BACKEND_PORT}/health"
WATCHDOG_INTERVAL = 30
# 윈도 우선순위 「보통보다 높음」(ABOVE_NORMAL_PRIORITY_CLASS · 리눅스 CI 의 subprocess 엔 없는 이름이라 값으로 적는다).
# 2026-12-14 사고: /health 18초·부팅 5분 가까이(평소 13초)인 날 다운 감지 35번 = 대답하던 서버를 끈 것 7 + 부팅 300초 초과 27
# + 스스로 죽음 1(15:38:14 · 0xC0000005 — 우선순위로 설명 안 됨), 약 3시간 10분 끊김. 다음 날 새벽 실측 = CPU 차례를 기다리는
# 스레드 125~211개(코어 12)일 때 부품 불러오기가
# 보통 26.1초 → 「보통보다 높음」 4.6초(5번씩 번갈아 · 가운데 값).
ABOVE_NORMAL_PRIORITY = 0x00008000


def _cmd_creationflags() -> int:
    """감시기의 윈도 명령도 「보통보다 높음」(밀린 날 tasklist 보통 6.4~16.2초 → 2.3~4.2초 · 12-15).
    윈도가 아니면 0 — POSIX subprocess 는 creationflags 가 0 이 아니면 ValueError(CPython Popen.__init__)."""
    return ABOVE_NORMAL_PRIORITY if sys.platform == "win32" else 0

# ── 로깅 설정 ──────────────────────────────────────────────
logger = logging.getLogger("startup")
logger.setLevel(logging.INFO)
fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")

fh = logging.FileHandler(STARTUP_LOG, encoding="utf-8")
fh.setFormatter(fmt)
logger.addHandler(fh)

ch = logging.StreamHandler()
ch.setFormatter(fmt)
logger.addHandler(ch)


def _raise_own_priority() -> None:
    """감시기 자신도 「보통보다 높음」으로 — CPU 가 밀린 날 감시기가 늦게 깨어 서버를 잘못 판정하지 않게.
    실패해도 서버 시작은 그대로 간다(경고만)."""
    try:
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.GetCurrentProcess.restype = ctypes.c_void_p
        k32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        if not k32.SetPriorityClass(k32.GetCurrentProcess(), ABOVE_NORMAL_PRIORITY):
            raise OSError(ctypes.get_last_error())
        logger.info("우선순위 「보통보다 높음」 — 감시기")  # 백엔드는 띄울 때 「백엔드 프로세스 시작됨」 줄에
    except (AttributeError, OSError) as e:
        logger.warning(f"감시기 우선순위 올리기 실패(시작은 계속): {type(e).__name__} {e}")


def kill_existing_processes():
    """기존 port 8002 프로세스 정리 (cloudflared 는 nssm 서비스 cloudflared-naver 전담)."""
    logger.info("기존 프로세스 정리 중...")

    # port 8002 점유 프로세스 종료 + 포트 해제 대기 (naver 한정 — 다른 프로젝트 무영향)
    _kill_port(BACKEND_PORT)
    logger.info("프로세스 정리 완료")


def _is_port_in_use(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(("localhost", port)) == 0


def start_backend() -> subprocess.Popen:
    """백엔드 서버 시작, Popen 객체 반환."""
    logger.info("백엔드 서버 시작 중...")
    backend_log_path = rotate_backend_log(SCRIPTS_DIR)
    # 드물게 옛 uvicorn 이 포트는 안 잡고(=_kill_port early-return) backend.log 파일만
    # 잠근 채면 open("w") 이 PermissionError → start_backend 크래시. 타임스탬프 폴백
    # 파일명으로 재시도해 기동을 막지 않는다(폴백은 예외 상황만 — 정상 경로는 항상
    # backend.log 라 release.md §2 `head -1 backend.log` 부팅시각 확인 불변).
    try:
        log_file = open(backend_log_path, "w", encoding="utf-8")
    except PermissionError as e:
        fallback = os.path.join(
            SCRIPTS_DIR, f"backend_{time.strftime('%Y%m%dT%H%M%S')}.log"
        )
        logger.warning(f"backend.log 잠김({e}) — 폴백 로그 {fallback} 로 기동")
        log_file = open(fallback, "w", encoding="utf-8")
    proc = subprocess.Popen(
        [PYTHON_EXE, "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", str(BACKEND_PORT)],
        cwd=BACKEND_DIR,
        stdout=log_file,
        stderr=subprocess.STDOUT,
        # 우선순위는 자식에게 안 물려진다(부모가 「보통보다 높음」이어도 자식은 보통) — 여기서 직접 준다
        creationflags=subprocess.CREATE_NO_WINDOW | ABOVE_NORMAL_PRIORITY,
    )
    proc._log_file = log_file  # 재시작 때 _terminate_proc 가 닫는다(재시작마다 핸들이 쌓이지 않게)
    logger.info(f"백엔드 프로세스 시작됨 (PID: {proc.pid} · 우선순위 보통보다 높음)")
    return proc


def wait_for_backend(timeout: int = BACKEND_HEALTH_TIMEOUT, proc=None) -> bool:
    """백엔드 health check 대기. proc 를 주면 그 프로세스가 죽는 즉시 False(남은 시간을 안 기다림)."""
    logger.info(f"백엔드 health check 대기 (최대 {timeout}초)...")
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if proc is not None and proc.poll() is not None:
            logger.error(f"백엔드 프로세스가 응답 전에 종료됨 (returncode={proc.returncode})")
            return False
        if _check_health():
            logger.info("백엔드 health check 성공")
            return True
        time.sleep(2)
    logger.error("백엔드 health check 타임아웃")
    return False


def _wait_while_booting(proc) -> bool:
    """방금 띄운 프로세스를 기다린다. 30초 안에 대답하면 True. 못 해도 살아 있으면 부팅 중 —
    겹쳐 띄우지 않고 BACKEND_BOOT_MAX 까지 기다린다. 죽었으면 바로 False."""
    started = time.monotonic()
    if wait_for_backend(BACKEND_HEALTH_TIMEOUT, proc):
        return True
    if proc.poll() is not None:
        return False
    remaining = int(BACKEND_BOOT_MAX - (time.monotonic() - started))
    logger.info(
        f"백엔드 응답 대기 {BACKEND_HEALTH_TIMEOUT}초 초과 — 프로세스는 살아 있어 "
        f"부팅 상한 {BACKEND_BOOT_MAX}초까지 기다림(겹쳐 띄우지 않음, 느린 부팅 대비)"
    )
    return remaining > 0 and wait_for_backend(remaining, proc)


def _terminate_proc(proc) -> None:
    """추적 중인 백엔드 프로세스가 살아 있으면 끝낸다(이미 죽었으면 끝내기는 건너뜀).

    _kill_port 는 포트를 잡은 프로세스만 죽이므로, 아직 포트를 안 잡은 채 부팅 중인
    프로세스는 놓친다 → 새로 띄운 프로세스와 겹쳐 포트 충돌(10048)이 난다. 다시 띄우기
    전에 내 프로세스부터 끝내 한 번에 하나만 돌게 한다. 끝에 start_backend 가 붙여 둔 로그 파일을 닫는다."""
    if proc is None:
        return
    if proc.poll() is None:
        try:
            proc.kill()
            proc.wait(timeout=10)
        except Exception as e:
            logger.warning(f"백엔드 프로세스 {proc.pid} 종료 실패: {e}")
        if proc.poll() is None:
            logger.warning(f"백엔드 프로세스 {proc.pid} 가 10초 뒤에도 아직 살아 있음 — 포트 정리에서 다시 처리")
    log_file = getattr(proc, "_log_file", None)
    if log_file is not None:
        try:
            log_file.close()
        except Exception:
            pass


def _run_cmd(args: list, timeout: int, what: str, text: bool = False):
    """윈도 명령을 「보통보다 높음」으로 부른다. 시간 제한을 넘기면 경고 한 줄을 남기고 None(부른 쪽은 그대로 진행)."""
    try:
        return subprocess.run(args, capture_output=True, text=text, timeout=timeout, creationflags=_cmd_creationflags())
    except subprocess.TimeoutExpired:
        logger.warning(f"{what} {args[0]} {timeout}초 초과 — 확인 못 함(진행)")
        return None


def _kill_port(port: int):
    """특정 포트를 점유 중인 프로세스를 강제 종료하고 해제 대기."""
    if not _is_port_in_use(port):
        return
    try:
        result = _run_cmd(["netstat", "-ano"], 10, f"포트 {port} 점유 확인", text=True)
        for line in result.stdout.splitlines() if result is not None else []:
            if f":{port}" in line and "LISTENING" in line:
                pid = line.split()[-1]
                logger.info(f"포트 {port} 점유 PID {pid} 강제 종료")
                _run_cmd(["taskkill", "/F", "/PID", pid], 10, f"포트 {port} 점유 PID {pid} 종료")
    except Exception as e:
        logger.warning(f"포트 {port} 정리 실패: {e}")

    # 포트 해제 대기 (최대 10초)
    for _ in range(20):
        if not _is_port_in_use(port):
            return
        time.sleep(0.5)
    logger.warning(f"포트 {port} 해제 대기 타임아웃")


def _still_booting(ever_healthy: bool, started_at: float) -> bool:
    """한 번도 health 에 성공하지 못한 새 프로세스가 아직 부팅 상한 안이면 True(죽이지 않고 기다린다)."""
    return not ever_healthy and time.monotonic() - started_at < BACKEND_BOOT_MAX


# 감시 고리의 알림은 줄에 넣고 뒷일꾼 스레드 하나가 차례로 보낸다 — 텔레그램 한 통이 62~193초 걸린 날(11-30 등
# SSLError 11번) 그동안 멈춘 서버를 끝내지 못하던 것을 막는다. 감시기가 끝날 때 줄에 남은 알림은 버려진다
# (그래서 main() 의 마지막 「시작 실패」 알림만 notify 로 바로 보낸다).
_alert_queue = queue.Queue()
_alert_worker = None


def _alert_loop() -> None:
    while True:
        text = _alert_queue.get()
        try:
            notify(text)
        except Exception as e:  # 한 통이 실패해도 스레드는 살아 다음 알림을 보낸다
            logger.warning(f"알림 보내기 실패(감시는 계속): {type(e).__name__}")


def _notify_bg(text: str) -> None:
    """감시 고리용 알림 — 줄에 넣고 곧바로 돌아온다(보내는 일은 뒷일꾼이 순서대로)."""
    global _alert_worker
    if _alert_worker is None or not _alert_worker.is_alive():
        _alert_worker = threading.Thread(target=_alert_loop, name="alert-worker", daemon=True)
        _alert_worker.start()
    _alert_queue.put(text)


def _report_restart_failure(backend_fail_count: int, critical_alerted: bool) -> tuple[int, bool]:
    """지난 재시작이 끝내 대답하지 못했을 때(새 프로세스가 죽었거나 부팅 상한을 넘김) 알린다.
    연속 5회면 60초 쉬고 🚨 1통(되돌려질 때까지 1번만)."""
    logger.error("백엔드 재시작 실패")
    _notify_bg("⚠ 백엔드 재시작 실패")
    if backend_fail_count >= 5:
        logger.error("연속 5회 재시작 실패 — 60초 대기 후 재시도")
        if not critical_alerted:
            _notify_bg("\U0001f6a8 백엔드 5회 연속 재시작 실패 — 점검 필요")
            critical_alerted = True
        time.sleep(60)
        backend_fail_count = 0
    return backend_fail_count, critical_alerted


def _log_recovery(down_at: float, restart_count: int) -> None:
    """복구를 로그에도 남긴다 — 텔레그램이 못 나가는 날(SSLError)에도 서버가 몇 초 못 썼는지 잴 수 있게(B56 ②)."""
    logger.info(f"백엔드 복구 완료 — 다운 판정부터 {int(time.monotonic() - down_at)}초 (재시작 {restart_count}번)")


def _write_down_marker(only_if_missing: bool = False) -> None:
    """다운 표시 파일에 지금 벽시계 시각을 쓴다(only_if_missing = 있으면 첫 다운 시각 그대로). 실패해도 경고만."""
    try:
        if only_if_missing and os.path.exists(DOWN_MARKER):
            return
        with open(DOWN_MARKER, "w", encoding="utf-8") as f:
            f.write(datetime.now().isoformat(timespec="seconds"))
    except OSError as e:
        logger.warning(f"다운 표시 파일 쓰기 실패(계속): {type(e).__name__}")


def _clear_down_marker() -> None:
    """다운 표시 파일을 지운다(없으면 그냥 넘어감). 실패해도 경고만."""
    try:
        os.remove(DOWN_MARKER)
    except FileNotFoundError:
        pass  # 없음 = 평소 상태(다운 건 없음) — 지울 것이 없다
    except OSError as e:
        logger.warning(f"다운 표시 파일 지우기 실패(계속): {type(e).__name__}")


def _report_recovery_after_restart() -> None:
    """main() 이 서버를 띄운 뒤 다운 표시 파일이 있으면 — 다운 중에 감시기가 새로 뜬 것 — 복구를 알리고 지운다."""
    try:
        with open(DOWN_MARKER, encoding="utf-8") as f:
            first_down = f.read().strip()
    except FileNotFoundError:
        return
    except (IsADirectoryError, PermissionError) as e:  # 아예 못 엶(폴더·잠김 — 윈도는 폴더도 PermissionError) — 예전처럼 알림 없이 넘어간다
        logger.warning(f"다운 표시 파일 읽기 실패(시작은 계속): {type(e).__name__}")
        return
    except Exception as e:  # noqa: BLE001 — 깨진 내용(UTF-16·cp949 등)이 시작 길을 죽이면 nssm 재기동마다 살아 있는 서버를 끈다(#914 검사 🟠)
        logger.warning(f"다운 표시 파일 읽기 실패(시작은 계속 · 시각만 모름): {type(e).__name__}")
        first_down = "알 수 없음"
    try:
        n = int((datetime.now() - datetime.fromisoformat(first_down)).total_seconds())
        secs = f"{n}초" if n >= 0 else "알 수 없는 시간"  # 시계가 뒤로 간 날 음수 초를 찍지 않는다
    except Exception:  # noqa: BLE001 — 날짜 꼴이 아니거나 시간대가 붙어(TypeError) 계산 못 해도 알림·지우기는 그대로
        secs = "알 수 없는 시간"
    logger.info(f"백엔드 복구 완료 — 첫 다운 {first_down}부터 {secs}(감시기가 새로 뜬 뒤)")
    _notify_bg("✅ 백엔드 복구 완료")
    _clear_down_marker()


def watchdog(backend_proc: subprocess.Popen):
    """백엔드 생존 감시 + 자동 재시작. 다운 감지 시 텔레그램 알림.
    터널은 nssm 서비스 cloudflared-naver 가 자체 watchdog 으로 감시한다."""
    logger.info(
        f"Watchdog 시작 ({WATCHDOG_INTERVAL}초 간격 · health 타임아웃 {HEALTH_CHECK_TIMEOUT}초 · "
        f"쉰 뒤 다시 판정 · 부팅 상한 {BACKEND_BOOT_MAX}초)"
    )
    backend_fail_count = 0
    health_fail_count = 0
    critical_alerted = False  # 🚨 5회 연속 실패 알림 1회만 — 복구 시 리셋
    down_alerted = False  # 「⚠ 백엔드 다운」을 보냈고 아직 「✅ 복구 완료」를 안 보냄
    down_at = 0.0  # 이번 다운 건을 처음 판정한 시각(monotonic) — 같은 건 안에서 재시작을 거듭해도 그대로
    restart_count = 0  # 이번 다운 건에서 띄운 횟수
    # 이 프로세스가 health 에 한 번이라도 성공했나 — main() 이 성공을 확인하고 넘긴 프로세스는 True 로 시작.
    # False 인 동안(재시작으로 띄운 뒤 아직 대답 전)은 부팅 상한까지 죽이지 않는다.
    ever_healthy = True
    started_at = time.monotonic()
    boot_wait_logged = False
    fail_reported = False  # 이 프로세스의 「재시작 실패」를 이미 알림 — 다시 띄울 때 되돌린다

    while True:
        time.sleep(WATCHDOG_INTERVAL)

        # 백엔드 다운 판정: 프로세스 종료 OR health 무응답 연속 3회(부팅 중이면 상한까지 봐줌)
        proc_dead = backend_proc.poll() is not None
        health_ok = _check_health()
        if health_ok:
            health_fail_count = 0
        else:
            health_fail_count += 1

        if health_ok and not proc_dead:
            # 실패 수는 health 가 실제로 성공했을 때만 0 으로 — 재시작이 이어지면 1·2·3·4·5 로 올라 🚨 에 닿는다
            backend_fail_count = 0
            ever_healthy = True
            if down_alerted:  # 재시작 30초 대기 뒤에 스스로 살아남 — 같은 다운 건에 1통만
                _log_recovery(down_at, restart_count)
                _notify_bg("✅ 백엔드 복구 완료")
                _clear_down_marker()
                down_alerted = False
                critical_alerted = False
            continue
        if not proc_dead and health_fail_count < 3:
            continue
        if not proc_dead and _still_booting(ever_healthy, started_at):
            if not boot_wait_logged:
                logger.info(
                    f"부팅 중 — {int(time.monotonic() - started_at)}초째, 상한 {BACKEND_BOOT_MAX}초까지 기다림"
                )
                boot_wait_logged = True
            continue

        if not ever_healthy and not fail_reported:  # 지난 재시작이 끝내 대답 못 함 — 프로세스당 1번만 알림
            fail_reported = True
            rested = backend_fail_count >= 5
            backend_fail_count, critical_alerted = _report_restart_failure(backend_fail_count, critical_alerted)
            if rested and backend_proc.poll() is None:
                continue  # 60초 쉬는 동안 대답하기 시작했을 수 있다 — 죽이지 않고 다음 바퀴에 다시 판정
        backend_fail_count += 1
        reason = "프로세스 종료" if proc_dead else "health 무응답 (hang)"
        # 다운이 프로세스 종료면 returncode(종료 코드/신호)를 남겨 원인 단서 확보.
        # 무로그 크래시(SIGTERM 등 신호로 죽어 트레이스백 없음) 재발 시 정상 exit vs
        # signal kill 구분 (세션 341 반복다운 진단 안전망). 음수 = 신호(Windows 는
        # 종료 코드 그대로), None = 아직 안 죽음(health hang 케이스).
        rc = backend_proc.returncode if proc_dead else None
        logger.warning(
            f"백엔드 다운 감지 ({reason}, returncode={rc}) — 재시작 "
            f"(연속 실패: {backend_fail_count})"
        )
        _notify_bg(f"⚠ 백엔드 다운 ({reason}) — 재시작 시도 중")
        if not down_alerted:  # 이번 다운 건의 첫 판정 — 시각을 잡고 띄운 횟수를 새로 센다
            down_at = time.monotonic()
            restart_count = 0
            _write_down_marker()
        down_alerted = True

        _terminate_proc(backend_proc)
        _kill_port(BACKEND_PORT)
        backend_proc = start_backend()
        restart_count += 1
        started_at = time.monotonic()
        ever_healthy = False
        boot_wait_logged = False
        fail_reported = False
        health_fail_count = 0
        if wait_for_backend(BACKEND_HEALTH_TIMEOUT, backend_proc):
            ever_healthy = True
            backend_fail_count = 0
            critical_alerted = False
            down_alerted = False
            _log_recovery(down_at, restart_count)
            _notify_bg("✅ 백엔드 복구 완료")
            _clear_down_marker()
        elif backend_proc.poll() is None:
            # 살아 있으면 「재시작 실패」를 알리지 않고 고리로 돌아가 부팅 상한까지 지켜본다.
            # 죽었으면 다음 바퀴의 「프로세스 종료」 판정에서 「재시작 실패」를 알리고 다시 띄운다.
            logger.info(
                f"백엔드 응답 대기 {BACKEND_HEALTH_TIMEOUT}초 초과 — 프로세스는 살아 있어 부팅 상한까지 기다림"
            )


def _check_health() -> bool:
    """백엔드 /health 응답 확인 (HEALTH_CHECK_TIMEOUT 초 · localhost 대신 127.0.0.1 로 바로)."""
    try:
        resp = urllib.request.urlopen(HEALTH_URL, timeout=HEALTH_CHECK_TIMEOUT)
        return resp.status == 200
    except Exception:
        return False


def _check_already_running() -> bool:
    """PID 파일로 중복 실행 방지. 이미 실행 중인 python 오케스트레이터면 True 반환.

    재부팅 후 OS 가 옛 PID 를 무관한 프로세스에 재할당하는 PID 재활용 함정 차단 —
    pid_util.pid_is_live_orchestrator 가 tasklist CSV 의 PID 컬럼 + 이미지명을
    정확 비교한다 (substring 오판·재활용 오판 둘 다 차단)."""
    if os.path.exists(PID_FILE):
        try:
            old_pid = int(open(PID_FILE).read().strip())
            result = _run_cmd(
                ["tasklist", "/FI", f"PID eq {old_pid}", "/FO", "CSV", "/NH"], 5, "중복 실행 확인", text=True
            )
            if result is not None and pid_is_live_orchestrator(result.stdout, old_pid):
                logger.error(f"오케스트레이터가 이미 실행 중 (PID: {old_pid}). 종료합니다.")
                return True
            if result is not None:  # None = 시간 초과(경고는 _run_cmd 가 남김) — 예전처럼 그냥 진행
                logger.warning(f"PID 파일의 {old_pid} 은(는) 오케스트레이터가 아님 — 무시하고 진행")
        except (OSError, ValueError, subprocess.TimeoutExpired):
            pass  # PID 파일 손상 — 무시하고 진행
    # 현재 PID 기록
    with open(PID_FILE, "w") as f:
        f.write(str(os.getpid()))
    return False


def main():
    logger.info("=" * 60)
    logger.info("서버 자동 시작 스크립트 실행")
    logger.info("=" * 60)

    # 0. 중복 실행 방지
    if _check_already_running():
        sys.exit(0)

    _raise_own_priority()

    # 1. 네트워크 안정화 대기
    logger.info(f"{INITIAL_DELAY}초 대기 (네트워크 안정화)...")
    time.sleep(INITIAL_DELAY)

    # 2. 기존 프로세스 정리
    kill_existing_processes()

    # 3. 백엔드 시작 — 첫 시도 실패 시 1회 재시도 (CPU 과부하로 30초 타임아웃
    # 나는 경우 대비, 세션 359 실측: 동시 세션 8개+로 CPU 91% 부하 시 재기동
    # 4회 중 3회 실패). watchdog(153행)과 달리 이 시점은 재시도·알림 안전망
    # 밖이라 여기서 실패하면 무통지로 스크립트가 통째로 죽는다.
    # 첫 대기가 끝나도 프로세스가 살아 있으면 부팅 중인 것 — 겹쳐 띄우지 않고 부팅 상한까지 기다린다
    # (2026-09-27 재부팅 직후 실사고: 포트 미점유라 _kill_port 가 놓친 첫 프로세스가 살아남아
    # 둘째와 포트 충돌 · 2026-11-30 과부하 날 부팅 61~206초). 재시도도 같은 규칙.
    backend_proc = start_backend()
    if not _wait_while_booting(backend_proc):
        logger.warning("백엔드 첫 시작 실패 — 프로세스·포트 정리 후 1회 재시도")
        _terminate_proc(backend_proc)
        _kill_port(BACKEND_PORT)
        backend_proc = start_backend()
        if not _wait_while_booting(backend_proc):
            logger.error("백엔드 시작 실패 (재시도 포함 2회) — 스크립트 종료")
            # 포트를 아직 못 잡은 채 살아 있는 둘째는 다음 기동의 _kill_port 도 놓친다 → 종료 전에 끝낸다(알림보다 먼저)
            try:
                _terminate_proc(backend_proc)
            except Exception as e:  # 끝내기가 실패해도 「시작 실패」 알림은 나가야 한다
                logger.warning(f"종료 전 백엔드 프로세스 끝내기 실패: {type(e).__name__}")
            _write_down_marker(only_if_missing=True)  # 다음 기동이 살리면 「복구 완료」를 알리게(첫 다운 시각은 그대로)
            notify("🚨 naver-estate-web 백엔드 시작 실패 (재시도 포함 2회) — 수동 점검 필요")
            sys.exit(1)

    logger.info("백엔드 정상 시작 완료! (터널은 nssm 서비스 cloudflared-naver 전담)")
    _report_recovery_after_restart()

    # 4. Watchdog
    watchdog(backend_proc)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        logger.info("사용자에 의해 중단됨")
    except Exception:
        logger.exception("치명적 오류 발생")
        sys.exit(1)
    finally:
        # 내 PID 가 기록된 경우에만 삭제 — 중복 실행 감지로 일찍 종료할 때
        # 살아있는 인스턴스의 PID 파일을 지우지 않도록.
        try:
            with open(PID_FILE) as f:
                mine = f.read().strip() == str(os.getpid())
            if mine:
                os.remove(PID_FILE)
        except (OSError, ValueError):
            pass
