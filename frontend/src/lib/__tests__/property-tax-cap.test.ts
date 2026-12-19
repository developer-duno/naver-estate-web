/**
 * 보유세 세부담 상한 자동 cap 테스트 (B-1a, 세션 384 근본수정).
 * 권위 출처: 종합부동산세법 §10(종부세 150%) + 지방세법 §110③(재산세 과세표준상한 5%).
 *
 * 세션 568: 옛 시험은 「150% 는 종부세+농특세 몫에만」이라는 틀린 풀이를 그대로 단언하고 있어 법 식으로 다시 세웠다.
 *   종부세법 §10: (올해 재산세 + 종부세) > (작년 재산세상당액 + 작년 종부세상당액) × 150% 이면 초과분의 종부세를 없앤다.
 *   시행령 §5②: 작년 값 = 올해 집을 작년에도 가졌다고 보고 작년 법으로 다시 계산(과세표준상한·이 상한 빼고 · 작년 나이·보유기간).
 *
 * 지방세법 §122 는 2023.3.14 개정으로 "주택의 경우 적용하지 아니한다"는 단서가 신설돼 주택 재산세에는 적용되지 않는다.
 * 재산세의 상한은 §110③ 과세표준상한제 — 단 부칙 <19230> 제15조로 2024 전부터 과세된 주택은
 * 2028년까지 종전 §122(105/110/130%)도 적용된다(세션 549 B50-2 · 맨 아래 describe).
 *
 * 세션 549 B50: 재산세 과세표준상한 식을 조문에서 다시 세움 (옛 「작년 과세표준 × 1.05」는 틀린 식이었다).
 *   §110③: 상한액 = 직전 연도 과세표준 상당액 + (과세기준일 당시 시가표준액으로 산정한 과세표준 × 상한율)
 *   시행령 §109의2①: 상당액 = 직전 연도 시가표준액(없으면 올해) × 과세기준일 현재 공정시장가액비율 · ②: 상한율 = 100분의 5
 *   → cap = floor(작년 공시 × 올해 비율) + floor(올해 과세표준 × 0.05)
 *   기대값은 python 으로 따로 계산(세율표: 일반 3억 초과 0.4% − 63만, 특례 6천만 이하 0.05%).
 *
 * 케이스 설계:
 * - 작년 공시가격 미입력 → 150% 상한 미적용, notes 에 "tax-burden-cap-150" · 입력 → 걸리든 아니든 "tax-burden-cap-applied"
 * - prevYearPublishedPriceWon 미입력 → 재산세 cap 미적용, notes 에 "property-tax-base-cap-not-input"
 * - prevYearPublishedPriceWon 입력 + 재산세 과세표준 > cap → cap 발동 (세율 곱하기 전 단계)
 * - below-threshold 분기(올해 종부세 0)에서는 재산세 과세표준상한만 유효, 150% 상한으로 깎을 종부세가 없음
 */

import { describe, it, expect } from "vitest";
import { calculatePropertyTax } from "@/lib/property-tax";
import type { PropertyTaxInput } from "@/lib/property-tax-types";

function buildInput(over: Partial<PropertyTaxInput>): PropertyTaxInput {
  return {
    publishedPriceWon: 1_500_000_000, // 1세대1주택 12억 초과 케이스 (종부세 발생)
    houses: 1,
    isSingleHouseEligible: true,
    ageYears: 0,
    holdYears: 0,
    ...over,
  };
}

