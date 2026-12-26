/**
 * 대출 규칙 숫자와 계산 함수 — 미분양 정본의 **복사본**(세션 482 PR 1b). 손으로 고치지 말 것.
 *
 * 원본 = F:/mibunyang 의 아래 파일 @ 커밋 415729ee(미분양 main 0722cf97) · 2026-10-26 복사.
 *   - src/constants/regulations.ts : Zone · NORMAL_LTV · METRO_LOAN_CAP · METRO_REGIONS · REGULATED_LTV_RATE ·
 *     REGULATED_LTV_CAPS · isMetroRegion · calcLTV
 *   - src/constants/loanRules.ts   : LOAN_RULES_BASIS · DSR_LIMIT_BANK · LOAN_TERM_YEARS · STRESS_RATE_METRO ·
 *     STRESS_RATE_LOCAL · STRESS_RATE_LOCAL_UNTIL · stressAddFor
 *   - src/lib/fundingPlan.ts       : maxPrincipalForAnnualPayment
 *   - src/lib/loanRates.ts         : calcMonthlyPayment (fundingPlan.ts 가 여기서 import 한다)
 * 정본은 미분양이다 — 원본이 바뀌면 이 파일을 다시 복사하고 loanRules.test.ts 의 동일성 표를 원본으로 다시 뽑는다.
 * 2026-12-17(세션 559): LOAN_RULES_BASIS(→ 2026년 11월)·STRESS_RATE_LOCAL_UNTIL(→ 2027-06-30)과 그 주석만 미분양 가지
 *   s559/stress-until 에 맞춰 고쳤다(금융위 2026-12-10 보도자료 · 숫자 규칙은 그대로라 동일성 표는 다시 안 뽑음).
 * 2026-12-26(세션 581): calcLTV·REGULATED_LTV_CAPS 주석과 applyPriceTierCap 을 미분양 82f7d3c7 판에서 다시 옮겼다(바뀐 곳 = db1cf3d9 · #890) —
 *   그 판의 isMetroRegion 긴 시도 이름 처리(#901)는 안 옮김: 우리는 부르는 쪽 metroSidoOf 가 줄여서 넘긴다.
 *   집값별 한도(15억 초과 4억 · 25억 초과 2억)가 비규제 수도권에도 걸린다. 동일성 표의 그 줄은 새 원본으로 뽑았다.
 * 분양 전용(ltvForPresale·경과규정·GRANDFATHER_RULES·planFunding)과 이름 판정(getZone·ZONE_MAP)은 복사하지 않는다 —
 * 2u 의 규제지역 판정은 시군구 코드로 한다(./regulation-codes.ts).
 * 맨 아래 「2u 추가」 절은 미분양 정본에 없는 2u 전용 상수다 — 다시 복사할 때 그 절은 남긴다.
 */

// ── src/constants/regulations.ts ─────────────────────────────────────────────

export type Zone = "speculative" | "overheated" | "normal";

// 비규제지역 LTV (무주택자 기준) — 70% 하나. 금융위 10·15 대책 FAQ(2025-10-17)의 비규제지역 70%.
// 옛 "9억 이하 70% / 초과분 60%" 나눔은 공식 기준이 아니어서 지웠다(세션592).
export const NORMAL_LTV = 0.7;

// 수도권(서울·경기·인천) 주택구입 주담대 최대 한도 (만원) — 구역(규제·비규제)과 상관없이 6억.
// 금융위 「가계부채 관리 강화 방안」 2025-06-27 발표, 2025-06-28 시행. 지방은 이 한도가 없다.
export const METRO_LOAN_CAP = 60000;
export const METRO_REGIONS: readonly string[] = ["서울", "경기", "인천"];

// 규제지역 LTV 비율 (무주택자 기준, 10·15 대책)
export const REGULATED_LTV_RATE = 0.4;

// 수도권·규제지역 주택가격별 대출한도 캡 (만원 단위 · 10·15 대책 — 이름은 옛 「규제지역 전용」 때 그대로). 비싼 구간부터 검사한다.
// 원문: 정책브리핑 2025-10-17 "수도권·규제지역에 적용되는 주택구입목적 주담대의 대출 한도(6억 원)를 주택가격(시가) 수준에 따라 차등 적용"
//   https://www.korea.kr/multi/visualNewsView.do?newsId=148951581 · 비규제 수도권이 그 6억 한도를 받는 곳임은 금융위 10·15 FAQ 4번 표
//   "非규제지역(수도권) … 최대한도 6억원" https://fsc.go.kr/po020201/85466
export const REGULATED_LTV_CAPS: ReadonlyArray<{ overPrice: number; cap: number }> = [
  { overPrice: 250000, cap: 20000 }, // 25억 초과 → 2억
  { overPrice: 150000, cap: 40000 }, // 15억 초과 → 4억
];

