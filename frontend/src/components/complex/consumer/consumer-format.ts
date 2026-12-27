/**
 * 소비자 단지 화면(세션 482 PR 1b) 표시 글자 — 순수 함수(DOM·네트워크 0).
 *
 * 이 단지 값은 범위(최저~최고)로만 보인다 — 중위(price_median)는 여기서 쓰지 않는다(사장님 결정, feedback_no_median).
 * 공시가율 분모도 범위(최고·최저)다. 지역 통계(부동산원) 중위 매매가는 예외.
 */
import { formatKoreanPrice } from "@/lib/format";
import type { AreaPrice, OfficialPriceItem } from "@/types";

/** "1억 5,700만~1억 8,000만" — 같으면 하나. spaced=true 면 물결 양옆에 공백 */
export function priceRangeText(min: number, max: number, spaced = false): string {
  if (min === max) return formatKoreanPrice(min);
  return `${formatKoreanPrice(min)}${spaced ? " ~ " : "~"}${formatKoreanPrice(max)}`;
}

/** 범위가 있는 면적 묶음인가 */
export function hasRange(ap: AreaPrice | undefined | null): ap is AreaPrice & { price_min: number; price_max: number } {
  return !!ap && ap.price_min != null && ap.price_max != null;
}

/** 범위 재료가 된 거래 수 — 거래 목록이 있으면 중개거래만 센다(범위가 직거래를 뺀 값이므로), 비면 저장된 거래 수 */
export function brokeredCount(ap: AreaPrice): number {
  const trades = ap.trades ?? [];
  if (trades.length > 0) return trades.filter((t) => !t.direct).length;
  return ap.trade_count ?? 0;
}

/**
 * 부제의 건수 글자 — 거래 목록이 있으면 "중개거래 N건"(직거래를 뺀 수), 비면 "거래 N건"
 * (저장된 거래 수는 직거래가 섞였을 수 있어 "중개거래"라 부르지 않는다 — 보완 F7)
 */
export function tradeCountText(ap: AreaPrice): string {
  return (ap.trades ?? []).length > 0 ? `중개거래 ${brokeredCount(ap)}건` : `거래 ${brokeredCount(ap)}건`;
}

/** 끝 글자에 받침이 있나(한글이 아니면 없음으로 본다) */
function endsWithFinal(word: string): boolean {
  const code = word.trim().charCodeAt(word.trim().length - 1);
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
}

/** 주제 조사 — 끝 글자에 받침이 있으면 "은", 없으면 "는"(한글이 아니면 "는"). "유성구는"·"이 단지 지역은" */
export function topicParticle(word: string): "은" | "는" {
  return endsWithFinal(word) ? "은" : "는";
}

/** 받침에 맞는 조사를 붙인다 — withParticle("1억 5,000만", "과", "와") → "1억 5,000만과" */
export function withParticle(word: string, withFinal: string, without: string): string {
  return `${word}${endsWithFinal(word) ? withFinal : without}`;
}

/** 대출 카드·머리 요약의 집값 단계(결정 12) — 6개월 범위 → 2년 범위 → 직접 입력 */
export type PriceStage =
  | { kind: "6m"; min: number; max: number }
  | { kind: "2y"; min: number; max: number }
  | { kind: "manual" };

export function priceStage(
  ap: AreaPrice | undefined | null,
  twoYear: { min: number; max: number } | null | undefined,
): PriceStage {
  if (hasRange(ap)) return { kind: "6m", min: ap.price_min, max: ap.price_max };
  if (twoYear && twoYear.min > 0 && twoYear.max > 0) return { kind: "2y", min: twoYear.min, max: twoYear.max };
  return { kind: "manual" };
}

/** 오피스텔(비주택)인가 — 유형 코드 OPST·OBYG, 코드가 없으면 유형 이름으로 */
export function isOfficetel(c: { real_estate_type_code?: string | null; real_estate_type_name?: string | null }): boolean {
  if (c.real_estate_type_code) return c.real_estate_type_code === "OPST" || c.real_estate_type_code === "OBYG";
  return (c.real_estate_type_name ?? "").startsWith("오피스텔");
}

