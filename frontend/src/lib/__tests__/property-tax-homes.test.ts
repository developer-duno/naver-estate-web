/**
 * 보유세 — 집 여러 채를 집마다 한 줄씩 (세션 569).
 *
 * 기대값은 엔진 값을 베낀 것이 아니라 아래 식을 손으로(따로 짠 분수 계산으로 한 번 더) 풀어 적었다.
 *   재산세(집마다) = 공시 × 60% → 일반세율(3억 이하 0.25% − 18만 / 3억 초과 0.4% − 63만) → 내림 → × 지분 내림 (지방세법 §111·§113②③)
 *   종부세 과세표준 = (합산배제 아닌 집의 공시 × 지분 합 − 9억) × 60% (종부세법 §8①②)
 *   공제할 재산세액 ⑩ = floor(⑦ × ⑧ / ⑨) — ⑦ 합산배제 아닌 집 재산세 합 · ⑧ 과세표준 × 60% × 0.4% · ⑨ 내 몫 공시 합 × 60% 에 세율표 한 번 (별지 35호)
 *   농특세 = floor(종부세 × 20%)
 * 집마다 가격·지분을 다르게 둔다 — 같으면 집을 뒤바꿔도 숫자가 같아 결함을 못 본다(testing.md).
 */

import { describe, it, expect } from "vitest";
import { calculatePropertyTax } from "@/lib/property-tax";
import { EMPTY_PROPERTY_TAX_RESULT } from "@/lib/property-tax-types";
import type { PropertyTaxHome, PropertyTaxInput } from "@/lib/property-tax-types";

/** 만원 단위 집 한 줄 */
function home(manwon: number, over: Partial<PropertyTaxHome> = {}): PropertyTaxHome {
  return { publishedPriceWon: manwon * 10_000, ...over };
}
function buildInput(homes: PropertyTaxHome[] | undefined, over: Partial<PropertyTaxInput> = {}): PropertyTaxInput {
  return {
    publishedPriceWon: 0, houses: 2, isSingleHouseEligible: false, ageYears: 0, holdYears: 0, taxYear: 2026,
    homes, ...over,
  };
}
const calc = (homes: PropertyTaxHome[], over: Partial<PropertyTaxInput> = {}) => calculatePropertyTax(buildInput(homes, over));
const homeTaxes = (r: ReturnType<typeof calc>) => r.homes?.map((h) => h.propertyTax);

