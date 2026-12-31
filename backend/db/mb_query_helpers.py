"""mibunyang 쿼리 공통 헬퍼 — 중복 제거 · 정렬 · 필터"""

import re
from datetime import datetime
from typing import Optional

from sqlalchemy import and_, case, func, select
from sqlalchemy.orm import Session

from db.mb_models import Apartment, MBTrade

# ── 미분양 수 비공개 판정 (서버 한 곳 — FE 는 응답의 unsold_hidden 만 본다) ─────

# 지자체 명단(govlist)에는 올라 있는데 단지별 미분양 수가 비공개인 단지 — 2026-09 대구시부터.
UNSOLD_HIDDEN_SOURCE = "govlist"


def is_unsold_hidden(unsold_source: Optional[str], unsold: Optional[int]) -> bool:
    """명단에 있으나 미분양 수 비공개 = 출처 govlist 이고 unsold 가 비었을 때만."""
    return unsold_source == UNSOLD_HIDDEN_SOURCE and unsold is None


def unsold_hidden_clause():
    """is_unsold_hidden 의 SQL 짝꿍 (조건·정렬에 쓴다)."""
    return and_(Apartment.unsold_source == UNSOLD_HIDDEN_SOURCE, Apartment.unsold.is_(None))


# ── 보이는 미분양 수 판정 (👤 2026-12-31 결정 — 추정 수와 0 은 화면·응답에 내지 않는다) ─────

# 실제 자료 출처 → 수의 종류. 청약홈 수는 「남은 세대」가 아니라 그 공고의 추가 모집 세대수다.
# 그 밖(kosis = 구 합계를 나눈 추정, hold, 빈칸, 모르는 값)은 실제로 입증되지 않아 가린다.
UNSOLD_KINDS = {"applyhome": "recruit", "govlist": "listed"}


def visible_unsold(unsold_source: Optional[str], unsold: Optional[int]) -> Optional[int]:
    """보여도 되는 미분양 수 — 실제 자료 출처이고 0 보다 클 때만, 아니면 None."""
    return unsold if unsold_source in UNSOLD_KINDS and unsold is not None and unsold > 0 else None


def visible_unsold_expr():
    """visible_unsold 의 SQL 짝꿍 (조건·정렬에 쓴다). 출처나 수가 NULL 이면 조건이 참이 아니라 else 로 간다."""
    shown = and_(Apartment.unsold_source.in_(tuple(UNSOLD_KINDS)), Apartment.unsold > 0)
    return case((shown, Apartment.unsold), else_=None)


def unsold_kind(unsold_source: Optional[str], unsold: Optional[int]) -> Optional[str]:
    """보이는 수의 종류 — recruit(청약홈 추가 모집) · listed(지자체 명단), 보이는 수가 없으면 None."""
    return None if visible_unsold(unsold_source, unsold) is None else UNSOLD_KINDS[unsold_source]


# ── 중복 제거 헬퍼 ──────────────────────────────────────────

_TRAILING_PAREN_RE = re.compile(r"\s*\([^)]*\)\s*$")


def extract_base_name(name: str) -> str:
    """단지명에서 차수 접미사 제거: '푸르지오(임의공급 3차)' → '푸르지오'"""
    if not name:
        return ""
    return _TRAILING_PAREN_RE.sub("", name)


def _deduplicate_apartments(apartments: list["Apartment"]) -> list["Apartment"]:
    """(base_name, region, gu) 그룹에서 대표 한 줄만 유지 — 실제 자료 출처(UNSOLD_KINDS) 먼저, 그 안에서 마지막 차수

    새 추정 줄이 대표가 되면 실제 수·비공개가 목록에서 사라진다. (_paginate_deduped_apartments 의 rn 짝꿍)
    """
    def rank(a):
        return (a.unsold_source in UNSOLD_KINDS, a.created_at or datetime.min, a.id)

    best: dict[tuple[str, str, Optional[str]], "Apartment"] = {}
    for apt in apartments:
        key = (extract_base_name(apt.name), apt.region, apt.gu)
        existing = best.get(key)
        if existing is None or rank(apt) > rank(existing):
            best[key] = apt
    return list(best.values())


