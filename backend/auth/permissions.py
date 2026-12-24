"""역할 기반 권한 검사 + 쿼터 확인"""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from db.models import RateLimitCounter


def require_admin(user: dict) -> None:
    """관리자 역할 필수. 403 if not admin."""
    if user.get("role") != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="관리자 권한이 필요합니다",
        )


def require_role(user: dict, allowed_roles: list[str]) -> None:
    """허용된 역할 목록에 포함되어야 함. 403 otherwise."""
    if user.get("role") not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="접근 권한이 없습니다",
        )


def _take_one(db: Session, key: str, daily_limit: int, expires: datetime) -> bool:
    """카운터를 1 올린다. 이미 한도면 그대로 두고 False.

    한도 확인과 더하기가 한 문장이라, 같은 사람의 요청 둘이 겹쳐도 한도를 넘지 않는다
    (읽고 → 더하고 → 저장하던 때는 둘 다 같은 값을 읽어 하나 더 통과했다).
    """
    if db.get_bind().dialect.name == "sqlite":
        from sqlalchemy.dialects.sqlite import insert as db_insert
    else:
        from sqlalchemy.dialects.postgresql import insert as db_insert

    stmt = db_insert(RateLimitCounter).values(key=key, count=1, expires_at=expires)
    stmt = stmt.on_conflict_do_update(
        index_elements=["key"],
        set_={"count": RateLimitCounter.count + 1},
        where=RateLimitCounter.count < daily_limit,
    ).returning(RateLimitCounter.count)
    return db.execute(stmt).scalar_one_or_none() is not None


def check_quota(db: Session, user_id: str, quota_type: str, daily_limit: int) -> None:
    """일일 쿼터 확인. 초과 시 429.

    Args:
        db: SQLAlchemy 세션
        user_id: 사용자 ID
        quota_type: 쿼터 종류 (crawl, export)
        daily_limit: 일일 허용 횟수
    """
    # 한국 사용자 서비스라 일일 한도 리셋은 KST 자정 기준
    # (UTC 날짜를 키로 쓰면 한도가 KST 오전 9시에 리셋돼 하루가 어긋난다)
    now_kst = datetime.now(ZoneInfo("Asia/Seoul"))
    today = now_kst.strftime("%Y-%m-%d")
    key = f"user:{user_id}:{quota_type}:{today}"

    # 키 수명은 리셋 기준(KST 자정)과 정합해야 한다 — UTC 23:59 로 두면
    # KST 08:59 에 만료돼 아직 살아있어야 할 오늘 버킷이 먼저 사라진다.
    # 저장은 UTC aware 로 변환 (expires_at = DateTime(timezone=True))
    next_kst_midnight = now_kst.replace(
        hour=0, minute=0, second=0, microsecond=0
    ) + timedelta(days=1)
    expires = next_kst_midnight.astimezone(timezone.utc)

    if daily_limit <= 0 or not _take_one(db, key, daily_limit, expires):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"일일 {quota_type} 한도({daily_limit}회)를 초과했습니다",
        )

    # commit은 호출자가 전체 작업 완료 후 단일 트랜잭션으로 처리