describe("집 여러 채 — 재산세는 집마다, 종부세는 더해서", () => {
  it("7억 + 6.5억 2주택: 합계를 한 칸에 넣던 것보다 재산세가 적다", () => {
    const r = calc([home(70_000), home(65_000)]);
    // 4.2억 × 0.4% − 63만 = 1,050,000 · 3.9억 × 0.4% − 63만 = 930,000
    expect(homeTaxes(r)).toEqual([1_050_000, 930_000]);
    expect(r.propertyTax).toBe(1_980_000);
    // (13.5억 − 9억) × 60% = 2.7억 × 0.5% = 1,350,000
    expect(r.comprehensiveTaxBase).toBe(270_000_000);
    expect(r.comprehensiveTaxBeforeDeduction).toBe(1_350_000);
    // ⑩ = 1,980,000 × 648,000 / (8.1억 × 0.4% − 63만 = 2,610,000) = 491,586.2
    expect(r.comprehensivePropertyTaxCredit).toBe(491_586);
    expect(r.comprehensiveTax).toBe(858_414);
    expect(r.ruralTax).toBe(171_682);
    expect(r.grandTotal).toBe(3_010_096);
    // 실효세율 분모 = 모든 집의 내 몫 공시가격 합
    expect(r.effectiveRate).toBeCloseTo(3_010_096 / 1_350_000_000, 12);
    // 옛 길(합계 13.5억을 한 칸에) = 재산세 2,610,000 · 합계 3,452,400
    const merged = calculatePropertyTax(buildInput(undefined, { publishedPriceWon: 1_350_000_000 }));
    expect([merged.propertyTax, merged.grandTotal]).toEqual([2_610_000, 3_452_400]);
  });

  it("지분 소수 오차로 과세표준이 1원 모자라지 않고, 적용 세율은 가장 높은 집의 세율", () => {
    // 14억 4,975만 × 57% = 826,357,500 · 3억 3,117만 × 56% = 185,455,200 → (1,011,812,700 − 9억) × 60% = 67,087,620
    expect(calc([home(144_975, { ownershipRatio: 0.57 }), home(33_117, { ownershipRatio: 0.56 })]).comprehensiveTaxBase).toBe(67_087_620);
    // 2억 × 60% = 1.2억(0.15% 구간) · 7억 × 60% = 4.2억(0.4% 구간)
    expect(calc([home(20_000), home(70_000)]).appliedRate.property).toBe(0.004);
  });

  it("합산배제한 집은 재산세만 내고 종부세(과세표준·공제할 재산세)에서 빠진다", () => {
    const r = calc([home(120_000), home(70_000, { excluded: true }), home(65_000)], { houses: 3 });
    expect(homeTaxes(r)).toEqual([2_250_000, 1_050_000, 930_000]);
    expect(r.propertyTax).toBe(4_230_000);
    // (12억 + 6.5억 − 9억) × 60% = 5.7억 × 0.7% − 60만 = 3,390,000
    expect(r.comprehensiveTaxBase).toBe(570_000_000);
    expect(r.comprehensiveTaxBeforeDeduction).toBe(3_390_000);
    // ⑦ = 2,250,000 + 930,000 = 3,180,000 (합산배제 집 1,050,000 은 안 더함) × 1,368,000 / 3,810,000 = 1,141,795.2
    expect(r.comprehensivePropertyTaxCredit).toBe(1_141_795);
    expect(r.comprehensiveTax).toBe(2_248_205);
    expect(r.grandTotal).toBe(6_927_846); // 4,230,000 + 2,248,205 + 449,641
    expect(r.effectiveRate).toBeCloseTo(6_927_846 / 2_550_000_000, 12); // 분모에는 합산배제 집도 들어간다
    expect(r.notes).toContain("exclusion-applied");
  });

  it("지분은 집마다 따로 곱한다 (16억의 50% + 9억 전부)", () => {
    const r = calc([home(160_000, { ownershipRatio: 0.5 }), home(90_000)]);
    // (9.6억 × 0.4% − 63만 = 3,210,000) × 50% = 1,605,000 · 5.4억 × 0.4% − 63만 = 1,530,000
    expect(homeTaxes(r)).toEqual([1_605_000, 1_530_000]);
    // (8억 + 9억 − 9억) × 60% = 4.8억 × 0.7% − 60만 = 2,760,000
    expect(r.comprehensiveTaxBase).toBe(480_000_000);
    // 3,135,000 × 1,152,000 / (10.2억 × 0.4% − 63만 = 3,450,000) = 1,046,817.3
    expect(r.comprehensivePropertyTaxCredit).toBe(1_046_817);
    expect(r.comprehensiveTax).toBe(1_713_183);
    expect(r.grandTotal).toBe(5_190_819);
    expect(r.notes).toContain("ownership-applied");
    expect(calc([home(160_000), home(90_000)]).notes).not.toContain("ownership-applied");
  });

  it("3채 과세표준 30억(25억 초과): 중과 세율 3.0% 구간", () => {
    const r = calc([home(300_000), home(200_000), home(90_000)], { houses: 3 });
    expect(homeTaxes(r)).toEqual([6_570_000, 4_170_000, 1_530_000]);
    // (59억 − 9억) × 60% = 30억 × 3.0% − 3,940만 = 50,600,000
    expect(r.comprehensiveTaxBase).toBe(3_000_000_000);
    expect(r.comprehensiveTaxBeforeDeduction).toBe(50_600_000);
    expect(r.comprehensivePropertyTaxCredit).toBe(6_529_490); // 12,270,000 × 7,200,000 / 13,530,000
    expect(r.grandTotal).toBe(65_154_612);
    expect(r.notes).toContain("multi-heavy-25e");
  });
});

