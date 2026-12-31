"""미분양아파트 VIEW `apartments_flat` 읽기 — 묶음 사전 하나를 10분 기억한다 (B22 세션 465 · 세션 599)

「무엇을 한 장으로 묶나 · 어느 줄의 미분양 수가 이기나」는 미분양 레포의 VIEW 가 정한다(묶음당 1행).
2u 는 그 결과를 읽기만 하고 규칙을 다시 만들지 않는다 — 두 사이트의 미분양 정보가 갈리지 않게(👤 2026-12-31).
판정은 `db/mb_unsold_view.py`, 여기는 읽기·기억·실패 처리와 「단지 전체」 세대수.

- VIEW 는 CTE·DISTINCT ON 이라 WHERE 가 안으로 안 밀려 매번 전체를 계산한다(통째로 약 0.5초) →
  요청마다 묻지 않고 통째로 한 번 읽어 10분 기억한다. 재확인은 한 요청만 하고 나머지는 직전 것을 쓴다.
- 실패하면 마지막으로 성공한 사전을 24시간까지 쓴다. 성공한 적이 없거나 24시간을 넘기면 None(강등) —
  무엇을 비우고 무엇을 503 으로 답할지는 부르는 쪽이 정한다. 다시 묻기와 경고는 10분에 한 번,
  성공한 적이 없으면(부팅 직후) 30초에 한 번 — 한 번 삐끗한 것이 10분짜리 빈칸이 되지 않게.
  SAVEPOINT 로 감싸 실패해도 같은 요청의 뒤 조회가 "트랜잭션 중단" 으로 막히지 않는다.
- 「단지 전체」 세대수(`get_bundle_units`)만 전환 표식을 본다: `collector_runs` 에 kosis-unsold 성공 +
  `KOSIS_BUNDLE_APPLIED` 행 1개. 참·거짓 모두 10분 뒤 다시 확인(되돌리면 글자가 REVERTED 로 바뀐다).
  PostgreSQL 일 때만, 묶음 값을 받는 줄에만 붙인다 — 그 줄 id 가 VIEW `"memberIds"` 안에 있고(비면 건너뜀)
  그 줄 `unsold` 가 묶음 미분양과 같을 때. (오) 오피스텔·임대·보류·청약홈 줄은 행 세대수 그대로 보인다.
- 2u 는 세 표를 읽기만 한다(공유 표 쓰기 0).
"""

import logging
import math
import threading
import time
from datetime import date, datetime
from typing import NamedTuple, Optional
from zoneinfo import ZoneInfo

from sqlalchemy import Boolean, Date, func, select, text
from sqlalchemy.orm import Session

from db.mb_models import Apartment

logger = logging.getLogger(__name__)

_REFRESH_SEC = 600
_FIRST_RETRY_SEC = 30  # 성공한 적이 없을 때 다시 묻는 간격
_FIRST_WAIT_SEC = 3  # 첫 읽기를 기다려 주는 상한 — DB 연결을 쥔 채 기다리므로 길면 연결 창고가 마른다
_STALE_SEC = 24 * 3600


class Bundle(NamedTuple):
    """VIEW 한 줄 = 단지 묶음 하나."""

    material_id: str  # 재료 줄 — 목록에서 이 묶음의 카드가 되는 줄
    units: Optional[int]
    unsold: Optional[int]
    source: Optional[str]  # 묶음 수를 정한 줄의 출처
    listed_hidden: bool
    listed_as_of: Optional[date]
    members: frozenset[str]
    notice_as_of: Optional[date] = None  # 묶음 수가 청약홈 것일 때 그 공고일

    def holds(self, apartment_id: str) -> bool:
        """이 묶음의 값을 받는 줄인가. (오)뿐인 묶음은 VIEW 의 구성원이 대표 하나라 재료 줄도 함께 본다."""
        return apartment_id in self.members or apartment_id == self.material_id