def _sort_apartments(apartments: list["Apartment"], sort_by: str) -> list["Apartment"]:
    """Python 레벨 정렬 (중복 제거 후 순서 복원용)

    NULL 마스킹은 SQL 경로의 NULLS LAST 와 parity — asc 는 inf, desc 는 0 으로
    빈 값 행이 항상 맨 뒤. (_build_mb_order_clause 짝꿍)
    미분양 둘은 수가 안 보이는 단지(visible_unsold)를 맨 뒤에 단지명순으로, 끝 기준은 id (_mb_order_by 짝꿍).
    """
    def unsold_key(a, sign):
        shown = visible_unsold(a.unsold_source, a.unsold)
        return (1, 0, a.name or "", a.id) if shown is None else (0, sign * shown, "", a.id)

    sort_config: dict[str, tuple] = {
        "name_asc": (lambda a: (a.name or ""), False),
        "unsold_desc": (lambda a: unsold_key(a, -1), False),
        "unsold_asc": (lambda a: unsold_key(a, 1), False),
        "units_desc": (lambda a: (a.units or 0), True),
        "price_asc": (lambda a: (a.presale_min_price or float("inf")), False),
        "price_desc": (lambda a: (a.presale_min_price or 0), True),
        # pp = 평당가. 0(분양가 양수인데 평당가만 0 적재되는 collector 결함 + 둘다 미공개)도
        # NULL 과 동급으로 맨 뒤 — `or` 가 falsy 0 을 NULL 과 같게 처리 (SQL 경로
        # _build_mb_order_clause 의 func.nullif(pp,0) 와 parity, 세션 300).
        "pp_asc": (lambda a: (a.presale_pp or float("inf")), False),
        "pp_desc": (lambda a: (a.presale_pp or 0), True),
    }
    key_fn, reverse = sort_config.get(sort_by, (lambda a: (a.name or ""), False))
    return sorted(apartments, key=key_fn, reverse=reverse)


# ── 정렬 헬퍼 ───────────────────────────────────────────────


def _build_mb_order_clause(sort_by: str):
    """아파트 정렬 키 → SQLAlchemy ORDER BY 절

    nullable 정렬 컬럼은 전부 NULLS LAST 고정 — PG 기본은 DESC 시 NULLS FIRST 라
    빈 값 행이 맨 위 노출 (name 은 NOT NULL 이라 제외). 새 키 추가 시
    routers/mb.py MbAptSortBy Literal + frontend/src/lib/mb-sort-options.ts 양쪽 답습.
    """
    sort_map = {
        "name_asc": Apartment.name.asc(),
        "unsold_desc": visible_unsold_expr().desc().nullslast(),
        "unsold_asc": visible_unsold_expr().asc().nullslast(),
        "units_desc": Apartment.units.desc().nullslast(),
        "price_asc": Apartment.presale_min_price.asc().nullslast(),
        "price_desc": Apartment.presale_min_price.desc().nullslast(),
        # pp = 평당가 — 데스크톱 '평당가' 컬럼(셀 값 presale_pp) 정렬 짝꿍 (FE sortKey="pp").
        # nullif(pp, 0) 로 0(분양가 양수인데 평당가만 0 적재되는 collector 결함 254건 + 둘다
        # 미공개 57건)을 NULL 동급 → nullslast 로 맨 뒤. Python 경로 _sort_apartments 의
        # `or inf/0` 와 parity (세션 300). ⚠ SQL 경로는 prod(PG) 전용 — CI(SQLite)는 Python
        # fallback 이라 본 nullif 동작은 PG 라이브 실측으로만 검증 (회귀는 Python 경로 케이스).
        "pp_asc": func.nullif(Apartment.presale_pp, 0).asc().nullslast(),
        "pp_desc": func.nullif(Apartment.presale_pp, 0).desc().nullslast(),
    }
    return sort_map.get(sort_by, Apartment.name.asc())