describe("집 여러 채 — 세율을 고르는 주택 수 = 줄 수 − 합산배제 − 세율 특례", () => {
  const four = [home(120_000), home(110_000), home(90_000), home(60_000)];

  it("4채 중 1채 합산배제 → 3채라 중과 세율 (주택 수 칸이 「3주택 이상」이어도 줄 수로 센다)", () => {
    const r = calc([four[0], four[1], four[2], { ...four[3], excluded: true }], { houses: 3 });
    // (32억 − 9억) × 60% = 13.8억 × 2.0% − 1,440만 = 13,200,000 (2채 세율이면 1.3% − 600만 = 11,940,000)
    expect(r.comprehensiveTaxBeforeDeduction).toBe(13_200_000);
    expect(r.grandTotal).toBe(19_175_918);
  });

  it("4채 중 2채 합산배제 → 2채라 기본 세율", () => {
    const r = calc([home(150_000), home(180_000), { ...four[2], excluded: true }, { ...four[3], excluded: true }], { houses: 3 });
    // (33억 − 9억) × 60% = 14.4억 × 1.3% − 600만 = 12,720,000 (3채 세율이면 14,400,000)
    expect(r.comprehensiveTaxBeforeDeduction).toBe(12_720_000);
    expect(r.notes).not.toContain("multi-heavy-25e");
  });

  it("세율 특례(PDF #13) 2채는 세율에서만 빠지고 과세표준에는 남는다", () => {
    const r = calc(four, { houses: 3, specialHousesRateApply: { inheritedRA: { count: 2 } } });
    // (38억 − 9억) × 60% = 17.4억 × 1.3% − 600만 = 16,620,000 / 특례가 없으면 2.0% − 1,440만 = 20,400,000
    expect(r.comprehensiveTaxBeforeDeduction).toBe(16_620_000);
    expect(calc(four, { houses: 3 }).comprehensiveTaxBeforeDeduction).toBe(20_400_000);
    expect(r.grandTotal).toBe(22_648_368);
  });

  it("모두 합산배제면 종부세 0, 재산세는 그대로", () => {
    const r = calc([home(120_000, { excluded: true }), home(110_000, { excluded: true })]);
    expect([r.comprehensiveTax, r.propertyTax, r.grandTotal]).toEqual([0, 4_260_000, 4_260_000]);
    expect(r.effectiveRate).toBeCloseTo(4_260_000 / 2_300_000_000, 12);
  });
});

describe("집 여러 채 — 작년 값으로 거는 상한", () => {
  const a = home(150_000, { prevYearPublishedPriceWon: 1_000_000_000 });
  const b = home(110_000, { prevYearPublishedPriceWon: 800_000_000 });

  it("작년 공시가격이 모두 있으면 과세표준상한(집마다) + 재산세·종부세 합계 150% 상한", () => {
    const r = calc([a, b]);
    // 집1: min(9억, 6억 + 9억×5%) = 6.45억 → 1,950,000 · 집2: min(6.6억, 4.8억 + 6.6억×5%) = 5.13억 → 1,422,000
    expect(homeTaxes(r)).toEqual([1_950_000, 1_422_000]);
    // 작년: 재산세 1,770,000 + 1,290,000 = 3,060,000 · 종부세 (18억 − 9억)×60% = 5.4억 → 3,180,000 − floor(3,060,000 × 1,296,000 / 3,690,000) = 2,105,269
    expect(r.comprehensiveCapBasis).toEqual({ prevPropertyTax: 3_060_000, prevComprehensiveTax: 2_105_269, capAmount: 7_747_903 });
    // 상한 전 종부세 6,328,582 → 7,747,903 − 3,372,000 = 4,375,903
    expect(r.comprehensiveTax).toBe(4_375_903);
    expect(r.comprehensiveCapCut).toBe(1_952_679);
    expect(r.grandTotal).toBe(8_623_083);
  });

  it("합산배제한 집은 150% 비교(올해·작년 모두)에서 빠진다 — 종부세는 위와 같고 재산세만 늘어난다", () => {
    const excluded = home(70_000, { excluded: true, prevYearPublishedPriceWon: 300_000_000 });
    const r = calc([a, excluded, b], { houses: 3 });
    // 합산배제 집 재산세 = min(4.2억, 1.8억 + 2,100만) = 2.01억 × 0.25% − 18만 = 322,500
    expect(homeTaxes(r)).toEqual([1_950_000, 322_500, 1_422_000]);
    expect(r.comprehensiveCapBasis?.capAmount).toBe(7_747_903);
    expect(r.comprehensiveTax).toBe(4_375_903);
    expect(r.grandTotal).toBe(8_945_583);
  });

  it("합산배제한 집의 작년 공시가격은 비어 있어도 상한이 걸린다", () => {
    const r = calc([a, home(70_000, { excluded: true }), b], { houses: 3 });
    expect(r.comprehensiveTax).toBe(4_375_903);
    expect(r.grandTotal).toBe(9_673_083); // 합산배제 집 재산세가 상한 없이 1,050,000
  });

  it("종부세를 매기는 집 하나라도 작년 공시가격이 비면 150% 상한은 안 걸고, 과세표준상한은 넣은 집에만 건다", () => {
    const r = calc([a, home(110_000)]);
    expect(homeTaxes(r)).toEqual([1_950_000, 2_010_000]);
    expect(r.comprehensiveCapBasis).toBeUndefined();
    expect(r.comprehensiveTax).toBe(6_072_000); // 7,800,000 − 3,960,000 × 2,448,000 / 5,610,000(=1,728,000)
    expect(r.grandTotal).toBe(11_246_400);
    expect(r.notes).toEqual(expect.arrayContaining(["tax-burden-cap-150", "property-tax-base-cap-applied", "property-tax-base-cap-not-input"]));
    expect(r.notes).not.toContain("tax-burden-cap-applied");
    expect(r.homes?.map((h) => h.hasPrevPublished)).toEqual([true, false]);
  });

  it("작년 재산세액을 넣은 집에만 옛 세부담상한 — 비율도 집마다(공시 6억 초과 130% · 6억 이하 110%)", () => {
    const r = calc([home(70_000, { prevYearPropertyTax: 700_000 }), home(50_000, { ownershipRatio: 0.5, prevYearPropertyTax: 200_000 })]);
    // 집1: min(1,050,000, 70만 × 130%) = 910,000 · 집2: min(570,000 × 50% = 285,000, 20만 × 110%) = 220,000
    expect(homeTaxes(r)).toEqual([910_000, 220_000]);
    expect(r.grandTotal).toBe(1_250_829);
  });

  it("작년 1주택 특례로 낸 집은 그 집만 일반세율로 다시 계산해 옛 상한을 정한다", () => {
    // 특례 세액 420,000 → 과표 3억(42만 + 18만)/0.2% → 일반 0.25% − 18만 = 570,000 → × 130% = 741,000
    const r = calc([home(70_000, { prevYearPropertyTax: 420_000, prevYearSingleRate: true }), home(65_000)]);
    expect(homeTaxes(r)).toEqual([741_000, 930_000]);
    expect(r.homes?.map((h) => h.prevYearTaxRecalc)).toEqual([{ from: 420_000, to: 570_000 }, undefined]);
  });
});

