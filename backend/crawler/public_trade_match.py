"""국토부 아파트 매매 실거래가 → 우리 단지 짝짓기 (세션 469 · 도로명 짝 세션 581).

주간 수집(collect_public_trade_data)과 소급 수집(backfill_price_history)이 둘 다 이것만 쓴다.

정부 응답에는 우리 단지 번호가 없다. 그래서 이름만으로 짝을 지으면 같은 시군구의
같은 이름 단지(예: 수원 권선구 금곡동·고색동의 '거산')끼리 거래가 섞였다. 이제 규칙은:

- 법정동: 응답 umdNm 의 첫 낱말("옥포읍 교항리" → "옥포읍") == 우리 주소의 마지막 낱말.
  둘 중 하나라도 비면 짝 없음.
- 유형: 아파트 매매 창구이므로 오피스텔(OPST·OBYG)은 후보가 아니다. 같은 동·같은 이름이
  여럿이면 APT < JGC < ABYG < RDV < PRE 순으로 하나만, 가장 앞 순위가 둘 이상이면 안 붙인다
  ("덜 채워지더라도 틀리지 않게").
- 이름(순서대로 첫 성공): ⓐ 정확 일치 ⓑ 우리 이름 끝 '단지'를 뗀 것과 일치 ⓒ 국토부 이름 끝
  'N단지'를 뗀 것이 우리 이름과 같고, 우리 이름엔 'N단지'가 없고, 같은 시군구에 '우리 이름+N단지'
  형제 단지가 없을 때. 한 단계에서 후보가 모호하면 다음(느슨한) 단계로 넘어가지 않는다.
- 도로명(상세 창구의 roadNm·roadNmBonbun·roadNmBubun ↔ 우리 road_address): 같은 법정동 안에서
  (도로명, 본번, 부번)이 같은 단지 하나. 여럿이면 유형 순서로 고르지 않고 안 붙인다(상암로 214 처럼 큰 단지
  거래가 같은 주소의 60세대 동에 붙는다 — 전국에서 유형 순서로 갈리는 주소는 6곳뿐). 검문에 걸려도 도로명 짝
  없음 — 준공 연도가 양쪽 다 있고 2년 이상 다름 · 이름에 'N차'(또는 'N단지')가 양쪽 다 있고 숫자가 다름.
- 도로명으로만 붙는 짝은 같은 법정동에 진짜일 수 있는 다른 단지가 보이면 안 붙인다(정부 도로명은 한 지번에 건물이
  여럿이어도 하나라서 — 압구정로 201 현대6차 거래가 56세대 현대65동에 붙었다): ㉮ 도로명을 못 읽는(빈) 단지의
  번호 뗀 이름이 정부 이름과 같음 ㉯ 준공 연도가 1년 다르고, 동 이름을 떼면 정부 이름과 똑같은 다른 단지가 있음.
- 합치기: 이름 짝이 없을 때만 도로명 짝을 쓴다. 이름 짝이 있는데 도로명이 다른 단지 하나를 분명히
  가리키면 붙이지 않는다. 도로명 쪽이 없음·모호·검문 탈락이면 이름 짝 그대로 — 단 이름 짝 단지와 거래의 도로명도
  준공 연도도 다르면(넷 다 읽힐 때만) 붙이지 않는다(벽산블루밍3단지 거래가 19세대 벽산블루밍에 붙던 꼴).
  주소만 다르면 붙인다 — 큰 단지는 문·동마다 주소가 다르다.
- 해제(취소)된 거래(cdealType "O")와 가격을 못 읽은 거래는 뺀다.
"""

import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass

from crawler.public_data_api import _normalize_apt_name
from utils import safe_int

