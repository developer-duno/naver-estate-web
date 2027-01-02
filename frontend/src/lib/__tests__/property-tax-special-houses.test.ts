/**
 * 보유세 — 1세대1주택 5종 특례주택 (PDF #12) 단위 테스트.
 * 권위 출처: PDF #12 페이지 1~4 본문 직접 인용 + PDF #2 페이지 4 산식 박제.
 * 안분 산식: 세액공제 = compTaxAfterPropertyCredit × ((합산 공시가격 − 나누는 특례주택) / 합산 공시가격) × 공제율 (한도 80%) — 종부세법 §9⑦ 2026년 판.
 *
 * 세션 604 (B143): SH-1~6·12~15 · B23-1 은 틀린 값을 정답으로 굳히고 있어 절대값으로 바꿨다. 조문 셋이 모두 빠져 있었다.
 *   ① 종부세법 §8① 「납세의무자별로 주택의 공시가격을 합산」 — 빼 주는 것은 §8②(합산배제)뿐이라 특례주택의 공시가격도 더한다
 *   ② 지방세법 §111·§113② — 특례주택도 집마다 재산세(일반세율 · 60%)를 내고, 그 세금이 공제할 재산세액(시행령 §4의3①)에도 들어간다
 *   ③ 지방세법 시행령 §110의2① — 재산세 주택 수에서 빠지는 것은 5년 안 상속과 인구감소(관심)지역 1채뿐. 그 밖이면 첫 집도 일반세율 · 60%
 *   기대값 = 설계반이 코드와 따로 쓴 파이썬 손셈(reviews/s604/report-design-b143.md 의 식). 종류별 표와 홈택스 대조 = property-tax-special-houses-base.test.ts
 */

import { describe, it, expect } from "vitest";
import { calculatePropertyTax } from "@/lib/property-tax";
import type { PropertyTaxInput, PropertyTaxResult } from "@/lib/property-tax-types";

function buildInput(over: Partial<PropertyTaxInput>): PropertyTaxInput {
  return {
    publishedPriceWon: 0, houses: 1,
    isSingleHouseEligible: true,
    ageYears: 0, holdYears: 0,
    ...over,
  };
}

/** 첫 집+특례주택의 [재산세 합, 특례주택 몫, 공제할 재산세액, 세액공제, 종부세, 총 부담] */
function amounts(r: PropertyTaxResult) {
  return [r.propertyTax, r.specialHousesPropertyTax, r.comprehensivePropertyTaxCredit, r.comprehensiveTaxCredit, r.comprehensiveTax, r.grandTotal];
}

