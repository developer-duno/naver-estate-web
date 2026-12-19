/**
 * 양도소득세 계산 단위 테스트 (37+ 케이스)
 * - 도메인 박제 15 케이스 (plan v1.8 매트릭스, 9 권위 출처 교차검증)
 * - computeTable 헬퍼 21 케이스 (표1·표2 a/b/total)
 * - applyProgressive + computeHoldYears + 진입점 가드 + edge
 *
 * 산식 출처: 법제처 §95②/§95⑤ + 국세청 표 13컬럼 + 흠택스 + KB금융 + 한경 기사 등 9 출처.
 */

import { describe, it, expect } from "vitest";
import { calculateTransferTax, computeHoldYears, EMPTY_RESULT, type TransferInput } from "../transfer-tax";
import {
  computeTable1Rate, computeTable2HoldRate, computeTable2LiveRate, computeTable2TotalRate,
  applyProgressive,
} from "../transfer-brackets";

const base: TransferInput = {
  transferWon: 0, acquisitionWon: 0, expensesWon: 0,
  acquisitionDate: "2020-01-01", transferDate: "2026-04-01",
  holdYears: 0, livedYears: 0, houses: 1,
  isRegulatedAtTransfer: false, isRegulatedAtAcquisition: false,
  areaM2: 84, isUnregistered: false, exemptionOverride: "auto",
};

describe("computeTable1Rate (표1 일반, 보유 연 2%, 최대 30%)", () => {
  it("0~2년 → 0", () => {
    expect(computeTable1Rate(0)).toBe(0);
    expect(computeTable1Rate(2.99)).toBe(0);
  });
  it("3년 → 6%", () => expect(computeTable1Rate(3)).toBeCloseTo(0.06));
  it("5년 → 10%", () => expect(computeTable1Rate(5)).toBeCloseTo(0.10));
  it("14년 → 28%", () => expect(computeTable1Rate(14)).toBeCloseTo(0.28));
  it("15년 → 30% 상한", () => expect(computeTable1Rate(15)).toBeCloseTo(0.30));
  it("20년 → 30% 상한 유지", () => expect(computeTable1Rate(20)).toBeCloseTo(0.30));
});

describe("computeTable2HoldRate (표2 보유, 연 4%, 최대 40%)", () => {
  it("0~2년 → 0", () => expect(computeTable2HoldRate(2.5)).toBe(0));
  it("3년 → 12%", () => expect(computeTable2HoldRate(3)).toBeCloseTo(0.12));
  it("9년 → 36%", () => expect(computeTable2HoldRate(9)).toBeCloseTo(0.36));
  it("10년 → 40% 상한", () => expect(computeTable2HoldRate(10)).toBeCloseTo(0.40));
  it("12년 → 40% 상한 유지", () => expect(computeTable2HoldRate(12)).toBeCloseTo(0.40));
});

describe("computeTable2LiveRate (표2 거주, 2년 8% 특례, 3년+ 연 4%, 최대 40%)", () => {
  it("0~1년 → 0", () => expect(computeTable2LiveRate(1.5)).toBe(0));
  it("2년 → 8% (특례)", () => expect(computeTable2LiveRate(2)).toBeCloseTo(0.08));
  it("2.5년 → 8% (특례 유지)", () => expect(computeTable2LiveRate(2.5)).toBeCloseTo(0.08));
  it("3년 → 12%", () => expect(computeTable2LiveRate(3)).toBeCloseTo(0.12));
  it("5년 → 20%", () => expect(computeTable2LiveRate(5)).toBeCloseTo(0.20));
  it("9년 → 36%", () => expect(computeTable2LiveRate(9)).toBeCloseTo(0.36));
  it("10년 → 40% 상한", () => expect(computeTable2LiveRate(10)).toBeCloseTo(0.40));
});

describe("computeTable2TotalRate (합산, 최대 80%)", () => {
  it("(3,2) → 12 + 8 = 20%", () => expect(computeTable2TotalRate(3, 2)).toBeCloseTo(0.20));
  it("(10,5) → 40 + 20 = 60%", () => expect(computeTable2TotalRate(10, 5)).toBeCloseTo(0.60));
  it("(10,10) → 40 + 40 = 80%", () => expect(computeTable2TotalRate(10, 10)).toBeCloseTo(0.80));
  it("(15,15) → 80% 상한 유지", () => expect(computeTable2TotalRate(15, 15)).toBeCloseTo(0.80));
  it("(12,5) → 40 + 20 = 60% (케이스 #2 박제)", () => expect(computeTable2TotalRate(12, 5)).toBeCloseTo(0.60));
});