def _mb_order_by(sort_by: str, hidden_last: bool = False) -> list:
    """아파트 목록 ORDER BY 전체 — (비공개 뒤로) · 정렬 키 · (미분양 정렬만) 수가 안 보이는 단지끼리 단지명순 · id.

    끝의 id 는 동률 무리가 쪽 경계에 걸려도 OFFSET 중복·누락이 없게 하는 기준 (세션 500 검사관 🟠)
    """
    order = [_build_mb_order_clause(sort_by)]
    if hidden_last:
        order.insert(0, case((unsold_hidden_clause(), 1), else_=0).asc())
    if sort_by in ("unsold_desc", "unsold_asc"):
        order.append(case((visible_unsold_expr().is_(None), Apartment.name), else_=None).asc())
    order.append(Apartment.id.asc())
    return order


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


def _apply_keyword_filter(conditions: list, keyword: Optional[str]):
    """키워드 ILIKE 필터 (% _ 이스케이프)"""
    if keyword:
        kw = keyword.strip()
        if kw:
            escaped = kw.replace("%", "\\%").replace("_", "\\_")
            conditions.append(Apartment.name.ilike(f"%{escaped}%"))


def _is_sqlite(db: Session) -> bool:
    """CI(SQLite) vs Production(PostgreSQL) dialect 판별"""
    return (db.bind.dialect.name if db.bind else "postgresql") == "sqlite"


def _paginate_deduped_apartments(
    db: Session,
    conditions: list,
    sort_by: str,
    page: int,
    page_size: int,
    hidden_last: bool = False,
) -> tuple[list["Apartment"], int]:
    """conditions 로 필터된 아파트를 중복 제거 + 정렬 + 페이지네이션해 (행 목록, 전체 수) 반환.

    PostgreSQL: SQL CTE + ROW_NUMBER + regexp_replace (인덱스 활용)
    SQLite: Python fallback (CI 테스트 호환)
    get_apartments_page · get_unsold_by_region 공통 답습 — conditions 빌드만 호출처가 다르다.
    hidden_last=True 면 미분양 수 비공개 단지(is_unsold_hidden)를 어떤 정렬이든 숫자 있는 단지 뒤로."""
    if _is_sqlite(db):
        # SQLite: regexp_replace 미지원 → Python fallback
        stmt = select(Apartment).where(and_(*conditions))
        all_rows = list(db.execute(stmt).scalars().all())
        deduped = _deduplicate_apartments(all_rows)
        sorted_rows = _sort_apartments(deduped, sort_by)
        if hidden_last:
            # 안정 정렬 — 같은 무리 안의 기존 순서는 그대로
            sorted_rows = sorted(sorted_rows, key=lambda a: is_unsold_hidden(a.unsold_source, a.unsold))
        start = (page - 1) * page_size
        return sorted_rows[start : start + page_size], len(deduped)

    # PostgreSQL: SQL 레벨 중복 제거
    base_name_expr = func.regexp_replace(Apartment.name, r"\s*\([^)]*\)\s*$", "")
    rn = func.row_number().over(
        partition_by=[base_name_expr, Apartment.region, Apartment.gu],
        order_by=[
            # 실제 자료 출처 먼저 (_deduplicate_apartments 의 rank 짝꿍)
            case((Apartment.unsold_source.in_(tuple(UNSOLD_KINDS)), 0), else_=1).asc(),
            Apartment.created_at.desc().nullslast(),
            Apartment.id.desc(),
        ],
    ).label("rn")

    subq = (
        select(Apartment.id, rn)
        .where(and_(*conditions))
        .subquery()
    )

    # 전체 수 (중복 제거 후)
    count_stmt = select(func.count()).select_from(subq).where(subq.c.rn == 1)
    total = db.execute(count_stmt).scalar() or 0

    # 페이지 데이터
    stmt = (
        select(Apartment)
        .join(subq, Apartment.id == subq.c.id)
        .where(subq.c.rn == 1)
        .order_by(*_mb_order_by(sort_by, hidden_last))
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = list(db.execute(stmt).scalars().all())
    return rows, total
