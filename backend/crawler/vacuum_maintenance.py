"""정기 VACUUM 유지보수 — visibility map 재악화 차단

배경 (세션 260): articles/trades 는 autovacuum 이 한 번도 안 돌아(통계 stale 악순환)
visibility map 이 stale → 풀 테이블 집계(data-freshness COUNT)가 5초+. 수동 VACUUM ANALYZE
1회로 정상화해도, crawl_details 가 30분마다 articles 를 UPDATE 하므로 며칠 뒤 다시 악화된다.

이 잡은 매일 새벽 VACUUM (ANALYZE) 를 돌려 vismap/통계를 유지하는 안전망이다. 수동 1회
정상화로 autovacuum 이 살아나면 이 잡은 무해한 중복이 되고, autovacuum 이 계속 안 돌면
이 잡이 생명줄이 된다.

VACUUM 은 트랜잭션 블록 안에서 실행 불가 → autocommit 연결로 문장별 실행.
SQLite(테스트)는 VACUUM 문법/대상이 달라 no-op (dialect 분기).

곁다리 작업: 만료된 `rate_limit_counters` 행 정리도 여기서 함께 한다. 그 테이블은
`quota:{api}:{날짜}` 로 **날짜마다 새 키**가 생기는데 `expires_at` 을 보고 지우는
주체가 없어 만료분이 계속 쌓이고 있었다(2026-04-15 이후 ~135행). 하루 한 번 도는
청소 잡에 얹는 게 새 스케줄러 잡을 만드는 것보다 단순하다. best-effort 라 실패해도
VACUUM 결과·잡 상태에 영향이 0 이다.

곁다리 작업 2 (세션 395 사후검증): 상세 보강 상한(_DETAIL_FAIL_CAP)에 걸린 매물의
`detail_fail_count` 를 CAP-1 로 되돌려 **하루 1회** 재시도 자격을 준다. V056 상한은
"영원히 헛도는 30분 재시도"를 막았지만, 상한에 걸린 매물이 나중에 네이버 쪽 오류가
풀려도 자동으로 후보에 복귀할 경로가 없어(목록 재크롤(services/upsert.py)은 이 컬럼을
안 건드리고, 유일한 탈출구가 수동 SQL) **영구 방치** 사각이 생겼다. 매물이 수 시간
산발 오류만 겪어도(배치 전수 오류 회로차단기는 20건 이상에서만 발동) 그대로 굳는다.
CAP-1 로 되돌리면 다음 배치에서 딱 1회 재시도되고, 또 매물 단위 오류면 카운터가 다시
CAP 이 되어 즉시 제외된다 = 매물당 **하루 1콜**로 유계, 오류가 풀렸으면 정상 처리되어
detail_crawled=True. 이것도 best-effort(쿼터 정리와 동일 규약).

세션 359: 전수조사에서 이 잡만 CrawlJob 기록을 아예 안 남겨(logger 만) monitor.py
감시망(작업실패/작업마비/데이터미축적 3축 전부)의 완전한 사각지대였다 — "이 잡이
오늘 도는지 안 도는지" 자체를 볼 방법이 없었다. VACUUM 은 새 행이 쌓이는 잡이 아니라
"신선도"(new_rows) 개념이 안 맞으므로 freshness_meta.py 패턴 대신, 다른 수집기와
동일하게 CrawlJob 기록만 추가해 monitor.py 의 작업실패·작업마비 축(job_type 무관
범용 스캔)에 자연 편입시킨다 — 새 감시 축을 만들 필요 없이 기존 것에 올라탄다.
"""

import logging

from crawler.service_common import fail_job_safely
from db.database import SessionLocal
from db.models import CrawlJob
from utils import utcnow

logger = logging.getLogger(__name__)

# VACUUM 대상 테이블 (bloat 누적 + 풀스캔 집계 대상)
_VACUUM_TABLES = ("articles", "trades")

# 정리하는 동안만 쓰는 문장 제한(ms). 연결 기본값 8초로는 articles 가 매일 잘렸다(세션 584).
# 10분 = 큰 표도 끝날 만큼 넉넉하고, 두 표가 다 걸려도 20분이라 모니터의 멈춤 판정(1시간)보다 짧다.
_VACUUM_TIMEOUT_MS = 600_000