N_DANJI_SUFFIX = re.compile(r"([0-9]+)단지$")
# 없는 유형(OPST·OBYG 등) = 대상 밖
APT_TYPE_PRIORITY: dict[str, int] = {"APT": 0, "JGC": 1, "ABYG": 2, "RDV": 3, "PRE": 4}
# 짝짓기 후보는 아니지만 옛 정부 줄은 정리하는 유형(애초에 붙으면 안 됐던 오피스텔 값)
OFFICETEL_TYPES = ("OPST", "OBYG")
CANCELLED_MARK = "O"
# 도로명 짝 검문 — 준공 연도가 이만큼(년) 이상 다르면 다른 단지로 본다
BUILT_YEAR_GAP = 2
# 우리 도로명 주소의 끝 "도로명 번호" — 뒤에 괄호·같은 번호가 되풀이된 꼴("효령로 327 (서초동) 327")도 읽는다
_ROAD_ADDRESS = re.compile(r"(?:^|\s)(\S*[로길])\s+([0-9]+(?:-[0-9]+)?)(?:\s+\([^()]*\))?(?:\s+\2)?$")
# 전월세 응답의 roadnm 은 번호까지 붙어 온다("동일로227길 86" · "세화로 12-3")
_ROAD_NUMBER_TAIL = re.compile(r"\s+[0-9]+(?:-[0-9]+)?$")
_PARENS = re.compile(r"\([^()]*\)")
_COMMON_WORDS = re.compile(r"아파트|주상복합|도시형")
_DONG_SUFFIX = re.compile(r"(?:동(?:[0-9]+가)?|읍|면|[0-9]+가)$")
_NUMBERS = re.compile(r"[0-9,~]+(?:차|단지)?")
_CHA_DANJI = (re.compile(r"([0-9]+)차"), re.compile(r"([0-9]+)단지"))
# 짝짓기 결과 갈래(회차 끝 로그용)
BY_NAME, BY_ROAD, CONFLICT, UNMATCHED = "name", "road", "conflict", "unmatched"

RoadKey = tuple[str, int, int]  # (도로명, 본번, 부번)


def _strip_n_danji(norm_name: str) -> str:
    """정규화된 단지명에서 말단 'N단지'(숫자+단지)를 뗀 이름. 없으면 그대로."""
    return N_DANJI_SUFFIX.sub("", norm_name)


def dong_word_of_address(cortar_address: str | None) -> str:
    """우리 주소의 마지막 낱말("경기도 수원시 권선구 금곡동" → "금곡동"). 없으면 ""."""
    words = (cortar_address or "").split()
    return words[-1] if words else ""


def dong_word_of_umd(umd_nm: str | None) -> str:
    """정부 응답 법정동 이름의 첫 낱말("옥포읍 교항리" → "옥포읍"). 없으면 ""."""
    words = (umd_nm or "").split()
    return words[0] if words else ""


def road_key_of_address(road_address: str | None) -> RoadKey | None:
    """우리 도로명 주소 → (도로명, 본번, 부번). "… 만수로105번길 18-6" → ("만수로105번길", 18, 6).

    끝이 "도로명 번호" 꼴이 아니거나(지하·산 등) 본번이 0 이면 None.
    """
    found = _ROAD_ADDRESS.search((road_address or "").strip())
    if not found:
        return None
    main, _, sub = found.group(2).partition("-")
    return (found.group(1), int(main), int(sub or 0)) if int(main) else None


def road_key_of_trade(trade: dict) -> RoadKey | None:
    """정부 거래(상세 창구) → (도로명, 본번, 부번). roadNmBonbun "00047" → 47.

    도로명·본번이 비었거나 0, 번호를 못 읽음, 지하(roadNmbCd 1)면 None.
    """
    name = str(trade.get("roadNm") or "").strip()
    main = safe_int(trade.get("roadNmBonbun"))
    sub = safe_int(str(trade.get("roadNmBubun") or "").strip() or 0)
    if not name or not main or sub is None or safe_int(trade.get("roadNmbCd")) == 1:
        return None
    return name, main, sub


def road_key_of_rent(rent: dict) -> RoadKey | None:
    """전월세 신고 → 매매와 같은 열쇠. 칸 이름이 전부 소문자이고 도로명 끝에 번호가 붙어 있는 것만 다르다."""
    return road_key_of_trade({
        "roadNm": _ROAD_NUMBER_TAIL.sub("", str(rent.get("roadnm") or "").strip()),
        "roadNmBonbun": rent.get("roadnmbonbun"),
        "roadNmBubun": rent.get("roadnmbubun"),
        "roadNmbCd": rent.get("roadnmbcd"),
    })


def built_year(value) -> int | None:
    """준공 연도 — 앞 4자리(우리 use_approve_ymd 는 4·6·8자리가 섞임, 정부 buildYear 는 4자리). 못 읽으면 None."""
    year = safe_int(str(value or "").strip()[:4])
    return year if year and year >= 1900 else None


def _numbers_differ(api_norm: str, norm_name: str) -> bool:
    """두 이름에 'N차'(또는 'N단지')가 둘 다 있는데 숫자가 다른가."""
    for pattern in _CHA_DANJI:
        api, ours = ({int(n) for n in pattern.findall(name)} for name in (api_norm, norm_name))
        if api and ours and api != ours:
            return True
    return False


