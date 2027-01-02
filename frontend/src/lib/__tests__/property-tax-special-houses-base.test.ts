/**
 * 보유세 — 5종 특례주택의 공시가격과 재산세를 종부세 셈에 더한다 (세션 604 · 백로그 B143).
 *
 * 이 시험이 지키는 것:
 *   1. 과세표준 = (첫 집 내 몫 + 특례주택 공시가격 합 − 12억) × 60% — 종부세법 §8①
 *   2. 특례주택의 재산세(집마다 일반세율 · 60%)가 재산세 합계·공제할 재산세액·상한·실효세율에 들어간다
 *   3. 비율이 섞이면 공제할 재산세액은 Σ(공시가격 × 그 집 비율)로 — 시행령 §4의3① · 홈택스로 확인
 *   4. 세액공제에서 빼는 몫은 대체취득·상속·지방 저가뿐이고, 몫 = 그 집 ÷ 합산 공시가격 — 2026년 판 종부세법 §9⑦·⑨
 *   5. 첫 집의 재산세 1주택 특례는 5년 안 상속·인구감소(관심)지역 1채일 때만 남는다 — 지방세법 시행령 §110의2①
 *
 * 기대값 = 설계반 손셈(reviews/s604/report-design-b143.md · 코드와 따로 쓴 파이썬).
 * 홈택스 = 종부세 모의계산 2026년 귀속, 2027-01-02 실측(reviews/s604/report-hometax-b143.md H0~H6).
 */
import { describe, it, expect } from "vitest";
import { calculatePropertyTax } from "@/lib/property-tax";
import type { PropertyTaxInput, SpecialHousesInput } from "@/lib/property-tax-types";

const EOK = 100_000_000;

/** 1세대1주택 · 60세 · 10년(공제율 60%)이 기본. 특례주택 공시가격은 만원 */
function calc(firstHomeWon: number, specialHouses?: SpecialHousesInput, over: Partial<PropertyTaxInput> = {}) {
  return calculatePropertyTax({
    publishedPriceWon: firstHomeWon, houses: 1, isSingleHouseEligible: true,
    ageYears: 60, holdYears: 10, specialHouses, ...over,
  });
}

interface Row {
  name: string;
  firstHome: number;
  special: SpecialHousesInput;
  over?: Partial<PropertyTaxInput>;
  /** [첫 집 재산세, 특례주택 재산세, 종부세 과세표준, 산출 전, 공제할 재산세액, 세액공제, 종부세, 농특세, 총 부담] */
  want: number[];
}

