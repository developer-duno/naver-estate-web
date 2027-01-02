/**
 * 보유세 (재산세 + 종부세) 누진세율 + 누진공제 + 헬퍼 (2026 기준).
 * 권위 출처: 재산세(지방세법 §111·§111의2·§110③·시행령 §109) + 종부세(종합부동산세법 §8·§9·
 * §10·시행령 §4의3 + 국세청 종부세 법령 안내자료 PDF + 세액계산 흐름도 PDF + 세율 PDF +
 * 합산배제 PDF). 조문별 정확한 근거는 각 상수·함수 주석에 개별 표기(세션 384 법령 재검증 —
 * 총괄 주석이 종부세 PDF만 가리켜 재산세 §111 출처가 불명확했던 것 정정, 세율값 자체는
 * 처음부터 정확했음. 세부담상한 조번호 §122→§10/§110③ 정정은 아래 상수 주석 참조).
 * 모든 세율·누진공제는 공식 법령·PDF 표 그대로 박제 (추측 0건).
 */

export interface TaxBracket {
  max: number;       // 과세표준 상한 (원), Infinity = 초과
  rate: number;      // 세율 (소수, 예: 0.005 = 0.5%)
  deduction: number; // 누진공제액 (원)
}

// ===== 재산세 (지방세법 §111, 주택분, 2026) =====

/** 1세대1주택 9억 이하 특례 (지방세법 §111의2) */
export const PROPERTY_TAX_BRACKETS_SINGLE: TaxBracket[] = [
  { max: 60_000_000,       rate: 0.0005, deduction: 0 },         // 6천만 이하 0.05%
  { max: 150_000_000,      rate: 0.001,  deduction: 30_000 },    // 1.5억 이하 0.1%
  { max: 300_000_000,      rate: 0.002,  deduction: 180_000 },   // 3억 이하 0.2%
  { max: Infinity,         rate: 0.0035, deduction: 630_000 },   // 3억 초과 0.35%
];

/** 일반 (다주택 또는 1주택 9억 초과) */
export const PROPERTY_TAX_BRACKETS_GENERAL: TaxBracket[] = [
  { max: 60_000_000,       rate: 0.001,  deduction: 0 },         // 6천만 이하 0.1%
  { max: 150_000_000,      rate: 0.0015, deduction: 30_000 },    // 1.5억 이하 0.15%
  { max: 300_000_000,      rate: 0.0025, deduction: 180_000 },   // 3억 이하 0.25%
  { max: Infinity,         rate: 0.004,  deduction: 630_000 },   // 3억 초과 0.4%
];

// ===== 종합부동산세 (종부세법 §8 §9, 2026) =====

/** 개인 2주택 이하 7구간 누진 */
export const COMPREHENSIVE_BRACKETS_2: TaxBracket[] = [
  { max: 300_000_000,      rate: 0.005, deduction: 0 },           // 3억 이하 0.5%
  { max: 600_000_000,      rate: 0.007, deduction: 600_000 },     // 6억 이하 0.7%
  { max: 1_200_000_000,    rate: 0.010, deduction: 2_400_000 },   // 12억 이하 1.0%
  { max: 2_500_000_000,    rate: 0.013, deduction: 6_000_000 },   // 25억 이하 1.3%
  { max: 5_000_000_000,    rate: 0.015, deduction: 11_000_000 },  // 50억 이하 1.5%
  { max: 9_400_000_000,    rate: 0.020, deduction: 36_000_000 },  // 94억 이하 2.0%
  { max: Infinity,         rate: 0.027, deduction: 101_800_000 }, // 94억 초과 2.7%
];

/** 법인 2주택 이하 단일세율 (종부세법 §9② 3호 가목) — 누진 X, 공제 0 */
export const COMPREHENSIVE_BRACKETS_CORP_2: TaxBracket[] = [
  { max: Infinity, rate: 0.027, deduction: 0 },  // 단일 2.7%
];

/** 법인 3주택 이상 단일세율 (종부세법 §9② 3호 나목) — 누진 X, 공제 0 */
export const COMPREHENSIVE_BRACKETS_CORP_3: TaxBracket[] = [
  { max: Infinity, rate: 0.050, deduction: 0 },  // 단일 5.0%
];

