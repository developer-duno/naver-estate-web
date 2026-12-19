/**
 * 보유세(재산세 + 종합부동산세) 계산기 진입점.
 * 1년 보유세 = 재산세 + 종부세 - 공제할 재산세액(이중과세 방지, comprehensivePropertyTaxCredit
 * 로 실제 산정 — 세션 384: "단순화로 0 가정"이던 옛 주석은 v3-A ② 구현 이후 stale, 정정).
 * 손님 상담용 추정치이며 정밀 세무신고 대체 아님.
 * 권위 출처: 국세청 PDF 16개 + 지방세법(§111·§111의2·시행령 §109·§110③) + 종부세법(§8·§9·
 * 시행령 §4의3) + 합산배제 + 세율표. 조문별 상세는 property-tax-brackets.ts 참조.
 */

import { validateAmount } from "./brokerage";
import { normalizeInput } from "./property-tax-rules";
import {
  type PropertyTaxInput, type PropertyTaxResult, type PropertyTaxNoticeKey, type ComprehensiveTaxBurdenCapBasis,
  EMPTY_PROPERTY_TAX_RESULT,
} from "./property-tax-types";
import {
  PROPERTY_TAX_BRACKETS_SINGLE, PROPERTY_TAX_BRACKETS_GENERAL,
  COMPREHENSIVE_BRACKETS_2, COMPREHENSIVE_BRACKETS_3,
  COMPREHENSIVE_BRACKETS_CORP_2, COMPREHENSIVE_BRACKETS_CORP_3,
  applyBracket, totalCreditRate, singleHouseFairMarketRatio, comprehensivePropertyTaxCredit,
  FAIR_MARKET_RATIO, SINGLE_HOUSE_DEDUCTION, GENERAL_DEDUCTION, RURAL_TAX_RATE,
  COMPREHENSIVE_TAX_BURDEN_CAP_RATE, applyPropertyTaxBaseCap,
  OLD_HOUSE_TAX_BURDEN_CAP_LAST_YEAR, oldHouseTaxBurdenCapPercent, recalcPrevYearTaxAtGeneralRate,
} from "./property-tax-brackets";

/**
 * 종부세 세부담 상한 (종합부동산세법 §10 · 시행령 §5) — (올해 재산세 + 종부세)가 작년 총세액상당액의 150% 를 넘으면
 * 넘는 만큼 종부세를 없앤다. 재산세 자체는 깎지 않으므로, 재산세만으로 상한을 넘으면 종부세가 0 이 될 뿐이다.
 * 농특세는 비교에 넣지 않는다(깎고 남은 종부세의 20% 로 따로 낸다).
 *
 * 작년 총세액상당액(시행령 §5②) = 고지서 금액이 아니라, 올해 가진 집을 작년에도 가졌다고 보고 작년 법으로 다시 계산한 값.
 * - 재산세 과세표준상한(지방세법 §110③)과 이 상한(§10)은 빼고 센다 → 작년 칸을 모두 비워 엔진을 한 번 더 부른다(그래서 다시 부르는 일은 한 번에서 끝난다).
 * - 옛 세부담상한(종전 지방세법 §122)은 올해 재산세에는 반영하고 작년 값에서는 뺀다 — 시행령 부칙 <제35352호, 2025. 2. 28.> 제6조 ①②(2028년까지).
 * - 작년 재산세는 1주택 특례세율(지방세법 §111의2) 없이 표준세율로 센다(공정시장가액비율 43~45% 는 그대로) — 시행규칙 별지 제35호서식 부표 ⑦ 「직전연도 표준세율 재산세액」.
 *   홈택스 대조 2026-12-19(1세대1주택): 작년 7억 → 630,000(상한 945,000) · 작년 8.5억 → 900,000(상한 1,350,000).
 * - 1세대1주택자는 작년 과세기준일의 나이·보유기간 → 1 씩 뺀다(시행령 §5②2호 「직전 연도 과세기준일 현재 연령 및 주택 보유기간」).
 *   홈택스 간이계산은 작년에도 올해 나이·보유기간을 써서, 올해 막 60세·5년 같은 경계를 넘은 집은 우리보다 종부세가 적게 나온다(2026-12-19 대조) → 법 글자대로 둔다.
 * - 특례주택 평균 공시가는 작년 값 칸이 없어 올해 값을 그대로 쓴다.
 * - 2025년과 2026년은 공제액·공정시장가액비율·세율이 같아 같은 상수를 쓴다. 법이 바뀌는 해엔 작년 상수를 따로 둘 것.
 */