# bundles: 묶음 열쇠 → Bundle(None = 성공한 적 없음) · loaded_at: 마지막 성공 · checked_at: 마지막 시도
# applied·marker_at: 전환 표식의 마지막 결과와 확인 시각. 시각은 모두 time.monotonic()
_EMPTY_STATE = {"bundles": None, "loaded_at": None, "checked_at": None, "applied": False, "marker_at": None}
_state: dict = dict(_EMPTY_STATE)
_load_lock = threading.Lock()

# 묶음 사전을 인자로 받는 함수의 기본값 = 「안 받았으니 지금 읽는다」. None 은 강등이라 따로 둔다(내용이 아니라 `is` 로 가린다)
READ_NOW: dict[str, Bundle] = {}

_MARKER_SQL = text(
    "SELECT 1 FROM collector_runs "
    "WHERE collector = 'kosis-unsold' AND status = 'success' "
    "AND error_message LIKE '%KOSIS_BUNDLE_APPLIED%' LIMIT 1"
)

_BUNDLES_SQL = text(
    'SELECT id, "complexKey", "materialId", units, unsold, "unsoldSource", "unsoldListedHidden", '
    '"unsoldListedAsOf", "memberIds" FROM apartments_flat'
).columns(unsoldListedHidden=Boolean, unsoldListedAsOf=Date)


def _reset_cache() -> None:
    """시험용 — 캐시를 처음 상태로."""
    _state.update(_EMPTY_STATE)


def _is_postgres(db: Session) -> bool:
    """「단지 전체」 세대수는 운영(PostgreSQL)에서만 켠다 — 시험은 monkeypatch 로 이 분기를 연다."""
    return (db.bind.dialect.name if db.bind else "postgresql") == "postgresql"


def _today_kst() -> date:
    return datetime.now(ZoneInfo("Asia/Seoul")).date()


def bundle_key(complex_key: Optional[str], apartment_id: str) -> str:
    """VIEW 의 묶음 열쇠 COALESCE(complex_key, id) 와 같은 식."""
    return apartment_id if complex_key is None else complex_key


def _member_ids(value) -> frozenset[str]:
    """VIEW `"memberIds"`(PostgreSQL text[] → list) → id 집합. 글자 꼴 `{a,b}` 도 받는다."""
    if value is None:
        return frozenset()
    if isinstance(value, (list, tuple)):
        return frozenset(str(v) for v in value if v is not None)
    parts = str(value).strip().strip("{}[]").split(",")
    return frozenset(p.strip().strip('"') for p in parts if p.strip().strip('"'))


def _add_notice_dates(db: Session, bundles: dict[str, Bundle]) -> None:
    """청약홈 수가 이긴 묶음에 공고일을 붙인다 — VIEW 에는 그 칸이 없다.

    「구성원이고 수가 묶음 수와 같은 청약홈 줄」 가운데 가장 새 기준일(오늘 이하). 그런 줄이 없으면 빈칸.
    """
    rows = db.execute(
        select(Apartment.id, func.coalesce(Apartment.complex_key, Apartment.id), Apartment.unsold, Apartment.unsold_as_of)
        .where(Apartment.unsold_source == "applyhome", Apartment.unsold > 0, Apartment.unsold_as_of <= _today_kst())
    ).all()
    for id_, key, unsold, as_of in rows:
        b = bundles.get(key)
        if b is None or b.source != "applyhome" or b.unsold != unsold or not b.holds(id_):
            continue
        if b.notice_as_of is None or as_of > b.notice_as_of:
            bundles[key] = b._replace(notice_as_of=as_of)


def _read_bundles(db: Session) -> dict[str, Bundle]:
    bundles: dict[str, Bundle] = {}
    dup = 0
    with db.begin_nested():
        for _rep_id, key, material_id, units, unsold, source, hidden, listed_as_of, members in db.execute(_BUNDLES_SQL):
            if key is None:
                continue
            if key in bundles:
                dup += 1  # 원래 묶음당 1행 — 겹치면 첫 행만
                continue
            bundles[key] = Bundle(
                material_id, units, unsold, source, bool(hidden), listed_as_of, _member_ids(members),
            )
        _add_notice_dates(db, bundles)
    if dup:
        logger.warning("미분양 VIEW 에 같은 묶음 키가 여러 행(%d행) — 첫 행만 씁니다", dup)
    return bundles