/** 개인 3주택 이상 7구간 누진 (과세표준 12억 초과부터 중과 — 종부세법 §9① 2호) */
export const COMPREHENSIVE_BRACKETS_3: TaxBracket[] = [
  { max: 300_000_000,      rate: 0.005, deduction: 0 },           // 3억 이하 0.5%
  { max: 600_000_000,      rate: 0.007, deduction: 600_000 },     // 6억 이하 0.7%
  { max: 1_200_000_000,    rate: 0.010, deduction: 2_400_000 },   // 12억 이하 1.0%
  { max: 2_500_000_000,    rate: 0.020, deduction: 14_400_000 },  // 25억 이하 2.0% ← 중과
  { max: 5_000_000_000,    rate: 0.030, deduction: 39_400_000 },  // 50억 이하 3.0%
  { max: 9_400_000_000,    rate: 0.040, deduction: 89_400_000 },  // 94억 이하 4.0%
  { max: Infinity,         rate: 0.050, deduction: 183_400_000 }, // 94억 초과 5.0%
];

// ===== 핵심 상수 (PDF 박제) =====

export const FAIR_MARKET_RATIO = 0.60;          // 종부세 + 재산세 일반 공정시장가액비율 (2026)

// 1세대1주택 재산세 차등 공정시장가액비율 (지방세법 시행령 §109, 2025년 납세의무, 2026년 유지)
// 권위 출처: LBOX 법령 (lbox.kr) §109 본문 + 한국세정신문 274811 + 정책브리핑 148941752 + 행안부 FILE_00135228WqBEC5V
// 9억 초과 1주택도 45% 적용 (한도 없음)
export const SINGLE_HOUSE_FMR_3E = 0.43;        // 시가표준액 3억 이하
export const SINGLE_HOUSE_FMR_6E = 0.44;        // 3억 초과 6억 이하
export const SINGLE_HOUSE_FMR_OVER = 0.45;      // 6억 초과 (한도 없음)

export const SINGLE_HOUSE_DEDUCTION = 1_200_000_000; // 1세대1주택 종부세 공제 12억
export const GENERAL_DEDUCTION = 900_000_000;        // 일반(2주택+) 종부세 공제 9억
export const RURAL_TAX_RATE = 0.20;             // 농어촌특별세: 종부세액의 20%
export const MAX_TOTAL_CREDIT = 0.80;           // 합산 최대 80% (연령+보유 세액공제 한도)

/**
 * 종부세 세부담 상한 150% (종합부동산세법 §10 · 시행령 §5).
 *
 * 견주는 것은 「재산세 + 종부세」 합계다: 올해 합계가 작년 총세액상당액의 150% 를 넘으면 넘는 만큼 **종부세**를 없앤다.
 * 재산세는 깎지 않고, 농특세는 비교 밖이다(깎고 남은 종부세의 20%). 법인 단일세율(§9②3호)은 단서로 제외.
 * 종전 지방세법 §122(재산세만의 세부담상한)나 종부세법 §15(토지)와는 다른 조문이다.
 *
 * 세션 384 주석의 「종부세(+농특세) 몫에만 적용」은 틀린 풀이였다 — §10 원문이 재산세액상당액과 종부세액상당액의
 * 「합계액」을 견준다. 작년 값은 고지서가 아니라 시행령 §5② 로 다시 계산한 값(property-tax.ts comprehensiveTaxBurdenCapBasis).
 */
export const COMPREHENSIVE_TAX_BURDEN_CAP_RATE = 1.5;

