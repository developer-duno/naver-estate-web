/**
 * 보유세 계산기 통합 테스트.
 * 권위 출처: 국세청 종부세 PDF 16개 박제값 기반 손계산 결과와 대조.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { calculatePropertyTax } from "@/lib/property-tax";
import {
  ageDeductionRate, holdDeductionRate, totalCreditRate, singleHouseFairMarketRatio,
  COMPREHENSIVE_BRACKETS_2, COMPREHENSIVE_BRACKETS_3, COMPREHENSIVE_BRACKETS_CORP_2, COMPREHENSIVE_BRACKETS_CORP_3,
  COMPREHENSIVE_TAX_BURDEN_CAP_RATE, FAIR_MARKET_RATIO, GENERAL_DEDUCTION, MAX_TOTAL_CREDIT, PROPERTY_TAX_BRACKETS_GENERAL,
  PROPERTY_TAX_CREDIT_NUMERATOR_RATE, RURAL_TAX_RATE, SINGLE_HOUSE_DEDUCTION,
} from "@/lib/property-tax-brackets";
import type { PropertyTaxInput } from "@/lib/property-tax-types";

function buildInput(over: Partial<PropertyTaxInput>): PropertyTaxInput {
  return {
    publishedPriceWon: 0, houses: 1,
    isSingleHouseEligible: true,
    ageYears: 0, holdYears: 0,
    ...over,
  };
}

describe("calculatePropertyTax — 입력 검증", () => {
  it("공시가 0 → EMPTY (branch=empty)", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 0 }));
    expect(r.branch).toBe("empty");
    expect(r.grandTotal).toBe(0);
  });

  it("음수 → EMPTY", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: -1000 }));
    expect(r.branch).toBe("empty");
  });

  it("Infinity → EMPTY (validateAmount 1조원 한도)", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: Infinity }));
    expect(r.branch).toBe("empty");
  });
});

describe("1세대1주택 — 공제 12억 + 특례세율", () => {
  it("#1 공시 6억 (1주택, 60세 미만, 보유 0년) → 종부세 과표 0 (공제 미만)", () => {
    // 공시 6억 < 12억 공제 → 종부세 0, 재산세만
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 600_000_000 }));
    expect(r.branch).toBe("below-threshold");
    // v3-A ①: 1주택 + 6억 → 차등 공정시장가액비율 44% (3억 초과 6억 이하) 적용
    // 재산세 과표 = 6억 × 44% = 2.64억 (3억 이하 특례세율 0.2%)
    expect(r.propertyTaxBase).toBe(264_000_000);
    // 재산세 = 2.64e8 × 0.2% - 18만 = 52.8만 - 18만 = 34.8만
    expect(r.propertyTax).toBe(348_000);
    expect(r.comprehensiveTax).toBe(0);
    expect(r.notes).toContain("below-comprehensive-threshold");
    expect(r.notes).toContain("single-house-special-rate");
    expect(r.notes).toContain("single-house-deduction-12e");
    expect(r.notes).toContain("single-house-fair-market-ratio");
    expect(r.appliedRate.propertyFairMarketRatio).toBe(0.44);
  });

  it("#2 공시 15억 (1주택, 70세, 15년+ 보유) → 세액공제 80% (공제할 재산세액 차감 후 기준)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
      ageYears: 70, holdYears: 15,
    }));
    expect(r.branch).toBe("single-house");
    // 종부세 과표 = (15억 - 12억) × 60% = 1.8억 (3억 이하 0.5%)
    expect(r.comprehensiveTaxBase).toBe(180_000_000);
    // 종부세 = 1.8e8 × 0.5% = 90만
    expect(r.comprehensiveTaxBeforeDeduction).toBe(900_000);
    // 공제할 재산세액 (시행규칙 별지 제35호서식 작성방법 6·7, 세션 533 정정)
    // 9억 초과 1주택 → 재산세 GENERAL 세율 (§111의2 특례는 9억 이하 한정, 세션 292 결함 수정)
    // ⑦ 재산세 = applyBracket(6.75억, GENERAL) = 6.75e8 × 0.004 - 63만 = 207만
    // ⑧ = (15억-12억) × 60% × 45% × 0.4% = 8100만 × 0.004 = 324,000
    // ⑨ = 15억 × 45% = 6.75억 → 6.75e8 × 0.004 - 63만 = 207만 (누진공제 차감)
    // 공제 = floor(207만 × 324000 / 207만) = 324,000
    expect(r.comprehensivePropertyTaxCredit).toBe(324_000);
    // 차감 후 종부세 = 90만 - 32.4만 = 576,000
    // 세액공제 80% = 576,000 × 0.8 = 460,800 (대법원 판결 정합 — 차감 후 기준)
    expect(r.comprehensiveTaxCredit).toBe(460_800);
    // 종부세 최종 = 576,000 - 460,800 = 115,200
    expect(r.comprehensiveTax).toBe(115_200);
    expect(r.notes).toContain("age-deduction-eligible");
    expect(r.notes).toContain("hold-deduction-eligible");
    expect(r.notes).toContain("comprehensive-property-tax-credit");
  });

  it("#3 공시 20억 (1주택, 60세, 5년) → 세액공제 40% (공제할 재산세액 차감 후)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 2_000_000_000, houses: 1, isSingleHouseEligible: true,
      ageYears: 60, holdYears: 5,
    }));
    // 종부세 과표 = (20억 - 12억) × 60% = 4.8억 (6억 이하 0.7%)
    expect(r.comprehensiveTaxBase).toBe(480_000_000);
    // 종부세 = 4.8e8 × 0.7% - 60만 = 336만 - 60만 = 276만
    expect(r.comprehensiveTaxBeforeDeduction).toBe(2_760_000);
    // 9억 초과 1주택 → 재산세 GENERAL 세율 (§111의2 특례는 9억 이하 한정, 세션 292 결함 수정)
    // 서식 식(세션 533): ⑦ = ⑨ = 9억×0.004-63만 = 297만, ⑧ = (20억-12억)×0.6×0.45×0.004 = 864,000
    expect(r.comprehensivePropertyTaxCredit).toBe(864_000);
    // 차감 후 = 276만 - 86.4만 = 189.6만, 세액공제 40% = floor(1896000×0.4) = 758,400
    expect(r.comprehensiveTaxCredit).toBe(758_400);
  });
});

describe("v3-A ① 1주택 재산세 차등 공정시장가액비율 (지방세법 시행령 §109)", () => {
  it("#FMR-1 1주택 + 시가표준액 2.5억 → 43% 적용 (3억 이하 구간)", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 250_000_000 }));
    expect(r.appliedRate.propertyFairMarketRatio).toBe(0.43);
    expect(r.propertyTaxBase).toBe(107_500_000); // 2.5e8 × 0.43
    expect(r.notes).toContain("single-house-fair-market-ratio");
    expect(r.notes).not.toContain("fair-market-ratio-60");
  });

  it("#FMR-2 1주택 + 5억 → 44% 적용 (3억 초과 6억 이하)", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 500_000_000 }));
    expect(r.appliedRate.propertyFairMarketRatio).toBe(0.44);
    expect(r.propertyTaxBase).toBe(220_000_000); // 5e8 × 0.44
    expect(r.notes).toContain("single-house-fair-market-ratio");
  });

  it("#FMR-3 1주택 + 8억 → 45% 적용 (6억 초과, 9억 이하)", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 800_000_000 }));
    expect(r.appliedRate.propertyFairMarketRatio).toBe(0.45);
    expect(r.propertyTaxBase).toBe(360_000_000); // 8e8 × 0.45
    expect(r.notes).toContain("single-house-fair-market-ratio");
  });

  it("#FMR-4 1주택 + 12억 → 45% 적용 (9억 초과 한도 없음 검증)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_200_000_000, houses: 1, isSingleHouseEligible: true,
    }));
    expect(r.appliedRate.propertyFairMarketRatio).toBe(0.45);
    expect(r.propertyTaxBase).toBe(540_000_000); // 12e8 × 0.45
    expect(r.notes).toContain("single-house-fair-market-ratio");
  });

  it("#FMR-5 다주택 (houses=2) → 60% 유지 (NoticeKey 미푸시)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 600_000_000, houses: 2, isSingleHouseEligible: false,
    }));
    expect(r.appliedRate.propertyFairMarketRatio).toBe(0.6);
    expect(r.propertyTaxBase).toBe(360_000_000); // 6e8 × 0.60
    expect(r.notes).not.toContain("single-house-fair-market-ratio");
    expect(r.notes).toContain("fair-market-ratio-60");
  });
});

// 결함 수정 (세션 292): §111의2 특례세율(SINGLE)은 "시가표준액 9억원 이하 한정"
// (지방세법 시행령 §110의2①). FMR(§109 차등 공정시장가액비율)은 9억 초과도 45% 적용이라
// 두 법령의 9억 게이트가 다르므로 brackets 선택에만 게이트 적용. 9억 초과 1주택은 일반세율.
describe("v3-A ①-b 1주택 재산세 특례세율 9억 게이트 (지방세법 §111의2)", () => {
  it("1주택 공시 8억 (9억 이하) → SINGLE 특례세율 + 안내 노출 + FMR 45%", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 800_000_000, houses: 1, isSingleHouseEligible: true,
    }));
    expect(r.appliedRate.propertyFairMarketRatio).toBe(0.45); // FMR 6억 초과 45%
    // 과표 = 8억 × 45% = 3.6억 → SINGLE 3억 초과 0.35%: 3.6e8 × 0.0035 - 63만 = 63만
    expect(r.propertyTax).toBe(630_000);
    expect(r.appliedRate.property).toBe(0.0035); // SINGLE 특례세율
    expect(r.notes).toContain("single-house-special-rate");
  });

  it("1주택 공시 12억 (9억 초과) → 일반세율(GENERAL) + 특례 안내 미노출, FMR은 45% 유지", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_200_000_000, houses: 1, isSingleHouseEligible: true,
    }));
    // FMR(§109)은 9억 초과도 45% 유지 (게이트 없음) — 불변
    expect(r.appliedRate.propertyFairMarketRatio).toBe(0.45);
    // 과표 = 12억 × 45% = 5.4억 → GENERAL 3억 초과 0.4%: 5.4e8 × 0.004 - 63만 = 153만
    // (결함 시: SINGLE 0.35% = 126만 → 27만 과소산정이었음)
    expect(r.propertyTax).toBe(1_530_000);
    expect(r.appliedRate.property).toBe(0.004); // GENERAL 일반세율 (특례 아님)
    expect(r.notes).not.toContain("single-house-special-rate");
  });
});

describe("v3-A ② 종부세 공제할 재산세액 (시행령 §4의3 + 대법원 2019두39796)", () => {
  it("#CPC-1 1주택 12억 (공제 미만) → 종부세 0 → 공제할 재산세액 분기 미진입", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_200_000_000, houses: 1, isSingleHouseEligible: true,
    }));
    expect(r.branch).toBe("below-threshold");
    expect(r.comprehensiveTaxBase).toBe(0);
    expect(r.comprehensivePropertyTaxCredit).toBe(0);
    expect(r.notes).not.toContain("comprehensive-property-tax-credit");
  });

  it("#CPC-2 1주택 15억 → 공제할 재산세액 32.4만 + 세액공제 차감 후 기준 적용", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
      ageYears: 70, holdYears: 15,
    }));
    // 9억 초과 1주택 → 재산세 GENERAL 세율 (§111의2 특례는 9억 이하 한정, 세션 292 결함 수정)
    // 서식 식(세션 533) — #2 와 동일 입력, 동일 재계산 근거 참조
    expect(r.comprehensivePropertyTaxCredit).toBe(324_000);
    // 차감 후 종부세 = 90만 - 32.4만 = 57.6만, 80% 세액공제 = 460,800 (대법원 정합)
    expect(r.comprehensiveTaxCredit).toBe(460_800);
    expect(r.notes).toContain("comprehensive-property-tax-credit");
  });

  it("#CPC-3 다주택 30억 → 공제할 재산세액 적용으로 종부세 ↓", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 2, isSingleHouseEligible: false,
    }));
    expect(r.branch).toBe("multi-house");
    // 산출세액 = 1038만
    expect(r.comprehensiveTaxBeforeDeduction).toBe(10_380_000);
    // 서식 식(세션 533 — 시행규칙 별지 제35호서식 작성방법 6·7)
    // ⑦ 재산세 = applyBracket(30억×0.6=18억, GENERAL) = 18e8×0.004-63만 = 657만
    // ⑧ = (30억-9억)×0.6×0.6×0.004 = 7.56e8×0.004 = 3,024,000
    // ⑨ = applyBracket(18억, GENERAL) = 657만 (누진공제 차감)
    // 공제 = floor(657만 × 3024000/657만) = 3,024,000
    expect(r.comprehensivePropertyTaxCredit).toBe(3_024_000);
    expect(r.comprehensiveTax).toBe(7_356_000); // 1038만 - 302.4만 (다주택은 세액공제 0)
    expect(r.notes).toContain("comprehensive-property-tax-credit");
  });

  it("#CPC-4 법인 1주택 → 기준금액 0, 공시가 전체로 분자 산정", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: false,
      isCorporation: true,
    }));
    expect(r.branch).toBe("corporation");
    expect(r.comprehensiveDeduction).toBe(0); // 법인 공제 0
    // 서식 식(세션 533) — 법인은 서식 글자에 없어 공제금액 0 을 그대로 쓴다(추론)
    // ⑦ 재산세 = applyBracket(9억, GENERAL) = 9e8×0.004-63만 = 297만
    // ⑧ = (15억-0)×0.6×0.6×0.004 = 5.4e8×0.004 = 2,160,000
    // ⑨ = applyBracket(15억×0.6=9억, GENERAL) = 297만 (누진공제 차감)
    // 공제 = floor(297만 × 2160000/297만) = 2,160,000
    expect(r.comprehensivePropertyTaxCredit).toBe(2_160_000);
    expect(r.notes).toContain("comprehensive-property-tax-credit");
    expect(r.notes).toContain("corporation-flat-rate-applied");
  });

  it("#CPC-5 1주택 6억 (공제 미만) → 공제할 재산세액 0 (분기 미진입)", () => {
    // below-threshold 분기는 공제할 재산세액 산정 자체 미실행
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 600_000_000 }));
    expect(r.branch).toBe("below-threshold");
    expect(r.comprehensivePropertyTaxCredit).toBe(0);
  });
});

describe("일반(2주택+) — 공제 9억", () => {
  it("#4 공시 15억 (2주택, 1세대1주택 X) → 일반 공제 9억", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 2, isSingleHouseEligible: false,
    }));
    expect(r.branch).toBe("multi-house");
    // 종부세 과표 = (15억 - 9억) × 60% = 3.6억 (6억 이하 0.7%)
    expect(r.comprehensiveTaxBase).toBe(360_000_000);
    // 종부세 = 3.6e8 × 0.7% - 60만 = 252만 - 60만 = 192만
    expect(r.comprehensiveTaxBeforeDeduction).toBe(1_920_000);
    expect(r.comprehensiveTaxCredit).toBe(0); // 1주택 아니므로 세액공제 없음
    expect(r.notes).toContain("general-deduction-9e");
    // 재산세는 일반 세율 (0.4% 구간)
    expect(r.appliedRate.property).toBe(0.004);
  });

  it("#5 공시 30억 (3주택, 일반) — 종부세 25억 이하 중과 분기 진입", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 3, isSingleHouseEligible: false,
    }));
    // 종부세 과표 = (30억 - 9억) × 60% = 12.6억 (25억 이하 중과 2.0%)
    expect(r.comprehensiveTaxBase).toBe(1_260_000_000);
    // 종부세 = 12.6e8 × 2.0% - 1440만 = 2520만 - 1440만 = 1080만
    expect(r.comprehensiveTaxBeforeDeduction).toBe(10_800_000);
    expect(r.appliedRate.comprehensive).toBe(0.020);
    expect(r.notes).toContain("multi-heavy-25e");
  });
});

describe("농어촌특별세 + 합계", () => {
  it("종부세 발생 시 농특세 = 종부세 × 20%", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
    }));
    expect(r.ruralTax).toBe(Math.floor(r.comprehensiveTax * 0.20));
    expect(r.grandTotal).toBe(r.totalTax + r.ruralTax);
  });

  it("종부세 0이면 농특세 0", () => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 600_000_000 }));
    expect(r.ruralTax).toBe(0);
    expect(r.grandTotal).toBe(r.propertyTax);
  });

  it("totalTax = propertyTax + comprehensiveTax (세액공제 후) 정의 일치", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 2_000_000_000, houses: 1, isSingleHouseEligible: true,
      ageYears: 65, holdYears: 10,
    }));
    expect(r.totalTax).toBe(r.propertyTax + r.comprehensiveTax);
    expect(r.grandTotal).toBe(r.totalTax + r.ruralTax);
  });
});

describe("실효세율", () => {
  it("공시 대비 grandTotal 비율 = effectiveRate", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
    }));
    expect(r.effectiveRate).toBeCloseTo(r.grandTotal / 1_500_000_000, 6);
    expect(r.effectiveRate).toBeGreaterThan(0);
    expect(r.effectiveRate).toBeLessThan(0.05); // 5% 미만 sanity
  });
});

describe("B-4 법인 (isCorporation)", () => {
  // 케이스 #B4-1: 법인 2주택 단일세율 2.7%
  it("법인 2주택 → COMPREHENSIVE_BRACKETS_CORP_2 단일세율 2.7%, 공제 0", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 2, isSingleHouseEligible: false,
      isCorporation: true,
    }));
    expect(r.branch).toBe("corporation");
    // 법인 공제 0 → 과표 = 15억 × 60% = 9억
    expect(r.comprehensiveDeduction).toBe(0);
    expect(r.comprehensiveTaxBase).toBe(900_000_000);
    // 종부세 = 9억 × 2.7% = 2,430만
    expect(r.comprehensiveTaxBeforeDeduction).toBe(24_300_000);
    expect(r.appliedRate.comprehensive).toBe(0.027);
    expect(r.notes).toContain("corporation-flat-rate-applied");
  });

  // 케이스 #B4-2: 법인 3주택 이상 단일세율 5.0%
  it("법인 3주택 이상 → COMPREHENSIVE_BRACKETS_CORP_3 단일세율 5.0%", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 3, isSingleHouseEligible: false,
      isCorporation: true,
    }));
    expect(r.branch).toBe("corporation");
    // 법인 공제 0 → 과표 = 30억 × 60% = 18억
    expect(r.comprehensiveTaxBase).toBe(1_800_000_000);
    // 종부세 = 18억 × 5.0% = 9,000만
    expect(r.comprehensiveTaxBeforeDeduction).toBe(90_000_000);
    expect(r.appliedRate.comprehensive).toBe(0.050);
    expect(r.notes).not.toContain("multi-heavy-25e"); // 법인은 누진 X
  });

  // 케이스 #B4-3: 법인 + 1세대1주택 자격 시도 → 자동 차단 + warning
  it("법인 + isSingleHouseEligible=true 시도 → 공제·세액공제 차단 + corporation-no-credit warning", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
      ageYears: 70, holdYears: 15,
      isCorporation: true,
    }));
    expect(r.branch).toBe("corporation");
    // 법인 공제 0 + 세액공제 0 (eligible 자동 false 강제)
    expect(r.comprehensiveDeduction).toBe(0);
    expect(r.comprehensiveTaxCredit).toBe(0);
    expect(r.notes).toContain("corporation-flat-rate-applied");
    expect(r.notes).toContain("corporation-no-credit");
    expect(r.notes).not.toContain("single-house-deduction-12e");
    expect(r.notes).not.toContain("age-deduction-eligible");
  });

  // 케이스 #B4-4: 법인 + excludedHouses 시도 → normalize 에서 0 강제
  it("법인 + excludedHouses=2 시도 → normalize 에서 0 으로 강제", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 3, isSingleHouseEligible: false,
      isCorporation: true, excludedHouses: 2,
    }));
    expect(r.branch).toBe("corporation");
    // excluded=2 무시되므로 effectiveHouses 와 무관하게 CORP_3 사용 (houses=3)
    expect(r.appliedRate.comprehensive).toBe(0.050);
    expect(r.notes).not.toContain("exclusion-applied"); // excluded=0 강제됨
  });

  // 케이스 #B4-5: 법인 + ownershipRatio 시도 → normalize 에서 1 강제
  it("법인 + ownershipRatio=0.5 시도 → normalize 에서 1 강제", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 2, isSingleHouseEligible: false,
      isCorporation: true, ownershipRatio: 0.5,
    }));
    expect(r.branch).toBe("corporation");
    // ratio=1 강제 → effectivePublished = 15억 그대로
    expect(r.comprehensiveTaxBase).toBe(900_000_000);
    expect(r.notes).not.toContain("ownership-applied"); // ratio=1 강제됨
  });

  // 케이스 #B4-6: 법인 재산세는 일반 세율 (1세대1주택 특례 X)
  it("법인 재산세는 일반 세율 (1세대1주택 특례 차단)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
      isCorporation: true,
    }));
    // isSingleProperty 는 isSingleHouseEligible (raw=true 지만 normalize 에서 false 강제)
    expect(r.appliedRate.property).toBe(0.004); // 일반 세율 0.4%
    expect(r.notes).not.toContain("single-house-special-rate");
  });
});

describe("B-3 공동명의 (ownershipRatio)", () => {
  // 케이스 #B3-1: ratio=1.0 → no-op (기존 산식과 동일)
  it("ratio=1.0 (또는 미입력) → 기존 산식과 동일 (no-op)", () => {
    const baseR = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
    }));
    const ratioR = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true, ownershipRatio: 1,
    }));
    expect(ratioR.grandTotal).toBe(baseR.grandTotal);
    expect(ratioR.notes).not.toContain("ownership-applied");
  });

  // 케이스 #B3-2: ratio=0.5 → 종부세 진입값 절반 → 종부세 만 영향 + warning notice
  it("ratio=0.5 + 1세대1주택 (함께 가진 사람 미입력 = 같은 세대) → 종부세 진입값 절반 + co-owner-same-household-9e", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true, ownershipRatio: 0.5,
    }));
    // effectivePublished = 15억 × 0.5 = 7.5억 < 9억 공제(같은 세대 공유) → 종부세 0
    expect(r.comprehensiveTax).toBe(0);
    expect(r.branch).toBe("below-threshold");
    expect(r.notes).toContain("ownership-applied");
    // 세션 535: 옛 단언(ownership-single-house-warning)은 같은 세대 공유를 12억으로 본 결함을 붙잡고 있었다
    expect(r.notes).toContain("co-owner-same-household-9e");
    expect(r.notes).not.toContain("ownership-single-house-warning");
  });

  // 케이스 #B3-3: 재산세 = 집 한 채 전체 재산세 × 지분 (세션 533 사장님 결정 「전부 내 몫으로」 —
  // 옛 시험은 「재산세는 지분 영향 없음」을 정답으로 굳혀 두었다)
  it("재산세 = 집 전체 재산세 × ownershipRatio (특례 판정·세율은 집 전체 기준 그대로)", () => {
    const baseR = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
    }));
    const ratioR = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true, ownershipRatio: 0.3,
    }));
    expect(baseR.propertyTax).toBe(2_070_000);              // 15억 × 45% → 6.75e8 × 0.004 - 63만
    expect(ratioR.propertyTaxWhole).toBe(baseR.propertyTax); // 집 전체 값은 그대로
    expect(ratioR.propertyTax).toBe(621_000);                // floor(2,070,000 × 0.3)
    expect(ratioR.propertyTaxBase).toBe(baseR.propertyTaxBase);
    expect(ratioR.appliedRate.property).toBe(baseR.appliedRate.property);
  });

  // 케이스 #B3-4: ratio=0.01 극단값 → 종부세 ≈ 0
  it("ratio=0.01 극단값 → 종부세 ≈ 0 (effectivePublished 0.15억, 공제 미만)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 2, isSingleHouseEligible: false, ownershipRatio: 0.01,
    }));
    // effectivePublished = 15억 × 0.01 = 0.15억 < 9억 공제 → 종부세 0
    expect(r.comprehensiveTax).toBe(0);
    expect(r.branch).toBe("below-threshold");
    expect(r.notes).toContain("ownership-applied");
    expect(r.notes).not.toContain("ownership-single-house-warning"); // single-house 자격 X
  });
});

describe("B-2 합산배제 (excludedHouses)", () => {
  // 케이스 #B2-1: excluded=0 → 기존 #4 (multi-house) 와 동일 (no-op 확증)
  it("excluded=0 → 기존 산식과 동일 (no-op)", () => {
    const baseR = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 2, isSingleHouseEligible: false,
    }));
    const excR = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 2, isSingleHouseEligible: false, excludedHouses: 0,
    }));
    expect(excR.grandTotal).toBe(baseR.grandTotal);
    expect(excR.notes).not.toContain("exclusion-applied");
  });

  // 케이스 #B2-2: 3주택 중 1채 임대 → effectiveHouses=2 → BRACKETS_2 + 일반 9억 공제
  it("3주택 중 1채 임대 (excluded=1) → effectiveHouses=2 → BRACKETS_2 (중과 X)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 3, isSingleHouseEligible: false, excludedHouses: 1,
    }));
    // 종부세 과표 = (30억 - 9억) × 60% = 12.6억 → BRACKETS_2 1.0% (12억 이하 1.0%)
    expect(r.comprehensiveTaxBase).toBe(1_260_000_000);
    expect(r.appliedRate.comprehensive).toBe(0.013); // 25억 이하 BRACKETS_2 1.3%
    expect(r.notes).toContain("exclusion-applied");
    expect(r.notes).not.toContain("multi-heavy-25e"); // effectiveHouses=2 라 중과 X
  });

  // 케이스 #B2-3: 3주택 중 2채 임대 → effectiveHouses=1 + isSingleHouseEligible=true → 12억 공제 + 1주택 종부세
  it("3주택 중 2채 임대 (excluded=2) + 1세대1주택 자격 → 종부세 12억 공제 분기", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 3, isSingleHouseEligible: true, excludedHouses: 2,
    }));
    // effectiveHouses=1 → 종부세 12억 공제 분기
    expect(r.branch).toBe("single-house");
    expect(r.comprehensiveDeduction).toBe(1_200_000_000);
    expect(r.notes).toContain("single-house-deduction-12e");
    expect(r.notes).toContain("exclusion-applied");
  });

  // 케이스 #B2-4: 3주택 중 3채 모두 임대 → effectiveHouses=0 → 종부세 0
  it("3주택 모두 임대 (excluded=houses) → 종부세 0", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 3, isSingleHouseEligible: false, excludedHouses: 3,
    }));
    // effectiveHouses=0 → 종부세 산정 단계에서 9억 공제 적용 후 12.6억 과표 → BRACKETS_2 (effectiveHouses=0 이라 _2)
    // 단, 공시 30억 - 9억 = 21억 × 60% = 12.6억 과표 → 종부세 발생 (effectiveHouses 0 이지만 사용자 입력 공시는 그대로)
    // → 합산배제는 BRACKETS 선택 + 공제 분기에 영향 (산식 결정), 입력 공시 자체는 줄지 않음
    // 따라서 effectiveHouses=0 이어도 9억 공제 적용 (effectiveHouses < 1 이라 1주택 공제 X)
    expect(r.notes).toContain("exclusion-applied");
    expect(r.comprehensiveDeduction).toBe(900_000_000); // effectiveHouses=0 → not single-comprehensive → 9억 공제
  });

  // 케이스 #B2-5: 재산세는 합산배제 영향 0 (houses 그대로)
  it("재산세는 excludedHouses 영향 없음 (houses 기준 그대로)", () => {
    const baseR = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 3, isSingleHouseEligible: false,
    }));
    const excR = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 3, isSingleHouseEligible: false, excludedHouses: 1,
    }));
    expect(excR.propertyTax).toBe(baseR.propertyTax); // 재산세 동일
    expect(excR.appliedRate.property).toBe(baseR.appliedRate.property);
  });
});

describe("B-5 부부 공동명의 1주택자 특례 (isSpouseJointSingleHouse)", () => {
  // 케이스 #B5-1 (세션 549 B53 으로 뜻을 바꿈): 옛 시험은 「1세대1주택자 체크 없이도 부부 특례 12억」을 붙잡았는데,
  // 화면은 1주택 체크가 있어야 특례 체크를 켤 수 있고(사장님 결정 12-08: 1주택 체크를 풀면 특례도 끔) 그 꼴은 B53 결함 그 자체였다.
  // → 1주택 체크 없이 특례 토글만 오면 엔진도 특례를 적용하지 않는다(일반 9억 공제).
  it("부부 토글 + houses=1 + 단독 자격 X → 특례 적용 안 함 · 9억 공제", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: false,
      isSpouseJointSingleHouse: true,
    }));
    const plain = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: false,
    }));
    expect(r.comprehensiveDeduction).toBe(900_000_000);
    expect(r.notes).not.toContain("spouse-joint-single-house-applied");
    expect(r.notes).toContain("general-deduction-9e");
    expect(r).toEqual(plain); // 특례 토글이 없을 때와 결과가 같다
  });

  // 케이스 #B5-2: 부부 토글 + 70세 + 15년 → 세액공제 80% (납세의무자 연령·보유 기준)
  // 세션 549 B53: 입력을 1세대1주택자 체크 켬으로 바꿈(옛: 체크 없음 — 이제 특례가 안 붙는 꼴) → 재산세가 1주택 45% 비율로 바뀌어 값 재계산
  it("부부 토글 + 70세 + 15년 → 세액공제 80% (1인 합산 명의자 기준)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
      isSpouseJointSingleHouse: true,
      ageYears: 70, holdYears: 15,
    }));
    expect(r.branch).toBe("single-house");
    expect(r.comprehensiveTaxBeforeDeduction).toBe(900_000);
    // 서식 식(세션 533), 재산세는 1주택 비율 45%(6억 초과) · 15억은 9억 초과라 GENERAL 세율
    // ⑦ 재산세 = applyBracket(15억×0.45 = 6.75억, GENERAL) = 6.75억×0.4% − 63만 = 2,070,000
    // ⑧ = (15억-12억)×0.6×0.45×0.004 = 324,000
    // ⑨ = applyBracket(15억×0.45 = 6.75억, GENERAL) = 2,070,000
    // 공제 = floor(2,070,000 × 324,000/2,070,000) = 324,000  (python 으로 같은 값 확인)
    expect(r.comprehensivePropertyTaxCredit).toBe(324_000);
    // 차감 후 = 90만 - 32.4만 = 57.6만, 세액공제 80% = floor(576000×0.8) = 460,800
    expect(r.comprehensiveTaxCredit).toBe(460_800);
    // 종부세 최종 = 576,000 - 460,800 = 115,200
    expect(r.comprehensiveTax).toBe(115_200);
    expect(r.ruralTax).toBe(23_040); // floor(115200 × 20%)
    expect(r.notes).toContain("age-deduction-eligible");
    expect(r.notes).toContain("hold-deduction-eligible");
    expect(r.notes).toContain("spouse-joint-single-house-applied");
    expect(r.notes).toContain("comprehensive-property-tax-credit");
  });

  // 케이스 #B5-3: 부부 토글 + houses=2 → normalize 에서 false 강제 → general 분기
  it("부부 토글 + houses=2 → normalize 강제 false → general 9억 공제 분기", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 2, isSingleHouseEligible: false,
      isSpouseJointSingleHouse: true, // normalize 에서 false 강제
    }));
    expect(r.branch).toBe("multi-house");
    expect(r.comprehensiveDeduction).toBe(900_000_000); // 일반 9억
    // 공시 30억 - 9억 = 21억 × 60% = 12.6억 → BRACKETS_2 1.3% (25억 이하)
    expect(r.comprehensiveTaxBase).toBe(1_260_000_000);
    // v3-A ②: 산출세액 = 12.6e8 × 0.013 - 600만 = 1038만
    expect(r.comprehensiveTaxBeforeDeduction).toBe(10_380_000);
    // 서식 식(세션 533) — #CPC-3 과 동일 입력(30억, 9억 공제, FMR 60%)
    // ⑦ = ⑨ = applyBracket(18억, GENERAL) = 657만, ⑧ = 7.56억×0.004 = 3,024,000 → 공제 = 3,024,000
    expect(r.comprehensivePropertyTaxCredit).toBe(3_024_000);
    // 종부세 최종 = 1038만 - 302.4만 = 735.6만 (다주택은 1주택 세액공제 0)
    expect(r.comprehensiveTax).toBe(7_356_000);
    expect(r.notes).not.toContain("spouse-joint-single-house-applied");
    expect(r.notes).toContain("general-deduction-9e");
  });

  // 케이스 #B5-4: 부부 토글 + ownershipRatio=0.5 동시 입력 → 특례 우선 (ratio=1 강제)
  // 세션 549 B53: 입력을 1세대1주택자 체크 켬으로 바꿈 (종부세 과표·공제는 종부세 비율 60% 라 값 그대로)
  it("부부 토글 + ownershipRatio=0.5 동시 → 특례 우선 (ratio=1 강제, ownership-applied 미푸시)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
      isSpouseJointSingleHouse: true,
      ownershipRatio: 0.5,
    }));
    // ratio=0.5 무효 → effectivePublished=15억 그대로 → 12억 공제 → 1.8억 과표
    expect(r.comprehensiveTaxBase).toBe(180_000_000);
    expect(r.branch).toBe("single-house");
    expect(r.comprehensiveDeduction).toBe(1_200_000_000);
    expect(r.notes).toContain("spouse-joint-single-house-applied");
    expect(r.notes).not.toContain("ownership-applied"); // ratio=1 강제로 미푸시
  });
});

describe("법인 9종 일반 누진세율 특례 (CorporationGeneralRateCategory, PDF #14, 세션 111)", () => {
  // 케이스 #CGR-1: 카테고리 ① + houses=1 + 공시 30억 → BRACKETS_2 + 공제 9억
  it("카테고리 ① (public-charity-other) + houses=1 + 공시 30억 → BRACKETS_2, 공제 9억", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 1, isSingleHouseEligible: false,
      isCorporation: true, corporationGeneralRateCategory: "public-charity-other",
    }));
    expect(r.branch).toBe("corporation");
    // 일반 누진세율 적용 → 공제 9억
    expect(r.comprehensiveDeduction).toBe(900_000_000);
    // 과표 = (30억 - 9억) × 60% = 12.6억
    expect(r.comprehensiveTaxBase).toBe(1_260_000_000);
    // BRACKETS_2 25억 이하 1.3% - 600만 = 12.6억 × 0.013 - 6_000_000 = 16,380,000 - 6,000,000 = 10,380,000
    expect(r.comprehensiveTaxBeforeDeduction).toBe(10_380_000);
    expect(r.appliedRate.comprehensive).toBe(0.013);
    expect(r.notes).toContain("corporation-general-rate-applied");
    expect(r.notes).not.toContain("corporation-flat-rate-applied");
  });

  // 케이스 #CGR-2: 카테고리 ① + houses=3 → BRACKETS_3 (중과 누진)
  it("카테고리 ① + houses=3 → BRACKETS_3 (중과 누진 + multi-heavy-25e)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 3, isSingleHouseEligible: false,
      isCorporation: true, corporationGeneralRateCategory: "public-charity-other",
    }));
    expect(r.branch).toBe("corporation");
    expect(r.comprehensiveDeduction).toBe(900_000_000);
    expect(r.comprehensiveTaxBase).toBe(1_260_000_000);
    // BRACKETS_3 25억 이하 2.0% - 14,400,000 (누진공제) = 12.6억 × 0.02 - 14,400,000 = 25,200,000 - 14,400,000 = 10,800,000
    expect(r.comprehensiveTaxBeforeDeduction).toBe(10_800_000);
    expect(r.appliedRate.comprehensive).toBe(0.02);
    expect(r.notes).toContain("multi-heavy-25e"); // 카테고리 ① + effectiveHouses>=3
  });

  // 케이스 #CGR-3: 카테고리 ② + houses=3 → BRACKETS_2 일률 (중과 안 함)
  it("카테고리 ② (public-charity-direct) + houses=3 → BRACKETS_2 일률 (중과 안 함)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 3, isSingleHouseEligible: false,
      isCorporation: true, corporationGeneralRateCategory: "public-charity-direct",
    }));
    expect(r.branch).toBe("corporation");
    expect(r.comprehensiveDeduction).toBe(900_000_000);
    expect(r.comprehensiveTaxBase).toBe(1_260_000_000);
    // BRACKETS_2 1.3% - 600만 = 10,380,000 (#CGR-1과 같은 산출세액)
    expect(r.comprehensiveTaxBeforeDeduction).toBe(10_380_000);
    expect(r.appliedRate.comprehensive).toBe(0.013);
    expect(r.notes).not.toContain("multi-heavy-25e"); // 카테고리 ②~⑨ BRACKETS_2 일률
  });

  // 케이스 #CGR-4: 카테고리 ⑨ (clan) + houses=3 → BRACKETS_2 일률
  it("카테고리 ⑨ (clan) + houses=3 → BRACKETS_2 일률 (#CGR-3과 동일 결과)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 3, isSingleHouseEligible: false,
      isCorporation: true, corporationGeneralRateCategory: "clan",
    }));
    expect(r.appliedRate.comprehensive).toBe(0.013);
    expect(r.comprehensiveTaxBeforeDeduction).toBe(10_380_000);
  });

  // 케이스 #CGR-5: 미선택 → 단일세율 회귀 (기존 동작 100% 보존)
  it("corporationGeneralRateCategory 미선택 (undefined) → 단일세율 2.7% 유지 (회귀)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 2, isSingleHouseEligible: false,
      isCorporation: true,
    }));
    expect(r.branch).toBe("corporation");
    expect(r.comprehensiveDeduction).toBe(0);
    expect(r.appliedRate.comprehensive).toBe(0.027);
    expect(r.notes).toContain("corporation-flat-rate-applied");
    expect(r.notes).not.toContain("corporation-general-rate-applied");
  });

  // 케이스 #CGR-6: 비법인 + 카테고리 입력 → normalize 자동 undefined → 일반 분기
  it("비법인 + corporationGeneralRateCategory='clan' → normalize 자동 undefined", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
      isCorporation: false, corporationGeneralRateCategory: "clan",
    }));
    expect(r.branch).toBe("single-house"); // 일반 1세대1주택 분기
    expect(r.notes).not.toContain("corporation-general-rate-applied");
    expect(r.notes).not.toContain("corporation-flat-rate-applied");
  });

  // 케이스 #CGR-7: 카테고리 ③ + 합산배제 1주택 (3주택 중 1) → effectiveHouses=2, BRACKETS_2 일률
  it("카테고리 ③ (public-housing) + houses=3 + excludedHouses=1 → effectiveHouses=2 + BRACKETS_2", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 3, isSingleHouseEligible: false,
      isCorporation: true, corporationGeneralRateCategory: "public-housing", excludedHouses: 1,
    }));
    expect(r.branch).toBe("corporation");
    // 합산배제 1 → effectiveHouses=2 → BRACKETS_2 (카테고리 ③은 어차피 일률 BRACKETS_2)
    expect(r.notes).toContain("exclusion-applied"); // 카테고리 ②~⑨ 일반세율 신청 시 합산배제 양립 가능
    expect(r.appliedRate.comprehensive).toBe(0.013); // BRACKETS_2 1.3%
  });

  // 케이스 #CGR-8: 카테고리 ① + isSingleHouseEligible=true → 12억 공제 차단 (법인 1세대1주택 자격 없음)
  it("카테고리 ① + isSingleHouseEligible=true 시도 → 9억 공제 (12억 차단), 세액공제 0", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 1, isSingleHouseEligible: true,
      ageYears: 70, holdYears: 15,
      isCorporation: true, corporationGeneralRateCategory: "public-charity-other",
    }));
    expect(r.branch).toBe("corporation");
    // normalize 에서 isSingleHouseEligible=false 강제 → 일반 누진세율 신청은 9억 공제 (12억 X)
    expect(r.comprehensiveDeduction).toBe(900_000_000);
    expect(r.comprehensiveTaxCredit).toBe(0); // 법인 세액공제 0
    expect(r.notes).toContain("corporation-no-credit"); // 1주택 자격 시도 → 차단 안내
    expect(r.notes).toContain("corporation-general-rate-applied");
  });
});

// ──────────────────────────────────────────────────────────────────────
// PDF #16 보유기간 계산 특례 (세션 115)
// ──────────────────────────────────────────────────────────────────────
describe("calculatePropertyTax — PDF #16 보유기간 계산 특례 (세션 115)", () => {
  // 공통 1주택 + 보유 5+ 입력 (공시가 15억)
  const buildHoldInput = (over: Partial<PropertyTaxInput>) => buildInput({
    publishedPriceWon: 1_500_000_000, houses: 1, isSingleHouseEligible: true,
    ageYears: 0, holdYears: 10,
    ...over,
  });

  it("PDF #16 mode='none' → eligible 안내만, planned/applied/precision-warn 미push", () => {
    const r = calculatePropertyTax(buildHoldInput({ holdPeriodSpecialMode: "none" }));
    expect(r.notes).toContain("hold-deduction-eligible");
    expect(r.notes).toContain("hold-period-special-eligible");
    expect(r.notes).not.toContain("hold-period-special-planned");
    expect(r.notes).not.toContain("hold-period-special-applied");
    expect(r.notes).not.toContain("hold-period-precision-warn");
  });

  it("PDF #16 mode='planned' + 5+ + origYear → planned + precision-warn push", () => {
    const r = calculatePropertyTax(buildHoldInput({ holdPeriodSpecialMode: "planned", originalAcquisitionYear: 2010 }));
    expect(r.notes).toContain("hold-period-special-eligible");
    expect(r.notes).toContain("hold-period-special-planned");
    expect(r.notes).toContain("hold-period-precision-warn");
    expect(r.notes).not.toContain("hold-period-special-applied");
  });

  it("PDF #16 mode='applied' + 5+ + origYear → applied + precision-warn push", () => {
    const r = calculatePropertyTax(buildHoldInput({ holdPeriodSpecialMode: "applied", originalAcquisitionYear: 2008 }));
    expect(r.notes).toContain("hold-period-special-applied");
    expect(r.notes).toContain("hold-period-precision-warn");
    expect(r.notes).not.toContain("hold-period-special-planned");
  });

  it("PDF #16 mode='planned' + 5년 미만 → planned/precision-warn 모두 미push", () => {
    const r = calculatePropertyTax(buildHoldInput({ holdYears: 4, holdPeriodSpecialMode: "planned", originalAcquisitionYear: 2010 }));
    expect(r.notes).not.toContain("hold-deduction-eligible");
    expect(r.notes).not.toContain("hold-period-special-eligible");
    expect(r.notes).not.toContain("hold-period-special-planned");
    expect(r.notes).not.toContain("hold-period-precision-warn");
  });

  it("PDF #16 holdYears=14 (40% 마지막) → 40% 공제 적용", () => {
    const r = calculatePropertyTax(buildHoldInput({ holdYears: 14, holdPeriodSpecialMode: "none" }));
    expect(r.notes).toContain("hold-deduction-eligible");
    // holdDeductionRate(14) = 0.40 — 세액공제 효과 확증 (별도 단위 테스트 부재라 통합 가드)
    expect(r.comprehensiveTaxCredit).toBeGreaterThan(0);
  });

  it("PDF #16 외부 가드: mode='planned' 인데 origYear=0 → planned 미push (산식 단계 가드)", () => {
    const r = calculatePropertyTax(buildHoldInput({ holdPeriodSpecialMode: "planned", originalAcquisitionYear: 0 }));
    expect(r.notes).toContain("hold-period-special-eligible");
    expect(r.notes).not.toContain("hold-period-special-planned");
    expect(r.notes).not.toContain("hold-period-precision-warn");
  });
});

// 세션 535 (백로그 B45 PR B-1): 같은 세대가 함께 가진 집은 종부세 1세대1주택자가 아니다(종부세법 시행령 §2의3①).
// 기대값 = 세법 검수반 손 계산(별지 제35호서식 식) = 메인 손 계산 = 운영 화면 실측 (reviews/s535 brief-impl-prb1.md).
describe("함께 가진 사람 (coOwnerType)", () => {
  type Row = {
    name: string; price: number; co: "same-household" | "other-household"; age: number; hold: number;
    property: number; before: number; credit: number; ageHoldCredit: number; comp: number; rural: number; total: number;
    branch: string;
  };
  const rows: Row[] = [
    { name: "20억·지분 50%·같은 세대", price: 2_000_000_000, co: "same-household", age: 0, hold: 0,
      property: 1_485_000, before: 300_000, credit: 137_076, ageHoldCredit: 0, comp: 162_924, rural: 32_584, total: 1_680_508, branch: "multi-house" },
    { name: "20억·지분 50%·다른 세대", price: 2_000_000_000, co: "other-household", age: 0, hold: 0,
      property: 1_485_000, before: 0, credit: 0, ageHoldCredit: 0, comp: 0, rural: 0, total: 1_485_000, branch: "below-threshold" },
    { name: "30억·지분 50%·다른 세대", price: 3_000_000_000, co: "other-household", age: 0, hold: 0,
      property: 2_385_000, before: 900_000, credit: 373_304, ageHoldCredit: 0, comp: 526_696, rural: 105_339, total: 3_017_035, branch: "single-house" },
    { name: "30억·지분 50%·같은 세대", price: 3_000_000_000, co: "same-household", age: 0, hold: 0,
      property: 2_385_000, before: 1_920_000, credit: 746_608, ageHoldCredit: 0, comp: 1_173_392, rural: 234_678, total: 3_793_070, branch: "multi-house" },
    { name: "30억·지분 50%·다른 세대·70세·보유 15년", price: 3_000_000_000, co: "other-household", age: 70, hold: 15,
      property: 2_385_000, before: 900_000, credit: 373_304, ageHoldCredit: 421_356, comp: 105_340, rural: 21_068, total: 2_511_408, branch: "single-house" },
    { name: "30억·지분 50%·같은 세대·70세·보유 15년", price: 3_000_000_000, co: "same-household", age: 70, hold: 15,
      property: 2_385_000, before: 1_920_000, credit: 746_608, ageHoldCredit: 0, comp: 1_173_392, rural: 234_678, total: 3_793_070, branch: "multi-house" },
  ];

  for (const row of rows) {
    it(`기대값 표 — ${row.name}`, () => {
      const r = calculatePropertyTax(buildInput({
        publishedPriceWon: row.price, houses: 1, isSingleHouseEligible: true,
        ageYears: row.age, holdYears: row.hold, ownershipRatio: 0.5, coOwnerType: row.co,
      }));
      expect(r.propertyTax).toBe(row.property);
      expect(r.comprehensiveTaxBeforeDeduction).toBe(row.before);
      expect(r.comprehensivePropertyTaxCredit).toBe(row.credit);
      expect(r.comprehensiveTaxCredit).toBe(row.ageHoldCredit);
      expect(r.comprehensiveTax).toBe(row.comp);
      expect(r.ruralTax).toBe(row.rural);
      expect(r.grandTotal).toBe(row.total);
      expect(r.branch).toBe(row.branch);
      // 공제 금액: 같은 세대 9억 · 다른 세대 12억
      expect(r.comprehensiveDeduction).toBe(row.co === "same-household" ? 900_000_000 : 1_200_000_000);
      // 재산세 1주택 특례(공정비율 45%)는 같은 세대 공유여도 그대로 (지방세법 시행령 §110의2④ 단서)
      expect(r.appliedRate.propertyFairMarketRatio).toBe(0.45);
      // 안내: 같은 세대 → co-owner-same-household-9e / 다른 세대 → ownership-single-house-warning (함께 뜨지 않음)
      const sameKey = r.notes.includes("co-owner-same-household-9e");
      const otherKey = r.notes.includes("ownership-single-house-warning");
      expect(sameKey).toBe(row.co === "same-household");
      expect(otherKey).toBe(row.co === "other-household");
      expect(r.notes).toContain("ownership-applied");
    });
  }

  it("coOwnerType 을 안 준 호출(지분 50% + 1주택 체크) = 같은 세대 행과 같은 값", () => {
    for (const price of [2_000_000_000, 3_000_000_000]) {
      const omitted = calculatePropertyTax(buildInput({ publishedPriceWon: price, ageYears: 70, holdYears: 15, ownershipRatio: 0.5 }));
      const same = calculatePropertyTax(buildInput({
        publishedPriceWon: price, ageYears: 70, holdYears: 15, ownershipRatio: 0.5, coOwnerType: "same-household",
      }));
      expect(omitted).toEqual(same);
    }
  });

  it("지분 100% · 부부 특례 · 법인 — coOwnerType 을 무엇으로 주든 결과가 같다", () => {
    const cases: Partial<PropertyTaxInput>[] = [
      { publishedPriceWon: 3_000_000_000, ageYears: 70, holdYears: 15 },
      { publishedPriceWon: 3_000_000_000, ageYears: 70, holdYears: 15, ownershipRatio: 1 },
      { publishedPriceWon: 3_000_000_000, ageYears: 70, holdYears: 15, ownershipRatio: 0.5, isSpouseJointSingleHouse: true },
      { publishedPriceWon: 3_000_000_000, ownershipRatio: 0.5, isCorporation: true },
    ];
    for (const c of cases) {
      const same = calculatePropertyTax(buildInput({ ...c, coOwnerType: "same-household" }));
      const other = calculatePropertyTax(buildInput({ ...c, coOwnerType: "other-household" }));
      const none = calculatePropertyTax(buildInput(c));
      expect(same).toEqual(other);
      expect(same).toEqual(none);
    }
  });

  it("1세대1주택 체크를 안 하면 같은 세대·다른 세대 모두 9억 · 새 안내도 경고도 없음", () => {
    for (const co of ["same-household", "other-household"] as const) {
      const r = calculatePropertyTax(buildInput({
        publishedPriceWon: 3_000_000_000, isSingleHouseEligible: false, ownershipRatio: 0.5, coOwnerType: co,
      }));
      expect(r.comprehensiveDeduction).toBe(900_000_000);
      expect(r.notes).not.toContain("co-owner-same-household-9e");
      expect(r.notes).not.toContain("ownership-single-house-warning");
    }
  });

  // 적대검증 🟡1(세션 535) — 의도: 같은 세대 공유 판정은 주택 수·1주택 체크를 안 본다(엔진 직접 호출에서만 닿는 조합 · 화면은 2주택 이상에서 체크를 끈다)
  it("2주택 + 합산배제 1 + 1주택 체크 + 지분 50% → 같은 세대(·미입력) 9억 multi-house / 다른 세대 12억 single-house", () => {
    const run = (co?: "same-household" | "other-household") => calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000, houses: 2, excludedHouses: 1, isSingleHouseEligible: true,
      ageYears: 0, holdYears: 0, ownershipRatio: 0.5, coOwnerType: co,
    }));
    for (const r of [run("same-household"), run(undefined)]) {
      expect(r.comprehensiveDeduction).toBe(900_000_000);
      expect(r.branch).toBe("multi-house");
    }
    const other = run("other-household");
    expect(other.comprehensiveDeduction).toBe(1_200_000_000);
    expect(other.branch).toBe("single-house");
  });
});

// 세션 535: 블로그 property-tax-tool-guide.mdx 손님 예 ①·② 숫자를 엔진으로 붙잡는다(글과 계산이 갈라지지 않게).
// 부부 반반 1주택 · 60세 · 보유 10년 → 세액공제율 20% + 40% = 60%
describe("블로그 예시 숫자 (property-tax-tool-guide.mdx 손님 예 ①·②)", () => {
  const share = (price: number) => calculatePropertyTax(buildInput({
    publishedPriceWon: price, ageYears: 60, holdYears: 10, ownershipRatio: 0.5, coOwnerType: "same-household",
  }));
  const spouse = (price: number) => calculatePropertyTax(buildInput({
    publishedPriceWon: price, ageYears: 60, holdYears: 10, isSpouseJointSingleHouse: true,
  }));

  it("① 14억 — 지분율 과세 한 사람 몫 종부세 0 · 부부 특례 153,600 (농특세 30,720)", () => {
    expect(share(1_400_000_000).comprehensiveTax).toBe(0);
    expect(share(1_400_000_000).ruralTax).toBe(0);
    expect(spouse(1_400_000_000).comprehensiveTax).toBe(153_600);
    expect(spouse(1_400_000_000).ruralTax).toBe(30_720);
  });

  it("② 40억 — 지분율 과세 한 사람 몫 2,886,000 → 부부 합계 5,772,000 · 부부 특례 5,126,400", () => {
    const one = share(4_000_000_000);
    expect(one.comprehensiveTax).toBe(2_886_000);
    expect(one.ruralTax).toBe(577_200);
    expect(one.comprehensiveTax * 2).toBe(5_772_000);
    expect(one.ruralTax * 2).toBe(1_154_400);
    expect(spouse(4_000_000_000).comprehensiveTax).toBe(5_126_400);
    expect(spouse(4_000_000_000).ruralTax).toBe(1_025_280);
  });

  // 과세표준 18억 × 5% − 공제할 재산세 4,320,000 = 85,680,000 · (30억 − 9억) × 60% = 12.6억 × 1.3% − 600만 − 3,024,000 = 7,356,000
  it("법인 4주택(3주택 이상) 30억 — 단일세율 85,680,000 (농특세 17,136,000) · 사회적기업 특례 7,356,000 (1,471,200)", () => {
    const corp = { publishedPriceWon: 3_000_000_000, houses: 3 as const, isSingleHouseEligible: false, isCorporation: true };
    const flat = calculatePropertyTax(buildInput(corp));
    const general = calculatePropertyTax(buildInput({ ...corp, corporationGeneralRateCategory: "social-enterprise" }));
    expect([flat.comprehensiveTax, flat.ruralTax]).toEqual([85_680_000, 17_136_000]);
    expect([general.comprehensiveTax, general.ruralTax]).toEqual([7_356_000, 1_471_200]);
    expect(general.comprehensiveDeduction).toBe(900_000_000);
  });
});

const readGuide = () => readFileSync(resolve(process.cwd(), "src/content/blog/property-tax-guide.mdx"), "utf-8");
/** 글의 한 구간에 나온 「…원」 금액을 나온 차례대로 전부 뽑는다 (12억원처럼 단위가 낀 것은 안 뽑힌다) */
const wonAmounts = (start: string, end: string) =>
  (readGuide().split(start)[1].split(end)[0].match(/[\d,]+원/g) ?? []).map((v) => Number(v.replace(/[,원]/g, "")));