def _purge_expired_quota_counters(db) -> int:
    """만료된 rate_limit_counters 행 정리 — **best-effort 곁다리 작업**.

    이 잡의 본체는 VACUUM 이고, 이건 "청소하는 김에 같이" 하는 일이다. 그래서
    실패해도 VACUUM 결과·잡 상태에 절대 영향을 주지 않는다(예외를 통째로 삼키고
    경고만 남긴다) — 곁다리가 본체를 죽이면 안 된다.

    ⚠ 실패 시 `db.rollback()` 이 필요하다. 실패한 문장을 그대로 두면 세션이
    aborted 상태로 남아, 뒤이은 CrawlJob 마감 commit 까지 연쇄로 터진다
    (backend/.claude/details.md §스케줄러 운영 배경 3절 monitor freshness 의 InFailedSqlTransaction 연쇄와 같은 결).
    """
    try:
        from crawler.quota_db import purge_expired_counters

        deleted = purge_expired_counters(db)
        if deleted:
            logger.info("만료된 쿼터 카운터 %d행 정리", deleted)
        return deleted
    except Exception:
        logger.warning("만료된 쿼터 카운터 정리 실패 (VACUUM 결과에는 영향 없음)", exc_info=True)
        try:
            db.rollback()
        except Exception:
            logger.warning("쿼터 정리 실패 후 rollback 도 실패", exc_info=True)
        return 0


def _grant_detail_retry_for_capped_articles(db) -> int:
    """상세 상한 매물에 하루 1회 재시도 자격 부여 — **best-effort 곁다리 작업**.

    `detail_fail_count >= _DETAIL_FAIL_CAP` 인 살아있는 상세 미완 매물의 카운터를
    CAP-1 로 되돌린다. 그러면 다음 상세 보강 배치의 선정 쿼리
    (`detail_fail_count < _DETAIL_FAIL_CAP`)에 딱 한 번 다시 들어가고, 여전히 매물
    단위 오류면 그 배치에서 카운터가 다시 CAP 이 되어 즉시 제외된다.
    → 매물당 하루 1콜로 유계(네이버 부하 무시 가능), 오류가 풀렸으면 정상 수집.

    ⚠ `detail_crawled=True` 로 이미 끝난 매물과 `is_active=False` 매물은 대상이
    아니다(선정 쿼리와 같은 조건을 그대로 쓴다 — 안 맞추면 이미 끝난 매물의 카운터를
    무의미하게 흔든다).

    쿼터 정리와 동일한 best-effort 규약: 실패해도 VACUUM 결과·잡 상태에 영향 0,
    실패 시 `db.rollback()` 으로 세션 aborted 연쇄를 끊는다.
    """
    try:
        from sqlalchemy import text

        # 상수는 leaf 모듈 shared.constants 에서 직접 — 옛 경로였던
        # crawler.service_discover 는 top-level 에서 load_dotenv() + shared.naver_api
        # 등 무거운 것을 끌어와 함수 안 지연 import 가 필요했지만, 상수가
        # shared/constants.py 로 승격돼(세션 396) 그 사유는 더 이상 해당 없다.
        from shared.constants import DETAIL_FAIL_CAP

        cap = DETAIL_FAIL_CAP
        # detail_fail_count 에 인덱스가 없어 이 UPDATE 는 articles 순차 스캔이다.
        # 기본 statement_timeout(8초, infra.md §DB 커넥션 풀)에 꼬리가 잘리면 예외를
        # 흡수하는 best-effort 규약 탓에 **조용한 기능 사망**(매일 warning 만 남고
        # 되살아나는 매물은 0)이 된다. 배치 잡 세션에 한해 30초로 상향 —
        # service_discover.crawl_article_details 의 후보 SELECT 선례와 동일하다.
        # LOCAL = 이 트랜잭션(아래 UPDATE) 안에서만 30초, commit 뒤 8초로 복귀 —
        # 연결 창고(QueuePool, 세션 486)로 반납된 연결에 30초가 새지 않는다.
        if db.bind is not None and db.bind.dialect.name == "postgresql":
            db.execute(text("SET LOCAL statement_timeout = 30000"))
        result = db.execute(
            # dialect 무관 표준 SQL (PostgreSQL·SQLite 동일 동작)
            text(
                "UPDATE articles SET detail_fail_count = :cap_minus_one"
                " WHERE is_active = TRUE AND detail_crawled = FALSE"
                " AND detail_fail_count >= :cap"
            ),
            {"cap_minus_one": cap - 1, "cap": cap},
        )
        granted = result.rowcount or 0
        db.commit()
        if granted:
            logger.info(
                "상세 상한 매물 %d건 재시도 자격 부여(카운터 %d→%d)",
                granted, cap, cap - 1,
            )
        return granted
    except Exception:
        logger.warning(
            "상세 상한 매물 재시도 자격 부여 실패 (VACUUM 결과에는 영향 없음)",
            exc_info=True,
        )
        try:
            db.rollback()
        except Exception:
            logger.warning("재시도 자격 부여 실패 후 rollback 도 실패", exc_info=True)
        return 0


OPINION_RETENTION_DAYS = 365