/**
 * 재산세 과세표준상한율 5% (지방세법 §110③ + 시행령 §109조의2②).
 *
 * 세션 384 신설 — 옛 "세부담상한 105/110/130%"(지방세법 §122 구간표)는 2023.3.14. 개정(법률 제19230호,
 * 시행 2024-01-01)으로 주택에서 빠지고, 과세표준상한제가 들어왔다. 과세표준상한제는 "작년 공시가격 × 올해
 * 공정시장가액비율"에 올해 과세표준의 5% 를 더한 값으로 과세표준을 제한한다(세액이 아니라 과세표준 자체를
 * 제한 — applyBracket 으로 세율을 곱하기 *전* 단계에 적용).
 * 세션 549 B50-2: 부칙 <19230> 제15조 — 2024-01-01 전에 재산세가 과세된 주택은 2028-12-31 까지 종전 §122 를
 * 따른다(원문 reviews/s549/law-jibang-buchik-19230-15.txt · law-jibang-old-122.txt). 그래서 2028년까지는
 * 옛 세부담상한(아래 oldHouseTaxBurdenCapPercent)도 계산하고 두 상한 중 세액이 낮은 쪽을 쓴다(사장님 결정 12-08).
 */
export const PROPERTY_TAX_STD_BASE_CAP_RATE = 0.05;

/** 옛 주택 세부담상한(종전 지방세법 §122)이 남는 마지막 과세연도 — 부칙 <19230> 제15조 「2028년 12월 31일까지」 */
export const OLD_HOUSE_TAX_BURDEN_CAP_LAST_YEAR = 2028;

/**
 * 옛 주택 세부담상한 비율(퍼센트 정수) — 종전 지방세법 §122(법률 제18655호 판 · 원문 law-jibang-old-122.txt).
 * 본문: 직전 연도 재산세액 상당액의 100분의 150. 단서: 주택(법인 소유 주택 제외)은 주택공시가격
 * 3억원 이하 100분의 105 · 3억원 초과 6억원 이하 100분의 110 · 6억원 초과 100분의 130.
 * 정수로 돌려주는 까닭 = 「작년 세액 × 퍼센트 ÷ 100」을 정수 곱셈으로 해 소수 오차로 1원 모자라지 않게.
 */
export function oldHouseTaxBurdenCapPercent(publishedPriceWon: number, isCorporation: boolean): number {
  if (isCorporation) return 150;
  if (publishedPriceWon <= 300_000_000) return 105;
  if (publishedPriceWon <= 600_000_000) return 110;
  return 130;
}

/**
 * 작년 재산세액(1주택 특례세율로 낸 내 몫)을 일반세율로 다시 계산 — 시행령 §118 3호 (원문 law-jibang-old-122.txt · 세션 568).
 * 올해 §111의2 특례세율이 적용되지 않으면 작년에도 적용되지 않은 것으로 보아 상당액을 낸다. 바뀌는 것은 세율뿐이고
 * 과세표준은 작년 것 그대로다(§109 공정시장가액비율은 3호 목록에 없다) → 작년 세액을 특례세율표로 거꾸로 풀어 과세표준을 구한다.
 * 누진세라 집 전체 세액으로 되돌려 풀고, 지분은 마지막에 다시 곱한다.
 * 작년에도 옛 상한에 걸린 세액이었다면 과세표준이 실제보다 조금 작게 풀린다.
 */
export function recalcPrevYearTaxAtGeneralRate(prevYearTax: number, ownershipRatio: number): number {
  const wholeTax = prevYearTax / ownershipRatio;
  // 누진세액 = 구간마다의 「과세표준 × 세율 − 누진공제」 중 큰 값 → 거꾸로 푼 과세표준은 구간마다 푼 값 중 작은 값
  const taxBase = Math.min(...PROPERTY_TAX_BRACKETS_SINGLE.map((b) => (wholeTax + b.deduction) / b.rate));
  // +1e-6 = 소수 오차로 1원 모자라는 것 보정(property-tax.ts 의 내 몫 재산세와 같은 꼴)
  const generalWhole = Math.floor(applyBracket(taxBase, PROPERTY_TAX_BRACKETS_GENERAL).tax + 1e-6);
  return Math.floor(generalWhole * ownershipRatio + 1e-6);
}