describe("calculatePropertyTax — 5종 특례주택 (PDF #12)", () => {
  // #SH-1: PDF #12 안분 산식 핵심 검증 (15억 1주택 + 5억 일시적2주택)
  it("#SH-1 일시적2주택 1채 + 안분 손계산 (15억 + 5억 = 0.75 비율)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      houses: 1, isSingleHouseEligible: true,
      ageYears: 65, holdYears: 10,
      specialHouses: { temporary2: { count: 1, publishedAverage: 50_000 } }, // 만원, → 5억 (50,000만원 = 5억원)
    }));
    expect(r.branch).toBe("single-house");
    expect(r.notes).toContain("special-houses-applied");
    expect(r.notes).toContain("special-houses-credit-prorated");
    expect(r.notes).toContain("single-house-deduction-12e");
    // 세액공제 안분 비율 = 15억 / (15억 + 5억) = 0.75
    // 공제율 = min(0.30 + 0.40, 0.80) = 0.70
    // 옛 단언 「특례주택이 없을 때의 세액공제 × 0.75」는 산출세액이 그대로라는 전제(①②가 빠진 값)였다
    expect(r.comprehensiveTaxBase).toBe(480_000_000); // (15억 + 5억 − 12억) × 60%
    expect(amounts(r)).toEqual([3_540_000, 570_000, 977_956, 935_573, 846_471, 4_555_765]);
  });

  // #SH-2: 상속주택 1채 + 65세 + 10년 (안분 × 0.70 공제율)
  it("#SH-2 상속주택 1채 + 65세 + 10년 — 안분 적용 후 세액공제 < 비안분", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 2_000_000_000,
      ageYears: 65, holdYears: 10,
      specialHouses: { inherited: { count: 1, publishedAverage: 100_000 } }, // 10억 (100,000만원 = 10억원)
    }));
    expect(r.notes).toContain("special-houses-applied");
    expect(r.notes).toContain("age-deduction-eligible");
    expect(r.notes).toContain("hold-deduction-eligible");
    expect(r.comprehensiveTaxBase).toBe(1_080_000_000); // (20억 + 10억 − 12억) × 60%
    expect(amounts(r)).toEqual([4_740_000, 1_770_000, 1_906_592, 3_030_256, 3_463_152, 8_895_782]);
  });

  // #SH-3: 지방저가주택 1채 + 4억 (자격 본인 책임)
  it("#SH-3 지방저가주택 1채 + 4억 (자격 본인 책임 명시)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_300_000_000,
      ageYears: 60, holdYears: 5,
      specialHouses: { ruralLowPrice: { count: 1, publishedAverage: 40_000 } }, // 4억 (40,000만원)
    }));
    expect(r.notes).toContain("special-houses-applied");
    expect(r.branch).toBe("single-house");
    expect(r.comprehensiveTaxBase).toBe(300_000_000); // (13억 + 4억 − 12억) × 60%
    expect(amounts(r)).toEqual([2_910_000, 420_000, 607_304, 273_059, 619_637, 3_653_564]);
  });

  // #SH-4: 인구감소지역주택 1채
  it("#SH-4 인구감소지역주택 1채 + 65세", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      ageYears: 65, holdYears: 0,
      specialHouses: { populationDecline: { count: 1, publishedAverage: 30_000 } }, // 3억 (30,000만원)
    }));
    expect(r.notes).toContain("special-houses-applied");
    // 세액공제를 나누지 않는다 — 2026년 판 종부세법 §9⑦ 은 §8④ 의 집만 나누고, 조특법 §71의2 집은 2027년 판 §9⑦5호에서 들어온다
    expect(r.notes).not.toContain("special-houses-credit-prorated");
    expect(r.comprehensiveTaxBase).toBe(360_000_000); // (15억 + 3억 − 12억) × 60%
    expect(amounts(r)).toEqual([2_340_000, 270_000, 573_677, 403_896, 942_427, 3_470_912]);
  });

  // #SH-5: 준공후미분양주택 1채
  it("#SH-5 준공후미분양주택 1채 + 70세", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_400_000_000,
      ageYears: 70, holdYears: 15,
      specialHouses: { postCompletionUnsold: { count: 1, publishedAverage: 50_000 } }, // 5억 (50,000만원)
    }));
    expect(r.notes).toContain("special-houses-applied");
    // 공제율 = min(0.40 + 0.50, 0.80) = 0.80 (한도 80% 적용) · 조특법 §98의9 집도 2026년에는 나누지 않는다
    expect(r.notes).not.toContain("special-houses-credit-prorated");
    expect(r.comprehensiveTaxBase).toBe(420_000_000); // (14억 + 5억 − 12억) × 60%
    expect(amounts(r)).toEqual([3_300_000, 570_000, 846_412, 1_194_870, 298_718, 3_658_461]);
  });

  // #SH-6: 5종 동시 보유 — 몫을 빼는 것은 대체취득·상속·지방 저가, 분모는 합산한 집 전부
  it("#SH-6 5종 동시 보유 (총 5채, 합계 15억 · 몫을 빼는 것은 10억) — 안분 비율 25/35", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 2_000_000_000,
      ageYears: 65, holdYears: 10,
      specialHouses: {
        temporary2: { count: 1, publishedAverage: 30_000 },     // 3억 (30,000만원)
        inherited: { count: 1, publishedAverage: 50_000 },      // 5억
        ruralLowPrice: { count: 1, publishedAverage: 20_000 },  // 2억
        populationDecline: { count: 1, publishedAverage: 20_000 },  // 2억
        postCompletionUnsold: { count: 1, publishedAverage: 30_000 },  // 3억
      },
    }));
    // 안분 비율 = (35억 − 10억) / 35억 — §9⑦ 「공시가격합계액으로 안분하여 계산한 금액을 제외한 금액」. 합계액은 합산한 집 전부다
    // 옛 20/35 는 인구감소지역·준공후미분양의 몫까지 뺀 값, 옛 20/30 은 그 둘을 합계액에서도 빠뜨린 값
    expect(r.notes).toContain("special-houses-applied");
    expect(r.notes).toContain("special-houses-credit-prorated");
    expect(r.comprehensiveTaxBase).toBe(1_380_000_000); // (20억 + 15억 − 12억) × 60%
    expect(amounts(r)).toEqual([5_580_000, 1_410_000, 2_378_501, 4_780_749, 4_780_750, 11_316_900]);
  });

  // #SH-7: specialHouses 입력했지만 houses=2 → normalize 0 강제 (회귀)
  it("#SH-7 다주택자 시도 (houses=2) — 자동 차단 + Notice push", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 2_000_000_000,
      houses: 2, isSingleHouseEligible: false,
      specialHouses: { temporary2: { count: 1, publishedAverage: 50_000 } },
    }));
    expect(r.notes).toContain("special-houses-multi-house-blocked");
    expect(r.notes).not.toContain("special-houses-applied");
    expect(r.notes).not.toContain("special-houses-credit-prorated");
  });

  // #SH-8: specialHouses 입력했지만 isSingleHouseEligible=false → normalize 0 강제
  it("#SH-8 1세대1주택 자격 미충족 — 자동 차단 (Notice 미push, multi-house blocked 아님)", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      houses: 1, isSingleHouseEligible: false,
      specialHouses: { inherited: { count: 1, publishedAverage: 50_000 } },
    }));
    expect(r.notes).not.toContain("special-houses-applied");
    expect(r.notes).not.toContain("special-houses-multi-house-blocked"); // houses=1 이라 multi 아님
    expect(r.notes).not.toContain("special-houses-corp-blocked"); // 비법인
  });

  // #SH-9: specialHouses + 법인 → normalize 0 강제 + Notice push
  it("#SH-9 법인 차단 — corporation-no-credit 와 함께 special-houses-corp-blocked push", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 5_000_000_000, houses: 2,
      isCorporation: true, isSingleHouseEligible: false,
      specialHouses: { temporary2: { count: 1, publishedAverage: 100_000 } },
    }));
    expect(r.branch).toBe("corporation");
    expect(r.notes).toContain("special-houses-corp-blocked");
    expect(r.notes).not.toContain("special-houses-applied");
  });

  // #SH-10: 부부 공동명의 + specialHouses → B-5 우선, 안분 비활성
  it("#SH-10 부부 공동명의 1주택자 특례 + 5종 — B-5 우선, special-houses-spouse-joint-priority push", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      houses: 1, isSingleHouseEligible: true,
      isSpouseJointSingleHouse: true,
      ageYears: 65, holdYears: 10,
      specialHouses: { inherited: { count: 1, publishedAverage: 50_000 } },
    }));
    expect(r.notes).toContain("spouse-joint-single-house-applied"); // B-5 활성
    expect(r.notes).toContain("special-houses-spouse-joint-priority"); // 우선 적용 안내
    expect(r.notes).not.toContain("special-houses-credit-prorated"); // 안분 비활성
  });

  // #SH-11: 회귀 보존 — specialHouses 미입력 시 기존 결과 100% 동일
  it("#SH-11 회귀 보존 — specialHouses=undefined 시 기존 산식 100% 동일", () => {
    const without = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      ageYears: 65, holdYears: 10,
    }));
    const withUndef = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      ageYears: 65, holdYears: 10,
      specialHouses: undefined,
    }));
    expect(withUndef).toEqual(without);
  });

  // #SH-12: 공시가격을 안 넣은 특례주택 — 값은 0 으로 두고 경고를 붙인다
  it("#SH-12 count > 0 + publishedAverage = 0 → 안분 없음 + 공시가격 빠짐 경고, 첫 집 재산세는 일반세율", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      ageYears: 65, holdYears: 10,
      specialHouses: { temporary2: { count: 1, publishedAverage: 0 } },
    }));
    // 옛 주석은 「정리 함수가 이 줄을 지운다」였으나 사실이 아니다 — 채수 1 · 가격 0 은 남는다
    expect(r.notes).toContain("special-houses-price-missing");
    expect(r.notes).not.toContain("special-houses-credit-prorated");
    // 옛 단언 「특례주택이 없을 때와 같다」는 ③ 과 다르다 — 일시적 2주택을 가졌으면 첫 집도 일반세율 · 60%(재산세 2,970,000)
    expect(amounts(r)).toEqual([2_970_000, 0, 432_000, 327_600, 140_400, 3_138_480]);
  });

  // #SH-13: 세션 113 자동 합산 — count=2 + publishedAverage=10억 → 합계 20억 자동 (안분 분모 = 1주택 + 자동합산)
  it("#SH-13 상속 2채 × 평균 5억 — 공시가격 합은 1채 × 10억과 같고 재산세는 집마다라 다르다", () => {
    // 본인 1주택 15억 + 상속 2채 (1주택당 5억 평균 → 자동 합산 10억)
    // 안분 비율 = 15억 / (15억 + 10억) = 0.6
    // 옛 단언 「1채 × 10억과 세금이 같다」는 지방세법 §113②(주택별로 세율 적용)와 다르다 — 5억 2채는 57만 × 2, 10억 1채는 177만
    const rAuto = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      ageYears: 65, holdYears: 10,
      specialHouses: { inherited: { count: 2, publishedAverage: 50_000 } }, // count=2 × 평균 5억 = 10억
    }));
    const rManual = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      ageYears: 65, holdYears: 10,
      specialHouses: { inherited: { count: 1, publishedAverage: 100_000 } }, // count=1 × 평균 10억 = 10억 (동일 합계)
    }));
    expect(rAuto.notes).toContain("special-houses-credit-prorated");
    expect(rAuto.comprehensiveTaxBase).toBe(rManual.comprehensiveTaxBase);
    expect(rAuto.comprehensiveTaxBase).toBe(780_000_000); // (15억 + 10억 − 12억) × 60%
    expect(amounts(rAuto)).toEqual([3_210_000, 1_140_000, 1_142_673, 1_788_077, 2_469_250, 6_173_100]);
    expect(amounts(rManual)).toEqual([3_840_000, 1_770_000, 1_366_936, 1_693_886, 2_339_178, 6_647_013]);
  });

  // #SH-14: 자동 합산 + 다중 카테고리 — 일시적2주택 1채 + 상속 2채 (각각 평균 다름) 자동 합산
  it("#SH-14 자동 합산 (세션 113) — 다중 카테고리 (일시적2주택 1채 × 3억 + 상속 2채 × 4억) = 11억 안분", () => {
    // 본인 1주택 15억 (12억 공제 후 과세표준 양수) + 일시적2주택 1×3억 + 상속 2×4억 = 자동 합산 분모 = 15 + 3 + 8 = 26억
    // 안분 비율 = 15 / 26
    const rAuto = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      ageYears: 65, holdYears: 10,
      specialHouses: {
        temporary2: { count: 1, publishedAverage: 30_000 },  // 1채 × 3억 = 3억
        inherited: { count: 2, publishedAverage: 40_000 },   // 2채 × 4억 = 8억
      },
    }));
    // 옛 단언 「상속 1채 × 8억과 같다」도 §113② 때문에 깨진다(4억 2채 42만 × 2 ≠ 8억 1채)
    expect(rAuto.notes).toContain("special-houses-credit-prorated");
    expect(rAuto.comprehensiveTaxBase).toBe(840_000_000); // (15억 + 11억 − 12억) × 60%
    expect(amounts(rAuto)).toEqual([4_080_000, 1_110_000, 1_466_181, 1_830_964, 2_702_855, 7_323_426]);
  });

  // #SH-15: count=3 (최대) 자동 합산
  it("#SH-15 자동 합산 (세션 113) — count=3 (최대) × 평균 1억 = 합계 3억", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      ageYears: 65, holdYears: 10,
      // 옛 시험은 지방 저가 3채였다 — 법은 「1주택」(종부세법 시행령 §4의2③)이라 채수 제한이 없는 상속으로 바꿨다
      specialHouses: { inherited: { count: 3, publishedAverage: 10_000 } }, // 3채 × 1억 = 3억
    }));
    expect(r.notes).toContain("special-houses-applied");
    expect(r.notes).toContain("special-houses-credit-prorated");
    // 옛 단언 「1채 × 3억과 같다」도 §113② 때문에 깨진다(1억 3채 6만 × 3 ≠ 3억 1채 27만)
    expect(r.comprehensiveTaxBase).toBe(360_000_000); // (15억 + 3억 − 12억) × 60%
    expect(amounts(r)).toEqual([2_250_000, 180_000, 551_612, 798_226, 570_162, 2_934_194]);
  });
});