function comprehensiveTaxBurdenCapBasis(input: PropertyTaxInput, prevYearPublishedPriceWon: number): ComprehensiveTaxBurdenCapBasis {
  const prev = calculate({
    ...input,
    publishedPriceWon: prevYearPublishedPriceWon,
    prevYearPublishedPriceWon: undefined, prevYearPropertyTax: undefined, prevYearSingleRate: undefined,
    ageYears: Math.max(0, input.ageYears - 1),
    holdYears: Math.max(0, input.holdYears - 1),
  }, true);
  return {
    prevPropertyTax: prev.propertyTax,
    prevComprehensiveTax: prev.comprehensiveTax,
    capAmount: Math.floor((prev.propertyTax + prev.comprehensiveTax) * COMPREHENSIVE_TAX_BURDEN_CAP_RATE),
  };
}

/**
 * 보유세 계산 (재산세 + 종합부동산세 통합).
 * - 입력: 공시가격, 주택수, 1세대1주택 여부, 연령, 보유연수
 * - 출력: 재산세 / 종부세 / 합계 / 농특세 / 총 부담 / 안내문 키
 */
export function calculatePropertyTax(rawInput: PropertyTaxInput): PropertyTaxResult {
  return calculate(rawInput, false);
}

/** 계산 본체. standardRateOnly = 세부담 상한의 「작년 재산세」를 셀 때만 참 — 1주택 특례세율을 끈다(위 comprehensiveTaxBurdenCapBasis). */
function calculate(rawInput: PropertyTaxInput, standardRateOnly: boolean): PropertyTaxResult {
  // GATE 0: 입력 검증
  if (!validateAmount(rawInput.publishedPriceWon) || rawInput.publishedPriceWon === 0) {
    return EMPTY_PROPERTY_TAX_RESULT;
  }
  // GATE 0b: 정규화 (clamp + corp 강제) — Phase A-0 인프라
  const input = normalizeInput(rawInput);

  const notes: PropertyTaxNoticeKey[] = ["disclaimer"];
  // B-2 합산배제: effectiveHouses = 종부세 산정용 실효 주택 수 (재산세는 houses 그대로)
  const excludedHouses = input.excludedHouses ?? 0;
  const effectiveHousesAfterExclusion = Math.max(0, input.houses - excludedHouses);

  // 세션 113 PDF #13: 세율 적용 시 주택 수 산정 제외 — 4종 채수 합계만큼 추가 차감 (세율 분기만 영향)
  // 합산배제(B-2)와 별개 효과로 양립 가능. 합산배제는 종부세 산정 자체에서 빼지만, PDF #13은 세율 분기만.
  const ra = input.specialHousesRateApply;
  const rateApplyExclusionCount = (ra?.inheritedRA?.count ?? 0) + (ra?.unauthorizedLand?.count ?? 0) +
    (ra?.smallNewHouse?.count ?? 0) + (ra?.postCompletionUnsoldRA?.count ?? 0);
  // 세율 산정용 effectiveHouses (BRACKETS 분기 결정용) — 합산배제 + PDF #13 모두 적용
  const effectiveHouses = Math.max(0, effectiveHousesAfterExclusion - rateApplyExclusionCount);
  // normalize 에서 차단된 경우 raw input 으로 사용자 시도 감지 → 안내 push
  if (rawInput.specialHousesRateApply && !ra && rawInput.isCorporation === true) {
    notes.push("rate-apply-exclusion-corp-blocked");
  }
  if (ra && rateApplyExclusionCount > 0) {
    notes.push("rate-apply-exclusion-applied");
    // 효과 발동 판정: 원래 BRACKETS_3 진입 (effectiveHousesAfterExclusion >= 3) 였으나
    // PDF #13 적용 후 BRACKETS_2 다운판정 (effectiveHouses < 3) 시 발동
    if (effectiveHousesAfterExclusion >= 3 && effectiveHouses < 3) {
      notes.push("rate-apply-exclusion-downgraded");
    } else {
      notes.push("rate-apply-exclusion-no-effect");
    }
  }
  const isSpouseJointSingle = input.isSpouseJointSingleHouse === true; // B-5 부부 공동명의 1주택자 특례
  const isSingleProperty = input.isSingleHouseEligible && input.houses === 1;       // 재산세 1주택 특례 (특례세율 §111의2 + 차등 공정시장가액비율 §109)
  // 세션 112: 5종 특례주택 (PDF #12) — normalize 가드 통과 시점에서 specialHouses 존재 시 자격 충족 확정
  // (normalize 에서 houses=1 + isSingleHouseEligible + 비법인 가드 처리, 여기서는 합산만)
  // 카테고리 미입력 시 ?? 0 가드 (NaN 방지)
  const sh = input.specialHouses;
  const specialHousesCount = (sh?.temporary2?.count ?? 0) + (sh?.inherited?.count ?? 0) +
    (sh?.ruralLowPrice?.count ?? 0) + (sh?.populationDecline?.count ?? 0) + (sh?.postCompletionUnsold?.count ?? 0);
  // 세션 113 의미 변경: publishedTotal (합계) → publishedAverage (1주택당 평균)
  // 사용자는 카테고리당 1주택 평균 공시가만 입력 → count × 평균 자동 합산
  // count=1 케이스는 기존 합계 = 신규 평균 × 1 이라 결과 동일 (호환성 100%)
  const specialHousesPublishedTotal = (
    (sh?.temporary2?.publishedAverage ?? 0) * (sh?.temporary2?.count ?? 0) +
    (sh?.inherited?.publishedAverage ?? 0) * (sh?.inherited?.count ?? 0) +
    (sh?.ruralLowPrice?.publishedAverage ?? 0) * (sh?.ruralLowPrice?.count ?? 0) +
    (sh?.populationDecline?.publishedAverage ?? 0) * (sh?.populationDecline?.count ?? 0) +
    (sh?.postCompletionUnsold?.publishedAverage ?? 0) * (sh?.postCompletionUnsold?.count ?? 0)
  ) * 10000; // 만원→원
  const isSingleSpecialHouseEligible = !isSpouseJointSingle && specialHousesCount > 0; // B-5 우선: 부부 공동명의 시 안분 비활성
  // B-3 공동명의: 입력 공시가격 = 집 한 채 전체. ratio 는 종부세 진입값(effectivePublished)과
  // 재산세 내 몫(1단계 끝 propertyTax = 집 전체 재산세 × ratio) 모두에 적용한다(세션 533 사장님 결정 「전부 내 몫으로」).
  // B-5 특례 적용 시: 1인 합산 납세 → ratio=1 강제 (인별 과세 우회), ownership-applied 미푸시
  const ownershipRatio = isSpouseJointSingle ? 1 : (input.ownershipRatio ?? 1);
  const effectivePublished = input.publishedPriceWon * ownershipRatio;
  // 세션 535: 같은 세대가 함께 가진 집은 종부세 1세대1주택자가 아니다(시행령 §2의3① 「세대원 중 1명만」) → 각자 9억·세액공제 없음.
  // 재산세 1주택 특례(isSingleProperty)는 그대로 — 같은 세대 공동소유는 1개 주택으로 본다(지방세법 시행령 §110의2④ 단서).
  // 주택 수·1주택 체크는 일부러 안 본다(같은 세대 공유는 언제나 9억) — 화면은 PropertyTaxCalculator 가 2주택 이상에서 1주택 체크를 꺼서 이 조합에 못 닿는다 (세션 536)
  const sameHouseholdShared = !isSpouseJointSingle && ownershipRatio < 1 && input.coOwnerType !== "other-household";
  // 종부세 1주택 공제: 본인 단독 1세대1주택 OR 부부 공동명의 1주택 특례 OR 5종 특례주택 자격 (PDF: 1인 합산 12억)
  // 1주택 자격 판정은 합산배제(B-2) 만 적용 — PDF #13 세율 다운판정은 자격 무관 (세율 분기만 영향)
  const isSingleComprehensive = (input.isSingleHouseEligible || isSpouseJointSingle || isSingleSpecialHouseEligible) &&
    effectiveHousesAfterExclusion === 1 && !sameHouseholdShared;
  if (excludedHouses > 0) notes.push("exclusion-applied");
  if (sh) {
    if (isSingleSpecialHouseEligible) notes.push("special-houses-applied");
    else if (isSpouseJointSingle) notes.push("special-houses-spouse-joint-priority"); // B-5 우선 적용 안내
  }
  // normalize 에서 차단된 경우 raw input 으로 사용자 시도 감지 → 안내 push
  if (rawInput.specialHouses && !sh) {
    if (rawInput.isCorporation === true) notes.push("special-houses-corp-blocked");
    else if (rawInput.houses !== 1) notes.push("special-houses-multi-house-blocked");
  }

  if (isSpouseJointSingle) {
    notes.push("spouse-joint-single-house-applied");
  } else if (ownershipRatio < 1) {
    notes.push("ownership-applied");
    if (input.isSingleHouseEligible) notes.push(sameHouseholdShared ? "co-owner-same-household-9e" : "ownership-single-house-warning");
  }

  // B-4 법인: 종부세 단일세율 (2.7%/5.0%) + 공제 0원 + 1주택 공제·세액공제 자동 차단 (normalize 에서 isSingleHouseEligible=false 강제됨)
  // 세션 111: 법인 9종 일반 누진세율 특례 (PDF #14) — 카테고리 선택 시 단일세율 → 누진세율 + 공제 9억 + 세부담 상한 150%
  const isCorp = input.isCorporation === true;
  const corpCategory = input.corporationGeneralRateCategory;
  const isCorpGeneral = isCorp && corpCategory != null;
  if (isCorp) {
    notes.push(isCorpGeneral ? "corporation-general-rate-applied" : "corporation-flat-rate-applied");
    // raw 입력에 1주택 자격/연령/보유가 있었으면 차단 안내 (법인은 1세대1주택 자격 없음 — 일반세율 신청 무관)
    const hadCreditAttempt = rawInput.isSingleHouseEligible || (rawInput.ageYears ?? 0) > 0 || (rawInput.holdYears ?? 0) > 0;
    if (hadCreditAttempt) notes.push("corporation-no-credit");
  }

  // ===== 1단계: 재산세 (지방세법 §111) =====
  // v3-A ①: 1세대1주택은 시가표준액 구간별 차등 공정시장가액비율 (§109, 43~45%) 적용. 그 외는 60%.
  const propertyFairMarketRatio = isSingleProperty ? singleHouseFairMarketRatio(input.publishedPriceWon) : FAIR_MARKET_RATIO;
  notes.push(isSingleProperty ? "single-house-fair-market-ratio" : "fair-market-ratio-60");
  const rawPropertyTaxBase = Math.floor(input.publishedPriceWon * propertyFairMarketRatio);
  // 재산세 과세표준상한 (지방세법 §110③ + 시행령 §109의2) — 작년 공시가격 입력 시만 활성화 (세션 549 B50: 옛 「작년 과표 × 1.05」 → 법 식).
  // 세율을 곱하기 전 "과세표준" 단계에 적용 (재산세+종부세 150% 상한과는 별개 층위 — brackets.ts 주석 참조).
  const baseCap = applyPropertyTaxBaseCap(rawPropertyTaxBase, input.prevYearPublishedPriceWon, propertyFairMarketRatio);
  const propertyTaxBase = baseCap.cappedBase;
  notes.push(baseCap.wasCapped || input.prevYearPublishedPriceWon ? "property-tax-base-cap-applied" : "property-tax-base-cap-not-input");
  // §111의2 특례세율(SINGLE)은 "시가표준액 9억원 이하 주택에 한정" (지방세법 시행령 §110의2①).
  // FMR(§109 차등 공정시장가액비율)은 9억 초과도 45% 적용(게이트 없음)이라 별도 — 두 법령의 9억
  // 게이트가 다르므로 brackets 선택에만 게이트 적용. 9억 초과 1주택은 일반세율(GENERAL) 적용.
  const useSingleRate = !standardRateOnly && isSingleProperty && input.publishedPriceWon <= 900_000_000;
  const propertyBrackets = useSingleRate ? PROPERTY_TAX_BRACKETS_SINGLE : PROPERTY_TAX_BRACKETS_GENERAL;
  const propertyResult = applyBracket(propertyTaxBase, propertyBrackets);
  // 1주택 특례(공정비율·특례세율) 판정은 집 전체 가격 그대로, 세액에만 지분을 곱한다(지방세법 §113 ③).
  const propertyTaxWhole = Math.floor(propertyResult.tax);           // 집 한 채 전체 재산세
  // 내 몫 재산세 (지분이 없으면 같은 값) · +1e-6 = 소수 오차로 1원 모자라는 것 보정(4,770,000 × 0.41 → 1,955,700)
  let propertyTax = Math.floor(propertyTaxWhole * ownershipRatio + 1e-6);
  if (useSingleRate) notes.push("single-house-special-rate");
  // 세션 549 B50-2: 옛 주택 세부담상한 (종전 지방세법 §122 · 부칙 <19230> 제15조 — 2024 전부터 과세된 주택은 2028년까지).
  // 상당액 = 작년에 그 납세의무자에게 과세된 세액(시행령 §118 2호 가목 단서) → 손님이 넣은 작년 재산세액(고지서 · 내 몫).
  // 2024 전부터 과세된 주택인지는 손님이 그 칸을 넣었을 때만으로 본다. 과세표준상한 뒤 세액과 비교해 낮은 쪽(사장님 결정 12-08).
  // propertyTaxWhole(집 전체)은 옛 상한 전 값 그대로 — 옛 상한은 납세의무자 몫 세액끼리 견준다.
  // 세션 568: 작년엔 특례세율 · 올해는 일반세율이면 작년 세액을 일반세율로 다시 계산한 값이 상당액(시행령 §118 3호).
  // 올해 9억 초과로 일반세율이 된 집은 고지서 세액 그대로(같은 조 4호).
  let oldCapApplied = false;
  let prevYearTaxRecalc: PropertyTaxResult["prevYearTaxRecalc"];
  if ((input.taxYear ?? 2026) <= OLD_HOUSE_TAX_BURDEN_CAP_LAST_YEAR) { // 기본 = 이 계산기 기준 연도 2026
    const prevTax = input.prevYearPropertyTax;
    if (prevTax !== undefined && prevTax > 0) {
      if (input.prevYearSingleRate && !useSingleRate && input.publishedPriceWon <= 900_000_000) {
        prevYearTaxRecalc = { from: prevTax, to: recalcPrevYearTaxAtGeneralRate(prevTax, ownershipRatio) };
      }
      const oldCapTax = Math.floor(((prevYearTaxRecalc?.to ?? prevTax) * oldHouseTaxBurdenCapPercent(input.publishedPriceWon, isCorp)) / 100);
      if (propertyTax > oldCapTax) { propertyTax = oldCapTax; oldCapApplied = true; }
      notes.push("property-tax-old-cap-applied");
      if (prevYearTaxRecalc) notes.push("property-tax-old-cap-prev-recalculated");
    } else {
      notes.push("property-tax-old-cap-not-input");
    }
  }

  // ===== 2단계: 종합부동산세 (종부세법 §8 §9) =====
  // B-4 법인: 단일세율 시 공제 0원, 일반 누진세율 신청 시 9억 (PDF #2 페이지 3 — 일반과 동일 분기)
  const comprehensiveDeduction = isCorp
    ? (isCorpGeneral ? GENERAL_DEDUCTION : 0)
    : (isSingleComprehensive ? SINGLE_HOUSE_DEDUCTION : GENERAL_DEDUCTION);
  if (!isCorp) notes.push(isSingleComprehensive ? "single-house-deduction-12e" : "general-deduction-9e");
  if (isCorpGeneral) notes.push("general-deduction-9e");

  const afterDeduction = Math.max(0, effectivePublished - comprehensiveDeduction);
  const comprehensiveTaxBase = Math.floor(afterDeduction * FAIR_MARKET_RATIO);

  // 종부세 과세표준 0 = 공제 미만 (납부 의무 없음)
  if (comprehensiveTaxBase === 0) {
    notes.push("below-comprehensive-threshold");
    // 이 분기는 올해 종부세가 0이라 종부세법 §10 상한으로 깎을 것이 없다.
    // 재산세는 이미 위 1단계에서 과세표준상한(§110③ · 시행령 §109의2)과 옛 세부담상한(2028년까지)이 반영된 propertyTax.
    notes.push("consult-experts");
    return {
      branch: isCorp ? "corporation" : "below-threshold",
      propertyTaxBase, propertyTaxWhole, propertyTax,
      comprehensiveDeduction, comprehensiveTaxBase: 0,
      comprehensiveTaxBeforeDeduction: 0, comprehensivePropertyTaxCredit: 0, comprehensiveTaxCredit: 0, comprehensiveTax: 0,
      totalTax: propertyTax, ruralTax: 0,
      grandTotal: propertyTax,
      uncappedGrandTotal: propertyTax,
      wasCapped: baseCap.wasCapped || oldCapApplied,
      comprehensiveWasCapped: false, comprehensiveCapCut: 0,
      prevYearTaxRecalc, // 공시 9억 이하에서만 생긴다 → 개인은 공제 9억 이상이라 늘 종부세가 0인 이 갈래
      effectiveRate: effectivePublished > 0 ? propertyTax / effectivePublished : 0,
      appliedRate: { property: propertyResult.rate, comprehensive: 0, propertyFairMarketRatio },
      notes,
    };
  }

  // B-2/B-4 BRACKETS 선택: 법인 단일세율 = CORP, 개인 = effectiveHouses 기준
  // 세션 111: 법인 9종 일반 누진세율 (PDF #14 페이지 2 표):
  //   - 카테고리 ① (public-charity-other): 2주택 이하 BRACKETS_2 / 3주택 이상 BRACKETS_3 (effectiveHouses 기준 — 합산배제 양립)
  //   - 카테고리 ②~⑨: BRACKETS_2 일률 (다주택 보유해도 중과 안 함)
  const comprehensiveBrackets = isCorp
    ? (isCorpGeneral
        ? (corpCategory === "public-charity-other"
            ? (effectiveHouses >= 3 ? COMPREHENSIVE_BRACKETS_3 : COMPREHENSIVE_BRACKETS_2)
            : COMPREHENSIVE_BRACKETS_2)
        : (input.houses >= 3 ? COMPREHENSIVE_BRACKETS_CORP_3 : COMPREHENSIVE_BRACKETS_CORP_2))
    : (effectiveHouses >= 3 ? COMPREHENSIVE_BRACKETS_3 : COMPREHENSIVE_BRACKETS_2);
  const compResult = applyBracket(comprehensiveTaxBase, comprehensiveBrackets);
  const comprehensiveTaxBeforeDeduction = Math.floor(compResult.tax);

  // 3주택+ 과세표준 12억 초과 중과 안내 (개인 + 법인 카테고리 ① 둘 다 BRACKETS_3 진입, effectiveHouses 기준)
  const usesHeavyBrackets = !isCorp ? (effectiveHouses >= 3) : (isCorpGeneral && corpCategory === "public-charity-other" && effectiveHouses >= 3);
  if (usesHeavyBrackets && comprehensiveTaxBase > 1_200_000_000) notes.push("multi-heavy-25e");

  // ===== 3단계: 공제할 재산세액 (종부세법 시행령 §4의3 ① · 시행규칙 별지 제35호서식) =====
  // 1주택·다주택·법인 모두 적용. ⑦ = 내 몫 재산세, 식은 brackets.ts comprehensivePropertyTaxCredit 주석.
  const propertyTaxCreditAmount = comprehensivePropertyTaxCredit({
    publishedPriceWon: effectivePublished,
    comprehensiveDeduction,
    comprehensiveFmRatio: FAIR_MARKET_RATIO,
    propertyFmRatio: propertyFairMarketRatio,
    propertyTax,
  });
  const comprehensiveTaxAfterPropertyCredit = Math.max(0, comprehensiveTaxBeforeDeduction - propertyTaxCreditAmount);
  if (propertyTaxCreditAmount > 0) notes.push("comprehensive-property-tax-credit");

  // ===== 4단계: 1세대1주택 세액공제 (개인 1주택만, 법인 차단) =====
  // 대법원 2019두39796: 세액공제는 공제할 재산세액 차감 후 종부세액 기준 (이중공제 방지).
  // 세션 112 PDF #12: 5종 특례주택 자격 시 안분 산식 적용 — "산출세액 중 특례주택을 제외한 1주택이 차지하는 부분"
  //   안분 비율 = effectivePublished / (effectivePublished + specialHousesPublishedTotal)
  //   분모 0 시 1.0 fallback (안분 비활성), 분모 단위 = 공시가 (FMR 미적용, PDF 본문 명시 부재 → mdx 면책)
  let comprehensiveTaxCredit = 0;
  if (!isCorp && isSingleComprehensive) {
    const creditRate = totalCreditRate(input.ageYears, input.holdYears);
    // 5종 특례주택 안분 (B-5 우선 시 비활성 — isSingleSpecialHouseEligible 가 false 강제됨)
    const proRationDenominator = effectivePublished + specialHousesPublishedTotal;
    const proRationRatio = (isSingleSpecialHouseEligible && proRationDenominator > 0)
      ? effectivePublished / proRationDenominator
      : 1.0;
    const taxBaseForCredit = Math.floor(comprehensiveTaxAfterPropertyCredit * proRationRatio);
    comprehensiveTaxCredit = Math.floor(taxBaseForCredit * creditRate);
    if (isSingleSpecialHouseEligible && proRationRatio < 1.0) notes.push("special-houses-credit-prorated");
    if (input.ageYears >= 60) notes.push("age-deduction-eligible");
    if (input.holdYears >= 5) {
      notes.push("hold-deduction-eligible");
      notes.push("hold-period-special-eligible"); // PDF #16 안내 (세션 115)
    }
    // PDF #16 산식 단계 가드: mode != none + 연도 입력 + 5+ 모두 충족 시만 push (외부 직접 호출 보호)
    const mode = input.holdPeriodSpecialMode ?? "none";
    const hasOrigYear = (input.originalAcquisitionYear ?? 0) > 0;
    if (mode === "planned" && input.holdYears >= 5 && hasOrigYear) {
      notes.push("hold-period-special-planned");
      notes.push("hold-period-precision-warn");
    }
    if (mode === "applied" && input.holdYears >= 5 && hasOrigYear) {
      notes.push("hold-period-special-applied");
      notes.push("hold-period-precision-warn");
    }
  }
  const uncappedComprehensiveTax = Math.max(0, comprehensiveTaxAfterPropertyCredit - comprehensiveTaxCredit);

  // ===== 5단계: 세부담 상한 150% (종부세법 §10 · 시행령 §5) =====
  // 올해 재산세는 과세표준상한·옛 세부담상한까지 반영된 내 몫 propertyTax(시행령 §5①1호 · 부칙 제35352호 제6조 ①).
  // 작년 세금은 작년 공시가격으로 다시 계산하므로 그 칸이 비면 상한을 걸지 않는다. 법인 단일세율은 §10 단서로 제외.
  const prevPublished = input.prevYearPublishedPriceWon;
  let capBasis: ComprehensiveTaxBurdenCapBasis | undefined;
  if (isCorp && !isCorpGeneral) {
    notes.push("tax-burden-cap-corp-excluded");
  } else if (prevPublished !== undefined && prevPublished > 0 && validateAmount(prevPublished)) {
    capBasis = comprehensiveTaxBurdenCapBasis(input, prevPublished);
    notes.push("tax-burden-cap-applied");
  } else {
    notes.push("tax-burden-cap-150");
  }
  const comprehensiveTax = capBasis
    ? Math.max(0, Math.min(uncappedComprehensiveTax, capBasis.capAmount - propertyTax))
    : uncappedComprehensiveTax;

  // ===== 6단계: 농어촌특별세 (상한 뒤 종부세액 × 20%) =====
  const ruralTax = Math.floor(comprehensiveTax * RURAL_TAX_RATE);
  if (ruralTax > 0) notes.push("rural-tax-20");
  notes.push("consult-experts");

  const uncappedGrandTotal = propertyTax + uncappedComprehensiveTax + Math.floor(uncappedComprehensiveTax * RURAL_TAX_RATE);
  const totalTax = propertyTax + comprehensiveTax;
  const grandTotal = totalTax + ruralTax;
  const comprehensiveCapCut = uncappedComprehensiveTax - comprehensiveTax;
  const comprehensiveWasCapped = comprehensiveCapCut > 0;

  return {
    branch: isCorp ? "corporation" : (isSingleComprehensive ? "single-house" : "multi-house"),
    propertyTaxBase, propertyTaxWhole, propertyTax,
    comprehensiveDeduction, comprehensiveTaxBase,
    comprehensiveTaxBeforeDeduction,
    comprehensivePropertyTaxCredit: propertyTaxCreditAmount,
    comprehensiveTaxCredit, comprehensiveTax,
    totalTax, ruralTax,
    grandTotal,
    uncappedGrandTotal,
    wasCapped: baseCap.wasCapped || oldCapApplied || comprehensiveWasCapped,
    comprehensiveWasCapped, comprehensiveCapCut,
    comprehensiveCapBasis: capBasis,
    effectiveRate: effectivePublished > 0 ? grandTotal / effectivePublished : 0,
    appliedRate: { property: propertyResult.rate, comprehensive: compResult.rate, propertyFairMarketRatio },
    notes,
  };
}