// 세션 569: property-tax-guide.mdx 「어느 쪽이 적을까 (예시 셋)」 — 옛 글은 재지 않고 「30억은 특례가 보통 유리」라 적어 거꾸로였다
describe("블로그 예시 숫자 (property-tax-guide.mdx 부부 반반 1주택 · 60세 · 보유 10년)", () => {
  type Row = [propertyTax: number, comprehensiveTax: number, grandTotal: number];
  const run = (price: number, over: Partial<PropertyTaxInput> = {}, people = 1): Row => {
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: price, ageYears: 60, holdYears: 10, ...over }));
    return [r.propertyTax * people, r.comprehensiveTax * people, r.grandTotal * people];
  };
  const split = { ownershipRatio: 0.5, coOwnerType: "same-household" } as const;

  it.each<[string, number, Row, Row]>([
    ["12억", 1_200_000_000, [1_530_000, 0, 1_530_000], [1_530_000, 0, 1_530_000]],
    ["18억", 1_800_000_000, [2_610_000, 508_800, 3_220_560], [2_610_000, 0, 2_610_000]],
    ["30억", 3_000_000_000, [4_770_000, 2_582_400, 7_868_880], [4_770_000, 2_346_784, 7_586_140]],
    ["40억", 4_000_000_000, [6_570_000, 5_126_400, 12_721_680], [6_570_000, 5_772_000, 13_496_400]],
  ])("공시 %s — 단독명의 = 부부 특례 · 미신청은 두 사람 합계", (_name, price, single, joint) => {
    expect(run(price)).toEqual(single);
    expect(run(price, { isSpouseJointSingleHouse: true })).toEqual(single);
    expect(run(price, split, 2)).toEqual(joint);
  });

  it("30억 · 70세 · 보유 15년(공제 80%) → 특례 6,319,440원 (나이·보유와 무관한 미신청 7,586,140원보다 적음)", () => {
    expect(run(3_000_000_000, { ageYears: 70, holdYears: 15, isSpouseJointSingleHouse: true })[2]).toBe(6_319_440);
    expect(run(3_000_000_000, { ageYears: 70, holdYears: 15, ...split }, 2)[2]).toBe(7_586_140);
  });

  // 글 속 금액을 나온 순서대로 전부 뽑아 엔진 값과 맞댄다 — 글 숫자가 1원만 달라져도 떨어진다
  it("글의 금액 전부(차액 포함)가 엔진 값과 같다", () => {
    // 이 표만 칸에 「원」이 없고 머리에 「(원)」이 있다 — 쉼표가 낀 숫자와 「종부세 0」을 뽑는다
    const section = readGuide().split("### 어느 쪽이 적을까 (예시 셋)")[1].split("### 특례 신청하기")[0];
    expect(section).toContain("| 공시가격 (원) | 한 사람이 내기 (원) | 각자 내기 (두 사람 합계, 원) | 적은 쪽 (차이, 원) |");
    const inGuide = (section.match(/\d{1,3}(?:,\d{3})+|(?<=종부세 )0/g) ?? []).map((v) => Number(v.replaceAll(",", "")));
    const one = (price: number, over: Partial<PropertyTaxInput> = {}) => run(price, { isSpouseJointSingleHouse: true, ...over });
    const joint = (price: number) => run(price, split, 2);
    const [p12, p18, p30, p40] = [1_200_000_000, 1_800_000_000, 3_000_000_000, 4_000_000_000];
    expect(inGuide).toEqual([
      one(p12)[1], one(p12)[2], joint(p12)[1], joint(p12)[2],
      one(p18)[1], one(p18)[2], joint(p18)[1], joint(p18)[2], one(p18)[2] - joint(p18)[2],
      one(p30)[1], one(p30)[2], joint(p30)[1], joint(p30)[2], one(p30)[2] - joint(p30)[2],
      one(p40)[2], joint(p40)[2], one(p30, { ageYears: 70, holdYears: 15 })[2], joint(p30)[2],
    ]);
  });

  // 금액이 맞아도 「적은 쪽」이 뒤집히면 결론이 거꾸로다 — 어느 쪽이 적은지까지 계산기 값으로 만들어 줄 전체로 맞댄다
  it("예시 표 세 줄 — 「적은 쪽」도 계산기 값으로 정한 쪽과 같다", () => {
    const won = (n: number) => n.toLocaleString("ko-KR");
    const cell = ([, comprehensive, total]: Row) => `종부세 ${won(comprehensive)} · 합계 ${won(total)}`;
    const rows = [12, 18, 30].map((eok) => {
      const one = run(eok * 100_000_000, { isSpouseJointSingleHouse: true }), joint = run(eok * 100_000_000, split, 2);
      const gap = one[2] - joint[2];
      const less = gap === 0 ? "같음" : `${gap > 0 ? "각자 내기" : "한 사람이 내기"} ${won(Math.abs(gap))}`;
      return `| ${eok}억 | ${cell(one)} | ${cell(joint)} | ${less} |`;
    });
    expect(readGuide().split(/\r?\n/).filter((line) => /^\| \d+억 \|/.test(line))).toEqual(rows);
  });

  it("「집이 한 채일 때」 예시(18억 · 60세 · 보유 10년)의 금액 전부가 엔진 값과 같다", () => {
    expect(readGuide()).toContain("예시: 공시가격 18억원인 집 한 채를 60세인 분이 혼자 10년 가진 경우입니다.");
    const r = calculatePropertyTax(buildInput({ publishedPriceWon: 1_800_000_000, ageYears: 60, holdYears: 10 }));
    expect(wonAmounts("예시: 공시가격 18억원인 집 한 채", "## 집이 두 채 이상일 때")).toEqual([
      r.propertyTax, r.comprehensiveTax, r.ruralTax, r.grandTotal,
    ]);
  });

  // 엔진 값 자체는 property-tax-cap.test.ts 「1주택 14억 → 18억 걸림」이 홈택스 대조 값으로 붙잡는다
  it("「작년보다 갑자기 올랐을 때」 예시(14억 → 18억 · 45세 · 보유 3년)의 금액 전부가 엔진 값과 같다", () => {
    expect(readGuide()).toContain("예시: 1세대1주택(45세·보유 3년), 공시가격이 작년 14억원에서 올해 18억원으로 오른 집입니다.");
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_800_000_000, prevYearPublishedPriceWon: 1_400_000_000, ageYears: 45, holdYears: 3,
    }));
    const { prevPropertyTax, prevComprehensiveTax, capAmount } = r.comprehensiveCapBasis!;
    expect(wonAmounts("예시: 1세대1주택(45세·보유 3년)", "알아 두실 점이 세 가지")).toEqual([
      prevPropertyTax, prevComprehensiveTax, prevPropertyTax + prevComprehensiveTax, capAmount,
      r.propertyTax, r.comprehensiveTax, r.comprehensiveTax + r.comprehensiveCapCut,
      r.ruralTax, r.grandTotal, r.uncappedGrandTotal,
    ]);
  });

  // 「임대로 등록한 집은 종부세에서 뺄 수 있습니다」 예시: 화면은 3주택을 고르면 1세대1주택 체크가 꺼진다 → 공제 9억 · 재산세 공정시장가액비율 60%
  it("3주택 · 합산배제 2채 → 2주택 이하 세율표 · 공제 9억 · 재산세 60%", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 4_000_000_000, houses: 3, excludedHouses: 2, isSingleHouseEligible: false, ageYears: 0, holdYears: 0,
    }));
    expect(r.comprehensiveDeduction).toBe(900_000_000);
    expect(r.appliedRate.comprehensive).toBe(0.013); // (40억 − 9억) × 60% = 18.6억 → 25억 이하 1.3% (3주택 이상 세율표면 2.0%)
    expect(r.appliedRate.propertyFairMarketRatio).toBe(0.6);
  });
});