// 기대값은 조문 식을 python 분수로 따로 계산했다(엔진 값을 옮긴 것이 아님).
//   상한액 = (작년 재산세 + 작년 종부세) × 1.5 · 종부세' = max(0, min(종부세, 상한액 − 올해 재산세)) · 농특세 = 종부세' × 20%
// 식 풀이 예 — 1주택 14억 → 18억(45세·3년):
//   작년 재산세 = 14억 × 45% × 0.4% − 63만 = 1,890,000 · 작년 종부세 = (14억 − 12억) × 60% × 0.5% − 공제할 재산세 216,000 = 384,000
//   상한액 = 2,274,000 × 1.5 = 3,411,000 · 올해 재산세 = (14억 × 45% + 8.1억 × 5%) × 0.4% − 63만 = 2,052,000
//   종부세' = 3,411,000 − 2,052,000 = 1,359,000 (깎기 전 1,410,538) · 농특세 271,800 · 합 3,682,800
// 홈택스 대조 2026-12-19(간이세액계산 · 우리 재산세를 「실제재산세」 칸에 넣음): 14억 → 18억 · 12억 → 16억 · 20억 → 30억(1주택 아님) ·
//   지분 50% 28억 → 44억 = 종부세 1원 이내 · 농특세 같음 · 7억 → 13억 · 8.5억 → 14억(작년 재산세는 특례세율 없이 표준세율) = 같음. 나이·보유 경계 두 줄(14억 → 22억)만 갈림 — 까닭은 그 줄 주석.
// 1주택 14억 → 18억 · 12억 → 16억 · 2주택 20억 → 30억은 블로그(property-tax-guide · property-tax-tool-guide)의 예시 숫자이기도 하다.
const E = 100_000_000; // 1억
describe("재산세 + 종부세 세부담 상한 150% (종부세법 §10 · 시행령 §5)", () => {
  it.each([
    // [이름, 올해 공시, 작년 공시, 주택 수, 1주택, 나이, 보유, 작년 재산세, 작년 종부세, 상한액, 올해 재산세, 종부세, 농특세, 합계, 깎기 전 합계]
    ["1주택 14억 → 18억 걸림", 18 * E, 14 * E, 1, true, 45, 3, 1_890_000, 384_000, 3_411_000, 2_052_000, 1_359_000, 271_800, 3_682_800, 3_744_645],
    // 작년 종부세가 0(공제 12억 이하)이던 집도 재산세 1,530,000 × 1.5 = 2,295,000 에 걸린다
    ["1주택 12억 → 16억 · 작년 종부세 0 인데 걸림", 16 * E, 12 * E, 1, true, 45, 3, 1_530_000, 0, 2_295_000, 1_674_000, 621_000, 124_200, 2_419_200, 2_728_310],
    ["1주택 10억 → 14억 안 걸림", 14 * E, 10 * E, 1, true, 45, 3, 1_170_000, 0, 1_755_000, 1_296_000, 451_886, 90_377, 1_838_263, 1_838_263],
    ["2주택 20억 → 30억 걸림", 30 * E, 20 * E, 2, false, 0, 0, 4_170_000, 2_616_000, 10_179_000, 4_530_000, 5_649_000, 1_129_800, 11_308_800, 14_483_950],
    ["2주택 14억 → 18억 안 걸림", 18 * E, 14 * E, 2, false, 0, 0, 2_730_000, 780_000, 5_265_000, 2_946_000, 2_145_308, 429_061, 5_520_369, 5_520_369],
    // 작년 9억 이하라도 작년 재산세는 표준세율(서식 부표 ⑦): 7억 × 45% × 0.4% − 63만 = 630,000 (특례세율이면 472,500 → 종부세가 0 이 되는 옛 결함)
    ["1주택 7억 → 13억 · 작년 재산세는 표준세율", 13 * E, 7 * E, 1, true, 45, 3, 630_000, 0, 945_000, 747_000, 198_000, 39_600, 984_600, 1_050_386],
    ["1주택 8.5억 → 14억 · 작년 재산세는 표준세율", 14 * E, 8.5 * E, 1, true, 45, 3, 900_000, 0, 1_350_000, 1_026_000, 324_000, 64_800, 1_414_800, 1_605_291],
    // 특례세율 경계(9억) 양옆: 작년 값이 이어진다 — 4.05억 × 0.4% − 63만 = 990,000 · 405,004,500 × 0.4% − 63만 = 990,018
    ["1주택 9억 → 14억 · 경계", 14 * E, 9 * E, 1, true, 45, 3, 990_000, 0, 1_485_000, 1_116_000, 369_000, 73_800, 1_558_800, 1_682_949],
    ["1주택 9억 1만원 → 14억 · 경계 바로 위", 14 * E, 900_010_000, 1, true, 45, 3, 990_018, 0, 1_485_027, 1_116_018, 369_009, 73_801, 1_558_828, 1_682_965],
    // 재산세만으로 상한을 넘는다: 작년 8,600만 × 0.15% − 3만 = 99,000 → 148,500 < 올해 (9,000만 + 3,600만) × 0.15% − 3만 = 159,000 → 종부세만 0
    ["1주택 2억 → 16억 · 재산세만으로 상한 초과", 16 * E, 2 * E, 1, true, 45, 3, 99_000, 0, 148_500, 159_000, 0, 0, 159_000, 1_562_366],
    // 올해 60세(공제 20%)라도 작년엔 59세라 공제가 없다 → 작년 종부세 1,896,000 (1 을 안 빼면 1,516,800)
    ["1주택 20억 → 30억 · 올해 60세(작년 59세)", 30 * E, 20 * E, 1, true, 60, 3, 2_970_000, 1_896_000, 7_299_000, 3_240_000, 4_059_000, 811_800, 8_110_800, 10_036_366],
    ["1주택 20억 → 30억 · 올해 보유 5년(작년 4년)", 30 * E, 20 * E, 1, true, 45, 5, 2_970_000, 1_896_000, 7_299_000, 3_240_000, 4_059_000, 811_800, 8_110_800, 10_036_366],
    // 홈택스는 작년에도 올해 나이·보유기간을 써서 종부세 1,207,801(작년 384,000 × 80% = 307,200 기준). 시행령 §5②2호는 작년 과세기준일 것이라 1,323,000 이 맞다
    ["1주택 14억 → 22억 · 올해 60세(홈택스와 갈림)", 22 * E, 14 * E, 1, true, 60, 3, 1_890_000, 384_000, 3_411_000, 2_088_000, 1_323_000, 264_600, 3_675_600, 4_893_898],
    ["1주택 14억 → 22억 · 올해 보유 5년(홈택스와 갈림)", 22 * E, 14 * E, 1, true, 45, 5, 1_890_000, 384_000, 3_411_000, 2_088_000, 1_323_000, 264_600, 3_675_600, 4_893_898],
    // 경계를 안 넘으면 작년에도 같은 공제율: 66세·11년 = 30% + 40% = 70% → 1,896,000 × 30% = 568,800
    ["1주택 20억 → 30억 · 66세·11년 걸림(공제율 그대로)", 30 * E, 20 * E, 1, true, 66, 11, 2_970_000, 568_800, 5_308_200, 3_240_000, 2_068_200, 413_640, 5_721_840, 5_788_638],
    ["1주택 18억 → 15억 · 작년이 더 높아 안 걸림", 15 * E, 18 * E, 1, true, 45, 3, 2_610_000, 1_272_000, 5_823_000, 2_070_000, 576_000, 115_200, 2_761_200, 2_761_200],
  ] as const)("%s", (_name, price, prev, houses, single, age, hold, prevProp, prevComp, capAmount, prop, comp, rural, total, uncapped) => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: price, prevYearPublishedPriceWon: prev, houses, isSingleHouseEligible: single, ageYears: age, holdYears: hold,
    }));
    expect(r.comprehensiveCapBasis).toEqual({ prevPropertyTax: prevProp, prevComprehensiveTax: prevComp, capAmount });
    expect(r.propertyTax).toBe(prop);
    expect(r.comprehensiveTax).toBe(comp);
    expect(r.ruralTax).toBe(rural);
    expect(r.totalTax).toBe(prop + comp);
    expect(r.grandTotal).toBe(total);
    expect(r.uncappedGrandTotal).toBe(uncapped);
    expect(r.comprehensiveWasCapped).toBe(total < uncapped);
    // 걸리든 아니든 「견줬다」 안내
    expect(r.notes).toContain("tax-burden-cap-applied");
    expect(r.notes).not.toContain("tax-burden-cap-150");
    // 종부세가 0 이 되면 「농특세 20%」 안내도 없다
    expect(r.notes.includes("rural-tax-20")).toBe(rural > 0);
  });

  it.each([
    ["미입력", undefined], ["0", 0], ["음수", -1], ["숫자 아님", NaN], ["한도(1조) 초과", 1_000_000_000_001],
  ] as const)("작년 공시가격 %s → 상한 없음 · 미반영 안내 (종부세가 0 으로 사라지지 않는다)", (_name, prev) => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 18 * E, prevYearPublishedPriceWon: prev }));
    expect(r.comprehensiveTax).toBeGreaterThan(0);
    expect(r.grandTotal).toBe(r.uncappedGrandTotal);
    expect(r.comprehensiveWasCapped).toBe(false);
    expect(r.comprehensiveCapBasis).toBeUndefined();
    expect(r.notes).toContain("tax-burden-cap-150");
    expect(r.notes).not.toContain("tax-burden-cap-applied");
  });

  it("작년 재산세액(고지서)을 함께 넣어도 작년 총세액은 다시 계산한 값 · 올해 재산세는 옛 상한 뒤 값", () => {
    // 올해 재산세 = min(2,052,000, 140만 × 130% = 1,820,000) · 공제할 재산세 = floor(1,820,000 × 648,000 / 2,610,000) = 451,862
    // 종부세 = 1,920,000 − 451,862 = 1,468,138 ≤ 3,411,000 − 1,820,000 = 1,591,000 → 안 걸림
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 18 * E, prevYearPublishedPriceWon: 14 * E, prevYearPropertyTax: 1_400_000, taxYear: 2026,
    }));
    expect(r.propertyTax).toBe(1_820_000);
    expect(r.comprehensiveCapBasis).toEqual({ prevPropertyTax: 1_890_000, prevComprehensiveTax: 384_000, capAmount: 3_411_000 });
    expect(r.comprehensiveTax).toBe(1_468_138);
  });

  it("법인 단일세율 → §10 단서로 상한 없음 (작년 공시가격을 넣든 안 넣든 같은 안내)", () => {
    // 30억 2주택: 18억 × 2.7% = 48,600,000 · 공제할 재산세 = floor(4,530,000 × 4,320,000 / 6,570,000) = 2,978,630 → 45,621,370
    const flat = { publishedPriceWon: 30 * E, houses: 2 as const, isSingleHouseEligible: false, isCorporation: true };
    const r = calculatePropertyTax(buildInput({ ...flat, prevYearPublishedPriceWon: 20 * E }));
    expect(r.propertyTax).toBe(4_530_000);
    expect(r.comprehensiveTax).toBe(45_621_370);
    expect(r.grandTotal).toBe(r.uncappedGrandTotal);
    expect(r.comprehensiveWasCapped).toBe(false);
    expect(r.comprehensiveCapBasis).toBeUndefined();
    for (const x of [r, calculatePropertyTax(buildInput(flat))]) {
      expect(x.notes).toContain("tax-burden-cap-corp-excluded");
      expect(x.notes).not.toContain("tax-burden-cap-applied");
      expect(x.notes).not.toContain("tax-burden-cap-150");
    }
  });

  it("법인 일반 누진세율 특례 → 상한 적용 (2주택 20억 → 30억 = 개인 2주택과 같은 11,308,800)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 30 * E, prevYearPublishedPriceWon: 20 * E, houses: 2, isSingleHouseEligible: false,
      isCorporation: true, corporationGeneralRateCategory: "public-charity-other",
    }));
    expect(r.comprehensiveCapBasis?.capAmount).toBe(10_179_000);
    expect(r.grandTotal).toBe(11_308_800);
    expect(r.comprehensiveWasCapped).toBe(true);
    expect(r.notes).not.toContain("tax-burden-cap-corp-excluded");
  });

  it("부부 공동명의 1주택 특례 → 집 전체끼리 견줌 (지분 칸 50% 가 남아 있어도 14억 → 18억 = 3,682,800)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 18 * E, prevYearPublishedPriceWon: 14 * E, ageYears: 45, holdYears: 3,
      isSpouseJointSingleHouse: true, ownershipRatio: 0.5,
    }));
    expect(r.comprehensiveCapBasis).toEqual({ prevPropertyTax: 1_890_000, prevComprehensiveTax: 384_000, capAmount: 3_411_000 });
    expect(r.grandTotal).toBe(3_682_800);
  });

  it("지분 50%(같은 세대) → 내 몫끼리 견줌 · 24억 → 36억", () => {
    // 작년 내 몫: 재산세 3,690,000 ÷ 2 = 1,845,000 · 종부세(12억 − 9억) 509,295 → 상한 floor(2,354,295 × 1.5) = 3,531,442
    // 올해 내 몫 재산세 4,014,000 ÷ 2 = 2,007,000 → 종부세 1,524,442 (깎기 전 2,432,566)
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 36 * E, prevYearPublishedPriceWon: 24 * E, ageYears: 60, holdYears: 10,
      ownershipRatio: 0.5, coOwnerType: "same-household",
    }));
    expect(r.comprehensiveCapBasis).toEqual({ prevPropertyTax: 1_845_000, prevComprehensiveTax: 509_295, capAmount: 3_531_442 });
    expect(r.propertyTax).toBe(2_007_000);
    expect(r.comprehensiveTax).toBe(1_524_442);
    expect(r.ruralTax).toBe(304_888);
    expect(r.grandTotal).toBe(3_836_330);
  });

  it("지분 50%(다른 세대 · 1세대1주택 공제 12억) → 28억 → 44억 · 홈택스 대조 2026-12-19", () => {
    // 작년 내 몫: 재산세 4,410,000 ÷ 2 = 2,205,000 · 종부세(14억 − 12억) 600,000 − 252,000 = 348,000 → 상한 2,553,000 × 1.5 = 3,829,500
    // 올해 내 몫 재산세 2,403,000 → 종부세 1,426,500 (홈택스 1,426,501)
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 44 * E, prevYearPublishedPriceWon: 28 * E, ageYears: 45, holdYears: 3,
      ownershipRatio: 0.5, coOwnerType: "other-household",
    }));
    expect(r.comprehensiveCapBasis).toEqual({ prevPropertyTax: 2_205_000, prevComprehensiveTax: 348_000, capAmount: 3_829_500 });
    expect(r.propertyTax).toBe(2_403_000);
    expect(r.comprehensiveTax).toBe(1_426_500);
    expect(r.ruralTax).toBe(285_300);
    expect(r.grandTotal).toBe(4_114_800);
  });
});

