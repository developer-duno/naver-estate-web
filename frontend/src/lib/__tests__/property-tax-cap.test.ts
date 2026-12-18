/**
 * 보유세 세부담 상한 자동 cap 테스트 (B-1a, 세션 384 근본수정).
 * 권위 출처: 종합부동산세법 §10(종부세 150%) + 지방세법 §110③(재산세 과세표준상한 5%).
 *
 * 세션 384 재검증 결과: 지방세법 §122 는 2023.3.14 개정으로 "주택의 경우 적용하지 아니한다"는
 * 단서가 신설돼 주택 재산세에는 적용되지 않는다(150% cap 은 종부세법 §10 소관, 종부세+농특세
 * 몫에만 적용). 재산세의 상한은 §110③ 과세표준상한제 — 단 부칙 <19230> 제15조로 2024 전부터 과세된 주택은
 * 2028년까지 종전 §122(105/110/130%)도 적용된다(세션 549 B50-2 · 맨 아래 describe).
 *
 * 세션 549 B50: 재산세 과세표준상한 식을 조문에서 다시 세움 (옛 「작년 과세표준 × 1.05」는 틀린 식이었다).
 *   §110③: 상한액 = 직전 연도 과세표준 상당액 + (과세기준일 당시 시가표준액으로 산정한 과세표준 × 상한율)
 *   시행령 §109의2①: 상당액 = 직전 연도 시가표준액(없으면 올해) × 과세기준일 현재 공정시장가액비율 · ②: 상한율 = 100분의 5
 *   → cap = floor(작년 공시 × 올해 비율) + floor(올해 과세표준 × 0.05)
 *   기대값은 python 으로 따로 계산(세율표: 일반 3억 초과 0.4% − 63만, 특례 6천만 이하 0.05%).
 *
 * 케이스 설계:
 * - prevYearComprehensiveTax 미입력 → 종부세 cap 미적용, notes 에 "tax-burden-cap-150"
 * - prevYearComprehensiveTax 입력 + (종부세+농특세) > cap → cap 발동 (재산세는 별도, 영향 없음)
 * - prevYearPublishedPriceWon 미입력 → 재산세 cap 미적용, notes 에 "property-tax-base-cap-not-input"
 * - prevYearPublishedPriceWon 입력 + 재산세 과세표준 > cap → cap 발동 (세율 곱하기 전 단계)
 * - below-threshold 분기(종부세 0)에서는 재산세 과세표준상한만 유효, 종부세 150% cap 은 대상 자체가 없음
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

describe("종부세 세부담 상한 150% cap (종부세법 §10) — 미입력/0/음수", () => {
  it("prevYearComprehensiveTax 미입력 → cap 미적용, notes 에 tax-burden-cap-150", () => {
    const r = calculatePropertyTax(buildInput({}));
    expect(r.notes).toContain("tax-burden-cap-150");
    expect(r.notes).not.toContain("tax-burden-cap-applied");
    // grandTotal = 재산세(cap 미입력, 원본) + 종부세+농특세(cap 미입력, 원본)
    expect(r.grandTotal).toBe(r.uncappedGrandTotal);
  });

  it("prevYearComprehensiveTax 0 → cap 미적용 (가드)", () => {
    const r = calculatePropertyTax(buildInput({ prevYearComprehensiveTax: 0 }));
    expect(r.notes).toContain("tax-burden-cap-150");
    expect(r.grandTotal).toBe(r.uncappedGrandTotal);
  });

  it("prevYearComprehensiveTax 음수 → cap 미적용 (가드)", () => {
    const r = calculatePropertyTax(buildInput({ prevYearComprehensiveTax: -1_000_000 }));
    expect(r.grandTotal).toBe(r.uncappedGrandTotal);
  });
});

describe("종부세 세부담 상한 150% cap — 발동 케이스 (재산세는 영향 없음)", () => {
  it("prevYearComprehensiveTax 1만원 → 종부세+농특세만 1.5만원으로 cap, 재산세는 그대로 더해짐", () => {
    const r = calculatePropertyTax(buildInput({ prevYearComprehensiveTax: 10_000 }));
    expect(r.notes).toContain("tax-burden-cap-applied");
    expect(r.notes).not.toContain("tax-burden-cap-150");
    // grandTotal = propertyTax(원본) + min(comprehensiveTax+ruralTax, 15_000)
    expect(r.grandTotal).toBe(r.propertyTax + 15_000);
    expect(r.uncappedGrandTotal).toBeGreaterThan(r.grandTotal); // 원본은 cap 전이라 더 큼
  });

  it("prevYearComprehensiveTax 입력 + (종부세+농특세) ≤ cap → cap 발동 안 함", () => {
    const r = calculatePropertyTax(buildInput({
      prevYearComprehensiveTax: 100_000_000_000, // cap = 1500억 (말도 안 되게 큼 — 절대 발동 안 함)
    }));
    expect(r.grandTotal).toBe(r.uncappedGrandTotal);
    expect(r.notes).toContain("tax-burden-cap-applied"); // cap 산식은 활성, 단지 미발동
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

describe("below-threshold 분기 (종부세 0) — 재산세 과세표준상한만 유효, 종부세 150% cap 은 대상 없음", () => {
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

  it("공시 1억 (종부세 0) — prevYearComprehensiveTax 를 입력해도 영향 없음 (종부세가 0이라 cap 대상 자체가 없음)", () => {
    const withoutComp = calculatePropertyTax(buildInput({ publishedPriceWon: 100_000_000 }));
    const withComp = calculatePropertyTax(buildInput({
      publishedPriceWon: 100_000_000,
      prevYearComprehensiveTax: 1,
    }));
    expect(withComp.branch).toBe("below-threshold");
    expect(withComp.grandTotal).toBe(withoutComp.grandTotal); // 재산세만 있으므로 종부세 cap 무관
  });
});

describe("uncappedGrandTotal 보존", () => {
  it("cap 발동 시에도 uncappedGrandTotal 은 원본 산식 결과를 보존한다", () => {
    const r = calculatePropertyTax(buildInput({ prevYearComprehensiveTax: 100_000 }));
    expect(r.uncappedGrandTotal).toBe(r.propertyTax + r.comprehensiveTax + r.ruralTax);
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