/** 수도권(서울·경기·인천)인가 — region 이 "경기,서울" 같은 복합값이면 `getZone` 처럼 첫 값으로 본다. */
export function isMetroRegion(region?: string | null): boolean {
  const r = (region ?? "").split(",")[0].trim().normalize("NFC");
  return METRO_REGIONS.includes(r);
}

/**
 * LTV 대출한도 계산 (만원 단위, **무주택자 기준** — 실제 한도는 소득·신용·기존 대출에 따라
 * 더 낮아질 수 있으니 금융기관 확인이 필요하다).
 *
 * - 비규제지역: 70% · 규제지역: 40% (금융위 10·15 대책 FAQ)
 * - 수도권(서울·경기·인천)·규제지역은 집값이 비싸면 금액 자체에 뚜껑이 씌워진다(15억 초과 4억 / 25억 초과 2억) —
 *   비규제 수도권도 대상이다(근거 = `REGULATED_LTV_CAPS` 주석).
 * - 수도권은 그 위에 다시 최대 6억(`METRO_LOAN_CAP`) — 2025-06-28 시행(= 「15억 이하 6억」).
 *   그래서 시도(`region`)를 꼭 받는다. 지방 비규제는 금액 한도가 없다.
 */
export function calcLTV(price: number | null | undefined, zone: Zone, region: string | null | undefined): number {
  const p = price ?? 0;
  const metro = isMetroRegion(region);
  let loan = Math.round(p * (zone === "normal" ? NORMAL_LTV : REGULATED_LTV_RATE));
  if (zone !== "normal" || metro) loan = applyPriceTierCap(loan, p);
  return metro ? Math.min(loan, METRO_LOAN_CAP) : loan;
}

/** 집값 구간별 금액 한도(`REGULATED_LTV_CAPS` — 15억 초과 4억 / 25억 초과 2억)를 씌운다. 수도권·규제지역 주담대에만 쓴다. */
export function applyPriceTierCap(loan: number, price: number): number {
  const capped = REGULATED_LTV_CAPS.find((c) => price > c.overPrice);
  return capped ? Math.min(loan, capped.cap) : loan;
}

// ── src/constants/loanRules.ts ───────────────────────────────────────────────

/** 화면에 적는 기준일 — 금융 탭의 "2026년 11월 기준" 글자는 전부 이 값에서 조립한다(한 곳만 바꾸면 된다). 11-09 공식 원문 대조(미분양 세션706). */
export const LOAN_RULES_BASIS = "2026년 11월";

/**
 * 은행권 DSR 한도 40% — 연소득 대비 모든 대출의 연 원리금 상환액 비율.
 * 2금융권(저축은행·여신전문·보험)은 50% — 계산기는 은행 기준으로만 계산하고 2금융권은 안내 문장으로만 말한다.
 */
export const DSR_LIMIT_BANK = 0.4;

/** 원리금균등 상환 기간(년) — 금융 탭 "한 달에 갚을 돈"(`BankLoanBlocks.tsx` LOAN_YEARS)과 같은 30년 */
export const LOAN_TERM_YEARS = 30;

/**
 * 스트레스 DSR 3단계 가산 금리(%p) — 수도권(서울·경기·인천)·규제지역 주담대. 2025-10-16 부터 3.0% 이상
 * (금융위 10·15 대책). 변동금리 기준 값이다(고정·주기형은 가산이 줄어든다 — 계산기는 큰 쪽으로 잡아 한도가 작게 나온다).
 */
export const STRESS_RATE_METRO = 3.0;

