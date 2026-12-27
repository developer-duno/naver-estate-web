"""새 소식 받기 — 정부 게시판 일곱 곳의 부동산 글을 policy_news(V078)에 담고 텔레그램으로 알린다 (세션 582).

실행 = scripts/run_policy_news.py(스케줄러에 등록하지 않는다). job_type `policy_news`.
흐름: CrawlJob 행 → 게시판 받기(crawler/policy_news_boards.py) → 새 국토부 공지만 번호·지역 읽기 → 저장 → 알림 → 잡 마무리.

판정 (error-propagation 룰 5 — 못 받음은 「새 글 없음」이 아니다)
  * 한 곳이라도 받으면 completed + 못 받은 곳 사유, 전부 못 받으면 failed.
  * 같은 게시판을 사흘 내리 못 받으면(첫 쪽이 14일 넘게 묵은 것도 못 받은 것) 텔레그램 한 번 — 지난 회차들의 crawl_jobs.error_message 로 센다(별도 표 없음).
알림
  * 큰 규제(게시일 3일 안) = 받은 회차에 바로 · 나머지 = 아침 회차(morning)에 묶어서.
  * 게시일이 7일을 넘긴 밀린 글은 어느 쪽으로도 보내지 않고 표시만 찍고, 건수를 잡 사유에 남긴다(발송이 켜져 있을 때만).
  * 보낸 **뒤에** alerted_at 을 찍는다 → 못 보내면 다음 회차가 다시 보낸다.
  * 겹쳐 돌아도 두 번 안 간다 — 고르기·보내기·표시를 자물쇠(pg advisory lock) 하나 안에서 한다.
  * 표가 비어 있던 첫 회차는 보내지 않고 담은 글 전부에 표시만 한다(옛 글 30일치가 쏟아지지 않게).
  * POLICY_NEWS_SEND=true 가 아니면 보낼 글을 로그에만 남기고 표시도 찍지 않는다.
공지 지역
  * 지역 표를 못 읽은 공고는 건수를 잡 사유에 남기고, 게시일 7일 안이면 이튿날부터 하루 한 번(그날 공지 게시판이
    처음 열린 회차에) 다시 읽는다. 첨부가 PDF 뿐인 공고는 미리보기가 쪽마다 그림이라 다시 읽어도 빈다.
total_items = 받은 글 수(고르기 전), processed_items = 저장한 글 수.
"""

from __future__ import annotations

import logging
import time
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import func, inspect, select, update

from crawler import policy_news_alert as alert
from crawler.policy_news_boards import (
    BOARDS,
    DEFAULT_DAYS,
    MAX_DAYS,
    Fetcher,
    Post,
    collect_posts,
    fill_notice,
    wants_area,
)
from crawler.policy_news_rules import MOLIT_NOTICE
from crawler.service_common import fail_job_safely
from db.models import CrawlJob, PolicyNews
from utils import utcnow

logger = logging.getLogger(__name__)

_JOB_TYPE = "policy_news"
URGENT_DAYS = 3             # 게시일이 이보다 오래된 큰 규제는 아침 묶음으로
AREA_RETRY_DAYS = 7         # 지역이 빈 공지를 다시 읽는 기간
OLD_DAYS = 7                # 게시일이 이보다 오래된 글은 알리지 않고 표시만 한다
BROKEN_DAYS = 3             # 같은 게시판이 이만큼 내리 못 받으면 알림
_KST = timezone(timedelta(hours=9))
_LOCK_KEY = 582078          # 새 소식 알림 자물쇠 번호(이 앱 안에서만 안 겹치면 된다)
_LOCK_TRIES = 6
_LOCK_WAIT_S = 5
_HISTORY_ROWS = 200
_FAIL_HEAD = "새 소식 게시판"
_NOTICE_LABEL = next(b.label for b in BOARDS if b.key == MOLIT_NOTICE)
_NOTIFIED = "안 열림 알림 보냄: "
_NO_TABLE_WORDS = "새 소식 표가 아직 없어 받지 않고 멈췄어요 — 표를 만든 뒤 다음 회차가 받아요"
_CRASH_WORDS = "새 소식 받기 중에 문제가 생겨 멈췄어요(자세한 내용은 서버 기록에 남아 있어요)"