const ROWS: Row[] = [
  // 홈택스 H1 전부 일치 — 비율이 섞일 때(첫 집 45% · 특례 60%) 880,679. 전부 60%면 846,367, 전부 45%면 888,685 라 식이 갈린다
  { name: "18억 + 상속 3억(5년 안)", firstHome: 18 * EOK, special: { inherited: { count: 1, publishedAverage: 30_000, within5Years: true } },
    want: [2_610_000, 270_000, 540_000_000, 3_180_000, 880_679, 1_182_507, 1_116_814, 223_362, 4_220_176] },
  // 홈택스 H2 전부 일치 — 첫 집 재산세 특례 「부」
  { name: "18억 + 일시적 3억", firstHome: 18 * EOK, special: { temporary2: { count: 1, publishedAverage: 30_000 } },
    want: [3_690_000, 270_000, 540_000_000, 3_180_000, 1_163_755, 1_036_926, 979_319, 195_863, 5_135_182] },
  { name: "18억 + 상속 3억(5년 지남) = 일시적 3억과 같은 값", firstHome: 18 * EOK, special: { inherited: { count: 1, publishedAverage: 30_000, within5Years: false } },
    want: [3_690_000, 270_000, 540_000_000, 3_180_000, 1_163_755, 1_036_926, 979_319, 195_863, 5_135_182] },
  { name: "18억 + 지방 저가 3억", firstHome: 18 * EOK, special: { ruralLowPrice: { count: 1, publishedAverage: 30_000 } },
    want: [3_690_000, 270_000, 540_000_000, 3_180_000, 1_163_755, 1_036_926, 979_319, 195_863, 5_135_182] },
  { name: "18억 + 준공후미분양 5억 — 첫 집 일반세율 · 세액공제는 안 나눔", firstHome: 18 * EOK, special: { postCompletionUnsold: { count: 1, publishedAverage: 50_000 } },
    want: [3_690_000, 570_000, 660_000_000, 4_200_000, 1_379_926, 1_692_044, 1_128_030, 225_606, 5_613_636] },
  // 홈택스 H4 는 공제할 재산세액 664,865 까지 일치. 그 뒤는 홈택스에 인구감소지역을 고르는 칸이 없어 「특례주택」으로 넣으면
  // 15/19 로 나눈 값(세액공제 1,057,980 · 종부세 617,155)이 나온다 → 2026년 판 §9⑦ 글자대로 안 나눈 설계 값을 쓴다
  { name: "15억 + 인구감소지역 4억 · 65세 15년", firstHome: 15 * EOK, special: { populationDecline: { count: 1, publishedAverage: 40_000 } }, over: { ageYears: 65, holdYears: 15 },
    want: [2_070_000, 420_000, 420_000_000, 2_340_000, 664_865, 1_340_108, 335_027, 67_005, 2_892_032] },
  { name: "20억 + 상속 2채 × 2억 · 70세 5년 — 재산세는 한 채 15만 × 2", firstHome: 20 * EOK, special: { inherited: { count: 2, publishedAverage: 20_000 } }, over: { ageYears: 70, holdYears: 5 },
    want: [2_970_000, 300_000, 720_000_000, 4_800_000, 1_138_259, 1_830_870, 1_830_871, 366_174, 5_467_045] },
  // 섞인 경우: §9⑦ 「산출된 세액에서 … 산출세액(공시가격합계액으로 안분하여 계산한 금액)을 제외한 금액」 — 합계액은 합산한 집 전부라
  // 비율 = (24억 − 3억) ÷ 24억. 옛 기대값 1,906,971(= 18 ÷ 21)은 인구감소지역 집을 합계액에서 빠뜨린 값이었다
  { name: "18억 + 상속 3억 + 인구감소지역 3억 — 둘 다 빠지는 종류라 첫 집 특례 유지, 몫을 빼는 것은 상속만", firstHome: 18 * EOK,
    special: { inherited: { count: 1, publishedAverage: 30_000 }, populationDecline: { count: 1, publishedAverage: 30_000 } },
    want: [2_610_000, 540_000, 720_000_000, 4_800_000, 1_092_000, 1_946_700, 1_761_300, 352_260, 5_263_560] },
  // 마지막 검산(reviews/s604/review-rv1-b143-tax.md)의 예 — 비율 19 ÷ 22
  { name: "15억 + 상속 3억 + 인구감소지역 4억 · 65세 15년", firstHome: 15 * EOK,
    special: { inherited: { count: 1, publishedAverage: 30_000 }, populationDecline: { count: 1, publishedAverage: 40_000 } }, over: { ageYears: 65, holdYears: 15 },
    want: [2_070_000, 690_000, 600_000_000, 3_600_000, 879_185, 1_879_835, 840_980, 168_196, 3_769_176] },
  { name: "12억 + 일시적 5억 + 준공후미분양 6억 · 70세 10년 — 비율 18 ÷ 23", firstHome: 12 * EOK,
    special: { temporary2: { count: 1, publishedAverage: 50_000 }, postCompletionUnsold: { count: 1, publishedAverage: 60_000 } }, over: { ageYears: 70, holdYears: 10 },
    want: [2_250_000, 1_380_000, 660_000_000, 4_200_000, 1_175_852, 1_893_379, 1_130_769, 226_153, 4_986_922] },
  { name: "18억 + 상속 3억 + 일시적 3억 — 하나라도 다른 종류면 첫 집 일반세율", firstHome: 18 * EOK,
    special: { inherited: { count: 1, publishedAverage: 30_000 }, temporary2: { count: 1, publishedAverage: 30_000 } },
    want: [3_690_000, 540_000, 720_000_000, 4_800_000, 1_424_842, 1_518_820, 1_856_338, 371_267, 6_457_605] },
  { name: "30억 × 내 지분 50%(다른 세대) + 지방 저가 3억 — 합산 15억 + 3억", firstHome: 30 * EOK, special: { ruralLowPrice: { count: 1, publishedAverage: 30_000 } },
    over: { ownershipRatio: 0.5, coOwnerType: "other-household" },
    want: [3_285_000, 270_000, 360_000_000, 1_920_000, 832_390, 543_804, 543_806, 108_761, 4_207_567] },
  // 경계: 합산 12억 · 첫 집 9억
  { name: "9억 + 상속 3억 = 12억 딱 → 종부세 0 · 첫 집 특례세율", firstHome: 9 * EOK, special: { inherited: { count: 1, publishedAverage: 30_000 } },
    want: [787_500, 270_000, 0, 0, 0, 0, 0, 0, 1_057_500] },
  { name: "9억 + 상속 3억 1만 원 = 12억 바로 위", firstHome: 9 * EOK, special: { inherited: { count: 1, publishedAverage: 30_001 } },
    want: [787_500, 270_015, 6_000, 30, 7, 10, 13, 2, 1_057_530] },
  // 홈택스 H6 은 첫 집 재산세를 일반세율(990,000)로 세어 종부세 11,840 — 홈택스 모의계산이 9억 이하 특례세율(지방세법 §111의2)을 안 쓰는 것이라 우리 값을 둔다
  { name: "9억 + 상속 3.1억 = 12.1억", firstHome: 9 * EOK, special: { inherited: { count: 1, publishedAverage: 31_000 } },
    want: [787_500, 285_000, 6_000_000, 30_000, 7_250, 10_152, 12_598, 2_519, 1_087_617] },
  { name: "첫 집 9억 바로 위(9억 1만) + 상속 2억 9,999만 → 첫 집 일반세율 · 45%", firstHome: 900_010_000, special: { inherited: { count: 1, publishedAverage: 29_999 } },
    want: [990_018, 269_985, 0, 0, 0, 0, 0, 0, 1_260_003] },
  { name: "9억 + 일시적 3억 → 첫 집 특례세율이 빠진다", firstHome: 9 * EOK, special: { temporary2: { count: 1, publishedAverage: 30_000 } },
    want: [1_530_000, 270_000, 0, 0, 0, 0, 0, 0, 1_800_000] },
  // 9억 × 60% = 5.4억 → 일반세율 1,530,000. 특례세율이 남으면 1,260,000, 45%가 남으면 990,000 이라 둘 다 갈린다
  { name: "9억 + 상속 3억(5년 지남) → 첫 집이 일반세율 · 60%", firstHome: 9 * EOK, special: { inherited: { count: 1, publishedAverage: 30_000, within5Years: false } },
    want: [1_530_000, 270_000, 0, 0, 0, 0, 0, 0, 1_800_000] },
];