def _purge_old_opinions(now=None) -> dict:
    """보낸 지 1년 지난 손님 의견 정리 — **best-effort 곁다리 작업** (세션 433, V069).

    - 비공개 행 → 삭제.
    - 공개 행("고쳤습니다" 목록에 나간 것) → 원문·회원 번호·이메일·브라우저 정보·소식 설문·화면 주소를
      NULL 로 지우고 공개 제목·공개 답은 남긴다(처리방침: 공개한 답은 개인정보를 지운 채 남김).
    - 손님 화면 오류 자동 기록(kind='error', V070) → 공개 대상이 아니므로 그냥 삭제(기준은 같은 created_at).

    ⚠ **자기 세션을 따로 연다** — 다른 곁다리와 같은 세션·트랜잭션을 쓰면, 여기서 문장 하나가
    실패할 때 PostgreSQL 이 그 트랜잭션의 나머지를 전부 거부해 다른 단계까지 멈춘다.
    기준 시각은 DB 함수(now())가 아니라 **파이썬에서 계산해 바인딩** — SQLite 시험과 운영이 같은 뜻.
    """
    from datetime import timedelta

    from sqlalchemy import delete, or_, update

    from db.models import SiteOpinion

    now = now or utcnow()
    cutoff = now - timedelta(days=OPINION_RETENTION_DAYS)
    s = SessionLocal()
    try:
        # 손님 화면 오류 자동 기록(kind='error', V070)은 공개 대상이 아니므로 공개 여부와 무관하게 삭제.
        deleted = s.execute(
            delete(SiteOpinion)
            .where(
                SiteOpinion.created_at < cutoff,
                or_(SiteOpinion.is_public.is_(False), SiteOpinion.kind == "error"),
            )
            .execution_options(synchronize_session=False)
        ).rowcount or 0
        anonymized = s.execute(
            update(SiteOpinion)
            .where(
                SiteOpinion.created_at < cutoff,
                SiteOpinion.is_public.is_(True),
                SiteOpinion.kind != "error",
                or_(
                    SiteOpinion.message.isnot(None),
                    SiteOpinion.user_id.isnot(None),
                    SiteOpinion.user_email.isnot(None),
                    SiteOpinion.user_agent.isnot(None),
                    SiteOpinion.interests.isnot(None),
                    SiteOpinion.page_path.isnot(None),
                ),
            )
            .values(
                message=None, user_id=None, user_email=None, user_agent=None,
                interests=None, page_path=None, updated_at=now,
            )
            .execution_options(synchronize_session=False)
        ).rowcount or 0
        s.commit()
        if deleted or anonymized:
            logger.info("1년 지난 의견 정리: 삭제 %d건 · 공개 항목 개인정보 지움 %d건", deleted, anonymized)
        return {"deleted": deleted, "anonymized": anonymized}
    except Exception:
        logger.warning("1년 지난 의견 정리 실패 (VACUUM 결과에는 영향 없음)", exc_info=True)
        try:
            s.rollback()
        except Exception:
            logger.warning("의견 정리 실패 후 rollback 도 실패", exc_info=True)
        return {"deleted": 0, "anonymized": 0}
    finally:
        s.close()


def _set_statement_timeout(conn, ms: int) -> None:
    """이 연결의 문장 제한을 바꾼다 — VACUUM 은 트랜잭션 밖이라 SET LOCAL 을 못 쓴다.

    세션 단위라 연결 창고로 돌아가도 남는다 → 부른 쪽이 반드시 되돌리거나 연결을 버린다.
    0 이하(= 연결할 때 제한을 안 거는 설정)는 0 을 넣으면 무제한이 되므로 서버 기본값으로 돌린다.
    """
    from sqlalchemy import text

    conn.execute(text(f"SET statement_timeout = {ms}") if ms > 0 else text("RESET statement_timeout"))


def _vacuum_tables(conn, restore_ms: int) -> tuple[list[str], list[str]]:
    """표를 차례로 정리하고 (정리한 표, 실패한 표)를 돌려준다. 늘린 제한은 어떤 길로 나가든 남기지 않는다."""
    vacuumed: list[str] = []
    failed: list[str] = []
    try:
        try:
            _set_statement_timeout(conn, _VACUUM_TIMEOUT_MS)
        except Exception:
            logger.warning("정리용 문장 제한 늘리기 실패 — 원래 제한으로 정리해 본다", exc_info=True)
        for table in _VACUUM_TABLES:
            try:
                conn.exec_driver_sql(f"VACUUM (ANALYZE) {table}")
                vacuumed.append(table)
                logger.info("VACUUM (ANALYZE) %s 완료", table)
            except Exception:
                logger.exception("VACUUM (ANALYZE) %s 실패", table)
                failed.append(table)
    finally:
        try:
            _set_statement_timeout(conn, restore_ms)
        except Exception:
            # 늘린 값이 남았을 수 있는 연결을 다음 요청이 쓰지 않게 창고로 돌려주지 않고 버린다.
            logger.warning("문장 제한 되돌리기 실패 — 이 연결은 버린다", exc_info=True)
            conn.invalidate()
    return vacuumed, failed


