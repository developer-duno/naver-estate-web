"""mibunyang 쿼리 공통 헬퍼 — 정렬 · 필터 · 단지 목록 쪽 자르기"""

import re
from typing import Optional

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session, aliased

from db.mb_bundle_units import READ_NOW, Bundle, given_or_current
from db.mb_models import Apartment, MBTrade
from db.mb_unsold_view import UnsoldView, UnsoldViewUnavailable, card_rows, views_from

# ── 단지명 ──────────────────────────────────────────────────

_TRAILING_PAREN_RE = re.compile(r"\s*\([^)]*\)\s*$")


def extract_base_name(name: str) -> str:
    """단지명에서 차수 접미사 제거: '푸르지오(임의공급 3차)' → '푸르지오'"""
    if not name:
        return ""
    return _TRAILING_PAREN_RE.sub("", name)


# ── 정렬 헬퍼 ───────────────────────────────────────────────


def _build_mb_trade_order_clause(sort_by: str):
    """실거래 정렬 키 → SQLAlchemy ORDER BY 절 (전 컬럼 nullable → NULLS LAST 고정)"""
    sort_map = {
        "deal_month_desc": MBTrade.deal_month.desc().nullslast(),
        "deal_month_asc": MBTrade.deal_month.asc().nullslast(),
        "price_desc": MBTrade.price.desc().nullslast(),
        "price_asc": MBTrade.price.asc().nullslast(),
        "area_desc": MBTrade.area.desc().nullslast(),
    }
    # 기본값도 dict 항목 재사용 — NULLS LAST 일관 (invalid 키 == deal_month_desc 가드 테스트 유지)
    return sort_map.get(sort_by, sort_map["deal_month_desc"])


def _apply_keyword_filter(conditions: list, keyword: Optional[str], by_bundle: bool = False):
    """키워드 ILIKE 필터 (% _ 이스케이프)

    by_bundle=True 면 같은 묶음의 아무 줄 이름에나 맞으면 된다 — 카드로 나가는 줄은 하나뿐이라 그 줄 이름에만 걸면
    다른 표기(「○○역 △△」 / 「○○역△△」)로는 단지를 못 찾는다. 시도·구 조건은 그대로 카드 줄에 걸린다.
    """
    if keyword:
        kw = keyword.strip()
        if kw:
            escaped = kw.replace("%", "\\%").replace("_", "\\_")
            if by_bundle:
                row = aliased(Apartment)
                named = select(func.coalesce(row.complex_key, row.id)).where(row.name.ilike(f"%{escaped}%", escape="\\"))
                conditions.append(func.coalesce(Apartment.complex_key, Apartment.id).in_(named))
            else:
                conditions.append(Apartment.name.ilike(f"%{escaped}%"))


# ── 단지 목록 — 카드 묶기 · 정렬 · 쪽 자르기 ─────────────────

# 정렬 키 → (칸, 방향). 새 키 추가 시 routers/mb.py MbAptSortBy + frontend/src/lib/mb-sort-options.ts 양쪽 답습.
_CARD_SORTS = {
    "units_desc": ("units", -1),
    "price_asc": ("presale_min_price", 1),
    "price_desc": ("presale_min_price", -1),
    "pp_asc": ("presale_pp", 1),
    "pp_desc": ("presale_pp", -1),
}


def _card_sort_key(sort_by: str, card, view: UnsoldView) -> tuple:
    """카드 정렬 키 — 빈 값은 어느 방향이든 맨 뒤, 끝 기준은 id(동률이 쪽 경계에 걸려도 겹침·빠짐이 없게).

    미분양 정렬은 수가 없는 카드를 단지명순으로 뒤에 둔다. 모르는 키(화면에서 뺀 unsold_rate_desc 포함)는 단지명순.
    """
    if sort_by in ("unsold_desc", "unsold_asc"):
        if view.shown is None:
            return (1, card.name_no, card.id)
        return (0, view.shown if sort_by == "unsold_asc" else -view.shown, card.id)
    column, sign = _CARD_SORTS.get(sort_by, ("name_no", 1))
    value = getattr(card, column)
    return (1, 0, card.id) if value is None else (0, sign * value, card.id)


def _paginate_deduped_apartments(
    db: Session,
    conditions: list,
    sort_by: str,
    page: int,
    page_size: int,
    unsold_only: bool = False,
    bundles: Optional[dict[str, Bundle]] = READ_NOW,
) -> tuple[list["Apartment"], int]:
    """conditions 에 맞는 단지를 묶음마다 카드 한 장으로 모아 (그 쪽의 행 목록, 전체 카드 수) 반환.

    가벼운 칸만 한 번 읽어 파이썬에서 묶고 정렬한 뒤, 그 쪽의 id 만 행으로 다시 읽는다 — 묶음 값이 DB 밖(10분 기억)에
    있어 SQL 로는 정렬할 수 없다. 조건에 시도가 늘 들어가 많아야 천 줄 안팎이다(전국 3,629줄).
    unsold_only=True 면 미분양 수가 보이거나 비공개인 카드만 두고 비공개는 어떤 정렬이든 뒤로 —
    VIEW 를 못 읽으면 UnsoldViewUnavailable(빈 목록은 「미분양 없음」으로 읽힌다).
    """
    bundles = given_or_current(db, bundles)
    if unsold_only and bundles is None:
        raise UnsoldViewUnavailable()
    rows = db.execute(
        select(
            Apartment.id,
            Apartment.complex_key,
            Apartment.name,
            Apartment.units,
            Apartment.presale_min_price,
            # 평당가 0(분양가 양수인데 평당가만 0 적재되는 수집 결함 + 둘 다 미공개)은 빈 값과 같다 (세션 300)
            func.nullif(Apartment.presale_pp, 0).label("presale_pp"),
            # 이름 차례는 DB 의 정렬 규칙을 번호로 받아 쓴다
            func.row_number().over(order_by=[Apartment.name, Apartment.id]).label("name_no"),
        ).where(and_(*conditions))
    ).all()
    cards = card_rows(bundles, rows)
    views = views_from(bundles, cards)
    if unsold_only:
        cards = [c for c in cards if views[c.id].shown is not None or views[c.id].hidden]
    cards.sort(key=lambda c: (unsold_only and views[c.id].hidden, _card_sort_key(sort_by, c, views[c.id])))

    start = (page - 1) * page_size
    page_ids = [c.id for c in cards[start : start + page_size]]
    by_id = {a.id: a for a in db.scalars(select(Apartment).where(Apartment.id.in_(page_ids)))}
    return [by_id[i] for i in page_ids if i in by_id], len(cards)