describe("5종 특례주택 — 공시가격 합산 · 재산세 · 세액공제 나눔", () => {
  it.each(ROWS)("$name", ({ firstHome, special, over, want }) => {
    const r = calc(firstHome, special, over);
    const specialTax = r.specialHousesPropertyTax ?? NaN;
    expect([
      r.propertyTax - specialTax, specialTax, r.comprehensiveTaxBase, r.comprehensiveTaxBeforeDeduction,
      r.comprehensivePropertyTaxCredit, r.comprehensiveTaxCredit, r.comprehensiveTax, r.ruralTax, r.grandTotal,
    ]).toEqual(want);
  });

  // 홈택스 H0: 종부세 508,801 — 홈택스가 공제할 재산세액을 647,999 로 먼저 버려 1원 차이(백로그 B52)
  it("특례주택이 없으면 옛 값 그대로이고 특례주택 재산세 칸이 없다 (18억)", () => {
    const r = calc(18 * EOK);
    expect([r.propertyTax, r.comprehensiveTaxBase, r.comprehensivePropertyTaxCredit, r.comprehensiveTaxCredit, r.comprehensiveTax, r.grandTotal])
      .toEqual([2_610_000, 360_000_000, 648_000, 763_200, 508_800, 3_220_560]);
    expect(r.specialHousesPropertyTax).toBeUndefined();
  });

  it("상속받은 지 5년이 안 됐는지 안 적으면 5년 안으로 본다", () => {
    const blank = calc(18 * EOK, { inherited: { count: 1, publishedAverage: 30_000 } });
    expect(blank).toEqual(calc(18 * EOK, { inherited: { count: 1, publishedAverage: 30_000, within5Years: true } }));
    expect(blank.propertyTax).toBe(2_880_000);
  });

  it("실효세율은 첫 집과 특례주택의 공시가격 합으로 나눈다 (종부세가 있을 때와 없을 때)", () => {
    const inherited = { inherited: { count: 1, publishedAverage: 30_000 } };
    expect(calc(18 * EOK, inherited).effectiveRate).toBeCloseTo(4_220_176 / (21 * EOK), 12);
    expect(calc(9 * EOK, inherited).effectiveRate).toBeCloseTo(1_057_500 / (12 * EOK), 12);
  });

  // 작년 10억(59세·9년): 재산세 1,170,000 + 270,000 · 종부세 178,865 → 상한 floor(1,618,865 × 1.5) = 2,428,297
  // 올해 첫 집 재산세는 과세표준상한(4.5억 + 4,050만)으로 1,332,000 → 종부세 = 2,428,297 − 1,602,000
  it("150% 상한은 올해와 작년 모두 특례주택의 재산세와 종부세를 넣고 견준다", () => {
    const r = calc(18 * EOK, { inherited: { count: 1, publishedAverage: 30_000 } }, { prevYearPublishedPriceWon: 10 * EOK });
    expect(r.propertyTax).toBe(1_602_000);
    expect(r.comprehensiveCapBasis).toEqual({ prevPropertyTax: 1_440_000, prevComprehensiveTax: 178_865, capAmount: 2_428_297 });
    expect(r.comprehensiveTax).toBe(826_297);
    expect(r.comprehensiveCapCut).toBe(1_306_632 - 826_297);
    expect(r.grandTotal).toBe(2_593_556);
  });

  it("부부 공동명의 특례를 켜면 특례주택은 지금처럼 셈에 넣지 않는다", () => {
    const couple = { isSpouseJointSingleHouse: true };
    const r = calc(20 * EOK, { temporary2: { count: 1, publishedAverage: 50_000 } }, couple);
    const without = calc(20 * EOK, undefined, couple);
    expect(r.grandTotal).toBe(without.grandTotal);
    expect(r.propertyTax).toBe(2_970_000);
    expect(r.specialHousesPropertyTax).toBeUndefined();
  });
});

