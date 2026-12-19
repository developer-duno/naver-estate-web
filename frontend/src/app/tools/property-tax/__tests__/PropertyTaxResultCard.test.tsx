import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import PropertyTaxResultCard from "@/app/tools/property-tax/PropertyTaxResultCard";
import type { PropertyTaxResult } from "@/lib/property-tax-types";
import { calculatePropertyTax } from "@/lib/property-tax";

// CopyButton 이 쓰는 sonner 토스트 모킹 (Toaster 미마운트)
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// 테스트 데이터 팩토리 (testing.md 룰 — 하드코딩 금지)
function buildTestResult(over: Partial<PropertyTaxResult>): PropertyTaxResult {
  return {
    branch: "single-house",
    propertyTaxBase: 600_000_000, propertyTaxWhole: 1_000_000, propertyTax: 1_000_000,
    comprehensiveDeduction: 1_200_000_000, comprehensiveTaxBase: 0,
    comprehensiveTaxBeforeDeduction: 0, comprehensivePropertyTaxCredit: 0, comprehensiveTaxCredit: 0, comprehensiveTax: 0,
    totalTax: 1_000_000, ruralTax: 0, grandTotal: 1_000_000,
    uncappedGrandTotal: 1_000_000, wasCapped: false, comprehensiveWasCapped: false, comprehensiveCapCut: 0,
    effectiveRate: 0.001,
    appliedRate: { property: 0.0035, comprehensive: 0, propertyFairMarketRatio: 0.6 },
    notes: ["disclaimer"], ...over,
  };
}