describe("집 여러 채 — 법인", () => {
  it("2채: 공제 없이 2.7%, 지분 칸은 쓰지 않는다", () => {
    const r = calc([home(50_000, { ownershipRatio: 0.5 }), home(30_000)], { isCorporation: true });
    expect(homeTaxes(r)).toEqual([570_000, 270_000]);
    // 8억 × 60% = 4.8억 × 2.7% = 12,960,000 − floor(840,000 × 1,152,000 / 1,290,000 = 750,139.5)
    expect(r.comprehensiveTaxBeforeDeduction).toBe(12_960_000);
    expect(r.comprehensiveTax).toBe(12_209_861);
    expect(r.grandTotal).toBe(15_491_833);
  });

  it("3채면 5.0%, 1채를 합산배제하면 2채라 2.7% (종부세법 §8② · 시행령 §4의3③)", () => {
    const three = [home(50_000), home(30_000), home(40_000)];
    expect(calc(three, { houses: 3, isCorporation: true }).grandTotal).toBe(43_298_784); // 7.2억 × 5.0% = 36,000,000
    const r = calc([three[0], three[1], { ...three[2], excluded: true }], { houses: 3, isCorporation: true });
    expect(r.comprehensiveTax).toBe(12_209_861); // 위 2채와 같음
    expect(r.grandTotal).toBe(15_911_833); // + 합산배제 집 재산세 420,000
  });
});