describe("calculatePropertyTax — B-3 (공동명의) × 5종 (PDF #12) × PDF #13 상호작용 (세션 113 Phase B-2)", () => {
  // #B23-1: B-3 공동명의 50% × 5종 1채 — ownership ratio 가 effectivePublished 에만 적용 (특례주택은 100% 기준)
  it("#B23-1 공동명의 50% × 일시적2주택 1채 — 안분 분자에 본인 지분 50% 만 반영", () => {
    // 본인 1주택 20억 × 50% = 10억 effectivePublished + 일시적2주택 1×5억 = 5억
    // 안분 분모 = 10억 + 5억 = 15억, 분자 = 10억, 비율 = 0.667
    // 세션 535: 다른 세대와 함께 가진 경우만 1세대1주택자 + 5종 특례 대상(종부세법 시행령 §2의3① · 법 §8④)
    const rJoint = calculatePropertyTax(buildInput({
      publishedPriceWon: 2_000_000_000,
      ageYears: 65, holdYears: 10,
      ownershipRatio: 0.5, coOwnerType: "other-household",
      specialHouses: { temporary2: { count: 1, publishedAverage: 50_000 } },
    }));
    // 단독명의 동일 지분 (10억 단독) + 5종 5억 → 안분 비율 = 0.667 동일
    const rSingle = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_000_000_000,
      ageYears: 65, holdYears: 10,
      specialHouses: { temporary2: { count: 1, publishedAverage: 50_000 } },
    }));
    // 다른 세대 공유 + 1세대1주택 체크 → ownership-applied + ownership-single-house-warning Notice 푸시
    expect(rJoint.notes).toContain("ownership-applied");
    expect(rJoint.notes).toContain("ownership-single-house-warning");
    expect(rJoint.notes).not.toContain("co-owner-same-household-9e");
    expect(rJoint.notes).toContain("special-houses-applied");
    // 다른 세대 공유는 1세대1주택자 → 양쪽 모두 12억 공제 적용
    expect(rJoint.comprehensiveDeduction).toBe(rSingle.comprehensiveDeduction);
    expect(rJoint.comprehensiveDeduction).toBe(1_200_000_000);
    // 세션 604: 합산 = 내 몫 10억 + 특례주택 5억(지분을 곱하지 않는다). 옛 계산은 10억만 봐서 둘 다 종부세 0 이었다
    expect(rJoint.comprehensiveTaxBase).toBe(180_000_000);
    expect(amounts(rJoint)).toEqual([2_655_000, 570_000, 386_181, 239_782, 274_037, 2_983_844]);
    expect(amounts(rSingle)).toEqual([2_340_000, 570_000, 340_363, 261_163, 298_474, 2_698_168]);
  });

  // 세션 535: 같은 세대가 함께 가진 집은 1세대1주택자가 아니라 5종 특례주택 입력을 무시(normalize 에서 비움)
  it("#B23-1b 공동명의 50% · 같은 세대 × 일시적2주택 1채 — 5종 무시 · 9억 공제 · 5종 안 넣은 것과 같은 값", () => {
    const rSame = calculatePropertyTax(buildInput({
      publishedPriceWon: 2_000_000_000,
      ageYears: 65, holdYears: 10,
      ownershipRatio: 0.5, coOwnerType: "same-household",
      specialHouses: { temporary2: { count: 1, publishedAverage: 50_000 } },
    }));
    const rNoSpecial = calculatePropertyTax(buildInput({
      publishedPriceWon: 2_000_000_000,
      ageYears: 65, holdYears: 10,
      ownershipRatio: 0.5, coOwnerType: "same-household",
    }));
    expect(rSame.notes).toContain("co-owner-same-household-9e");
    expect(rSame.notes).not.toContain("ownership-single-house-warning");
    expect(rSame.notes).not.toContain("special-houses-applied");
    expect(rSame.notes).not.toContain("special-houses-credit-prorated");
    expect(rSame.comprehensiveDeduction).toBe(900_000_000);
    expect(rSame.comprehensiveTaxCredit).toBe(0);
    expect(rSame).toEqual(rNoSpecial);
  });

  // #B23-2: B-5 부부 공동명의 1주택 특례 우선 적용 시 ownership ratio 강제 1.0 + 5종 안분 비활성
  it("#B23-2 B-5 부부 공동명의 + 5종 입력 — special-houses-spouse-joint-priority Notice + 안분 비활성", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 1_500_000_000,
      ageYears: 65, holdYears: 10,
      ownershipRatio: 0.5,
      isSpouseJointSingleHouse: true,
      specialHouses: { inherited: { count: 2, publishedAverage: 30_000 } },
    }));
    // B-5 우선 적용 → ratio=1 강제 + 5종 안분 비활성
    expect(r.notes).toContain("spouse-joint-single-house-applied");
    expect(r.notes).toContain("special-houses-spouse-joint-priority");
    expect(r.notes).not.toContain("special-houses-credit-prorated"); // 안분 비활성
    expect(r.notes).not.toContain("ownership-applied"); // ratio=1 강제로 미푸시
  });

  // #B23-3: B-3 공동명의 + PDF #13 4종 — ratio 는 종부세 산정에만, PDF #13 은 세율 분기에만 영향
  // 둘 다 1세대1주택 자격 무관이라 다주택 케이스로 검증
  it("#B23-3 공동명의 50% (다주택) × PDF #13 4종 — 종부세 ratio 적용 + BRACKETS_2 다운판정 양립", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000,
      houses: 3,
      isSingleHouseEligible: false, // 다주택 케이스 명시 (buildInput default true 오버라이드)
      ownershipRatio: 0.5,
      specialHousesRateApply: { inheritedRA: { count: 1 } },
    }));
    // 다주택 + isSingleHouseEligible=false → ownership-warning 미푸시 (1세대1주택 자격 무)
    expect(r.notes).toContain("ownership-applied");
    expect(r.notes).not.toContain("ownership-single-house-warning"); // 1세대1주택 자격 무 → warning 없음
    expect(r.notes).toContain("rate-apply-exclusion-applied");
    expect(r.notes).toContain("rate-apply-exclusion-downgraded"); // 3주택 → 2주택 다운판정
    // ratio 50% 적용 검증: 동일 입력에서 ratio=1 vs ratio=0.5 → 종부세 다름
    const rFull = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000,
      houses: 3,
      isSingleHouseEligible: false,
      ownershipRatio: 1,
      specialHousesRateApply: { inheritedRA: { count: 1 } },
    }));
    expect(r.comprehensiveTax).toBeLessThan(rFull.comprehensiveTax); // 50% 지분 → 종부세 감소
    // 값 단언(세션 533): 다운판정 뒤 BRACKETS_2 라 기대값 표 S1(30억·지분 50%)과 같은 값
    // 재산세 내 몫 = floor(657만 × 0.5) · 공제 = floor(3,285,000 × 864,000 / 2,970,000) = 955,636
    expect(r.propertyTax).toBe(3_285_000);
    expect(r.comprehensivePropertyTaxCredit).toBe(955_636);
    expect(r.comprehensiveTax).toBe(964_364);
  });

  // #B23-4: 트리플 — B-3 + 5종 (PDF #12) + PDF #13 4종 동시 입력 (1세대1주택 자격, 다주택 효과는 별도)
  // 1세대1주택자라 PDF #13 효과 없음 (이미 BRACKETS_2), 5종은 안분 적용, B-3 ratio 도 적용
  // 본인 공시가 30억 × 50% = 15억 (12억 공제 후 양수, branch=single-house 진입)
  it("#B23-4 트리플 (B-3 50% + 5종 PDF #12 + PDF #13 4종) — 모든 Notice 정확 발동 + 산식 충돌 0", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000,
      houses: 1,
      isSingleHouseEligible: true,
      ageYears: 65, holdYears: 10,
      ownershipRatio: 0.5, coOwnerType: "other-household", // 세션 535: 다른 세대 공유만 1세대1주택자
      specialHouses: { inherited: { count: 1, publishedAverage: 50_000 } },
      specialHousesRateApply: { inheritedRA: { count: 1 } },
    }));
    expect(r.notes).toContain("ownership-applied");
    expect(r.notes).toContain("ownership-single-house-warning");
    expect(r.notes).toContain("special-houses-applied");
    expect(r.notes).toContain("rate-apply-exclusion-applied");
    expect(r.notes).toContain("rate-apply-exclusion-no-effect"); // 1주택이라 PDF #13 효과 없음
    expect(r.branch).toBe("single-house"); // 1세대1주택 자격 유지
    expect(r.notes).not.toContain("rate-apply-house-not-entered"); // 같은 상속주택을 5종 칸에도 넣었다
    expect(amounts(r)).toEqual([2_955_000, 570_000, 845_834, 1_004_936, 909_230, 4_046_076]);
  });

  // 세션 535: 같은 트리플을 같은 세대 공유로 → 1세대1주택자 아님 · 5종 무시 · 일반 과세(multi-house)
  it("#B23-4b 트리플 · 같은 세대 공유 — 5종 무시 · 9억 공제 · branch multi-house", () => {
    const r = calculatePropertyTax(buildInput({
      publishedPriceWon: 3_000_000_000,
      houses: 1,
      isSingleHouseEligible: true,
      ageYears: 65, holdYears: 10,
      ownershipRatio: 0.5, coOwnerType: "same-household",
      specialHouses: { inherited: { count: 1, publishedAverage: 50_000 } },
      specialHousesRateApply: { inheritedRA: { count: 1 } },
    }));
    expect(r.notes).toContain("co-owner-same-household-9e");
    expect(r.notes).not.toContain("ownership-single-house-warning");
    expect(r.notes).not.toContain("special-houses-applied");
    expect(r.notes).toContain("rate-apply-exclusion-no-effect");
    expect(r.comprehensiveDeduction).toBe(900_000_000);
    expect(r.comprehensiveTaxCredit).toBe(0);
    expect(r.branch).toBe("multi-house");
  });
});