describe("PropertyTaxResultCard 분기별 라벨 (4분기 × 누진세율 표기)", () => {
  it("empty 분기 → 표 미렌더 + 안내문만 (공시가격을 입력하세요)", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "empty",
      propertyTaxBase: 0, propertyTax: 0, comprehensiveDeduction: 0,
      totalTax: 0, grandTotal: 0,
      appliedRate: { property: 0, comprehensive: 0, propertyFairMarketRatio: 0.6 },
    })} />);
    expect(screen.getByText(/공시가격을 입력하세요/)).toBeInTheDocument();
    // 표 자체 미렌더 — 재산세 라벨 0건
    expect(screen.queryByText(/재산세 \(/)).not.toBeInTheDocument();
  });

  it("below-threshold 분기 → 종부세 (공제 미만) 회색 표기", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "below-threshold",
      appliedRate: { property: 0.001, comprehensive: 0, propertyFairMarketRatio: 0.6 },
    })} />);
    expect(screen.getByText(/종부세 과세표준 0/)).toBeInTheDocument();
    expect(screen.getByText(/종부세 \(공제 미만\)/)).toBeInTheDocument();
    expect(screen.getByText(/재산세 \(공정시장 60% × 0.1%\)/)).toBeInTheDocument();
  });

  it("single-house 분기 + 세액공제 → 세액공제 행 표시 + grandTotal 강조", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "single-house",
      comprehensiveTaxBeforeDeduction: 5_000_000, comprehensivePropertyTaxCredit: 0,
      comprehensiveTaxCredit: 2_000_000,
      comprehensiveTax: 3_000_000,
      ruralTax: 600_000,
      totalTax: 4_000_000, grandTotal: 4_600_000,
      appliedRate: { property: 0.0035, comprehensive: 0.005, propertyFairMarketRatio: 0.6 },
    })} />);
    expect(screen.getByText(/1세대1주택자/)).toBeInTheDocument();
    expect(screen.getByText(/세액공제 \(연령\+보유\)/)).toBeInTheDocument();
    expect(screen.getByText(/-2,000,000원/)).toBeInTheDocument();
    expect(screen.getByText(/4,600,000원/)).toBeInTheDocument();
    expect(screen.getByText(/농특세 \(종부세 × 20%\)/)).toBeInTheDocument();
  });

  it("multi-house 분기 + 농특세 표시 (3주택+ 과세표준 12억 초과 중과)", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "multi-house",
      propertyTax: 5_000_000,
      comprehensiveTax: 30_000_000, ruralTax: 6_000_000,
      totalTax: 35_000_000, grandTotal: 41_000_000,
      appliedRate: { property: 0.004, comprehensive: 0.027, propertyFairMarketRatio: 0.6 },
      notes: ["disclaimer", "general-deduction-9e", "multi-heavy-25e"],
    })} />);
    // 세션 535: 옛 이름표 「다주택자 …」는 집 한 채 손님(1주택 체크 안 함·같은 세대 공유)에게도 떠서 「일반 과세」로 바꿨다
    expect(screen.getByText("일반 과세 (공제 9억 · 3주택 이상은 과세표준 12억 초과분 중과)")).toBeInTheDocument();
    expect(screen.queryByText(/다주택자/)).not.toBeInTheDocument();
    expect(screen.getByText(/재산세 \(공정시장 60% × 0.4%\)/)).toBeInTheDocument();
    expect(screen.getByText(/종부세 \(2.7%\)/)).toBeInTheDocument();
    expect(screen.getByText(/41,000,000원/)).toBeInTheDocument();
    // 안내 제목(multi-heavy-25e)은 그대로
    expect(screen.getByText("⚠ 3주택 이상 + 과세표준 12억 초과 = 중과 세율")).toBeInTheDocument();
  });

  it("ruralTax === 0 시 농특세 행 hidden (4행 → 3행)", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "below-threshold", ruralTax: 0,
    })} />);
    expect(screen.queryByText(/농특세 \(종부세 × 20%\)/)).not.toBeInTheDocument();
  });

  it("comprehensiveTaxCredit === 0 시 세액공제 행 hidden", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      comprehensiveTaxCredit: 0,
    })} />);
    expect(screen.queryByText(/세액공제 \(연령\+보유\)/)).not.toBeInTheDocument();
  });

  it("R12 답습 — appliedRate 0 fallback 정상 (NaN 회피)", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      appliedRate: { property: 0, comprehensive: 0, propertyFairMarketRatio: 0.6 },
    })} />);
    expect(screen.getByText(/재산세 \(공제 미만\)/)).toBeInTheDocument();
    expect(screen.getByText(/종부세 \(공제 미만\)/)).toBeInTheDocument();
  });

  // 세션 264 검증 갭 보강: 법인 분기 종부세 5.0% 라벨 렌더 (단일세율 상한). 기존엔 multi-house 2.7% 만 검증됨.
  it("corporation 분기 + 종부세 5.0% → '종부세 (5%)' 라벨 + 법인 분기 텍스트", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "corporation",
      propertyTax: 5_000_000,
      comprehensiveTaxBeforeDeduction: 50_000_000,
      comprehensiveTax: 50_000_000, ruralTax: 10_000_000,
      totalTax: 55_000_000, grandTotal: 65_000_000,
      // 법인 3주택+ 단일세율 5.0% (재산세 일반 0.4% × FMR 60%)
      appliedRate: { property: 0.004, comprehensive: 0.05, propertyFairMarketRatio: 0.6 },
      notes: ["disclaimer", "corporation-flat-rate-applied"],
    })} />);
    // 분기 박스 라벨 (하단 안내문 "법인 보유 주택은..." 과 충돌 회피 위해 정확 매칭)
    expect(screen.getByText("법인 보유 (단일세율 2.7% / 5.0%, 공제 없음)")).toBeInTheDocument();
    // formatPropertyRateLabel: (0.05*100).toFixed(2).replace(/\.?0+$/,"") = "5"
    expect(screen.getByText(/종부세 \(5%\)/)).toBeInTheDocument();
    expect(screen.getByText(/재산세 \(공정시장 60% × 0.4%\)/)).toBeInTheDocument();
  });

  // 세션 264 검증 갭 보강: 1세대1주택 차등 공정시장가액비율 43~45% 라벨 (§109). 기존엔 60% 만 검증됨.
  it("single-house 차등 FMR 43% → '재산세 (공정시장 43% × 0.05%)' 라벨", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "single-house",
      // 1주택 특례세율 0.05% (6천만 이하 구간) + 차등 FMR 43% (3억 이하)
      appliedRate: { property: 0.0005, comprehensive: 0, propertyFairMarketRatio: 0.43 },
    })} />);
    // Math.round(0.43*100)=43, (0.0005*100).toFixed(2).replace(/\.?0+$/,"") = "0.05"
    expect(screen.getByText(/재산세 \(공정시장 43% × 0.05%\)/)).toBeInTheDocument();
  });

  it("single-house 차등 FMR 45% → '재산세 (공정시장 45% × ...)' 라벨 (6억 초과)", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "single-house",
      appliedRate: { property: 0.0035, comprehensive: 0, propertyFairMarketRatio: 0.45 },
    })} />);
    expect(screen.getByText(/재산세 \(공정시장 45% × 0.35%\)/)).toBeInTheDocument();
  });

  it("세부담 상한 150% 미반영 안내 — Notices 통해 표시 (notes 에 키 포함 시)", () => {
    // 황색 박스는 ResultCard 본체에서 빠지고 Notices 컴포넌트로 위임됨
    render(<PropertyTaxResultCard result={buildTestResult({
      notes: ["disclaimer", "tax-burden-cap-150"],
    })} />);
    expect(screen.getByText(/세부담 상한 150% 미반영/)).toBeInTheDocument();
  });

  // 세션 568: 종부세법 §10 — 엔진 결과를 그대로 그려 본다 (숫자 근거 = property-tax-cap.test.ts 식 풀이)
  const CAP_LINE = /재산세와 종부세를 더한 세금이 작년의 1\.5배를 넘어/;
  const calc = (publishedPriceWon: number, prevYearPublishedPriceWon?: number) => calculatePropertyTax({
    publishedPriceWon, houses: 1, isSingleHouseEligible: true, ageYears: 45, holdYears: 3, prevYearPublishedPriceWon,
  });

  it("상한 걸림(14억 → 18억) → 합계 3,682,800원 + 깎은 종부세 + 깎기 전 총 부담 + 작년 세금 근거, 종부세·농특세 줄은 깎인 값", () => {
    render(<PropertyTaxResultCard result={calc(1_800_000_000, 1_400_000_000)} />);
    expect(screen.getByText("3,682,800원")).toBeInTheDocument();
    const line = screen.getByText(CAP_LINE);
    expect(line).toHaveTextContent("넘는 만큼 종부세 51,538원을 깎았습니다 — 농특세까지 61,845원 줄었습니다 (깎기 전 총 부담 3,744,645원)");
    expect(screen.getByText(/작년 세금은 작년 공시가격으로 다시 계산한 값/)).toHaveTextContent(
      "재산세 1,890,000원 + 종부세 384,000원 (1.5배 = 3,411,000원)");
    // 줄을 더하면 합계가 된다: 2,052,000 + 1,359,000 + 271,800
    for (const v of ["2,052,000원", "1,359,000원", "271,800원"]) expect(screen.getByText(v)).toBeInTheDocument();
    expect(screen.queryByText(/cap|원본/)).not.toBeInTheDocument();
  });

  it("재산세만으로 1.5배를 넘음(2억 → 16억) → 「종부세 …원을 모두 깎았습니다」", () => {
    render(<PropertyTaxResultCard result={calc(1_600_000_000, 200_000_000)} />);
    expect(screen.getByText(CAP_LINE)).toHaveTextContent("1.5배를 넘어, 종부세 1,169,472원을 모두 깎았습니다 — 농특세까지 1,403,366원 줄었습니다 (깎기 전 총 부담 1,562,366원)");
  });

  // 지분 화면은 합계 이름이 「내가 내는 돈」 → 깎기 전 금액도 같은 이름으로 부른다(「총 부담」이 섞이면 집 전체로 읽힌다)
  it("지분 50% · 상한 걸림(28억 → 44억) → 「깎기 전 내가 내는 돈」 · 「총 부담」 없음", () => {
    const result = calculatePropertyTax({
      publishedPriceWon: 4_400_000_000, houses: 1, isSingleHouseEligible: true, ageYears: 45, holdYears: 3,
      prevYearPublishedPriceWon: 2_800_000_000, ownershipRatio: 0.5,
    });
    expect(result.comprehensiveWasCapped).toBe(true);
    render(<PropertyTaxResultCard result={result} ownershipPercent={50} />);
    expect(screen.getByText(CAP_LINE)).toHaveTextContent(
      `종부세 ${result.comprehensiveCapCut.toLocaleString()}원을 깎았습니다 — 농특세까지 ${(result.uncappedGrandTotal - result.grandTotal).toLocaleString()}원 줄었습니다 (깎기 전 내가 내는 돈 ${result.uncappedGrandTotal.toLocaleString()}원)`);
    expect(screen.queryByText(/총 부담/)).not.toBeInTheDocument();
  });

  it.each([
    ["작년 공시가격 없음", undefined],
    // 세션 549 검사관 🟠1: 재산세 과세표준상한만 걸린 때 이 줄이 뜨던 결함
    ["재산세 과세표준상한만 걸림(작년 17억)", 1_700_000_000],
  ] as const)("18억 · %s → 「1.5배를 넘어」 줄 없음", (_name, prev) => {
    const result = calc(1_800_000_000, prev);
    expect(result.wasCapped).toBe(prev !== undefined);
    expect(result.comprehensiveWasCapped).toBe(false);
    expect(result.comprehensiveCapCut).toBe(0);
    render(<PropertyTaxResultCard result={result} />);
    expect(screen.queryByText(CAP_LINE)).not.toBeInTheDocument();
    expect(screen.queryByText(/깎았습니다|깎기 전 총 부담/)).not.toBeInTheDocument();
  });

  it("법인 단일세율 안내 → 「법인 단일세율은 세부담 상한 없음」", () => {
    render(<PropertyTaxResultCard result={buildTestResult({ branch: "corporation", notes: ["disclaimer", "tax-burden-cap-corp-excluded"] })} />);
    expect(screen.getByText("법인 단일세율은 세부담 상한 없음")).toBeInTheDocument();
  });
});