// 별지 35호 순서로 손으로 세운 값 (세션 569 2차) — 공시 15·12·9억, 작년 10·8·6억
describe("집 여러 채 — 일반 누진세율 특례 법인", () => {
  const prev = [1_000_000_000, 800_000_000, 600_000_000];
  const three = [150_000, 120_000, 90_000].map((m) => home(m));
  const threeWithPrev = three.map((h, i) => ({ ...h, prevYearPublishedPriceWon: prev[i] }));
  const corp = (homes: PropertyTaxHome[], category: PropertyTaxInput["corporationGeneralRateCategory"]) =>
    calc(homes, { houses: 3, isCorporation: true, corporationGeneralRateCategory: category });

  it("사회적기업은 3채여도 기본 세율, 공익법인등 ①은 3채면 중과 세율 · 둘 다 9억 공제", () => {
    // 재산세 9억·7.2억·5.4억 × 0.4% − 63만 = 2,970,000 + 2,250,000 + 1,530,000 = 6,750,000
    // 과세표준 (36억 − 9억) × 60% = 16.2억 → 기본 1.3% − 600만 = 15,060,000 · 중과 2.0% − 1,440만 = 18,000,000
    // ⑩ = 6,750,000 × (16.2억 × 60% × 0.4% = 3,888,000) / (36억 × 60% × 0.4% − 63만 = 8,010,000) = 3,276,404.4
    const social = corp(three, "social-enterprise");
    expect(social.comprehensiveTaxBase).toBe(1_620_000_000);
    expect(social.comprehensiveTaxBeforeDeduction).toBe(15_060_000);
    expect(social.comprehensivePropertyTaxCredit).toBe(3_276_404);
    expect(social.comprehensiveTax).toBe(11_783_596);
    expect(social.grandTotal).toBe(20_890_315); // 6,750,000 + 11,783,596 + 2,356,719
    const charity = corp(three, "public-charity-other");
    expect(charity.comprehensiveTaxBeforeDeduction).toBe(18_000_000);
    expect(charity.comprehensiveTax).toBe(14_723_596);
    expect(charity.grandTotal).toBe(24_418_315); // 6,750,000 + 14,723,596 + 2,944,719
  });

  it("작년 공시가격을 모두 넣으면 1.5배 상한도 걸린다 (단일세율 법인은 안 걸린다)", () => {
    const r = corp(threeWithPrev, "social-enterprise");
    // 올해 재산세 과세표준 = 작년 공시 × 60% + 올해 과세표준 × 5%: 6.45억 · 5.16억 · 3.87억 → 1,950,000 + 1,434,000 + 918,000
    expect(homeTaxes(r)).toEqual([1_950_000, 1_434_000, 918_000]);
    // 작년 재산세 1,770,000 + 1,290,000 + 810,000 = 3,870,000
    // 작년 종부세 (24억 − 9억) × 60% = 9억 × 1.0% − 240만 = 6,600,000 − (3,870,000 × 2,160,000 / 5,130,000 = 1,629,473.6) = 4,970,527
    // 1.5배 = 8,840,527 × 1.5 = 13,260,790.5
    expect(r.comprehensiveCapBasis).toEqual({ prevPropertyTax: 3_870_000, prevComprehensiveTax: 4_970_527, capAmount: 13_260_790 });
    // 상한 전 종부세 15,060,000 − (4,302,000 × 3,888,000 / 8,010,000 = 2,088,161.8) = 12,971,839 → 13,260,790 − 4,302,000 = 8,958,790
    expect(r.comprehensiveTax).toBe(8_958_790);
    expect(r.comprehensiveCapCut).toBe(4_013_049);
    expect(r.grandTotal).toBe(15_052_548); // 4,302,000 + 8,958,790 + 1,791,758
    expect(corp(threeWithPrev, undefined).comprehensiveCapBasis).toBeUndefined();
  });
});