// 같은 규칙을 서버 쪽 backend/services/public_pages.py _pick_official 이 쓴다 — 바꾸면 함께 고친다
/** 선택 면적 ±1㎡ 안에서 가장 가까운 공시가격 평형(없으면 null) */
export function officialForArea(items: OfficialPriceItem[], area: number): OfficialPriceItem | null {
  let best: OfficialPriceItem | null = null;
  for (const it of items) {
    const d = Math.abs(it.prvuse_ar - area);
    if (d > 1) continue;
    if (best == null || d < Math.abs(best.prvuse_ar - area)) best = it;
  }
  return best;
}

/** 면적을 모를 때 대표 공시가격 = 호수가 가장 많은 평형(동률이면 앞 — BE 가 면적 오름차순으로 준다) */
export function representativeOfficial(items: OfficialPriceItem[]): OfficialPriceItem | null {
  let best: OfficialPriceItem | null = null;
  for (const it of items) if (best == null || it.ho_count > best.ho_count) best = it;
  return best;
}

/** 원 → 만원(반올림) */
export function wonToManwon(won: number): number {
  return Math.round(won / 10_000);
}

/** "실거래의 63~72%" — 분모 = 최고(앞)·최저(뒤). 공시가 원 단위, 범위 만원 단위 */
export function officialRatioText(officialWon: number, min: number, max: number): string | null {
  if (!(min > 0) || !(max > 0)) return null;
  const official = officialWon / 10_000;
  const lo = Math.round((official / max) * 100);
  const hi = Math.round((official / min) * 100);
  return lo === hi ? `실거래의 ${lo}%` : `실거래의 ${lo}~${hi}%`;
}

/** 세대당 관리비(원) → "약 19만 원"(10만 원 미만은 소수 1자리) */
export function kaptCostText(won: number | null | undefined): string | null {
  if (won == null || !(won > 0)) return null;
  const man = won / 10_000;
  const v = man >= 10 ? Math.round(man) : Math.round(man * 10) / 10;
  return `약 ${v.toLocaleString()}만 원`;
}

/** "202607" → "2026.07" */
export function ymDot(ym: string | null | undefined): string | null {
  if (!ym || !/^\d{6}/.test(ym)) return null;
  return `${ym.slice(0, 4)}.${ym.slice(4, 6)}`;
}

/** "202411" → "24.11" */
export function ymShort(ym: string): string {
  return `${ym.slice(2, 4)}.${ym.slice(4, 6)}`;
}