describe("재산세 과세표준상한 (지방세법 §110③ + 시행령 §109의2) — 미입력/0", () => {
  it("prevYearPublishedPriceWon 미입력 → cap 미적용, notes 에 property-tax-base-cap-not-input", () => {
    const r = calculatePropertyTax(buildInput({}));
    expect(r.notes).toContain("property-tax-base-cap-not-input");
    expect(r.notes).not.toContain("property-tax-base-cap-applied");
  });

  it("prevYearPublishedPriceWon 0 → cap 미적용 (가드)", () => {
    const r = calculatePropertyTax(buildInput({ prevYearPublishedPriceWon: 0 }));
    expect(r.notes).toContain("property-tax-base-cap-not-input");
  });
});

describe("재산세 과세표준상한 — 발동 케이스 (기대값 = 조문 식 python 계산)", () => {
  it("1주택 공시 15억 · 작년 공시 14억 → 상한 663,750,000 에 걸리고 그 값에 세율 적용", () => {
    // 올해 과세표준 = floor(15억 × 45%) = 675,000,000 (6억 초과 1주택 45%)
    // cap = floor(14억 × 45%) + floor(675,000,000 × 5%) = 630,000,000 + 33,750,000 = 663,750,000 < 675,000,000 → 걸림
    // (옛 틀린 식 「× 1.05」 꼴이면 floor(630,000,000 × 1.05) = 661,500,000 — 값이 갈린다)
    const r = calculatePropertyTax(buildInput({ prevYearPublishedPriceWon: 1_400_000_000 }));
    expect(r.notes).toContain("property-tax-base-cap-applied");
    expect(r.notes).not.toContain("property-tax-base-cap-not-input");
    expect(r.propertyTaxBase).toBe(663_750_000);
    // 공시 15억(9억 초과) → §111의2 특례세율 게이트 밖이라 GENERAL 세율: 663,750,000 × 0.4% − 630,000 = 2,025,000
    expect(r.propertyTax).toBe(2_025_000);
  });

  it("작년 공시 = 올해의 95% (14.25억) → 상한 = 올해 과세표준과 같아 걸리지 않음(경계)", () => {
    // cap = floor(14.25억 × 45%) + 33,750,000 = 641,250,000 + 33,750,000 = 675,000,000 = 올해 과세표준
    const r = calculatePropertyTax(buildInput({ prevYearPublishedPriceWon: 1_425_000_000 }));
    expect(r.propertyTaxBase).toBe(675_000_000);
    expect(r.wasCapped).toBe(false);
  });

  it("작년 공시가 올해보다 높음 → cap 발동 안 함(원본 그대로)", () => {
    const r = calculatePropertyTax(buildInput({
      prevYearPublishedPriceWon: 100_000_000_000, // cap = 450억 + 33,750,000 (말도 안 되게 큼)
    }));
    expect(r.notes).toContain("property-tax-base-cap-applied");
    expect(r.propertyTaxBase).toBe(675_000_000); // floor(15e8 × 0.45), 원본 그대로
  });

  // 조사 보고(s536 report-tax-research 3절) 기대값 표 5행 — python 으로 다시 계산해 일치 확인
  it.each([
    // [이름, 공시, 작년 공시, 1주택, 과세표준, 재산세]
    // 다주택 60%: 올해 6억 · cap = 5.4억 + 3,000만 = 570,000,000 → 걸림 · 570,000,000 × 0.4% − 63만 = 1,650,000
    ["① 다주택 10억 · 작년 9억", 1_000_000_000, 900_000_000, false, 570_000_000, 1_650_000],
    // cap = 6억 + 3,000만 = 630,000,000 > 6억 → 안 걸림 · 6억 × 0.4% − 63만 = 1,770,000
    ["② 다주택 10억 · 작년 10억", 1_000_000_000, 1_000_000_000, false, 600_000_000, 1_770_000],
    // 1주택 45%: 올해 4.5억 · cap = 3.6억 + 2,250만 = 382,500,000 → 걸림 · 9억 초과라 일반세율 → 900,000
    ["③ 1주택 10억 · 작년 8억", 1_000_000_000, 800_000_000, true, 382_500_000, 900_000],
    // cap = 4.5억 + 2,250만 = 472,500,000 > 4.5억 → 안 걸림 · 4.5억 × 0.4% − 63만 = 1,170,000
    ["④ 1주택 10억 · 작년 10억", 1_000_000_000, 1_000_000_000, true, 450_000_000, 1_170_000],
    // 신축(작년 공시 없음): 시행령상 올해 시가표준액으로 대신 → cap = 3억 + 1,500만 > 3억 → 안 걸림 = 미입력과 같은 값
    ["⑤ 다주택 5억 · 작년 없음", 500_000_000, undefined, false, 300_000_000, 570_000],
  ] as const)("%s", (_name, price, prev, single, base, tax) => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: price,
      houses: single ? 1 : 2,
      isSingleHouseEligible: single,
      prevYearPublishedPriceWon: prev,
    }));
    expect(r.propertyTaxBase).toBe(base);
    expect(r.propertyTax).toBe(tax);
  });
});