describe("applyProgressive (8구간 누진세, 케이스 #2 75.9M)", () => {
  it("75.9M (24% 구간) → 12,456,000원 본세", () => {
    expect(Math.floor(applyProgressive(75_900_000))).toBe(12_456_000);
  });
  it("438.5M (40% 구간) → 149,460,000원", () => {
    expect(Math.floor(applyProgressive(438_500_000))).toBe(149_460_000);
  });
  it("987.5M (42% 구간) → 378,810,000원", () => {
    expect(Math.floor(applyProgressive(987_500_000))).toBe(378_810_000);
  });
});

// 보유기간 = 취득일부터 양도일까지(§95④·§104②) → 초일 산입: 「N년 이상」 첫날 = N년 뒤 같은 월일의 전날.
describe("computeHoldYears (달력으로 센 만 N년 · 초일 산입)", () => {
  // [행, 취득일, 양도일, 기대 연수, 뜻]
  it.each([
    ["1", "2024-03-01", "2026-03-01", 2, "같은 월일 = 2년 이상"],
    ["1b", "2024-03-01", "2026-02-27", 1, "이틀 전 = 미만"],
    ["2", "2024-03-01", "2026-02-28", 2, "갈리는 날(전날)"],
    ["3", "2025-06-15", "2026-06-15", 1, "1년"],
    ["3b", "2025-06-15", "2026-06-13", 0, "이틀 전 = 미만"],
    ["3c", "2025-06-15", "2026-06-14", 1, "갈리는 날(전날)"],
    ["4", "2024-02-29", "2026-02-28", 2, "윤일 취득 · 그 해 2월 29일 없음"],
    ["4b", "2024-02-29", "2026-02-27", 1, "윤일 취득 · 하루 전"],
    ["4c", "2024-02-29", "2028-02-28", 4, "윤일 취득 · 2월 29일 있는 해 = 전날 2월 28일부터"],
    ["5", "2025-01-01", "2028-01-01", 3, "장기보유공제 3년"],
    ["5b", "2025-01-01", "2027-12-30", 2, "장기보유공제 3년 미만"],
    ["5c", "2025-01-01", "2027-12-31", 3, "갈리는 날(전날) · 앞 해 12월 31일"],
    ["6", "2014-04-01", "2026-04-01", 12, "정확히 12년"],
    ["7", "2023-03-01", "2024-02-29", 1, "윤년의 2월 29일이 전날"],
  ])("행 %s: %s → %s = %i년 (%s)", (_row, acq, trf, years) => {
    expect(computeHoldYears(acq, trf)).toBe(years);
  });

  it("행 5: 날짜에서 센 3년 → 표1 공제율 6% · 2027-12-30 이면 0", () => {
    expect(computeTable1Rate(computeHoldYears("2025-01-01", "2028-01-01"))).toBeCloseTo(0.06);
    expect(computeTable1Rate(computeHoldYears("2025-01-01", "2027-12-30"))).toBe(0);
  });

  it("행 8: 방어 — 같은 날 · 취득 > 양도 · 빈 글자 · 틀린 글자 · 없는 날짜 → 0", () => {
    expect(computeHoldYears("2026-04-01", "2026-04-01")).toBe(0);
    expect(computeHoldYears("2026-04-01", "2025-04-01")).toBe(0);
    expect(computeHoldYears("", "2026-04-01")).toBe(0);
    expect(computeHoldYears("2020-01-01", "")).toBe(0);
    expect(computeHoldYears("2020-1-1", "2026-04-01")).toBe(0);
    expect(computeHoldYears("abc", "2026-04-01")).toBe(0);
    expect(computeHoldYears("2020-02-30", "2026-04-01")).toBe(0);
    expect(computeHoldYears("2020-13-01", "2026-04-01")).toBe(0);
  });

  // 연결부: 날짜 → 연수 → 계산 결과 (손으로 연수를 넣지 않고 함수 값을 그대로 넘긴다)
  const fromDates = (acquisitionDate: string, transferDate: string) => calculateTransferTax({
    ...base, transferWon: 800_000_000, acquisitionWon: 500_000_000, expensesWon: 0,
    acquisitionDate, transferDate, holdYears: computeHoldYears(acquisitionDate, transferDate),
    livedYears: 0, houses: 1, isRegulatedAtTransfer: false, isRegulatedAtAcquisition: false,
  });
  it("연결부: 1주택 · 12억 이하 · 비조정 — 2024-03-01 → 2026-03-01 이면 비과세(0원)", () => {
    const r = fromDates("2024-03-01", "2026-03-01");
    expect(r.branch).toBe("single-house-exempt");
    expect(r.totalTax).toBe(0);
  });
  it("연결부: 같은 집 — 2024-03-01 → 2026-02-27 이면 과세(2년 미만)", () => {
    const r = fromDates("2024-03-01", "2026-02-27");
    expect(r.branch).toBe("general");
    expect(r.totalTax).toBeGreaterThan(0);
    expect(r.notes).toContain("single-house-fail-hold");
  });
});