def bare_name(name: str | None) -> str:
    """괄호째 떼고 '아파트' 같은 흔한 말도 뗀 이름 — "현대6차(78~81동)" → "현대6차"(정규화 이름엔 괄호 속이 남는다)."""
    return _COMMON_WORDS.sub("", _normalize_apt_name(_PARENS.sub("", name or "")))


def _without_dong(bare: str, dong: str) -> str:
    """앞에 붙은 동 이름을 뗀 이름 — ("신음금류", "신음동") → "금류". 동 이름뿐이면 그대로."""
    return bare.removeprefix(_DONG_SUFFIX.sub("", dong)) or bare


def is_cancelled_trade(trade: dict) -> bool:
    """해제(취소)된 거래인지 — cdealType 이 "O" 면 해제."""
    return str(trade.get("cdealType") or "").strip() == CANCELLED_MARK


def trade_price(trade: dict) -> int:
    """거래 금액(만원). 쉼표를 떼고 읽으며 못 읽으면 0."""
    price_str = str(trade.get("dealAmount") or trade.get("거래금액") or "0")
    return safe_int(price_str.replace(",", "").strip()) or 0


def trade_detail(trade: dict, price: int) -> dict:
    """거래 하나 → 면적별 표 trades 원소 {"p", "d", "f", "g"} (세션 479 B29).

    d = dealYear·dealMonth·dealDay 셋 다 정수로 읽힐 때만 "YYYY-MM-DD" · f = floor 를 정수로 못 읽으면 None ·
    g = dealingGbn("중개거래"/"직거래") 원문, 비면 None.
    """
    y, m, dd = (safe_int(trade.get(k)) for k in ("dealYear", "dealMonth", "dealDay"))
    gbn = str(trade.get("dealingGbn") or "").strip()
    return {
        "p": price,
        "d": f"{y:04d}-{m:02d}-{dd:02d}" if None not in (y, m, dd) else None,
        "f": safe_int(trade.get("floor")),
        "g": gbn or None,
    }


def _trade_order(detail: dict) -> tuple:
    """묶음 안 순서 — 거래일 오름차순(날짜 없는 거래는 뒤), 같은 날은 가격 오름차순."""
    return (detail["d"] is None, detail["d"] or "", detail["p"])


@dataclass(frozen=True)
class ComplexRef:
    complex_no: str
    norm_name: str
    dong: str
    type_code: str | None
    road: RoadKey | None = None
    built: int | None = None
    bare: str = ""  # bare_name — 비어 있으면 도로명 짝의 ㉮㉯ 규칙에서 견주지 않는다