def _kst_day(value: datetime) -> date:
    if value.tzinfo is None:            # SQLite 는 시간대를 떼고 돌려준다(저장은 UTC)
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(_KST).date()


def upsert_posts(db, posts: list[Post]) -> int:
    """새 글은 넣고, 있던 글은 제목·종류·큰 규제·번호·지역만 고친다(받은 때·알린 때·숨김은 그대로)."""
    if not posts:
        return 0
    if db.get_bind().dialect.name == "sqlite":
        from sqlalchemy.dialects.sqlite import insert as db_insert
    else:
        from sqlalchemy.dialects.postgresql import insert as db_insert
    now = utcnow()
    stmt = db_insert(PolicyNews).values([
        {
            "id": p.id, "agency": p.agency, "title": p.title, "published_on": p.published_on, "url": p.url,
            "kind": p.kind, "is_big": p.is_big, "notice_no": p.notice_no, "area": p.area,
            "found_at": now, "hidden": False,
        }
        for p in posts
    ])
    new = stmt.excluded
    db.execute(stmt.on_conflict_do_update(
        index_elements=["id"],
        set_={
            "title": new.title, "kind": new.kind, "is_big": new.is_big,
            # 이번에 상세를 안 읽었거나 못 읽었으면 전에 읽어 둔 값을 지우지 않는다
            "notice_no": func.coalesce(new.notice_no, PolicyNews.notice_no),
            "area": func.coalesce(new.area, PolicyNews.area),
        },
    ))
    return len(posts)


def _past_runs(db, job_id: int) -> list[tuple[date, str]]:
    """게시판 성패를 알 수 있는 지난 회차들 [(한국 날짜, 사유)] — 최신부터. 저장 오류 등으로 죽은 회차는 뺀다."""
    rows = db.execute(
        select(CrawlJob.started_at, CrawlJob.status, CrawlJob.error_message)
        .where(CrawlJob.job_type == _JOB_TYPE, CrawlJob.id < job_id, CrawlJob.status.in_(("completed", "failed")))
        .order_by(CrawlJob.id.desc()).limit(_HISTORY_ROWS)
    ).all()
    return [
        (_kst_day(at), message or "") for at, status, message in rows
        if at and (status == "completed" or (message or "").startswith(_FAIL_HEAD))
    ]


def _failed_in(message: str, label: str) -> bool:
    return f"{label}(" in message


def boards_to_report(
    failures: list[tuple[str, str]], past: list[tuple[date, str]], today: date,
) -> list[tuple[str, str]]:
    """이번에도 못 받았고, 내리 못 받은 날이 사흘이 됐는데 아직 안 알린 게시판."""
    out = []
    for label, reason in failures:
        days, told = {today}, False
        for day, message in past:
            if not _failed_in(message, label):
                break
            days.add(day)
            told = told or label in message.partition(_NOTIFIED)[2]
        if len(days) >= BROKEN_DAYS and not told:
            out.append((label, reason))
    return out


def _failure_words(failures: list[tuple[str, str]]) -> str | None:
    if not failures:
        return None
    names = ", ".join(f"{label}({reason})" for label, reason in failures)
    if len(failures) == len(BOARDS):
        return f"{_FAIL_HEAD}을 한 곳도 못 받음 — {names}"
    return f"{_FAIL_HEAD} {len(failures)}곳은 못 받음 — {names}"


def _short_words(short: list[tuple[str, int]], days: int) -> str | None:
    """쪽 상한에 걸려 기간을 다 못 본 게시판 — 실패는 아니라 괄호 꼴(_failed_in)을 쓰지 않는다."""
    if not short:
        return None
    names = ", ".join(f"{label} {pages}쪽까지만 봄" for label, pages in short)
    return f"{_FAIL_HEAD} {len(short)}곳은 글이 많아 {days}일 치를 다 못 봄 — {names}"


def _notice_words(read: list[Post], known: set[str]) -> str | None:
    """이번 회차에 읽었는데 지역이 빈 공고 — 못 읽음이 「지역 없음」으로 조용히 남지 않게. known = 표에 지역이 이미 있는 글."""
    empty = sum(1 for p in read if wants_area(p.title) and not p.area and p.id not in known)
    return f"공고 {empty}건은 지역 표를 못 읽어 비워 뒀어요" if empty else None