describe("below-threshold 분기 (종부세 0) — 재산세 과세표준상한만 유효, 150% 상한으로 깎을 종부세 없음", () => {
  it("공시 1억 (종부세 0) — prevYearPublishedPriceWon 미입력 시 재산세 그대로", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 100_000_000 }));
    expect(r.branch).toBe("below-threshold");
    expect(r.grandTotal).toBe(r.propertyTax);
    expect(r.notes).toContain("property-tax-base-cap-not-input");
  });

  it("공시 1억 (종부세 0) — 작년 공시 9천만 입력 시 재산세 과세표준 cap 발동", () => {
    // 1주택 3억 이하 43%: 올해 과세표준 = 43,000,000
    // cap = floor(9천만 × 43%) + floor(43,000,000 × 5%) = 38,700,000 + 2,150,000 = 40,850,000 → 걸림
    // 9억 이하 특례세율 6천만 이하 0.05% → floor(40,850,000 × 0.0005) = 20,425
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 100_000_000,
      prevYearPublishedPriceWon: 90_000_000,
    }));
    expect(r.branch).toBe("below-threshold");
    expect(r.wasCapped).toBe(true);
    expect(r.propertyTaxBase).toBe(40_850_000);
    expect(r.propertyTax).toBe(20_425);
    expect(r.grandTotal).toBe(r.propertyTax);
  });

  it("공시 1억 (종부세 0) — 작년 공시 100만 → 재산세가 작년의 1.5배를 넘어도 재산세는 안 깎음 · 150% 안내 없음", () => {
    // 작년 재산세 = 43만 × 0.1%(표준세율) = 430 → 1.5배 645 · 올해 = (43만 + 4,300만 × 5%) × 0.05% = 1,290 > 645 이지만 깎을 종부세가 없다
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 100_000_000, prevYearPublishedPriceWon: 1_000_000 }));
    expect(r.propertyTax).toBe(1_290);
    expect(r.branch).toBe("below-threshold");
    expect(r.grandTotal).toBe(r.propertyTax);
    expect(r.comprehensiveCapBasis).toBeUndefined();
    expect(r.notes).not.toContain("tax-burden-cap-applied");
  });
});