def _is_due(checked_at: Optional[float], interval: int = _REFRESH_SEC) -> bool:
    return checked_at is None or time.monotonic() - checked_at >= interval


def _view_interval() -> int:
    return _FIRST_RETRY_SEC if _state["loaded_at"] is None else _REFRESH_SEC


def _is_view_due() -> bool:
    return _is_due(_state["checked_at"], _view_interval())


def _refresh(db: Session) -> None:
    try:
        bundles = _read_bundles(db)
    except Exception as e:  # noqa: BLE001 — 화면을 죽이지 않는다. 강등은 None 으로 알린다
        logger.warning("미분양 VIEW 조회 실패 — 마지막 성공 값을 24시간까지 쓰고 %d초 뒤 다시 묻습니다: %s", _view_interval(), e)
    else:
        _state["bundles"], _state["loaded_at"] = bundles, time.monotonic()
    _state["checked_at"] = time.monotonic()


def current_bundles(db: Session) -> Optional[dict[str, Bundle]]:
    """묶음 열쇠 → Bundle. 읽은 적이 없거나 마지막 성공이 24시간을 넘겼으면 None(강등)."""
    # 가진 것이 없을 때(부팅 직후)만 먼저 읽는 요청을 잠깐 기다린다 — 안 기다리면 그 사이 요청이 모두 강등된다
    if _is_view_due() and _load_lock.acquire(timeout=_FIRST_WAIT_SEC if _state["bundles"] is None else 0):
        try:
            if _is_view_due():
                _refresh(db)
        finally:
            _load_lock.release()
    loaded_at = _state["loaded_at"]
    if loaded_at is None or time.monotonic() - loaded_at > _STALE_SEC:
        return None
    return _state["bundles"]


def given_or_current(db: Session, bundles: Optional[dict[str, Bundle]]) -> Optional[dict[str, Bundle]]:
    """받은 묶음 사전 그대로(강등 None 포함), 안 받았으면(READ_NOW) 지금 것."""
    return current_bundles(db) if bundles is READ_NOW else bundles


def seconds_to_retry() -> int:
    """VIEW 를 다시 묻기까지 남은 초(1 이상) — 503 의 Retry-After 값."""
    checked_at = _state["checked_at"]
    if checked_at is None:
        return 1
    return max(1, math.ceil(checked_at + _view_interval() - time.monotonic()))


def _is_marker_applied(db: Session) -> bool:
    if not _is_due(_state["marker_at"]):
        return _state["applied"]
    # 확인하는 동안 다른 요청은 직전 결과를 그대로 본다(깜빡임 없음)
    _state["marker_at"] = time.monotonic()
    try:
        with db.begin_nested():
            _state["applied"] = db.execute(_MARKER_SQL).first() is not None
    except Exception as e:  # noqa: BLE001 — 화면을 죽이지 않는다
        _state["applied"] = False
        logger.warning("미분양 전환 표식 조회 실패 — 10분 동안 행 세대수로 보입니다: %s", e)
    return _state["applied"]


def get_bundle_units(
    db: Session, apartments, bundles: Optional[dict[str, Bundle]] = READ_NOW,
) -> dict[str, int]:
    """apartment id → 단지 전체 세대수. 묶음 값을 받는 줄만 담는다. 꺼져 있거나 실패하면 빈 사전."""
    if not _is_postgres(db):
        return {}
    apartments = [a for a in apartments if a is not None and a.complex_key]
    if not apartments or not _is_marker_applied(db):
        return {}
    bundles = given_or_current(db, bundles) or {}
    result: dict[str, int] = {}
    for a in apartments:
        found = bundles.get(a.complex_key)
        if found is None or found.units is None:
            continue
        if found.members and a.id not in found.members:
            continue  # (오) 등 묶음에서 빠진 줄
        if a.unsold is None or found.unsold is None or a.unsold != found.unsold:
            continue  # 묶음 미분양을 안 받은 줄(보류·청약홈 등)
        result[a.id] = int(found.units)
    return result