def _take_lock(db) -> bool:
    """이 트랜잭션이 끝날 때까지 알림을 혼자 맡는다. 다른 회차가 보내는 중이면 잠깐 기다린다."""
    if db.get_bind().dialect.name != "postgresql":
        return True
    for n in range(_LOCK_TRIES):
        if db.scalar(select(func.pg_try_advisory_xact_lock(_LOCK_KEY))):
            return True
        if n < _LOCK_TRIES - 1:
            time.sleep(_LOCK_WAIT_S)
    return False


def send_pending(urgent: bool, now: datetime, periods: dict[str, str] | None = None) -> str | None:
    """아직 안 알린 글을 보내고 보낸 표시를 찍는다. 다 됐으면 None, 못 보냈으면 우리말 사유."""
    from db.database import SessionLocal

    oldest = _kst_day(now) - timedelta(days=URGENT_DAYS if urgent else OLD_DAYS)
    where = [PolicyNews.alerted_at.is_(None), PolicyNews.hidden.is_(False), PolicyNews.published_on >= oldest]
    if urgent:
        where.append(PolicyNews.is_big.is_(True))
    with SessionLocal() as db:
        if not _take_lock(db):
            return "다른 회차가 알림을 보내는 중이라 다음 회차에 보내요"
        rows = db.execute(
            select(
                PolicyNews.id, PolicyNews.agency, PolicyNews.title, PolicyNews.published_on, PolicyNews.url,
                PolicyNews.notice_no, PolicyNews.area,
            ).where(*where).order_by(PolicyNews.is_big.desc(), PolicyNews.published_on.desc(), PolicyNews.id)
        ).all()
        if not rows:
            return None
        if not alert.send_enabled():
            logger.info("[policy_news] 발송 꺼짐 — 보낼 글:\n%s", alert.build_message(rows, urgent, periods)[0])
            return None
        sent = alert.send_posts(rows, urgent, periods)
        if not sent:
            return "텔레그램을 못 보내 다음 회차에 다시 보내요"
        db.execute(update(PolicyNews).where(PolicyNews.id.in_([r.id for r in rows[:sent]])).values(alerted_at=now))
        db.commit()
        logger.info("[policy_news] %s 알림 %d건 보냄", "큰 규제" if urgent else "아침 모음", sent)
    return None


def _mark_old(now: datetime) -> str | None:
    """밀린 옛 글(게시일이 7일 넘음)은 보내지 않고 알린 것으로만 찍는다 → 건수 한 줄. 발송이 꺼져 있으면 아무것도 안 한다."""
    from db.database import SessionLocal

    if not alert.send_enabled():
        return None
    where = (
        PolicyNews.alerted_at.is_(None), PolicyNews.hidden.is_(False),
        PolicyNews.published_on < _kst_day(now) - timedelta(days=OLD_DAYS),
    )
    with SessionLocal() as db:
        old = db.scalars(select(PolicyNews.is_big).where(*where)).all()
        if not old:
            return None
        db.execute(update(PolicyNews).where(*where).values(alerted_at=now))
        db.commit()
    big = sum(map(bool, old))
    return f"게시일이 {OLD_DAYS}일 넘은 글 {len(old)}건은 알리지 않고 넘겼어요" + (f"(큰 규제 {big}건 포함)" if big else "")


def _alert_words(morning: bool, now: datetime, periods: dict[str, str]) -> list[str]:
    """알림 단계 — 여기서 나는 문제는 받은 자료를 무르지 않는다(사유만 남기고 다음 회차가 다시 보낸다)."""
    reasons = []
    try:
        reasons.append(_mark_old(now))
        reasons.append(send_pending(True, now, periods))
        if morning:
            reasons.append(send_pending(False, now, periods))
    except Exception:
        logger.exception("[policy_news] 알림 보내기 중 예외")
        reasons.append("알림을 보내다 문제가 생겨 다음 회차에 다시 보내요")
    return list(dict.fromkeys(r for r in reasons if r))