// 세션 549 B50-2: 옛 주택 세부담상한 (종전 지방세법 §122 · 부칙 <19230> 제15조 — 2028년까지).
// 원문 = memory/reviews/s549/law-jibang-old-122.txt · 상당액 = 작년에 과세된 세액(시행령 §118 2호 가목 단서) = 손님이 넣는 작년 재산세액.
// 기대값은 python(scratchpad proptax/calc2.py)으로 조문 식에서 따로 계산: 재산세 = min(과세표준상한 뒤 세액, floor(작년 세액 × 구간율))
describe("옛 주택 세부담상한 — 2028년까지 두 상한 중 낮은 쪽", () => {
  it.each([
    // [이름, 공시, 1주택, 작년 공시, 작년 재산세, 과세연도, 법인, 재산세]
    // 5억 1주택 44% → 과세표준 2.2억 · 특례세율 12만 + 7천만 × 0.2% = 260,000 · 옛 상한 = 20만 × 110% = 220,000 → 낮은 쪽
    ["A 옛 상한 걸림 (5억 · 작년 20만 · 110%)", 500_000_000, true, undefined, 200_000, 2026, false, 220_000],
    // 옛 상한 = 25만 × 110% = 275,000 > 260,000 → 새 계산 그대로
    ["B 옛 상한 안 걸림 (5억 · 작년 25만)", 500_000_000, true, undefined, 250_000, 2026, false, 260_000],
    // 과세표준상한 뒤 2,025,000 · 옛 상한 = 170만 × 130% = 2,210,000 → 과세표준상한 쪽이 낮음
    ["C 과세표준상한이 더 낮음 (15억/14억 · 작년 170만)", 1_500_000_000, true, 1_400_000_000, 1_700_000, 2026, false, 2_025_000],
    // 옛 상한 = 150만 × 130% = 1,950,000 < 2,025,000 → 옛 상한 쪽이 낮음
    ["D 둘 다 걸리고 옛 상한이 낮음 (15억/14억 · 작년 150만)", 1_500_000_000, true, 1_400_000_000, 1_500_000, 2026, false, 1_950_000],
    // 부칙 제15조 「2028년 12월 31일까지」 — 2028 은 적용, 2029 는 옛 상한 없음
    ["F 2028년 → 옛 상한 적용", 500_000_000, true, undefined, 200_000, 2028, false, 220_000],
    ["E 2029년 → 옛 상한 없음", 500_000_000, true, undefined, 200_000, 2029, false, 260_000],
    // 2억 1주택 43% → 8,600만 · 3만 + 2,600만 × 0.1% = 56,000 · 옛 = 5만 × 105% = 52,500
    ["G 3억 이하 105% (2억 · 작년 5만)", 200_000_000, true, undefined, 50_000, 2026, false, 52_500],
    // 8억 1주택 45% → 3.6억 · 42만 + 6천만 × 0.35% = 630,000 · 옛 = 50만 × 130% = 650,000 → 새 계산 그대로
    ["I 6억 초과 130% (8억 · 작년 50만)", 800_000_000, true, undefined, 500_000, 2026, false, 630_000],
    // 법인 소유 주택은 종전 §122 단서 밖 → 본문 150% · 5억 60% → 3억 · 19.5만 + 1.5억 × 0.25% = 570,000 · 옛 = 30만 × 150% = 450,000
    ["H 법인 150% (5억 · 작년 30만)", 500_000_000, false, undefined, 300_000, 2026, true, 450_000],
    // 경계(종전 §122 단서 「3억원 이하」·「6억원 이하」): 정확히 3억 → 105% · 정확히 6억 → 110% (세션 549 검사관 M7·M8)
    // 3억 1주택 43% → 1.29억 · 3만 + 6,900만 × 0.1% = 99,000 · 옛 = 8만 × 105% = 84,000 (110% 면 88,000)
    ["M7 공시 정확히 3억 → 105% (작년 8만)", 300_000_000, true, undefined, 80_000, 2026, false, 84_000],
    // 6억 1주택 44% → 2.64억 · 12만 + 1.14억 × 0.2% = 348,000 · 옛 = 30만 × 110% = 330,000 (130% 면 390,000 → 안 걸림)
    ["M8 공시 정확히 6억 → 110% (작년 30만)", 600_000_000, true, undefined, 300_000, 2026, false, 330_000],
  ] as const)("%s", (_name, price, single, prevPub, prevTax, year, corp, tax) => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: price, houses: single ? 1 : 2, isSingleHouseEligible: single,
      prevYearPublishedPriceWon: prevPub, prevYearPropertyTax: prevTax, taxYear: year, isCorporation: corp,
    }));
    expect(r.propertyTax).toBe(tax);
    if (year <= 2028) expect(r.notes).toContain("property-tax-old-cap-applied");
    else expect(r.notes).not.toContain("property-tax-old-cap-applied");
  });

  it("옛 상한만 걸려도 wasCapped 는 참 · 종부세 150% 표시값(comprehensiveWasCapped)은 거짓 · 합계에 반영", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 500_000_000, prevYearPropertyTax: 200_000 }));
    expect(r.branch).toBe("below-threshold");
    expect(r.wasCapped).toBe(true);
    expect(r.comprehensiveWasCapped).toBe(false);
    expect(r.grandTotal).toBe(220_000);
  });

  // 검사관 M5: 지분 공동명의는 「그 납세의무자에게 과세된 세액」(시행령 §118 2호 가목 단서) = 내 몫끼리 견준다
  // 5억 1주택 · 지분 50%: 집 전체 260,000 · 내 몫 130,000 · 옛 상한 = 작년 내 몫 × 110%
  it.each([
    ["작년 내 몫 10만 → 11만 에 걸림", 100_000, 110_000],
    ["작년 내 몫 12.5만 → 137,500 > 130,000 이라 안 걸림 (집 전체 260,000 과 견주면 걸려 버림)", 125_000, 130_000],
  ] as const)("M5 지분 50%: %s", (_name, prevTax, tax) => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 500_000_000, ownershipRatio: 0.5, prevYearPropertyTax: prevTax, taxYear: 2026,
    }));
    expect(r.propertyTaxWhole).toBe(260_000);
    expect(r.propertyTax).toBe(tax);
  });

  // 검사관 M11: 종부세 공제할 재산세액(서식 ⑦ × ⑧/⑨)의 ⑦ 은 상한 뒤 재산세 (종부세법 §9③ 괄호)
  // 15억 1주택: ⑧ 324,000 · ⑨ 2,070,000 → ⑦ 2,070,000 이면 324,000 · 옛 상한 뒤 ⑦ 1,950,000 이면 floor(1,950,000 × 324,000 / 2,070,000) = 305,217
  it("M11 옛 상한이 걸리면 종부세 공제할 재산세액도 상한 뒤 재산세로 계산", () => {
    const plain = calculatePropertyTax(buildInput({ taxYear: 2026 }));
    const capped = calculatePropertyTax(buildInput({ prevYearPropertyTax: 1_500_000, taxYear: 2026 }));
    expect(plain.propertyTax).toBe(2_070_000);
    expect(plain.comprehensivePropertyTaxCredit).toBe(324_000);
    expect(capped.propertyTax).toBe(1_950_000);
    expect(capped.comprehensivePropertyTaxCredit).toBe(305_217);
  });

  // 검사관 M4: 엔진을 직접 불러 작년 세액 0 을 넣으면 미입력과 같다 (화면은 0 을 이미 거른다)
  it("M4 작년 재산세액 0 → 미입력 취급 (옛 상한 미반영 안내 · 세액 그대로)", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 500_000_000, prevYearPropertyTax: 0, taxYear: 2026 }));
    expect(r.propertyTax).toBe(260_000);
    expect(r.notes).toContain("property-tax-old-cap-not-input");
    expect(r.notes).not.toContain("property-tax-old-cap-applied");
  });

  it("작년 재산세액 미입력 → 옛 상한 미반영 안내, 2029년엔 그 안내도 없음", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 500_000_000 }));
    expect(r.notes).toContain("property-tax-old-cap-not-input");
    expect(r.propertyTax).toBe(260_000);
    const r2029 = calculatePropertyTax(buildInput({ publishedPriceWon: 500_000_000, taxYear: 2029 }));
    expect(r2029.notes).not.toContain("property-tax-old-cap-not-input");
    expect(r2029.notes).not.toContain("property-tax-old-cap-applied");
  });
});