class SigunguMatcher:
    """한 시군구의 단지 목록으로 만든 짝짓기 색인."""

    def __init__(self, complexes: Iterable[ComplexRef]) -> None:
        self._all = list(complexes)
        self._by_dong: dict[str, list[ComplexRef]] = {}
        self._by_road: dict[tuple[str, RoadKey], list[ComplexRef]] = {}
        for c in self._all:
            if c.dong and c.norm_name and c.type_code in APT_TYPE_PRIORITY:
                self._by_dong.setdefault(c.dong, []).append(c)
                if c.road:
                    self._by_road.setdefault((c.dong, c.road), []).append(c)
        # 'X+N단지' 꼴 단지가 있는 X 들 — 유형·동 무관, 시군구 전체(옛 _has_sibling_n_danji 와 같은 범위)
        self._sibling_bases = {
            _strip_n_danji(c.norm_name) for c in self._all
            if c.norm_name and N_DANJI_SUFFIX.search(c.norm_name)
        }
        # 답을 바꾸는 입력은 전부 열쇠에 — 빠지면 이름만 같은 다른 거래의 답이 섞인다
        self._memo: dict[tuple[str, str | None, RoadKey | None, int | None], tuple[str | None, str]] = {}
        # aggregate 가 본 거래(해제·가격 0 제외)의 짝짓기 갈래별 수(누적, 회차 요약 로그용). 같은 거래를 다시 도는
        # aggregate_trades_by_area 는 세지 않는다.
        self.match_counts: Counter[str] = Counter()
        # aggregate_by_area 가 짝은 됐는데 전용면적을 못 읽어 묶음에서 뺀 거래 수(누적, 회차 요약 로그용 — 세션 474 F7)
        self.area_unreadable = 0

    @classmethod
    def from_db(cls, db, sigungu_cd: str) -> "SigunguMatcher":
        from db.models import Complex

        rows = (
            db.query(
                Complex.complex_no, Complex.complex_name,
                Complex.cortar_address, Complex.real_estate_type_code,
                Complex.road_address, Complex.use_approve_ymd,
            )
            .filter(Complex.cortar_no.startswith(sigungu_cd))
            .all()
        )
        return cls(
            ComplexRef(
                complex_no=r.complex_no,
                norm_name=_normalize_apt_name(r.complex_name),
                dong=dong_word_of_address(r.cortar_address),
                type_code=r.real_estate_type_code,
                road=road_key_of_address(r.road_address),
                built=built_year(r.use_approve_ymd),
                bare=bare_name(r.complex_name),
            )
            for r in rows
        )

    @property
    def complex_nos(self) -> list[str]:
        """시군구의 모든 단지 번호(오피스텔 포함 — 옛 줄 정리 범위용)."""
        return [c.complex_no for c in self._all]

    @property
    def cleanup_complex_nos(self) -> list[str]:
        """옛 정부 줄을 지워도 되는 단지 — 법정동 낱말이 있고 아파트 유형이거나 오피스텔.

        법정동을 모르거나 유형이 비어 있는 단지는 애초에 짝이 될 수 없으니, "이번에 짝이 안 됐다"를
        옛 값이 틀렸다는 증거로 삼지 않는다(그 단지의 옛 줄은 그대로 둔다).
        """
        return [
            c.complex_no for c in self._all
            if c.dong and (c.type_code in APT_TYPE_PRIORITY or c.type_code in OFFICETEL_TYPES)
        ]

    @property
    def has_apt_candidates(self) -> bool:
        """짝이 될 수 있는 단지(법정동·이름·아파트 유형이 다 있는)가 하나라도 있나."""
        return bool(self._by_dong)

    def match(
        self, umd_nm: str | None, apt_nm: str | None, road: RoadKey | None = None, built: int | None = None,
    ) -> str | None:
        return self._match_how(umd_nm, apt_nm, road, built)[0]

    def match_trade(self, trade: dict) -> tuple[str | None, str]:
        """정부 거래 하나 → (단지 번호 또는 None, 갈래 BY_NAME·BY_ROAD·CONFLICT·UNMATCHED)."""
        return self._match_how(
            trade.get("umdNm") or trade.get("법정동"),
            trade.get("aptNm") or trade.get("아파트"),
            road_key_of_trade(trade),
            built_year(trade.get("buildYear")),
        )

    def match_rent(self, rent: dict) -> tuple[str | None, str]:
        """전월세 신고 하나 → match_trade 와 같은 답(막는 규칙도 같다). 도로명 칸 이름만 다르게 읽는다."""
        return self._match_how(
            rent.get("umdNm"), rent.get("aptNm"), road_key_of_rent(rent), built_year(rent.get("buildYear")),
        )

    def _match_how(
        self, umd_nm: str | None, apt_nm: str | None, road: RoadKey | None, built: int | None,
    ) -> tuple[str | None, str]:
        dong = dong_word_of_umd(umd_nm)
        if not dong or not _normalize_apt_name(apt_nm or ""):
            return None, UNMATCHED
        key = (dong, apt_nm, road, built)
        if key not in self._memo:
            self._memo[key] = self._combine(dong, apt_nm, road, built)
        return self._memo[key]

    def _combine(
        self, dong: str, apt_nm: str, road: RoadKey | None, built: int | None,
    ) -> tuple[str | None, str]:
        """이름 짝과 도로명 짝 합치기 — 이름 먼저, 도로명이 다른 단지를 분명히 가리키면 안 붙인다."""
        api_norm = _normalize_apt_name(apt_nm)
        named = self._match_name(dong, api_norm)
        by_road = self._match_road(dong, api_norm, road, built)
        if named is None:
            if by_road is None or self._has_likelier(dong, bare_name(apt_nm), built, by_road):
                return None, UNMATCHED
            return by_road.complex_no, BY_ROAD
        if by_road is not None and by_road is not named:
            return None, CONFLICT
        if road and named.road and road != named.road and built and named.built and built != named.built:
            return None, CONFLICT
        return named.complex_no, BY_NAME

    def _has_likelier(self, dong: str, api_bare: str, built: int | None, ref: ComplexRef) -> bool:
        """도로명으로 고른 단지 말고 진짜일 수 있는 단지가 같은 법정동에 보이는가(머리 주석 ㉮㉯)."""
        api = _without_dong(api_bare, dong)
        body = _NUMBERS.sub("", api)
        others = [(c, _without_dong(c.bare, dong)) for c in self._by_dong.get(dong, []) if c.bare and c is not ref]
        if body and any(c.road is None and _NUMBERS.sub("", name) == body for c, name in others):
            return True
        year_off = bool(built and ref.built and built != ref.built)
        return year_off and api != _without_dong(ref.bare, dong) and any(name == api for _, name in others)

    def _match_road(self, dong: str, api_norm: str, road: RoadKey | None, built: int | None) -> ComplexRef | None:
        """그 도로명 주소에 하나뿐인 단지(없거나 여럿이거나 검문에 걸리면 None)."""
        at_road = self._by_road.get((dong, road), []) if road else []
        if len(at_road) != 1:
            return None
        ref = at_road[0]
        if built and ref.built and abs(built - ref.built) >= BUILT_YEAR_GAP:
            return None
        return None if _numbers_differ(api_norm, ref.norm_name) else ref

    def _match_name(self, dong: str, api_norm: str) -> ComplexRef | None:
        cands = self._by_dong.get(dong, [])
        if not cands:
            return None

        exact = [c for c in cands if c.norm_name == api_norm]
        if exact:
            return self._pick(exact)

        short = [
            c for c in cands
            if (s := re.sub(r"단지$", "", c.norm_name)) != c.norm_name and s == api_norm
        ]
        if short:
            return self._pick(short)

        if N_DANJI_SUFFIX.search(api_norm):
            base = _strip_n_danji(api_norm)
            absorbed = [
                c for c in cands
                if c.norm_name == base
                and not N_DANJI_SUFFIX.search(c.norm_name)
                and c.norm_name not in self._sibling_bases
            ]
            if absorbed:
                return self._pick(absorbed)
        return None

    @staticmethod
    def _pick(found: list[ComplexRef]) -> ComplexRef | None:
        if len(found) == 1:
            return found[0]
        best = min(APT_TYPE_PRIORITY[c.type_code] for c in found)
        top = [c for c in found if APT_TYPE_PRIORITY[c.type_code] == best]
        return top[0] if len(top) == 1 else None

    def aggregate(self, trades: list[dict]) -> dict[str, list[int]]:
        """거래 목록 → 단지 번호별 가격들(해제·가격 0·짝 없음 제외). 여러 국토부 이름이 한 단지로 모이면 합친다."""
        out: dict[str, list[int]] = {}
        for trade in trades:
            if is_cancelled_trade(trade):
                continue
            price = trade_price(trade)
            if not price:
                continue
            complex_no, how = self.match_trade(trade)
            self.match_counts[how] += 1
            if complex_no:
                out.setdefault(complex_no, []).append(price)
        return out

    def aggregate_by_area(self, trades: list[dict]) -> dict[str, dict[int, list[int]]]:
        """거래 목록 → 단지 번호별 · 전용면적 묶음(정수 ㎡)별 가격들 (세션 474 B27).

        aggregate_trades_by_area 에서 가격만 뽑은 것 — 같은 규칙·같은 순서, area_unreadable 도 거기서 한 번만 센다.
        """
        return {
            complex_no: {area: [t["p"] for t in details] for area, details in by_area.items()}
            for complex_no, by_area in self.aggregate_trades_by_area(trades).items()
        }

    def aggregate_trades_by_area(self, trades: list[dict]) -> dict[str, dict[int, list[dict]]]:
        """거래 목록 → 단지 번호별 · 전용면적 묶음(정수 ㎡)별 거래 하나하나(trade_detail) (세션 479 B29).

        해제·가격 0·짝 없음 제외는 aggregate 와 같은 규칙이다. 전용면적(excluUseAr)을 못 읽는 거래는 묶음에서만
        빠진다 — aggregate 의 달 평균 줄에는 그대로 들어간다. 묶음 안 순서 = 거래일 오름차순(날짜 없음은 뒤) · 같은 날 가격 오름차순.
        """
        from crawler.area_group import area_group_of

        out: dict[str, dict[int, list[dict]]] = {}
        for trade in trades:
            if is_cancelled_trade(trade):
                continue
            price = trade_price(trade)
            if not price:
                continue
            complex_no, _ = self.match_trade(trade)
            if not complex_no:
                continue
            area = area_group_of(trade.get("excluUseAr") or trade.get("전용면적"))
            if area is None:
                self.area_unreadable += 1
                continue
            out.setdefault(complex_no, {}).setdefault(area, []).append(trade_detail(trade, price))
        for by_area in out.values():
            for details in by_area.values():
                details.sort(key=_trade_order)
        return out