/** 오늘(현지) 달 "YYYYMM" — 시험은 밖에서 넣는다 */
export function currentYm(now: Date = new Date()): string {
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** endYm 까지 n개 달(오름차순) */
export function monthsEndingAt(endYm: string, n = 24): string[] {
  const end = Number(endYm.slice(0, 4)) * 12 + Number(endYm.slice(4, 6)) - 1;
  const out: string[] = [];
  for (let t = end - n + 1; t <= end; t++) {
    out.push(`${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, "0")}`);
  }
  return out;
}

/** 54325 → "5만 4,325명" */
export function peopleText(n: number): string {
  if (n < 10_000) return `${n.toLocaleString()}명`;
  const man = Math.floor(n / 10_000);
  const rest = n % 10_000;
  return rest > 0 ? `${man.toLocaleString()}만 ${rest.toLocaleString()}명` : `${man.toLocaleString()}만 명`;
}

/** "2026-06-10" → "2026.06.10"(없으면 null) */
export function dateDot(d: string | null | undefined): string | null {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  return d.replace(/-/g, ".");
}

/**
 * 관리사무소 전화를 02-1234-5678 꼴로. 번호로 안 읽히는 글(「055......」)·국번 뒤가 모두 0 인 것(0310000000)·
 * 개인 것일 수 있는 휴대전화(01x)는 null — 실제 값 5,426건으로 확인(세션 583)
 */
export function telText(raw: string): string | null {
  // 「041-531-4033~4」·「… (내선 1)」에서 숫자만 이으면 없는 번호가 된다 → 번호 하나만 적힌 글만 읽는다
  if (!/^[\d\s().-]*\d{4}$/.test(raw.trim())) return null;
  const digits = raw.replace(/\D/g, "");
  const m = /^(02|0[3-6][1-5]|0[78]0|050\d)(\d{3,4})(\d{4})$/.exec(digits) ?? /^(1[5-8]\d{2})(\d{4})$/.exec(digits);
  if (!m || /^0+$/.test(m.slice(2).join(""))) return null;
  return m.slice(1).join("-");
}

/**
 * 회사 이름 앞이나 뒤에 따로 적힌 세 글자 사람 이름 — 「○○○ 주식회사 …」·「…주택 ○○○」. 손님 화면에 개인 이름을 내지 않으려고 칸을 통째로 비운다.
 * 「(주)○○○」는 회사 이름이라 남긴다. 성씨로 시작하는 회사 낱말은 뺀다 — 드물게 진짜 회사가 비는 쪽은 받아들인다
 */
const PERSON = "(?!이[앤엔]씨|신동아|신세계|하우징|이테크|하이츠)[김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민나진엄채천방공현함변염여추도소석선설마길연위표명기반][가-힣]{2}";
const PERSON_NEXT_TO_COMPANY = new RegExp(`^${PERSON}(?:\\s+\\S|\\s*(?:\\(주\\)|㈜|\\(유\\)))|(?:\\s|[가-힣]\\([주유]\\))${PERSON}$`);
/** 두 글자 낱말이 다 갖춘 회사 이름 앞에 따로 붙은 꼴도 사람 이름으로 본다(전국 1곳). 「우미 건설」·「현진 종합건설(주)」은 회사다 */
const SHORT_NAME_BEFORE_COMPANY = /^[가-힣]{2}\s+(?!종합|주택)[가-힣]{2,}건설\s*(?:주식회사|\(주\)|㈜)$/;

/**
 * 관리사무소가 칸을 채우려고 적은 글은 정보가 아니라 null — 「모름」·「만 45년 되어 알수 없음」·「1212121212」·「(주)」·
 * 「○○입주자대표회의」·「○○재건축조합」(시공사가 아니다). 회사 이름 뒤 법인번호도 뗀다. 낱말은 실제로 들어온 꼴만(세션 583, 전국 17,335건) — 「대책위원회장 ○○○(부도때문)」처럼 사람 이름이 든 글도 있어 통째로 비운다
 */
export function kaptFact(raw: string | null | undefined): string | null {
  const text = (raw ?? "").replace(/\s*\d{6}-\d{7}$/, "").trim();
  const letters = text.replace(/\(주\)|㈜|주식회사/g, "").replace(/[^가-힣A-Za-z]/g, "");
  return letters.length < 2 || /모름|모르|미상|불명|없음|미정|미표기|미기재|미확인|불가|확인\s?(?:안|후|불)|개인\s?사업자|관리사무소|한옥|https?:|\d{3,4}-\d{4}|부도|대책위|대리인|소장$|(?:주택|종합)관리|^(?:기타|자체|전체|폐업|SKT|LG U\+|알뜰폰)$|입주자대표회의|(?:조합|조함|재건축|아파트|맨션\))$|^\d+개 시공사$/.test(text) || PERSON_NEXT_TO_COMPANY.test(text) || SHORT_NAME_BEFORE_COMPANY.test(text) ? null : text;
}

const SIDO_WORD = /^(?:.+(?:특별시|광역시|자치시|도)|(?:서울|부산|대구|인천|광주|대전|울산|세종)시?|경기|강원|[충전경][남북]|제주)$/;

/** 맨 앞 시·도를 뺀 도로명 주소 — "충청남도 아산시 …" → "아산시 …". 둘째 낱말이 시·군·구가 아니면(세종) 그대로 */
export function cityRoadAddress(raw: string): string {
  const words = raw.trim().split(/\s+/);
  return SIDO_WORD.test(words[0]) && /[시군구]$/.test(words[1] ?? "") ? words.slice(1).join(" ") : words.join(" ");
}