// 세션 568: 작년엔 1주택 특례세율 · 올해는 일반세율 → 작년 세액을 일반세율로 다시 계산해 옛 상한에 쓴다(시행령 §118 3호 · 원문 law-jibang-old-122.txt).
// 기대값은 조문 식을 python 분수로 따로 계산. 세율만 바뀌고 과세표준은 작년 것 그대로 · 올해 9억 초과면 고지서 세액 그대로(4호).
describe("작년 1주택 특례세율 → 올해 일반세율 — 작년 세액 다시 계산 (시행령 §118 3호·4호)", () => {
  const NOTE = "property-tax-old-cap-prev-recalculated";
  const run = (over: Partial<PropertyTaxInput>) => calculatePropertyTax(buildInput({ isSingleHouseEligible: false, taxYear: 2026, ...over }));

  it.each([
    // [이름, 공시, 작년 재산세, 지분, 다시 계산한 값, 재산세, 칸이 없을 때 재산세]
    // 30만 → 과세표준 2.4억 → 일반 19.5만 + 9천만 × 0.25% = 420,000 · × 110%
    ["1 5.5억 · 30만", 550_000_000, 300_000, 1, 420_000, 462_000, 330_000],
    // 내 몫 15만 ÷ 50% = 집 전체 30만 → 420,000 × 50% (내 몫을 그대로 풀면 247,500)
    ["2 5.5억 · 지분 50% · 내 몫 15만", 550_000_000, 150_000, 0.5, 210_000, 231_000, 165_000],
    ["3 3억 · 10만 · 105%", 300_000_000, 100_000, 1, 165_000, 173_250, 105_000],
    ["4 3억 · 2만 (6천만 이하 구간)", 300_000_000, 20_000, 1, 40_000, 42_000, 21_000],
    // 50만 → (50만 + 63만) ÷ 0.35% = 322,857,142.8… → × 0.4% − 63만 = 661,428 (원 미만 버림) · × 130%
    ["5 8.5억 · 50만 · 130%", 850_000_000, 500_000, 1, 661_428, 859_856, 650_000],
    ["7 안 걸림 — 올해 세금이 더 낮음 (4억 · 40만)", 400_000_000, 400_000, 1, 545_000, 420_000, 420_000],
    // 경계: 공시 정확히 9억 = 「9억원을 초과」가 아님(4호 밖) → 다시 계산
    ["9억 정확히", 900_000_000, 500_000, 1, 661_428, 859_856, 650_000],
    // 경계: 특례세율표 구간 끝 세액(과세표준 6천만 · 1.5억 · 3억)
    ["구간 끝 30,000", 300_000_000, 30_000, 1, 60_000, 63_000, 31_500],
    ["구간 끝 120,000", 300_000_000, 120_000, 1, 195_000, 204_750, 126_000],
    ["구간 끝 420,000", 550_000_000, 420_000, 1, 570_000, 627_000, 462_000],
    // 소수 오차: 보정이 없으면 다시 계산한 값이 1원 모자란다 (14% = 나누기 쪽 · 29% = 지분 곱하기 쪽)
    ["지분 14% · 내 몫 14,000", 550_000_000, 14_000, 0.14, 23_100, 25_410, 15_400],
    ["지분 29% · 내 몫 34,800", 550_000_000, 34_800, 0.29, 56_550, 62_205, 38_280],
  ] as const)("%s", (_name, price, prevTax, ratio, recalc, tax, without) => {
    const base = { publishedPriceWon: price, prevYearPropertyTax: prevTax, ownershipRatio: ratio };
    const r = run({ ...base, prevYearSingleRate: true });
    expect(r.prevYearTaxRecalc).toEqual({ from: prevTax, to: recalc });
    expect(r.propertyTax).toBe(tax);
    expect(r.notes).toContain("property-tax-old-cap-applied");
    expect(r.notes).toContain(NOTE);
    const off = run(base); // 칸을 안 주면 고지서 세액 그대로
    expect(off.propertyTax).toBe(without);
    expect(off.prevYearTaxRecalc).toBeUndefined();
    expect(off.notes).not.toContain(NOTE);
  });

  // 칸이 참이어도 다시 계산하지 않는 경우 — 칸이 없을 때와 결과 전체가 같다
  it.each([
    ["6 9.5억 · 1주택 (4호 — 고지서 세액 그대로)", { publishedPriceWon: 950_000_000, isSingleHouseEligible: true, prevYearPropertyTax: 500_000 }, 650_000],
    // 2주택이면 9억과 상관없이 특례가 빠지므로 3호로 볼 여지도 있다 — 원문 글자대로 4호로 읽은 해석(유권해석 미확인)
    ["6-2 9.5억 · 2주택 (4호로 해석)", { publishedPriceWon: 950_000_000, houses: 2, prevYearPropertyTax: 500_000 }, 650_000],
    ["9억 + 1원 (4호 경계 바로 위)", { publishedPriceWon: 900_000_001, houses: 2, prevYearPropertyTax: 500_000 }, 650_000],
    ["8 5억 · 1주택 (올해도 특례세율)", { publishedPriceWon: 500_000_000, isSingleHouseEligible: true, prevYearPropertyTax: 200_000 }, 220_000],
    // 법인: 30만 × 150% = 450,000 (다시 계산하면 630,000)
    ["9 5.5억 · 법인", { publishedPriceWon: 550_000_000, isCorporation: true, prevYearPropertyTax: 300_000 }, 450_000],
    ["10 2029년 (옛 상한 끝남)", { publishedPriceWon: 550_000_000, prevYearPropertyTax: 300_000, taxYear: 2029 }, 690_000],
    ["작년 재산세액 없음", { publishedPriceWon: 550_000_000 }, 690_000],
  ] satisfies [string, Partial<PropertyTaxInput>, number][])("%s → 칸 무시", (_name, over, tax) => {
    const r = run({ ...over, prevYearSingleRate: true });
    expect(r.propertyTax).toBe(tax);
    expect(r).toEqual(run(over));
  });

  // 과세표준상한(작년 공시가격)과 함께 넣으면 세액이 낮은 쪽을 쓴다
  it.each([
    // 4억 × 60% + 3.3억 × 5% = 2.565억 → × 0.25% − 18만 = 461,250 < 다시 계산한 상한 462,000
    ["작년 공시 4억 → 과세표준상한 쪽", 400_000_000, 461_250],
    // 5억 × 60% + 3.3억 × 5% = 3.165억 → × 0.4% − 63만 = 636,000 > 462,000
    ["작년 공시 5억 → 다시 계산한 옛 상한 쪽", 500_000_000, 462_000],
  ] as const)("%s", (_name, prevPublished, tax) => {
    const r = run({ publishedPriceWon: 550_000_000, prevYearPublishedPriceWon: prevPublished, prevYearPropertyTax: 300_000, prevYearSingleRate: true });
    expect(r.propertyTax).toBe(tax);
  });

  it("3주택 · 9억 → 합계·상한 걸림 표시에도 다시 계산한 상한이 반영된다", () => {
    const r = run({ publishedPriceWon: 900_000_000, houses: 3, prevYearPropertyTax: 500_000, prevYearSingleRate: true });
    expect(r.grandTotal).toBe(859_856);
    expect(r.wasCapped).toBe(true);
  });
});