// 세션 606: 글의 법정 숫자를 바꿔도 아무 시험이 안 떨어졌다(변이 14건) — 글자를 계산기 상수에서 만들어 줄 전체로 맞댄다.
// 줄 전체로 견주어, 같은 숫자가 다른 줄에 있어서 통과하는 일이 없다
describe("글의 법정 숫자 = 계산기가 쓰는 값 (property-tax-guide.mdx)", () => {
  const lines = () => readGuide().split(/\r?\n/);
  const expectLines = (expected: string[]) => expect(lines()).toEqual(expect.arrayContaining(expected));
  /** 0.6 → "60" · 0.004 → "0.4" */
  const num = (rate: number) => String(Number((rate * 100).toFixed(2)));
  const pct = (rate: number) => `${num(rate)}%`;
  /** 종부세 세율은 글에서 소수 한 자리까지 적는다 (0.05 → "5.0") */
  const num1 = (rate: number) => (rate * 100).toFixed(1);
  const eok = (won: number) => `${won / 100_000_000}억`;
  const ONE = eok(SINGLE_HOUSE_DEDUCTION), GEN = eok(GENERAL_DEDUCTION);
  const FMR = pct(FAIR_MARKET_RATIO), MAX = pct(MAX_TOTAL_CREDIT), RURAL = pct(RURAL_TAX_RATE);
  const CAP = `${COMPREHENSIVE_TAX_BURDEN_CAP_RATE}배`;
  const rates2 = COMPREHENSIVE_BRACKETS_2.map((b) => b.rate), rates3 = COMPREHENSIVE_BRACKETS_3.map((b) => b.rate);
  /** 값이 바뀌는 첫 나이·첫 해와 그때의 비율 */
  const steps = (rateOf: (n: number) => number) =>
    Array.from({ length: 100 }, (_, i) => i + 1).filter((n) => rateOf(n) !== rateOf(n - 1)).map((n) => [n, rateOf(n)] as const);

  it("종부세 공제 12억원·9억원 — 첫 문단 · 내는 사람 표 · 해당 단원 · 조문 표", () => {
    expectLines([
      `**종합부동산세**(종부세)는 공시가격 합계가 기준을 넘는 사람만 더 냅니다. 기준은 1세대1주택이면 ${ONE}원, 그 밖의 개인은 한 사람당 ${GEN}원입니다.`,
      `| 종부세 | 12월 1~15일 | 공시가격 합계가 ${ONE}원(1세대1주택) 또는 ${GEN}원(그 밖의 개인)을 넘는 사람 |`,
      `- **종부세 공제 ${ONE}원**: 공시가격이 ${ONE}원 이하면 종부세와 농어촌특별세가 0원입니다. 1세대1주택이 아니면 ${GEN}원까지만 빼 줍니다.`,
      `종부세는 사람마다 따로 매깁니다. 내가 가진 집들의 공시가격을 모두 더한 뒤 **${GEN}원**을 빼고 계산합니다.`,
      `- **각자 내기**: 신청하지 않으면 이 길입니다. 각자 자기 지분만큼 내고, 한 사람당 ${GEN}원을 빼 줍니다. 나이와 보유 기간 공제는 없습니다.`,
      `- **한 사람이 내기(부부 공동명의 1주택자 특례)**: 신청해야 합니다. 부부가 정한 한 사람이 집 전체 몫을 내고, ${ONE}원을 빼 줍니다.`,
      `내 집 한 채 말고 아래 다섯 가지 집을 함께 가졌으면, 신청해서 1세대1주택자로 세금을 낼 수 있습니다. ${GEN}원이 아니라 ${ONE}원을 빼 주고,`,
      `예를 들어 3채 가운데 2채를 임대로 등록했으면 그 두 줄을 체크합니다. 그러면 남은 한 채에 2채 이하의 세율을 쓰고 ${GEN}원을 뺍니다.`,
      `법으로는 그 남은 한 채를 세대에서 한 사람만 가지고 있고, 거기에 주민등록을 두고 실제로 살면 1세대1주택자로 보아 ${ONE}원을 뺄 수 있습니다. 이 경우 실제 세금은 계산기 결과보다 적을 수 있습니다.`,
      `| 종부세 공제 ${ONE}원·${GEN}원 | 종합부동산세법 제8조 1항 |`,
    ]);
  });

  it("나이·보유 기간 공제 — 표의 세 줄과 머리 · 합쳐 80% · 예시의 공제 비율", () => {
    const ages = steps(ageDeductionRate), holds = steps(holdDeductionRate);
    expect([ages.length, holds.length]).toEqual([3, 3]);
    const start = lines().indexOf("| 나이 (6월 1일 기준) | 깎는 비율 | 가진 기간 | 깎는 비율 |");
    expect(lines().slice(start, start + 6)).toEqual([
      "| 나이 (6월 1일 기준) | 깎는 비율 | 가진 기간 | 깎는 비율 |",
      "|---|---|---|---|",
      ...ages.map(([age, a], i) => `| ${age}세 이상 | ${pct(a)} | ${holds[i][0]}년 이상 | ${pct(holds[i][1])} |`),
      "",
    ]);
    const example = calculatePropertyTax(buildInput({ publishedPriceWon: 1_800_000_000, ageYears: 60, holdYears: 10 }));
    expectLines([
      `- **나이와 보유 기간 공제**: 종부세를 아래 표만큼 더 깎아 줍니다. 둘을 합쳐 ${MAX}까지입니다.`,
      `- 종부세 ${example.comprehensiveTax.toLocaleString("ko-KR")}원 (나이 ${pct(ageDeductionRate(60))}와 보유 기간 ${pct(holdDeductionRate(10))}를 합친 ${pct(totalCreditRate(60, 10))}를 깎은 뒤)`,
      `  그 사람의 나이와 보유 기간으로 최대 ${MAX}까지 더 깎습니다.`,
      `부부가 반반씩 가졌고, 세금을 낼 사람이 60세에 10년을 가진 경우입니다(공제 ${pct(totalCreditRate(60, 10))}). 금액은 모두 집 한 채 전체 몫입니다.`,
      `나이와 보유 기간 공제도 최대 ${MAX}까지 받습니다. 이 공제는 ①②③ 집의 몫을 뺀 세금에 적용됩니다.`,
    ]);
    expect(readGuide()).toContain(`70세·보유 15년(공제 ${pct(totalCreditRate(70, 15))})이면`);
  });

  it("재산세 비율 43·44·45%와 보통 60% — 표의 세 줄 · 9억원을 넘어도 45% · 낮은 세율은 9억원까지", () => {
    const at = (won: number) => singleHouseFairMarketRatio(won);
    // 1원 차이로 비율이 바뀌는 자리
    const edges = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => n * 100_000_000).filter((won) => at(won) !== at(won + 1));
    expect(edges).toHaveLength(2);
    const [low, high] = edges;
    const range = `${num(at(low))}~${pct(at(high + 1))}`;
    // 낮은 세율표(특례세율)가 끝나는 공시가격 — 엔진에 상수가 없어 불러서 본다
    const propertyRate = (won: number) => calculatePropertyTax(buildInput({ publishedPriceWon: won })).appliedRate.property;
    const general = PROPERTY_TAX_BRACKETS_GENERAL[PROPERTY_TAX_BRACKETS_GENERAL.length - 1].rate;
    const [special] = [7, 8, 9, 10, 11, 12].map((n) => n * 100_000_000).filter((won) => propertyRate(won) < general && propertyRate(won + 1) === general);
    const start = lines().indexOf("| 공시가격 | 1세대1주택 비율 |");
    expect(lines().slice(start, start + 6)).toEqual([
      "| 공시가격 | 1세대1주택 비율 |",
      "|---|---|",
      `| ${eok(low)}원 이하 | ${pct(at(low))} |`,
      `| ${eok(low)}원 초과 ${eok(high)}원 이하 | ${pct(at(high))} |`,
      `| ${eok(high)}원 초과 | ${pct(at(high + 1))} |`,
      "",
    ]);
    expectLines([
      `- **재산세**: 공시가격 가운데 세금 계산에 넣는 비율이 ${FMR}에서 ${range}로 낮아집니다. 공시가격 ${eok(special)}원 이하면 세율도 낮습니다.`,
      `나이와 보유 기간 공제는 없습니다. 재산세는 집마다 따로 계산해 더하고, 비율은 ${FMR}를 씁니다.`,
      `그 밖의 집을 함께 가지면 원래 집의 재산세를 1주택 혜택 없이 공시가격의 ${FMR}에 일반 세율로 냅니다.`,
      `과세표준은 「공시가격 × 공정시장가액비율」입니다. 이 비율은 공시가격 가운데 세금 계산에 넣는 몫으로, 보통 ${FMR}입니다.`,
      `1세대1주택은 아래 비율을 씁니다. 공시가격이 ${eok(special)}원을 넘어도 ${pct(at(special + 1))}이고, 2026년 재산세까지 정해져 있습니다.`,
      `다섯 가지 집은 ${FMR}, 원래 집은 ${range}입니다. 원래 집이 1주택 혜택을 못 받으면 그 집도 ${FMR}입니다.`,
      `| 1세대1주택 재산세 비율 ${range} | 지방세법 시행령 제109조 |`,
    ]);
  });

  it("종부세 세율 — 2채 이하·3채 이상 범위 · 높은 세율이 붙는 과세표준 12억원과 공시가격 약 29억원", () => {
    const heavyAt = rates3.findIndex((rate, i) => rate !== rates2[i]);
    const heavyBase = COMPREHENSIVE_BRACKETS_3[heavyAt - 1].max;
    const heavyPrice = Math.round(heavyBase / FAIR_MARKET_RATIO) + GENERAL_DEDUCTION;
    const rateOf = (won: number, houses: 2 | 3) =>
      calculatePropertyTax(buildInput({ publishedPriceWon: won, houses, isSingleHouseEligible: false })).appliedRate.comprehensive;
    expect(rateOf(heavyPrice, 3)).toBe(rateOf(heavyPrice, 2));
    expect(rateOf(heavyPrice + 10_000, 3)).toBeGreaterThan(rateOf(heavyPrice + 10_000, 2));
    expectLines([
      `| 2채 이하 | ${num1(rates2[0])}~${num1(rates2[rates2.length - 1])}% |`,
      `| 3채 이상 | 과세표준 ${eok(heavyBase)}원 넘는 부분부터 ${num1(rates3[heavyAt])}~${num1(rates3[rates3.length - 1])}% (그 아래는 위와 같음) |`,
      `과세표준은 세금을 매기는 기준 금액으로, 공제하고 남은 금액의 ${FMR}입니다. 3채 이상이면서 공시가격 합계가 약 ${eok(heavyPrice)}원을 넘으면`,
    ]);
  });

  it("세부담 상한 1.5배 · 농어촌특별세 20% · 법인 2.7%와 5.0%", () => {
    expectLines([
      `| 농어촌특별세 | 종부세와 함께 | 종부세를 내는 사람. 종부세의 ${RURAL} |`,
      `올해 재산세와 종부세를 더한 금액이 **작년의 ${CAP}**를 넘으면, 넘는 만큼 종부세를 깎아 줍니다.`,
      `- **깎는 것은 종부세뿐입니다.** 재산세만으로 작년의 ${CAP}를 넘으면 종부세가 0원이 될 뿐 재산세는 그대로입니다.`,
      `  농어촌특별세는 깎고 남은 종부세의 ${RURAL}라서, 다 더한 금액은 작년의 ${CAP}를 조금 넘을 수 있습니다.`,
      `법인은 종부세를 한 가지 세율로 냅니다. 2026년 기준으로 2채 이하는 ${num1(COMPREHENSIVE_BRACKETS_CORP_2[0].rate)}%, 3채 이상은 ${num1(COMPREHENSIVE_BRACKETS_CORP_3[0].rate)}%이고 농어촌특별세 ${RURAL}가 더 붙습니다.`,
      `${GEN}원이나 ${ONE}원 공제도, 나이와 보유 기간 공제도 없습니다(아래 9가지 법인은 ${GEN}원 공제를 받음). 임대로 등록한 집이나 기숙사, 사원용 주택은 법인도 합산배제를 신고할 수 있습니다.`,
      `아래 법인은 신고하면 한 가지 세율 대신 개인과 같은 세율로 내고, ${GEN}원 공제와 ${CAP} 상한도 받습니다.`,
      `| 작년의 ${CAP} 상한 | 종합부동산세법 제10조, 시행령 제5조 |`,
      `| 농어촌특별세 ${RURAL} | 농어촌특별세법 제5조 |`,
    ]);
    expect(readGuide()).toMatch(new RegExp(`^- 작년 세금: .* ${CAP.replace(".", "\\.")}는 [\\d,]+원\\r?$`, "m"));
  });

  it("셈하는 식 — 과세표준 60% · 곱하는 세율 0.4% · 표준세율 0.1~0.4% · 다섯 가지 집의 12억", () => {
    const std = PROPERTY_TAX_BRACKETS_GENERAL.map((b) => b.rate);
    const credit = pct(PROPERTY_TAX_CREDIT_NUMERATOR_RATE);
    expectLines([
      `과세표준은 「(공시가격 합계 − 공제금액) × ${FMR}」입니다. 1세대1주택도 종부세에서는 ${FMR}를 씁니다.`,
      "공제할 재산세액 = 재산세 부과액 × (분자 ÷ 분모)",
      `분자 = (공시가 - 공제금액) × 종부세 공정시장가액비율 × 재산세 공정시장가액비율 × ${credit}`,
      "분모 = 재산세 표준세율표 적용(공시가 × 재산세 공정시장가액비율)",
      `분자에는 ${credit} 한 가지만 곱하고, 분모에는 표준세율표(${num(std[0])}~${pct(std[std.length - 1])})를 적용합니다. 집이 한 채든 여러 채든, 법인이든 같습니다.`,
      `과세표준 = (원래 집 공시가 + 함께 가진 집 공시가 합계 - ${ONE}) × ${FMR}`,
    ]);
  });

  // 엔진에 없는 사실 — 줄을 글자 그대로 붙잡는다. 법이 바뀌어 글을 고치면 이 기대값도 원문을 보고 함께 고친다
  it("내는 때 · 신청 서식 번호 · 부부 특례에서 세금을 낼 사람", () => {
    expectLines([
      "| 재산세 | 7월과 9월에 반씩 | 집을 가진 사람 모두 |",
      "재산세는 7월 16~31일과 9월 16~30일에 냅니다. 20만원 이하면 7월에 한 번에 나올 수 있습니다. 법인은 대부분 금액과 상관없이 종부세를 냅니다.",
      "- **낼 사람**: 2026년 종부세부터는 지분과 상관없이 부부가 합의해 정합니다. 그 전에는 지분이 큰 사람이었습니다.",
      "- **신청**: 처음에 9월 16~30일에 관할세무서에 신청합니다(별지 제30호 서식). 혼인관계증명서를 함께 냅니다.",
      "**신청**: 2026년까지는 다섯 가지 모두 9월 16~30일에 신청해야 합니다(별지 제24호 서식). 2027년 종합부동산세부터 지방저가주택은 신청하지 않아도 되고, 나머지는 그대로 신청합니다. 한 번 신청하고 바뀐 것이 없으면 다음 해부터는 안 해도 됩니다.",
      "**신청**: 처음에 9월 16~30일에 신청합니다(별지 제27호 서식). 바뀐 것이 없으면 다음 해부터는 안 해도 됩니다.",
      "이것을 **합산배제**라고 합니다. 재산세는 그대로 냅니다. 신고는 처음에 9월 16~30일에 하고, 바뀐 것이 없으면 다음 해부터는 안 해도 됩니다.",
      "처음에 9월 16~30일에 별지 제28호 서식과 증빙서류를 냅니다. 바뀐 것이 없으면 다음 해부터는 안 해도 됩니다.",
      "| 빼 주는 재산세, 세율을 정하는 집 수 | 종합부동산세법 시행령 제4조의3, 시행규칙 별지 제35호서식 |",
    ]);
  });

  it("「바뀐 기록」 — 2027년 1월 2일과 3일의 줄이 그대로 남아 있다", () => {
    const all = lines();
    const log = all.slice(all.findIndex((l) => l.startsWith("**바뀐 기록** · ")), all.indexOf("## 집이 한 채일 때"));
    expect(log).toEqual(expect.arrayContaining([
      "**바뀐 기록** · 2027년 1월 2일: 인구감소지역 집(2029년 12월 31일까지)과 준공 후 미분양 집(2027년 12월 31일까지)의 사는 기한,",
      "1세대1주택 재산세 특례세율은 지방세법이 따로 바뀌어 2029년까지 이어집니다.",
      "같은 날 계산도 고쳤습니다. 아래 「다섯 경우」의 집을 함께 넣으면 그 집의 공시가격과 재산세까지 더합니다. 전에는 빠져 있어",
      "2027년 1월 3일: 글 전체를 쉬운 말로 다시 썼습니다. 부부 공동명의 특례와 9가지 법인의 신청은 해마다 해야 한다고 적었던 것을,",
      "2026년 12월 31일까지 산 집뿐이라는 조건도 더했습니다. 부부가 두 집을 나눠 가졌을 때 지분이 작은 사람은 특례를 못 받는다고 적었던 것도,",
      "2026년부터 바뀐 규칙에 맞게 고쳤습니다. 공시가격이 시세의 70~80%라던 설명은 정부가 정한 비율(아파트 평균 69%)로 고쳤습니다. 예시 금액과 계산은 그대로입니다.",
    ]));
  });
});