def _report_broken(broken: list[tuple[str, str]]) -> str | None:
    """사흘 내리 못 받은 게시판 알림. 보냈을 때만 잡 사유에 남길 표시를 돌려준다(그 표시로 한 번만 보낸다)."""
    if not broken:
        return None
    if not alert.send_enabled():
        logger.info("[policy_news] 발송 꺼짐 — 보낼 글:\n%s", alert.broken_board_text(broken, BROKEN_DAYS))
        return None
    if not alert.send_broken_board(broken, BROKEN_DAYS):
        return None
    return _NOTIFIED + ", ".join(label for label, _ in broken)


def run_policy_news(
    days: int = DEFAULT_DAYS, morning: bool = False, *,
    fetcher: Fetcher | None = None, now: datetime | None = None,
) -> dict:
    """새 소식 한 회차. 결과 dict = status·error·received·saved·requests·first_run."""
    if not 1 <= days <= MAX_DAYS:
        raise ValueError(f"days 는 1~{MAX_DAYS}")
    from db.database import SessionLocal

    fetcher = fetcher or Fetcher()
    now = now or utcnow()
    today = _kst_day(now)
    db = SessionLocal()
    job = CrawlJob(job_type=_JOB_TYPE, status="running", started_at=now)
    db.add(job)
    db.commit()
    job_id = job.id
    try:
        if not inspect(db.connection()).has_table(PolicyNews.__tablename__):
            return _finish(db, job, "failed", _NO_TABLE_WORDS, 0, 0, fetcher, False)
        stored = db.execute(
            select(PolicyNews.id, PolicyNews.agency, PolicyNews.published_on, PolicyNews.title, PolicyNews.notice_no,
                   PolicyNews.area)
            .where(PolicyNews.published_on >= today - timedelta(days=days + MAX_DAYS))
        ).all()
        first_run = db.scalar(select(PolicyNews.id).limit(1)) is None
        past = _past_runs(db, job_id)
        db.commit()   # 게시판을 받는 동안 트랜잭션을 열어 두지 않는다

        got = collect_posts(fetcher, today, days, [tuple(s[:4]) for s in stored])
        numbered = {s.id for s in stored if s.notice_no}
        with_area = {s.id for s in stored if s.area}
        # 오늘 공지 게시판을 받은 회차가 아직 없으면 지역이 빈 최근 공고를 다시 읽는다(한 글에 하루 한 번)
        if all(day != today or _failed_in(message, _NOTICE_LABEL) for day, message in past):
            retry_from = today - timedelta(days=AREA_RETRY_DAYS)
            numbered -= {
                s.id for s in stored if s.id not in with_area and s.published_on >= retry_from and wants_area(s.title)
            }
        read = [p for p in got.picked if p.board == MOLIT_NOTICE and p.id not in numbered]
        for p in read:
            fill_notice(fetcher, p)

        saved = upsert_posts(db, got.picked)
        if first_run and saved:
            db.execute(update(PolicyNews).where(PolicyNews.id.in_([p.id for p in got.picked])).values(alerted_at=now))
        db.commit()   # 받은 자료를 먼저 굳힌다 — 알림이 실패해도 남는다

        reasons = [_failure_words(got.failures), _short_words(got.short, days), _notice_words(read, with_area)]
        reasons += _alert_words(morning, now, {p.id: p.period for p in got.picked if p.period})
        reasons.append(_report_broken(boards_to_report(got.failures, past, today)))
        status = "failed" if len(got.failures) == len(BOARDS) else "completed"
        message = " · ".join(r for r in reasons if r) or None
        return _finish(db, job, status, message, got.received, saved, fetcher, first_run)
    except Exception:
        logger.exception("[policy_news] 새 소식 받기 중 예외")
        try:
            db.rollback()
        except Exception:
            logger.warning("[policy_news] 되돌리기도 실패 — 새 연결로 잡을 닫음", exc_info=True)
        fail_job_safely(job_id, _CRASH_WORDS)
        raise
    finally:
        db.close()


def _finish(db, job, status: str, message: str | None, received: int, saved: int, fetcher, first_run: bool) -> dict:
    job.status = status
    job.total_items = received
    job.processed_items = saved
    job.error_message = message
    job.completed_at = utcnow()
    db.commit()
    logger.info("[policy_news] 끝: %s · 받음 %d · 저장 %d · 요청 %d번", status, received, saved, fetcher.count)
    return {
        "status": status, "error": message, "received": received, "saved": saved,
        "requests": fetcher.count, "first_run": first_run,
    }