describe("calculateTransferTax — 도메인 15 케이스 (plan v1.8 매트릭스)", () => {
  it("#1 1주택 12억 이하 비과세 → 0", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 800_000_000, acquisitionWon: 500_000_000, expensesWon: 20_000_000,
      holdYears: 5, livedYears: 3, houses: 1,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("single-house-exempt");
    expect(r.totalTax).toBe(0);
  });

  it("#2 1주택 12억 초과 안분 + 표2 60% → 12,456,000원", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_500_000_000, acquisitionWon: 500_000_000, expensesWon: 20_000_000,
      holdYears: 12, livedYears: 5, houses: 1,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("single-house-prorate");
    expect(r.taxableGain).toBe(196_000_000);
    expect(r.longTermDeduction).toBe(117_600_000);
    expect(r.taxBase).toBe(75_900_000);
    expect(r.totalTax).toBe(12_456_000);
    expect(r.appliedTable).toBe("table2");
    expect(r.appliedRate).toBe(0.24);
  });

  it("#3 1주택 단기 70% (보유 0.5y) → 341,250,000원", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_000_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 0.5, livedYears: 0, houses: 1,
    });
    expect(r.branch).toBe("general");
    expect(r.totalTax).toBe(341_250_000);
    expect(r.appliedRate).toBeCloseTo(0.70);
    expect(r.notes).toContain("short-term-70"); // R11 회귀 가드
  });

  it("#4 1주택 단기 60% (보유 1.5y) → 292,500,000원", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_000_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 1.5, livedYears: 0, houses: 1,
    });
    expect(r.branch).toBe("general");
    expect(r.totalTax).toBe(292_500_000);
    expect(r.notes).toContain("short-term-60"); // R11 회귀 가드
  });

  it("#5 한시배제 적용 (양도일 ≤ 2026-05-09) → 표1 적용 223,830,000원", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_200_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 3, houses: 2,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
      transferDate: "2026-04-01",
    });
    expect(r.branch).toBe("general");
    expect(r.totalTax).toBe(223_830_000);
    expect(r.appliedTable).toBe("table1");
    expect(r.appliedRate).toBeCloseTo(0.42); // R12 회귀 가드 (taxBase 618.5M → 42% 구간)
  });

  it("#6 다주택 중과 +20%p (양도일 > 2026-05-09, 2주택) → 390,310,000원 (장특공 0)", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_200_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 3, houses: 2,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
      transferDate: "2026-05-10",
    });
    expect(r.branch).toBe("general");
    expect(r.longTermDeduction).toBe(0);
    expect(r.totalTax).toBe(390_310_000);
    expect(r.notes).toContain("multi-heavy-applied"); // R11 회귀 가드
  });

  it("#7 다주택 중과 +30%p (3주택) → 675,060,000원", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_500_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 3, houses: 3,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
      transferDate: "2026-05-10",
    });
    expect(r.totalTax).toBe(675_060_000);
  });

  it("#8 단기 + 다주택 중과 max → 341,250,000원 (단기 우세)", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_000_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 0.5, livedYears: 0, houses: 3,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
      transferDate: "2026-05-10",
    });
    expect(r.totalTax).toBe(341_250_000);
  });

  // 세션 264 검증 갭 보강: 단기+중과 경합에서 *중과가* max로 이기는 케이스 (기존 #8은 단기 우세만).
  // 소득세법 §104① 단서 "산출세액 중 큰 것" = 중과액. 표시 설계(R11/R13):
  //   - totalTax = 중과액 (법령 max)
  //   - appliedRate = 단기율 유지 (단기 note 우선 — 현 의도된 설계)
  //   - surchargeTax 별도 행으로 중과 가산분 노출 (TransferResultCard R13)
  // 입력: 단기 60%(보유 1.5y) + 3주택 중과 +30%p + 차익 19.9억 → 중과 14.25억 > 단기 11.93억
  it("#8b 단기 + 중과 경합에서 중과 승리 → totalTax=중과액, appliedRate=단기율 유지(R13 설계)", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 2_500_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 1.5, livedYears: 0, houses: 3,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
      transferDate: "2026-05-10",
    });
    expect(r.branch).toBe("general");
    expect(r.totalTax).toBe(1_424_685_000); // 중과액 (누진 8.28억 + 가산 5.96억) > 단기 11.93억
    expect(r.appliedRate).toBeCloseTo(0.60); // 단기율 유지 (R11/R13 설계 — 법령은 세액만 규정)
    expect(r.surchargeTax).toBe(596_250_000); // 중과 가산분 별도 노출
    expect(r.notes).toContain("multi-heavy-applied");
  });

  it("#9 1주택 거주 미달 (조정취득) → general 표1 → 149,460,000원", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_000_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 0, houses: 1,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("general");
    expect(r.totalTax).toBe(149_460_000);
    expect(r.appliedRate).toBeCloseTo(0.40); // R12 회귀 가드 (taxBase 438.5M → 40% 구간)
    expect(r.notes).toContain("single-house-fail-live"); // R14 회귀 가드 (dead notes 활성화)
  });

  it("#10 양도차손 → loss → 0", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 500_000_000, acquisitionWon: 550_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 3, houses: 1,
    });
    expect(r.branch).toBe("loss");
    expect(r.totalTax).toBe(0);
  });

  it("#11 미등기 → 343,000,000원 (장특공·기본공제 모두 배제)", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_000_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 3, houses: 1, isUnregistered: true,
    });
    expect(r.branch).toBe("unregistered");
    expect(r.totalTax).toBe(343_000_000);
    expect(r.notes).toContain("unregistered-70"); // R11 회귀 가드
  });

  it("#12 1주택 보유 1.99y (비과세 라인 탈락) → 단기60% 292,500,000원", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_000_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 1.99, livedYears: 2, houses: 1,
    });
    expect(r.branch).toBe("general");
    expect(r.totalTax).toBe(292_500_000);
  });

  // 옛 기대값 378,810,000 은 전액 과세 결함을 정답으로 붙잡은 것 — 소득세법 §95③·시행령 §160①:
  // 비과세 요건(보유 2년 + 조정 취득 거주 2년)을 갖춘 12억 초과 1주택은 표2 자격과 관계없이 12억 넘는 몫만 과세(안분).
  // 보유 3년 미만이라 장기보유공제는 0 (§95② 본문). 세션 531 B46 ①.
  it("#13 12억 초과 + 보유 2.5y (비과세 요건 충족 · 장특공 없음) → 안분 54,350,000원", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_500_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 2.5, livedYears: 2.5, houses: 1,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("single-house-prorate");
    expect(r.taxableGain).toBe(198_000_000);
    expect(r.longTermDeduction).toBe(0);
    expect(r.totalTax).toBe(54_350_000);
    expect(r.appliedTable).toBe("none");
    expect(r.appliedRate).toBeCloseTo(0.38);
    expect(r.notes).toContain("single-house-prorate-no-deduction");
    expect(r.notes).not.toContain("single-house-prorate");
  });

  it("#14 미등기 + 다주택 → unregistered 우선 343,000,000원", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_000_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 3, houses: 3, isUnregistered: true,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("unregistered");
    expect(r.totalTax).toBe(343_000_000);
  });

  it("#15 양도가 = 12억 정확히 (1주택) → 비과세 0", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_200_000_000, acquisitionWon: 500_000_000, expensesWon: 20_000_000,
      holdYears: 5, livedYears: 3, houses: 1,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("single-house-exempt");
    expect(r.totalTax).toBe(0);
  });

  it("#16 R14 신규: 1주택 보유 1.5y (보유 미달) → single-house-fail-hold notes 활성화", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_000_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 1.5, livedYears: 0, houses: 1,
    });
    expect(r.branch).toBe("general");
    expect(r.notes).toContain("single-house-fail-hold"); // R14 회귀 가드 (dead notes 활성화)
  });
});

