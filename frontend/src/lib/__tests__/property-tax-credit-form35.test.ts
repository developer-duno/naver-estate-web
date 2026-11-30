/**
 * 보유세 — 공제할 재산세액(서식 식) + 공동명의 재산세 내 몫 회귀 시험 (세션 533 · 백로그 B45).
 *
 * 이 시험이 지키는 것:
 *   1. 공제할 재산세액 = floor(⑦ × ⑧ / ⑨) — 종부세법 시행규칙 별지 제35호서식 작성방법 6·7
 *      ⑧ = (내 몫 공시가격 − 공제금액) × 60% × 재산세 공정비율 × 0.4% (구간을 다시 고르지 않는다)
 *      ⑨ = 내 몫 공시가격 × 재산세 공정비율 에 표준세율표 적용 − 누진공제
 *   2. 공동명의 지분을 넣으면 재산세도 내 몫(집 전체 재산세 × 지분)이고, 공제에는 내 몫이 들어간다.
 *   3. 합계·실효세율도 내 몫 기준이다.
 * 기대값은 세법 검수반이 조문·서식 식으로 따로 계산해 맞춘 값(reviews/s533 design-b45.md §6).
 */
import { describe, it, expect } from "vitest";
import { calculatePropertyTax } from "../property-tax";
import type { PropertyTaxInput } from "../property-tax-types";

/** 연령·보유 0 인 기본 입력을 만든다 (세액공제가 끼어들지 않게) */
function makeInput(overrides: Partial<PropertyTaxInput>): PropertyTaxInput {
  return {
    publishedPriceWon: 0, houses: 1, isSingleHouseEligible: false,
    ageYears: 0, holdYears: 0,
    ...overrides,
  };
}

describe("공제할 재산세액 서식 식 + 공동명의 내 몫 — 기대값 표 네 사례", () => {
  it("S1 공시 30억 · 1채 · 1주택 체크 안 함 · 지분 50% → 재산세·공제·종부세 모두 내 몫", () => {
    const r = calculatePropertyTax(makeInput({ publishedPriceWon: 3_000_000_000, ownershipRatio: 0.5 }));
    // 집 전체 재산세 = 18억 × 0.004 − 63만 = 657만 → 내 몫 = 328.5만
    expect(r.propertyTaxWhole).toBe(6_570_000);
    expect(r.propertyTax).toBe(3_285_000);
    // 종부세 과세표준 = (15억 − 9억) × 60% = 3.6억 → 3.6e8 × 0.7% − 60만 = 192만
    expect(r.comprehensiveTaxBeforeDeduction).toBe(1_920_000);
    // ⑧ = 6억 × 0.6 × 0.6 × 0.004 = 864,000 · ⑨ = 9억 × 0.004 − 63만 = 297만
    // 공제 = floor(3,285,000 × 864,000 / 2,970,000) = 955,636
    expect(r.comprehensivePropertyTaxCredit).toBe(955_636);
    expect(r.comprehensiveTax).toBe(964_364);
    expect(r.ruralTax).toBe(192_872);
    expect(r.totalTax).toBe(3_285_000 + 964_364);
    expect(r.grandTotal).toBe(4_442_236);
    expect(r.uncappedGrandTotal).toBe(4_442_236);
    // 실효세율 분모 = 내 몫 공시가격 15억
    expect(r.effectiveRate).toBeCloseTo(4_442_236 / 1_500_000_000, 12);
  });

  it("공시 30억 · houses 2 · 지분 없음 → 공제 3,024,000", () => {
    const r = calculatePropertyTax(makeInput({ publishedPriceWon: 3_000_000_000, houses: 2 }));
    expect(r.propertyTax).toBe(6_570_000);
    expect(r.comprehensivePropertyTaxCredit).toBe(3_024_000);
    expect(r.comprehensiveTax).toBe(7_356_000);
    expect(r.ruralTax).toBe(1_471_200);
    expect(r.grandTotal).toBe(15_397_200);
  });

  it("공시 15억 · 1주택 체크 · 지분 없음 → 공제 324,000", () => {
    const r = calculatePropertyTax(makeInput({ publishedPriceWon: 1_500_000_000, isSingleHouseEligible: true }));
    expect(r.propertyTax).toBe(2_070_000);
    expect(r.comprehensivePropertyTaxCredit).toBe(324_000);
    expect(r.comprehensiveTax).toBe(576_000);
    expect(r.ruralTax).toBe(115_200);
    expect(r.grandTotal).toBe(2_761_200);
  });

  it("공시 20억 · 1주택 체크 · 지분 없음 → 공제 864,000", () => {
    const r = calculatePropertyTax(makeInput({ publishedPriceWon: 2_000_000_000, isSingleHouseEligible: true }));
    expect(r.propertyTax).toBe(2_970_000);
    expect(r.comprehensivePropertyTaxCredit).toBe(864_000);
    expect(r.comprehensiveTax).toBe(1_896_000);
    expect(r.ruralTax).toBe(379_200);
    expect(r.grandTotal).toBe(5_245_200);
  });
});

describe("공동명의 지분 — 경계", () => {
  it("지분을 안 넣은 것과 지분 1 은 결과가 같다 (집 전체 = 내 몫)", () => {
    const base = calculatePropertyTax(makeInput({ publishedPriceWon: 3_000_000_000 }));
    const one = calculatePropertyTax(makeInput({ publishedPriceWon: 3_000_000_000, ownershipRatio: 1 }));
    expect(one).toEqual(base);
    expect(base.propertyTaxWhole).toBe(base.propertyTax);
  });

  // 적대검증 🟡(세션 533): 4,770,000 × 0.41 이 소수 오차로 1,955,699.9999… 가 돼 1원 모자랐다
  it("재산세 내 몫은 소수 오차로 1원 모자라지 않는다 (0.41 · 0.29)", () => {
    // 공시 22.5억 → 13.5억 × 0.004 − 63만 = 4,770,000 → × 0.41 = 1,955,700
    const a = calculatePropertyTax(makeInput({ publishedPriceWon: 2_250_000_000, ownershipRatio: 0.41 }));
    expect(a.propertyTaxWhole).toBe(4_770_000);
    expect(a.propertyTax).toBe(1_955_700);
    // 공시 30억 → 6,570,000 × 0.29 = 1,905,300
    const b = calculatePropertyTax(makeInput({ publishedPriceWon: 3_000_000_000, ownershipRatio: 0.29 }));
    expect(b.propertyTaxWhole).toBe(6_570_000);
    expect(b.propertyTax).toBe(1_905_300);
  });

  it("과세표준 0 갈래(공시 15억 · 지분 30%) → 재산세·합계·실효세율 모두 내 몫", () => {
    const r = calculatePropertyTax(makeInput({ publishedPriceWon: 1_500_000_000, ownershipRatio: 0.3 }));
    // 내 몫 공시 4.5억 < 9억 → 종부세 없음
    expect(r.branch).toBe("below-threshold");
    expect(r.comprehensiveTax).toBe(0);
    // 집 전체 재산세 = 9억 × 0.004 − 63만 = 297만 → 내 몫 = floor(297만 × 0.3) = 891,000
    expect(r.propertyTaxWhole).toBe(2_970_000);
    expect(r.propertyTax).toBe(891_000);
    expect(r.totalTax).toBe(891_000);
    expect(r.grandTotal).toBe(891_000);
    expect(r.uncappedGrandTotal).toBe(891_000);
    expect(r.effectiveRate).toBeCloseTo(891_000 / 450_000_000, 12);
  });
});