describe("집 여러 채 — 지분 + 1.5배 상한 · 중과 경계", () => {
  it("지분은 올해와 작년에 똑같이 곱한다 (16억의 50%, 작년 10억 + 9억, 작년 6억)", () => {
    const r = calc([
      home(160_000, { ownershipRatio: 0.5, prevYearPublishedPriceWon: 1_000_000_000 }),
      home(90_000, { prevYearPublishedPriceWon: 600_000_000 }),
    ]);
    // 집1 min(9.6억, 6억 + 4,800만) = 6.48억 → 1,962,000 × 50% = 981,000 · 집2 min(5.4억, 3.6억 + 2,700만) = 3.87억 → 918,000
    expect(homeTaxes(r)).toEqual([981_000, 918_000]);
    // 작년 재산세 1,770,000 × 50% + 810,000 = 1,695,000
    // 작년 종부세 (5억 + 6억 − 9억) × 60% = 1.2억 × 0.5% = 600,000 − (1,695,000 × 288,000 / 2,010,000 = 242,865.6) = 357,135
    // 1.5배 = 2,052,135 × 1.5 = 3,078,202.5
    expect(r.comprehensiveCapBasis).toEqual({ prevPropertyTax: 1_695_000, prevComprehensiveTax: 357_135, capAmount: 3_078_202 });
    // 상한 전 (8억 + 9억 − 9억) × 60% = 4.8억 × 0.7% − 60만 = 2,760,000 − (1,899,000 × 1,152,000 / 3,450,000 = 634,100.8) = 2,125,900
    expect(r.uncappedGrandTotal).toBe(1_899_000 + 2_125_900 + 425_180);
    expect(r.comprehensiveTax).toBe(1_179_202); // 3,078,202 − 1,899,000
    expect(r.grandTotal).toBe(3_314_042); // + 농특세 235,840
  });

  it("3채 과세표준 12억까지는 1.0%, 12억을 넘으면 2.0% 구간 (2채는 1.3%)", () => {
    // (29억 − 9억) × 60% = 12억 × 1.0% − 240만 = 9,600,000
    const at = calc([home(120_000), home(100_000), home(70_000)], { houses: 3 });
    expect([at.comprehensiveTaxBase, at.appliedRate.comprehensive, at.comprehensiveTaxBeforeDeduction]).toEqual([1_200_000_000, 0.01, 9_600_000]);
    // ⑩ = 5,070,000 × 2,880,000 / (29억 × 60% × 0.4% − 63만 = 6,330,000) = 2,306,729.8
    expect(at.grandTotal).toBe(13_821_925); // 5,070,000 + 7,293,271 + 1,458,654
    // 1만원만 올려도 (29억 1만 − 9억) × 60% = 12억 6천 × 2.0% − 1,440만 = 9,600,120
    const over = calc([home(120_000), home(100_000), home(70_001)], { houses: 3 });
    expect([over.comprehensiveTaxBase, over.appliedRate.comprehensive, over.comprehensiveTaxBeforeDeduction]).toEqual([1_200_006_000, 0.02, 9_600_120]);
    expect(over.grandTotal).toBe(13_822_076);
    // 같은 과세표준이라도 2채면 1.3% − 600만 = 9,600,078
    const two = calc([home(220_000), home(70_001)]);
    expect([two.comprehensiveTaxBase, two.appliedRate.comprehensive, two.comprehensiveTaxBeforeDeduction]).toEqual([1_200_006_000, 0.013, 9_600_078]);
  });
});

describe("집 여러 채 — 입력 다루기", () => {
  it("한 채용 칸(공시가격·지분·합산배제 수·작년 값·1주택 체크·나이)에 남은 값은 계산에 새지 않는다", () => {
    const homes = [home(70_000), home(65_000)];
    const leaked = calc(homes, {
      publishedPriceWon: 3_000_000_000, ownershipRatio: 0.3, excludedHouses: 2, coOwnerType: "other-household",
      prevYearPublishedPriceWon: 100_000_000, prevYearPropertyTax: 10_000, prevYearSingleRate: true,
      isSingleHouseEligible: true, isSpouseJointSingleHouse: true, ageYears: 70, holdYears: 15,
      specialHouses: { inherited: { count: 1, publishedAverage: 10_000 } },
    });
    const clean = calc(homes);
    expect(leaked.grandTotal).toBe(3_010_096);
    expect(leaked.comprehensiveDeduction).toBe(900_000_000);
    expect(leaked.notes.filter((n) => n !== "special-houses-multi-house-blocked")).toEqual(clean.notes);
  });

  it("빈 줄(공시가격 0)은 세금 0 이지만 주택 수에는 들어간다", () => {
    const r = calc([home(300_000), home(200_000), home(0)], { houses: 3 });
    expect(homeTaxes(r)).toEqual([6_570_000, 4_170_000, 0]);
    expect(r.notes).toContain("multi-heavy-25e"); // 3채 세율
  });

  it("모두 비었거나 한 줄이라도 범위를 벗어나면 계산하지 않는다", () => {
    expect(calc([home(0), home(0)])).toBe(EMPTY_PROPERTY_TAX_RESULT);
    expect(calc([home(70_000), home(-1)])).toBe(EMPTY_PROPERTY_TAX_RESULT);
    expect(calc([home(70_000), home(NaN)])).toBe(EMPTY_PROPERTY_TAX_RESULT);
  });

  it("한 개짜리 목록은 무시하고 한 채용 칸으로 계산한다(결과에 homes 없음)", () => {
    const one = buildInput(undefined, { publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true });
    expect(calculatePropertyTax({ ...one, homes: [home(10_000)] })).toEqual(calculatePropertyTax(one));
    expect(calculatePropertyTax(one).homes).toBeUndefined();
  });

  it("같은 안내는 집이 여럿이어도 한 번만 나온다", () => {
    const r = calc([home(70_000), home(65_000), home(50_000)], { houses: 3 });
    expect(new Set(r.notes).size).toBe(r.notes.length);
  });
});