// 세션 531 B46 ①: 비과세 요건을 갖춘 12억 초과 1주택은 표2 자격과 관계없이 안분(§95③·시행령 §160①).
// 공제 표만 갈린다 — 보유 3년 미만 = 없음 · 거주 2년 이상 = 표2 · 그 밖 = 표1 (§95② 본문·단서, 시행령 §159의4).
// 정답 숫자 = 메모리 reviews/s531/calc_b46_1.py 「법대로」 칸 (세법 검수 판정 🟢).
describe("12억 초과 1주택 안분 — 공제 표 갈래 (B46 ①)", () => {
  const oneHouse = (over: Partial<TransferInput>) => calculateTransferTax({
    ...base, transferWon: 1_500_000_000, acquisitionWon: 500_000_000, expensesWon: 0, houses: 1,
    ...over,
  });

  it("B 비조정 취득 · 보유 5y · 거주 0 → 안분 + 표1 47,510,000원", () => {
    const r = oneHouse({ holdYears: 5, livedYears: 0 });
    expect(r.branch).toBe("single-house-prorate");
    expect(r.appliedTable).toBe("table1");
    expect(r.totalTax).toBe(47_510_000);
    expect(r.notes).toContain("single-house-prorate-table1");
    expect(r.notes).not.toContain("single-house-prorate");
  });

  it("C 비조정 취득 · 보유 2.5y · 거주 0 → 안분 + 공제 없음 55,110,000원", () => {
    const r = oneHouse({ holdYears: 2.5, livedYears: 0 });
    expect(r.branch).toBe("single-house-prorate");
    expect(r.appliedTable).toBe("none");
    expect(r.longTermDeduction).toBe(0);
    expect(r.totalTax).toBe(55_110_000);
    expect(r.notes).toContain("single-house-prorate-no-deduction");
  });

  it("D 20억/8억 · 보유 10y · 거주 1.5 → 안분 + 표1 126,660,000원", () => {
    const r = oneHouse({ transferWon: 2_000_000_000, acquisitionWon: 800_000_000, holdYears: 10, livedYears: 1.5 });
    expect(r.branch).toBe("single-house-prorate");
    expect(r.appliedTable).toBe("table1");
    expect(r.totalTax).toBe(126_660_000);
    expect(r.notes).toContain("single-house-prorate-table1");
  });

  it("E 보유 3y · 거주 1.99 (비조정) → 안분 + 표1 6% 50,550,000원", () => {
    const r = oneHouse({ holdYears: 3, livedYears: 1.99 });
    expect(r.branch).toBe("single-house-prorate");
    expect(r.appliedTable).toBe("table1");
    expect(r.totalTax).toBe(50_550_000);
    expect(r.notes).toContain("single-house-prorate-table1");
  });

  it("F 조정 취득 · 보유 2.99y · 거주 2.5 → 공제 없음 55,110,000원 (보유 3년 미만엔 거주 8% 안 붙음)", () => {
    const r = oneHouse({
      holdYears: 2.99, livedYears: 2.5, isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("single-house-prorate");
    expect(r.appliedTable).toBe("none");
    expect(r.longTermDeduction).toBe(0);
    expect(r.totalTax).toBe(55_110_000);
    expect(r.notes).toContain("single-house-prorate-no-deduction");
  });

  it("J 양도가 12억 1만원 · 보유 2.5y → 안분 0원 (12억 경계 절벽 없음)", () => {
    const r = oneHouse({ transferWon: 1_200_010_000, holdYears: 2.5, livedYears: 0 });
    expect(r.branch).toBe("single-house-prorate");
    expect(r.appliedTable).toBe("none");
    expect(r.totalTax).toBe(0);
    expect(r.notes).toContain("single-house-prorate-no-deduction");
  });

  // 세션 531: 세액이 0 이면 지방소득세 안내를 띄우지 않는다 (generalBranch 와 같은 조건 baseTax > 0).
  it("안분 세액 0 (12억 1만원 · 비조정 · 보유 2.5y) → 지방소득세 안내 없음", () => {
    const r = oneHouse({ transferWon: 1_200_010_000, holdYears: 2.5, livedYears: 0 });
    expect(r.totalTax).toBe(0);
    expect(r.notes).not.toContain("local-income-tax");
    expect(r.notes).toContain("single-house-prorate-no-deduction");
  });

  it("안분 세액 있음 (#2 입력 12,456,000원) → 지방소득세 안내 있음", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_500_000_000, acquisitionWon: 500_000_000, expensesWon: 20_000_000,
      holdYears: 12, livedYears: 5, houses: 1,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.totalTax).toBe(12_456_000);
    expect(r.notes).toContain("local-income-tax");
  });

  it("H 대조: 조정 취득 · 거주 0 (비과세 요건 미달) → 일반 표1 337,230,000원 (지금 그대로)", () => {
    const r = oneHouse({
      expensesWon: 10_000_000, holdYears: 5, livedYears: 0,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("general");
    expect(r.appliedTable).toBe("table1");
    expect(r.totalTax).toBe(337_230_000);
    expect(r.notes).toContain("single-house-fail-live");
  });

  it("I 대조: 조정 취득 · 보유 3y · 거주 2 → 안분 + 표2 39,910,000원 (지금 그대로)", () => {
    const r = oneHouse({
      holdYears: 3, livedYears: 2, isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("single-house-prorate");
    expect(r.appliedTable).toBe("table2");
    expect(r.totalTax).toBe(39_910_000);
    expect(r.notes).toContain("single-house-prorate");
    expect(r.notes).not.toContain("single-house-prorate-table1");
  });

  it("K 대조: E 와 같은 입력 + 조정 취득 (거주 1.99 = 요건 미달) → 일반 표1 357,810,000원", () => {
    const r = oneHouse({
      holdYears: 3, livedYears: 1.99, isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
    });
    expect(r.branch).toBe("general");
    expect(r.appliedTable).toBe("table1");
    expect(r.totalTax).toBe(357_810_000);
    expect(r.notes).toContain("single-house-fail-live");
  });
});

describe("진입점 가드 + edge", () => {
  it("amountWon 0 → EMPTY_RESULT", () => {
    const r = calculateTransferTax({ ...base, transferWon: 0, acquisitionWon: 0 });
    expect(r).toEqual(EMPTY_RESULT);
  });

  it("acquisitionWon 0 (transfer 있어도) → EMPTY_RESULT", () => {
    const r = calculateTransferTax({ ...base, transferWon: 1_000_000_000, acquisitionWon: 0 });
    expect(r).toEqual(EMPTY_RESULT);
  });

  it("Infinity 양도가 → EMPTY_RESULT (validateAmount)", () => {
    const r = calculateTransferTax({ ...base, transferWon: Infinity, acquisitionWon: 500_000_000 });
    expect(r).toEqual(EMPTY_RESULT);
  });

  it("음수 양도가 → EMPTY_RESULT", () => {
    const r = calculateTransferTax({ ...base, transferWon: -1, acquisitionWon: 500_000_000 });
    expect(r).toEqual(EMPTY_RESULT);
  });

  it("양도일 정확히 2026-05-09 → 한시배제 적용 (≤ 비교)", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_200_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 3, houses: 2,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
      transferDate: "2026-05-09",
    });
    expect(r.appliedTable).toBe("table1");
    expect(r.surchargeTax).toBe(0);
  });

  it("force-exclude override → 한시배제 강제 (날짜 무관)", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_200_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 3, houses: 2,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
      transferDate: "2027-01-01", exemptionOverride: "force-exclude",
    });
    expect(r.surchargeTax).toBe(0);
  });

  it("force-apply override → 본래 중과 강제 (한시배제 무시)", () => {
    const r = calculateTransferTax({
      ...base, transferWon: 1_200_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
      holdYears: 5, livedYears: 3, houses: 2,
      isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
      transferDate: "2026-04-01", exemptionOverride: "force-apply",
    });
    expect(r.surchargeTax).toBeGreaterThan(0);
    expect(r.longTermDeduction).toBe(0);
  });
});