/**
 * 재산세 과세표준상한 적용 (지방세법 §110③ + 시행령 §109의2) — 작년 공시가격이 있을 때만 활성화.
 * 과세표준상한액 = 직전 연도 과세표준 상당액 + 올해 과세표준 × 5%
 *   - 직전 연도 과세표준 상당액 = 작년 시가표준액(공시가격) × 과세기준일 현재(올해) 공정시장가액비율 (시행령 §109의2①)
 *   - 올해 과세표준 = §110① 로 올해 공시가격에서 낸 값(상한 적용 전)
 * 작년 공시가격이 없으면(신축) 시행령이 올해 시가표준액으로 대신하라 하므로 상한액 > 올해 과세표준 → 걸리지 않는다.
 * 1주택 비율(43·44·45%) 구간: §109의2①·§109①2 로 확인 — 과세기준일 현재 비율(올해 공시가격으로 고른 올해 비율)을 호출처가 넘긴다.
 * @returns cap 적용 후 과세표준, 실제 cap 발동 여부
 */
export function applyPropertyTaxBaseCap(
  currentTaxBase: number,
  prevYearPublishedPriceWon: number | undefined,
  fairMarketRatio: number,
): { cappedBase: number; wasCapped: boolean } {
  if (prevYearPublishedPriceWon === undefined || prevYearPublishedPriceWon <= 0) {
    return { cappedBase: currentTaxBase, wasCapped: false };
  }
  const capBase = Math.floor(prevYearPublishedPriceWon * fairMarketRatio)
    + Math.floor(currentTaxBase * PROPERTY_TAX_STD_BASE_CAP_RATE);
  if (currentTaxBase <= capBase) {
    return { cappedBase: currentTaxBase, wasCapped: false };
  }
  return { cappedBase: capBase, wasCapped: true };
}

// ===== 헬퍼 함수 =====

export function applyBracket(taxBase: number, brackets: TaxBracket[]): { tax: number; rate: number } {
  if (taxBase <= 0) return { tax: 0, rate: 0 };
  const b = brackets.find((br) => taxBase <= br.max);
  if (!b) return { tax: 0, rate: 0 };
  return { tax: Math.max(0, taxBase * b.rate - b.deduction), rate: b.rate };
}

/**
 * 1세대1주택 재산세 공정시장가액비율 (지방세법 시행령 §109).
 * 시가표준액 = 공시가격 (지방세법 §4 + 시행령 §109).
 * 9억 초과 1주택도 45% 적용 (한도 없음 — LBOX 직접 검증).
 */
export function singleHouseFairMarketRatio(publishedPriceWon: number): number {
  if (publishedPriceWon <= 300_000_000) return SINGLE_HOUSE_FMR_3E;       // 3억 이하 43%
  if (publishedPriceWon <= 600_000_000) return SINGLE_HOUSE_FMR_6E;       // 6억 이하 44%
  return SINGLE_HOUSE_FMR_OVER;                                            // 6억 초과 45%
}

/** 공제할 재산세액 ⑧ 의 고정 세율 0.4% (종부세법 시행규칙 별지 제35호서식 작성방법 6) */
export const PROPERTY_TAX_CREDIT_NUMERATOR_RATE = 0.004;

