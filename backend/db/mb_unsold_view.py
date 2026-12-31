"""보이는 미분양 수·카드 묶기 판정 — 미분양아파트 VIEW 의 묶음 값으로 (서버 한 곳 · 세션 599)

줄(`apartments`)의 `unsold`·`unsold_source` 로 판정하지 않는다. 한 단지에 줄이 여럿이면 어느 줄이 이기는지는
VIEW 가 정하고(`db/mb_bundle_units.py`), 화면은 응답의 `unsold*` 칸만 본다.
"""

from datetime import date
from typing import NamedTuple, Optional

from sqlalchemy.orm import Session

from db.mb_bundle_units import READ_NOW, Bundle, bundle_key, given_or_current, seconds_to_retry

# 실제 자료 출처 → 수의 종류. 청약홈 수는 「남은 세대」가 아니라 그 공고의 추가 모집 세대수다.
# 그 밖(kosis = 구 합계를 나눈 추정, hold, 빈칸, 모르는 값)은 실제로 입증되지 않아 가린다(👤 2026-12-31).
UNSOLD_KINDS = {"applyhome": "recruit", "govlist": "listed"}


class UnsoldView(NamedTuple):
    """한 줄이 화면에 보일 미분양 정보. 기본값 = 전부 빈칸."""

    shown: Optional[int] = None
    kind: Optional[str] = None  # recruit(청약홈 추가 모집) · listed(지자체 명단) — shown 이 있을 때만
    as_of: Optional[date] = None
    hidden: bool = False  # 지자체 명단에 있으나 단지별 수 비공개 — 만료까지 VIEW 가 판정한 값 그대로
    listed_as_of: Optional[date] = None


class UnsoldViewUnavailable(RuntimeError):
    """VIEW 를 읽지 못해 「미분양이 없다」와 「모른다」를 가를 수 없다."""

    def __init__(self):
        super().__init__("미분양 VIEW 를 읽지 못했습니다")
        self.retry_after = seconds_to_retry()


def to_view(b: Optional[Bundle]) -> UnsoldView:
    if b is None:
        return UnsoldView()
    if b.source not in UNSOLD_KINDS or b.unsold is None or b.unsold <= 0:
        return UnsoldView(hidden=b.listed_hidden, listed_as_of=b.listed_as_of)
    kind = UNSOLD_KINDS[b.source]
    as_of = b.listed_as_of if kind == "listed" else b.notice_as_of
    return UnsoldView(b.unsold, kind, as_of, b.listed_hidden, b.listed_as_of)


def find_bundle(bundles: Optional[dict[str, Bundle]], a) -> Optional[Bundle]:
    """줄 `a`(id·complex_key)가 값을 받는 묶음. 아파트 묶음에 섞인 (오) 줄처럼 구성원이 아니거나 강등이면 None."""
    b = (bundles or {}).get(bundle_key(a.complex_key, a.id))
    return b if b is not None and b.holds(a.id) else None


def views_from(bundles: Optional[dict[str, Bundle]], apartments) -> dict[str, UnsoldView]:
    return {a.id: to_view(find_bundle(bundles, a)) for a in apartments}


def unsold_view(
    db: Session, apartments, bundles: Optional[dict[str, Bundle]] = READ_NOW,
) -> dict[str, UnsoldView]:
    """줄 id → UnsoldView. 받은 줄은 모두 담는다."""
    return views_from(given_or_current(db, bundles), apartments)


def card_rows(bundles: Optional[dict[str, Bundle]], rows: list) -> list:
    """목록에 카드로 내보낼 줄만 — 묶음마다 VIEW 의 재료 줄 하나.

    강등이면 표의 complex_key 로 묶고 (오) 아닌 것 → id 작은 것을 고른다.
    """
    if bundles is not None:
        return [
            r for r in rows
            if (b := bundles.get(bundle_key(r.complex_key, r.id))) is not None and b.material_id == r.id
        ]
    best: dict[str, tuple] = {}
    for r in rows:
        key, rank = bundle_key(r.complex_key, r.id), ("(오)" in r.name, r.id)
        if key not in best or rank < best[key][0]:
            best[key] = (rank, r)
    return [r for _rank, r in best.values()]