// 세션 549 B43·B43-2: 다주택·조정에서 강제 적용(중과 0)을 한시배제 끝난 뒤 양도일에 고르면 안내 「multi-heavy-suspended」 자리를 「exemption-forced-after-end」로 바꿔 낀다.
// 계산은 고른 대로(중과 0) 둔다. 경계 = 2026-05-09 까지 양도(소득세법 시행령 §167의3①12의2 가목·§167의10①12의2 가목).
describe("강제 적용 + 한시배제 끝난 뒤 양도일 → 경고 안내 (B43)", () => {
  const WARN = "exemption-forced-after-end";
  // 조정지역 2주택 · 보유 5년 · 양도가 12억 · 취득가 5억 · 필요경비 1천만
  const multi: TransferInput = {
    ...base, transferWon: 1_200_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
    holdYears: 5, livedYears: 3, houses: 2,
    isRegulatedAtTransfer: true, isRegulatedAtAcquisition: true,
  };

  it("양도일 2026-05-09(당일) + 강제 적용 → 경고 없음", () => {
    const r = calculateTransferTax({ ...multi, transferDate: "2026-05-09", exemptionOverride: "force-exclude" });
    expect(r.notes).not.toContain(WARN);
  });

  it("양도일 2026-05-10(다음 날) + 강제 적용 → 경고 · 계산은 당일 자동 판정과 같은 값(중과 0)", () => {
    const forced = calculateTransferTax({ ...multi, transferDate: "2026-05-10", exemptionOverride: "force-exclude" });
    const autoOnEnd = calculateTransferTax({ ...multi, transferDate: "2026-05-09" });
    expect(forced.notes).toContain(WARN);
    expect(forced.surchargeTax).toBe(0);
    expect(forced.totalTax).toBe(autoOnEnd.totalTax);
  });

  // B43-2: 경고가 뜨면 「지난 양도분 신고용 — 2026-05-09까지 양도분, 중과 0」 안내(multi-heavy-suspended)와 같이 뜨지 않는다(그 자리를 바꿔 낌).
  it("경고가 뜬 결과엔 multi-heavy-suspended 가 없고, 안내 순서 자리는 그대로", () => {
    const forced = calculateTransferTax({ ...multi, transferDate: "2026-05-10", exemptionOverride: "force-exclude" });
    const onEnd = calculateTransferTax({ ...multi, transferDate: "2026-05-09", exemptionOverride: "force-exclude" });
    expect(forced.notes).not.toContain("multi-heavy-suspended");
    expect(forced.notes.indexOf(WARN)).toBe(onEnd.notes.indexOf("multi-heavy-suspended"));
    expect(forced.notes).toHaveLength(onEnd.notes.length);
  });

  // B43-2: 중과가 실제로 걸리는 다주택·양도시 조정지역에만. 엔진의 중과 대상 조건(generalBranch)이 아니면 경고 없음.
  it.each([
    ["1주택 비과세", { houses: 1 as const, isRegulatedAtTransfer: false }],
    ["다주택 비조정지역", { isRegulatedAtTransfer: false }],
    ["다주택·조정 미등기", { isUnregistered: true }],
    ["다주택·조정 양도차손", { transferWon: 400_000_000 }],
  ])("%s · 양도일 2026-05-10 + 강제 적용 → 경고 없음", (_label, patch) => {
    const r = calculateTransferTax({ ...multi, ...patch, transferDate: "2026-05-10", exemptionOverride: "force-exclude" });
    expect(r.branch).not.toBe("empty");
    expect(r.notes).not.toContain(WARN);
  });

  it("다주택·조정 보유 1년(중과 대상) · 양도일 2026-05-10 + 강제 적용 → 경고", () => {
    const r = calculateTransferTax({ ...multi, holdYears: 1, transferDate: "2026-05-10", exemptionOverride: "force-exclude" });
    expect(r.notes).toContain(WARN);
  });

  it("양도일 2026-05-10 + 자동 판정 → 경고 없음 · 중과 그대로", () => {
    const r = calculateTransferTax({ ...multi, transferDate: "2026-05-10" });
    expect(r.notes).not.toContain(WARN);
    expect(r.surchargeTax).toBeGreaterThan(0);
  });

  it("양도일 2026-05-10 + 강제 미적용 → 경고 없음", () => {
    const r = calculateTransferTax({ ...multi, transferDate: "2026-05-10", exemptionOverride: "force-apply" });
    expect(r.notes).not.toContain(WARN);
  });

  it("금액이 비었으면 강제 적용·뒤 날짜여도 빈 결과 그대로", () => {
    const r = calculateTransferTax({ ...base, transferDate: "2026-05-10", exemptionOverride: "force-exclude" });
    expect(r).toEqual(EMPTY_RESULT);
  });
});