def run_vacuum_maintenance() -> dict:
    """articles/trades VACUUM (ANALYZE) 실행. 결과 요약 dict 반환.

    PostgreSQL: autocommit 연결로 테이블별 `VACUUM (ANALYZE)` 실행.
    SQLite: VACUUM 이 전체 DB 단위 + ANALYZE 문법 차이 → no-op (테스트 격리).

    CrawlJob 기록은 VACUUM 본체(autocommit 연결)와 별도 세션으로 처리 —
    VACUUM 연결의 격리 수준(autocommit)을 건드리지 않기 위함.
    """
    # 함수 내부 import: conftest 가 sys.modules["db.database"] 를 SQLite 엔진으로 교체하므로
    # top-level import 면 교체 전 prod 엔진이 바인딩될 수 있음 → 테스트가 prod VACUUM 위험.
    from db.database import engine

    db = SessionLocal()
    job = CrawlJob(job_type="vacuum_maintenance", status="running", started_at=utcnow())
    db.add(job)
    db.commit()
    job_id = job.id

    # 만료 쿼터 카운터 정리는 **VACUUM 여부와 무관**하게 매일 돌린다 —
    # dialect 를 안 타는 평범한 DELETE 라, PostgreSQL 전용인 VACUUM 의
    # early return 앞에 둔다(뒤에 두면 SQLite 경로에선 영영 안 돈다).
    purged = _purge_expired_quota_counters(db)
    # 상세 상한 매물 재시도 자격도 dialect 무관 UPDATE 라 같은 자리(early return 앞).
    retry_granted = _grant_detail_retry_for_capped_articles(db)
    # 1년 지난 의견 정리도 dialect 무관이라 같은 자리 — 자기 세션을 따로 써서 실패가 번지지 않는다.
    opinions = _purge_old_opinions()
    # 텔레그램 알림 통로 점검(getMe·getChat 2콜, 메시지 안 보냄) — 막혔으면 Gmail 로 1통(세션 439).
    # 함수가 예외를 안 내지만, 곁다리가 본체를 죽이지 않게 여기서도 한 번 더 감싼다.
    try:
        from services.telegram_health import check_telegram_channel

        check_telegram_channel()
    except Exception:
        logger.warning("텔레그램 통로 점검 호출 실패 (VACUUM 결과에는 영향 없음)", exc_info=True)

    dialect = engine.dialect.name
    if dialect != "postgresql":
        logger.info("VACUUM 유지보수 skip (dialect=%s, PostgreSQL 전용)", dialect)
        job.status = "completed"
        job.completed_at = utcnow()
        job.total_items = len(_VACUUM_TABLES)
        job.processed_items = 0
        db.commit()
        db.close()
        return {
            "skipped": dialect,
            "vacuumed": [],
            "purged_counters": purged,
            "detail_retry_granted": retry_granted,
            "opinions_deleted": opinions["deleted"],
            "opinions_anonymized": opinions["anonymized"],
        }

    from db.database import STATEMENT_TIMEOUT_MS  # PostgreSQL 갈래에서만 — 시험용 가짜 모듈에는 없다

    # VACUUM 은 트랜잭션 밖에서만 실행 가능 → AUTOCOMMIT 격리
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
        vacuumed, failed = _vacuum_tables(conn, STATEMENT_TIMEOUT_MS)

    try:
        if failed and not vacuumed:
            # 전부 실패 — job_error_listener.py 처럼 예외를 던지진 않지만(스케줄러를
            # 안 죽이는 게 의도), monitor.py 의 작업실패 축이 잡도록 failed 로 기록.
            job.status = "failed"
            job.error_message = f"VACUUM 전체 실패: {failed}"[:500]
        else:
            job.status = "completed"
            if failed:
                # 관리자 화면에 그대로 보이는 글 — 안 적으면 매일 실패해도 아무도 모른다(세션 584).
                job.error_message = (
                    f"표 {len(_VACUUM_TABLES)}개 중 {len(failed)}개를 정리하지 못했어요 ({', '.join(failed)})"
                )
        job.completed_at = utcnow()
        job.total_items = len(_VACUUM_TABLES)
        job.processed_items = len(vacuumed)
        db.commit()
    except Exception as e:
        db.rollback()
        fail_job_safely(job_id, str(e)[:500])
    finally:
        db.close()

    return {
        "skipped": None,
        "vacuumed": vacuumed,
        "purged_counters": purged,
        "detail_retry_granted": retry_granted,
        "opinions_deleted": opinions["deleted"],
        "opinions_anonymized": opinions["anonymized"],
    }