// 법은 한 채만 인정한다 — 종부세법 시행령 §4의2① 「다른 1주택」·③ 「1주택」 · 조특법 §71의2② 「1채」. 화면은 1채까지만 고르게 한다
// 그래도 2채가 들어오면 숫자가 깨지지 않는 것만 본다(금액은 정답이 아니라서 적지 않는다)
it.each(["temporary2", "ruralLowPrice", "populationDecline"] as const)("한 채만 되는 종류에 2채가 들어와도 깨지지 않는다 — %s", (key) => {
  const r = calc(18 * EOK, { [key]: { count: 2, publishedAverage: 30_000 } });
  for (const won of [r.propertyTax, r.comprehensiveTaxCredit, r.comprehensiveTax, r.grandTotal]) expect(Number.isSafeInteger(won) && won > 0).toBe(true);
  expect(r.specialHousesPropertyTax).toBe(540_000);
  // 재산세 집 수에서 빠지는 인구감소지역 집은 「1개의 주택」뿐(지방세법 시행령 §110의2①11호) → 둘째 집 때문에 첫 집은 일반세율
  expect(r.notes).toContain("special-houses-property-tax-general");
});

describe("5종 특례주택 — 안내", () => {
  it("상한을 셈했고 특례주택 공시가격이 있을 때만 「작년 공시가격이 올해와 같다고 보았다」고 알린다", () => {
    const inherited = { inherited: { count: 1, publishedAverage: 30_000 } };
    const prev = { prevYearPublishedPriceWon: 10 * EOK };
    const told = (special?: SpecialHousesInput, over?: Partial<PropertyTaxInput>, firstHome = 18 * EOK) =>
      calc(firstHome, special, over).notes.includes("tax-burden-cap-special-houses-same-price");
    expect(told(inherited, prev)).toBe(true);
    expect(told(inherited)).toBe(false); // 작년 값이 없어 상한을 안 셈
    expect(told(undefined, prev)).toBe(false);
    expect(told({ inherited: { count: 1, publishedAverage: 0 } }, prev)).toBe(false);
    expect(told(inherited, { ...prev, isSpouseJointSingleHouse: true })).toBe(false); // 부부 특례면 특례주택을 셈에 안 넣는다
    expect(told(inherited, { prevYearPublishedPriceWon: 8 * EOK }, 9 * EOK)).toBe(false); // 종부세가 0 이라 상한을 안 셈
  });

  it("채수만 있고 공시가격이 0 이면 경고 — 계산은 첫 집만 (18억 + 상속 1채)", () => {
    const r = calc(18 * EOK, { inherited: { count: 1, publishedAverage: 0 } });
    expect(r.notes).toContain("special-houses-price-missing");
    expect([r.propertyTax, r.specialHousesPropertyTax, r.comprehensiveTax, r.grandTotal]).toEqual([2_610_000, 0, 508_800, 3_220_560]);
    expect(calc(18 * EOK, { inherited: { count: 1, publishedAverage: 1 } }).notes).not.toContain("special-houses-price-missing");
  });

  it("첫 집의 재산세 1주택 혜택이 빠졌을 때만 알린다", () => {
    const entry = { count: 1, publishedAverage: 30_000 };
    const told = (special?: SpecialHousesInput) => calc(18 * EOK, special).notes.includes("special-houses-property-tax-general");
    expect([told({ temporary2: entry }), told({ ruralLowPrice: entry }), told({ postCompletionUnsold: entry }),
      told({ inherited: { ...entry, within5Years: false } })]).toEqual([true, true, true, true]);
    expect([told(), told({ inherited: entry }), told({ inherited: { ...entry, count: 3 } }), told({ populationDecline: entry })]).toEqual([false, false, false, false]);
  });

  it("1주택인데 세율용 4종 채수만 있으면 그 집이 빠졌다고 알린다", () => {
    const entry = { count: 1, publishedAverage: 30_000 };
    const told = (over: Partial<PropertyTaxInput>, special?: SpecialHousesInput) =>
      calc(18 * EOK, special, over).notes.includes("rate-apply-house-not-entered");
    const inheritedRA = { specialHousesRateApply: { inheritedRA: { count: 1 } } };
    expect(told(inheritedRA)).toBe(true);
    expect(told(inheritedRA, { temporary2: entry })).toBe(true); // 다른 종류의 집이다
    expect(told({ specialHousesRateApply: { unauthorizedLand: { count: 1 } } })).toBe(true);
    expect(told({ specialHousesRateApply: { smallNewHouse: { count: 1 } } })).toBe(true);
    expect(told({ specialHousesRateApply: { postCompletionUnsoldRA: { count: 1 } } })).toBe(true);
    // 같은 집을 5종 칸에도 넣었으면 · 2주택 이상이면 · 안 넣었으면 알리지 않는다
    expect(told(inheritedRA, { inherited: entry })).toBe(false);
    expect(told({ specialHousesRateApply: { postCompletionUnsoldRA: { count: 1 } } }, { postCompletionUnsold: entry })).toBe(false);
    expect(told({ ...inheritedRA, houses: 3, isSingleHouseEligible: false })).toBe(false);
    // 부부 공동명의 특례 — 세율용 칸만 있으면 알리고, 5종도 있으면 「부부 특례를 먼저」 안내 하나로 알린다
    const spouse = { ...inheritedRA, isSpouseJointSingleHouse: true };
    expect(calc(18 * EOK, undefined, spouse).notes).toContain("spouse-joint-single-house-applied");
    expect(told(spouse)).toBe(true);
    expect(told(spouse, { temporary2: entry })).toBe(false);
    expect(calc(18 * EOK, { temporary2: entry }, spouse).notes).toContain("special-houses-spouse-joint-priority");
    expect(told({})).toBe(false);
  });
});

describe("「함께 가진 집의 몫을 뺀 세액공제」 안내는 받을 공제가 있을 때만", () => {
  const inherited: SpecialHousesInput = { inherited: { count: 1, publishedAverage: 30_000, within5Years: true } };

  it("45세 · 4년 보유 — 세액공제가 0원이면 안내도 없다", () => {
    const r = calc(18 * EOK, inherited, { ageYears: 45, holdYears: 4 });
    expect(r.comprehensiveTaxCredit).toBe(0);
    expect(r.comprehensiveTax).toBeGreaterThan(0);
    expect(r.notes).not.toContain("special-houses-credit-prorated");
  });

  it("나이나 보유기간 하나만 맞아도 안내가 뜬다", () => {
    for (const over of [{ ageYears: 60, holdYears: 4 }, { ageYears: 45, holdYears: 5 }]) {
      const r = calc(18 * EOK, inherited, over);
      expect(r.comprehensiveTaxCredit).toBeGreaterThan(0);
      expect(r.notes).toContain("special-houses-credit-prorated");
    }
  });
});