/**
 * 지방(수도권·규제지역 밖) 주담대 스트레스 가산(%p) — 2단계 비율 유지, 2027-06-30 까지.
 * 원문: 금융위원회공고 제2026-362호 「3단계 스트레스 DSR 제도」 행정지도 변경 예고(2026-06-18)
 *   "수도권·규제지역 外 주담대의 경우 2단계 비율을 적용(~'26.12.31일 까지)"
 *   https://better.fsc.go.kr/fsc_new/status/adminMap/PrvntcDetail.do?muNo=144&postNo=5349&stNo=11
 * 연장: 금융위 「2026년 11월 가계대출 동향(잠정) 및 가계부채 점검회의 개최」 보도자료(2026-12-10)
 *   "지방 주택담보대출에 대해서는 현행과 동일하게 '27년도 상반기('27.1.1일~6.30일) 중에도 2단계 스트레스 DSR을 적용"
 *   표1 지방(규제지역 外) 주담대 = 스트레스금리 1.5% · 기본 적용비율 2단계 50% → 0.75 그대로 · https://fsc.go.kr/no010101/88341
 *   (12-17 확인 시점에 새 행정지도 예고 공고 번호는 아직 없음 — 나오면 아래 바닥줄 공고 번호도 같이 본다)
 * 0.75 = 스트레스금리 1.5% × 2단계 50% (공고에 숫자가 직접 나오지 않는다 — 은행연합회 2026-06-30 인용 보도
 *   "실제로 적용되는 지방 주담대의 스트레스 금리는 1.5%의 절반인 0.75%포인트 수준" https://view.asiae.co.kr/article/2026063015591295914).
 */
export const STRESS_RATE_LOCAL = 0.75;
/** `STRESS_RATE_LOCAL` 이 유효한 마지막 날 — 스트레스 금리는 6월·12월에 다시 정해진다(그 뒤는 미정) */
export const STRESS_RATE_LOCAL_UNTIL = "2027-06-30";

/** 스트레스 가산(%p) — 수도권 또는 규제지역이면 3.0, 아니면 0.75 */
export function stressAddFor(zone: Zone, region?: string | null): number {
  return zone !== "normal" || isMetroRegion(region) ? STRESS_RATE_METRO : STRESS_RATE_LOCAL;
}

// ── src/lib/fundingPlan.ts ───────────────────────────────────────────────────

/**
 * 연 상환 가능액으로 갚을 수 있는 최대 원금(만원, 내림) — 원리금균등. 금리 %·기간 년.
 * 월 상환 m, 월 금리 r, 횟수 n → 원금 = m × (1 − (1+r)^−n) / r.
 */
export function maxPrincipalForAnnualPayment(annualPayment: number, annualRatePct: number, years: number): number {
  if (!(annualPayment > 0) || !(annualRatePct > 0) || !(years > 0)) return 0;
  const m = annualPayment / 12;
  const r = annualRatePct / 100 / 12;
  const n = years * 12;
  return Math.floor((m * (1 - Math.pow(1 + r, -n))) / r);
}

// ── src/lib/loanRates.ts ─────────────────────────────────────────────────────

/** 원리금균등 월 상환액 (원금과 같은 단위 — 만원이면 만원) */
export function calcMonthlyPayment(principal: number, annualRate: number, years: number): number {
  if (!principal || !annualRate || !years) return 0;
  const r = annualRate / 100 / 12;
  const n = years * 12;
  return (principal * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

// ── 2u 추가 (미분양 정본에 없음 — 세션 482 PR 1b 보완, 결정 11) ─────────────────

/**
 * 생활안정자금 목적 주담대 한도(만원) — 수도권·규제지역 안 이미 가진 집을 담보로 생활비 등을 빌릴 때 최대 1억.
 * 원문: 금융위원회 「가계부채 관리 강화 방안」 2025-06-27 발표, 2025-06-28 시행
 *   "수도권·규제지역 내 보유주택을 담보로 하여 생활비 등 조달목적으로 대출받는 생활안정자금 목적 주담대 한도를
 *    최대 1억원으로 제한한다. 수도권·규제지역 내 주택을 2채 이상 보유한 차주에 대해서는 … 취급을 금지한다.
 *    다만, 지방 소재 주택을 담보로 하는 생활안정자금 목적 주담대 한도는 현행과 동일하게 금융회사가 자율적으로 설정"
 * 10·15 대책 FAQ 3-1: "생활안정자금 목적의 주담대는 금번 대책(가격별 한도 축소)의 적용을 받지 않음"
 *   — 그래서 가진 집 계산에는 15억·25억 가격별 한도(REGULATED_LTV_CAPS)와 수도권 구입 6억(METRO_LOAN_CAP)을 쓰지 않는다.
 */
export const LIVING_FUND_CAP_METRO = 10000;