// 세션 533: 공동명의 지분을 넣으면 재산세·합계가 내 몫이라 이름표도 내 몫으로 (지분이 없으면 글자 그대로)
describe("공동명의 지분 — 재산세 줄·합계 이름표", () => {
  it("지분 50% → 재산세 줄 끝 「 · 내 지분 50%」 + 합계 「내가 내는 돈」", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "multi-house", propertyTaxWhole: 6_570_000, propertyTax: 3_285_000, grandTotal: 4_442_236,
      appliedRate: { property: 0.004, comprehensive: 0.007, propertyFairMarketRatio: 0.6 },
      notes: ["disclaimer", "ownership-applied"],
    })} ownershipPercent={50} />);
    expect(screen.getByText("재산세 (공정시장 60% × 0.4%) · 내 지분 50%")).toBeInTheDocument();
    expect(screen.getByText("3,285,000원")).toBeInTheDocument();
    expect(screen.getByText("내가 내는 돈 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
    expect(screen.queryByText(/총 부담/)).not.toBeInTheDocument();
    expect(screen.getByText("4,442,236원")).toBeInTheDocument();
  });

  it("지분 미입력(0)·100 → 이름표 그대로 (「총 부담」 · 지분 꼬리 없음)", () => {
    for (const pct of [undefined, 0, 100]) {
      const { unmount } = render(<PropertyTaxResultCard result={buildTestResult({
        appliedRate: { property: 0.004, comprehensive: 0, propertyFairMarketRatio: 0.6 },
      })} ownershipPercent={pct} />);
      expect(screen.getByText("재산세 (공정시장 60% × 0.4%)")).toBeInTheDocument();
      expect(screen.getByText("총 부담 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
      expect(screen.queryByText(/내 지분/)).not.toBeInTheDocument();
      expect(screen.queryByText(/내가 내는 돈/)).not.toBeInTheDocument();
      unmount();
    }
  });

  // 적대검증 🟠(세션 533): 지분 50 을 넣은 뒤 법인을 체크하면 엔진은 지분 1 로 계산한다(normalizeInput)
  // → 이름표·복사 글은 엔진 결과(ownership-applied 안내)를 따라야 한다. 진짜 엔진 결과로 그린다.
  it("지분 50 + 법인 → 엔진이 지분을 안 써서 「내 지분」·「내가 내는 돈」 0곳 · 「총 부담」 그대로", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true, writable: true });
    const result = calculatePropertyTax({
      publishedPriceWon: 1_500_000_000, houses: 2, isSingleHouseEligible: false,
      ageYears: 0, holdYears: 0, ownershipRatio: 0.5, isCorporation: true,
    });
    expect(result.notes).not.toContain("ownership-applied");
    render(<PropertyTaxResultCard result={result} ownershipPercent={50} />);
    expect(screen.queryByText(/내 지분/)).not.toBeInTheDocument();
    expect(screen.queryByText(/공동명의 본인 지분: 50%/)).not.toBeInTheDocument();
    expect(screen.queryByText(/내가 내는 돈/)).not.toBeInTheDocument();
    expect(screen.getByText("총 부담 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "보유세 결과 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toMatch(/^\[2u부동산\] 보유세 총 부담: /);
  });
});