/**
 * 종부세 공제할 재산세액 (이중과세 방지) — 종부세법 시행령 §4의3 ①.
 *
 * 식 (종부세법 시행규칙 별지 제35호서식 「공제할 재산세액」 작성방법 6·7, 세션 533 정정):
 *   ⑩ 공제할 재산세액 = floor(⑦ × ⑧ / ⑨)
 *   ⑦ = 내게 부과된 주택분 재산세 (공동명의면 집 전체 재산세 × 내 지분 · 과세표준 상한 반영 뒤)
 *   ⑧ = (내 몫 공시가격 − 공제금액) × 종부세 공정비율 × 재산세 공정비율 × 0.4%
 *       (작성방법 6 — 구간을 다시 고르지 않고 0.4% 한 가지만 곱한다)
 *   ⑨ = 내 몫 공시가격 × 재산세 공정비율 에 재산세 표준세율표를 적용하고 누진공제까지 뺀 세액
 *       (작성방법 7 — 「세율 − 누진공제」, applyBracket 과 같은 계산)
 *   공제금액 = 1세대1주택 12억 / 일반 9억 / 법인 단일세율 0 (법인은 서식 글자에 없어 공제금액을 그대로 쓴 추론)
 *
 * 옛 풀이(세션 384~532)가 틀린 까닭: 국세청 안내의 「구간세율로 적용하지 않고 표준세율만」은 ⑧ 을
 * 0.4% 한 가지로 계산하라는 뜻인데, 이를 ⑨ 에까지 넓혀 누진공제를 빼지 않았고 ⑧ 에는 거꾸로
 * 구간 세율을 골랐다(두 군데 모두 서식과 다름).
 *
 * 특례주택(법 §8④)을 함께 가진 1세대1주택자 (세션 604): 집마다 재산세 공정비율이 다르다(첫 집 43~45% · 특례주택 60%).
 *   ⑧·⑨ 의 「공시가격 × 재산세 공정비율」을 Σ(공시가격 × 그 집 비율) = propertyBaseSum 으로 쓴다.
 *   서식에는 비율이 섞일 때의 글이 없어 홈택스 모의계산으로 가렸다: 18억(45%) + 특례주택 3억(60%) → 880,679 (2026년 귀속 · 2027-01-02).
 *
 * ⑨ ≤ 0 이면 0 반환(정상 입력에선 도달하지 않는 방어).
 */
export function comprehensivePropertyTaxCredit(args: {
  publishedPriceWon: number;      // 내 몫 공시가격 합 (공동명의면 집 전체 × 지분 · 특례주택이 있으면 더한 값)
  comprehensiveDeduction: number; // 1주택 12억 / 일반 9억 / 법인 0
  comprehensiveFmRatio: number;   // 종부세 공정시장가액비율 (현재 0.60)
  propertyFmRatio: number;        // 재산세 공정시장가액비율 (1주택 차등 0.43~0.45 또는 일반 0.60)
  propertyTax: number;            // ⑦ 내게 부과된 재산세 (내 몫)
  propertyBaseSum?: number;       // Σ(공시가격 × 그 집의 재산세 공정비율) — 집마다 비율이 다를 때만. 없으면 propertyFmRatio 하나로 계산
}): number {
  const { publishedPriceWon, comprehensiveDeduction, comprehensiveFmRatio, propertyTax } = args;
  const propertyBaseSum = args.propertyBaseSum ?? publishedPriceWon * args.propertyFmRatio;
  const propertyFmRatio = args.propertyBaseSum === undefined ? args.propertyFmRatio : propertyBaseSum / publishedPriceWon;

  // ⑧ 분자: 종부세 과세표준 부분의 재산세 상당액 (0.4% 고정)
  const numerator = Math.max(0, publishedPriceWon - comprehensiveDeduction) * comprehensiveFmRatio * propertyFmRatio
    * PROPERTY_TAX_CREDIT_NUMERATOR_RATE;

  // ⑨ 분모: 내 몫 주택의 재산세 상당액 (표준세율표 · 누진공제 차감)
  const denominator = applyBracket(propertyBaseSum, PROPERTY_TAX_BRACKETS_GENERAL).tax;

  if (denominator <= 0) return 0;
  return Math.floor((propertyTax * numerator) / denominator);
}

/** 1세대1주택 연령 세액공제율 (60세 20% / 65세 30% / 70세+ 40%) */
export function ageDeductionRate(ageYears: number): number {
  if (ageYears >= 70) return 0.40;
  if (ageYears >= 65) return 0.30;
  if (ageYears >= 60) return 0.20;
  return 0;
}

/** 1세대1주택 보유 세액공제율 (5년 20% / 10년 40% / 15년+ 50%) */
export function holdDeductionRate(holdYears: number): number {
  if (holdYears >= 15) return 0.50;
  if (holdYears >= 10) return 0.40;
  if (holdYears >= 5)  return 0.20;
  return 0;
}

/** 합산 세액공제율 (한도 80%) */
export function totalCreditRate(ageYears: number, holdYears: number): number {
  return Math.min(MAX_TOTAL_CREDIT, ageDeductionRate(ageYears) + holdDeductionRate(holdYears));
}