// 세션 535: 함께 가진 사람 요약 줄 · 부부 특례 합계 이름 「부부 합계」
describe("함께 가진 사람 · 부부 합계", () => {
  const ownershipResult = () => buildTestResult({
    branch: "multi-house", propertyTax: 2_385_000, grandTotal: 3_793_070,
    appliedRate: { property: 0.004, comprehensive: 0.007, propertyFairMarketRatio: 0.45 },
    notes: ["disclaimer", "ownership-applied"],
  });

  it("칸이 보일 때(coOwnerType 넘어옴) → 요약 줄 끝 「 · 함께 가진 사람: …」", () => {
    const { unmount } = render(<PropertyTaxResultCard result={ownershipResult()} ownershipPercent={50} coOwnerType="same-household" />);
    expect(screen.getByText("공동명의 본인 지분: 50% · 함께 가진 사람: 같은 세대(배우자 등)")).toBeInTheDocument();
    unmount();
    render(<PropertyTaxResultCard result={ownershipResult()} ownershipPercent={50} coOwnerType="other-household" />);
    expect(screen.getByText("공동명의 본인 지분: 50% · 함께 가진 사람: 다른 세대 사람")).toBeInTheDocument();
  });

  it("칸이 안 보일 때(coOwnerType 없음) → 요약 줄은 지분만", () => {
    render(<PropertyTaxResultCard result={ownershipResult()} ownershipPercent={50} />);
    expect(screen.getByText("공동명의 본인 지분: 50%")).toBeInTheDocument();
    expect(screen.queryByText(/함께 가진 사람/)).not.toBeInTheDocument();
  });

  it("부부 특례 체크 → 합계 이름·복사 글 「부부 합계」 (「총 부담」 없음)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true, writable: true });
    const result = calculatePropertyTax({
      publishedPriceWon: 4_000_000_000, houses: 1, isSingleHouseEligible: true,
      ageYears: 60, holdYears: 10, isSpouseJointSingleHouse: true,
    });
    render(<PropertyTaxResultCard result={result} isSpouseJointSingleHouse />);
    expect(screen.getByText("부부 합계 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
    expect(screen.queryByText(/총 부담/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "보유세 결과 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toMatch(/^\[2u부동산\] 보유세 부부 합계: /);
  });

  // 적대검증 🟠1(세션 535): 부부 특례 체크가 남은 채 2주택·법인으로 바꾸면 엔진은 특례를 안 쓴다(normalizeInput)
  // → 합계 이름·요약 줄·복사 글은 엔진 결과(spouse-joint-single-house-applied 안내)를 따라야 한다. 진짜 엔진 결과로 그린다.
  it.each([
    ["2주택", { houses: 2 as const, isCorporation: false }],
    ["법인", { houses: 1 as const, isCorporation: true }],
  ])("부부 특례 체크가 남아도 %s 이면 「총 부담」 · 요약 줄 없음 · 복사 글에 「부부 합계」 없음", async (_name, over) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true, writable: true });
    const result = calculatePropertyTax({
      publishedPriceWon: 3_000_000_000, isSingleHouseEligible: true,
      ageYears: 0, holdYears: 0, isSpouseJointSingleHouse: true, ...over,
    });
    expect(result.notes).not.toContain("spouse-joint-single-house-applied");
    render(<PropertyTaxResultCard result={result} isSpouseJointSingleHouse />);
    expect(screen.getByText("총 부담 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
    expect(screen.queryByText(/부부 합계/)).not.toBeInTheDocument();
    expect(screen.queryByText("부부 공동명의 1주택자 특례 적용 (1인 합산 12억 공제)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "보유세 결과 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toMatch(/^\[2u부동산\] 보유세 총 부담: /);
    expect(writeText.mock.calls[0][0]).not.toContain("부부 합계");
  });
});

describe("5종 특례주택 (PDF #12, 세션 112) — ResultCard 표시 행", () => {
  it("specialHouses + special-houses-applied note → '1세대1주택 5종 특례주택 적용:' 헤더 + 채수 표시", () => {
    render(<PropertyTaxResultCard
      result={buildTestResult({ notes: ["disclaimer", "special-houses-applied"] })}
      specialHouses={{ temporary2: { count: 1, publishedAverage: 50_000 } }}
    />);
    expect(screen.getByText(/1세대1주택 5종 특례주택 적용/)).toBeInTheDocument();
    expect(screen.getByText(/① 일시적2주택: 1채 × 평균 공시가 50,000만원 = 합계 50,000만원/)).toBeInTheDocument();
  });

  it("count = 0 카테고리는 미표시 (행 폭증 방지)", () => {
    render(<PropertyTaxResultCard
      result={buildTestResult({ notes: ["disclaimer", "special-houses-applied"] })}
      specialHouses={{
        temporary2: { count: 0, publishedAverage: 0 },
        inherited: { count: 1, publishedAverage: 30_000 },
      }}
    />);
    expect(screen.queryByText(/① 일시적2주택/)).not.toBeInTheDocument();
    expect(screen.getByText(/② 상속주택: 1채 × 평균 공시가 30,000만원 = 합계 30,000만원/)).toBeInTheDocument();
  });

  it("special-houses-credit-prorated note 시 안분 비율 안내 행 표시", () => {
    render(<PropertyTaxResultCard
      result={buildTestResult({ notes: ["disclaimer", "special-houses-applied", "special-houses-credit-prorated"] })}
      specialHouses={{ inherited: { count: 1, publishedAverage: 50_000 } }}
    />);
    // "안분 비율 적용" 은 ResultCard 표시 행 + Notices title 둘 다 매칭 → ResultCard 행만 정확 매칭 (parens 포함)
    expect(screen.getByText(/└ 안분 비율 적용 \(산출세액/)).toBeInTheDocument();
  });

  it("specialHouses 미입력 (회귀 보존) → 5종 표시 행 미렌더", () => {
    render(<PropertyTaxResultCard result={buildTestResult({ notes: ["disclaimer"] })} />);
    expect(screen.queryByText(/5종 특례주택 적용/)).not.toBeInTheDocument();
    expect(screen.queryByText(/① 일시적2주택/)).not.toBeInTheDocument();
  });
});

describe("PropertyTaxResultCard 결과 복사 버튼 (세션 265)", () => {
  it("복사 버튼이 렌더되고 클릭 시 총 부담 + 참고용 면책을 복사한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true, writable: true });
    render(<PropertyTaxResultCard result={buildTestResult({ grandTotal: 1_000_000 })} />);

    fireEvent.click(screen.getByRole("button", { name: "보유세 결과 복사" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain("1,000,000원");
    // 면책 문구 누락 방지 가드 (사용자 명시 요구)
    expect(copied).toContain("참고용");
  });

  it("지분 50% → 복사 글이 「내가 내는 돈(지분 50%)」 (둘째 줄 면책 그대로)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true, writable: true });
    render(<PropertyTaxResultCard result={buildTestResult({
      grandTotal: 4_442_236, notes: ["disclaimer", "ownership-applied"],
    })} ownershipPercent={50} />);

    fireEvent.click(screen.getByRole("button", { name: "보유세 결과 복사" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toBe(
      "[2u부동산] 보유세 내가 내는 돈(지분 50%): 4,442,236원\n※ 참고용 추정치입니다. 정확한 세액은 세무사 상담을 권장합니다.",
    );
  });

  it("empty 분기에서는 복사 버튼 미렌더 (결과 박스 자체 없음)", () => {
    render(<PropertyTaxResultCard result={buildTestResult({
      branch: "empty", propertyTax: 0, totalTax: 0, grandTotal: 0,
      appliedRate: { property: 0, comprehensive: 0, propertyFairMarketRatio: 0.6 },
    })} />);
    expect(screen.queryByRole("button", { name: "보유세 결과 복사" })).not.toBeInTheDocument();
  });
});
