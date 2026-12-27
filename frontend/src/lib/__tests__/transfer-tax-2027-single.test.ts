/**
 * 양도세 2027 새 법 — 오래 산 1세대1주택 기본공제 2,500만원(§103① 단서)과 2028년 장기보유공제 개정 경고(부칙 제1조 1호).
 * 기대값은 조문 식으로 따로 센 값이다. 실행: npx vitest run src/lib/__tests__/transfer-tax-2027-single.test.ts
 */
import { describe, it, expect } from "vitest";
import { calculateTransferTax, type TransferInput } from "../transfer-tax";

// 15억에 판 1주택(8억 취득 · 보유 10년 · 거주 10년): 과세 몫 7억 × 3/15 = 1억 4,000만 · 표2 80% 공제 뒤 2,800만
const base: TransferInput = {
  transferWon: 1_500_000_000, acquisitionWon: 800_000_000, expensesWon: 0,
  acquisitionDate: "2016-01-01", transferDate: "2027-01-01", holdYears: 10, livedYears: 10, houses: 1,
  isRegulatedAtTransfer: false, isRegulatedAtAcquisition: false, areaM2: 84, isUnregistered: false, exemptionOverride: "auto",
};
const at = (over: Partial<TransferInput>) => calculateTransferTax({ ...base, ...over });
const LONG = "long-residence-deduction";
const REFORM = "long-term-reform-2028";

describe("오래 산 1주택 기본공제 2,500만원 (§103① 단서)", () => {
  it.each([
    // 2,800만 − 250만 = 2,550만 → × 15% − 126만 = 256만 5,000원
    ["양도일 2026-12-31 = 250만원", { transferDate: "2026-12-31" }, 25_500_000, 2_565_000, false],
    // 2,800만 − 2,500만 = 300만 → × 6% = 18만원
    ["양도일 2027-01-01 = 2,500만원", {}, 3_000_000, 180_000, true],
    ["2028년에도 그대로", { transferDate: "2028-06-01" }, 3_000_000, 180_000, true],
    // 거주 9년: 표2 76% → 3,360만 − 250만 = 3,110만 → × 15% − 126만 = 340만 5,000원
    ["거주 9년 = 250만원", { livedYears: 9 }, 31_100_000, 3_405_000, false],
    ["거주 9.9년 = 250만원", { livedYears: 9.9 }, 31_100_000, 3_405_000, false],
    // 30억 딱 맞음(22억 5,000만 취득): 7억 5,000만 × 18/30 = 4억 5,000만 · 80% 공제 뒤 9,000만 − 2,500만 = 6,500만 → × 24% − 576만
    ["양도가 30억 = 2,500만원", { transferWon: 3_000_000_000, acquisitionWon: 2_250_000_000 }, 65_000_000, 9_840_000, true],
    // 30억 1원: 과세 몫 4억 5,000만(원 미만 버림) → 9,000만 − 250만 = 8,750만 → × 24% − 576만
    ["양도가 30억 1원 = 250만원", { transferWon: 3_000_000_001, acquisitionWon: 2_250_000_000 }, 87_500_000, 15_240_000, false],
  ] as [string, Partial<TransferInput>, number, number, boolean][])("%s", (_name, over, taxBase, tax, long) => {
    const r = at(over);
    expect([r.taxBase, r.totalTax]).toEqual([taxBase, tax]);
    expect(r.notes.includes(LONG)).toBe(long);
  });

  it("보유 5년인데 거주 10년으로 적은 입력은 「보유기간 중 거주 10년」이 아니라 250만원", () => {
    // 표2 = 보유 20% + 거주 40% = 60% → 5,600만 − 250만 = 5,350만
    const r = at({ holdYears: 5 });
    expect([r.taxBase, r.notes.includes(LONG)]).toEqual([53_500_000, false]);
  });

  it("12억 이하 비과세는 그대로 0원 · 2주택은 거주 10년이어도 250만원", () => {
    const exempt = at({ transferWon: 1_200_000_000 });
    expect([exempt.branch, exempt.totalTax, exempt.notes.includes(LONG)]).toEqual(["single-house-exempt", 0, false]);
    // 2주택 비조정 보유 10년: 7억 − 표1 20%(1억 4,000만) − 250만 = 5억 5,750만
    expect(at({ houses: 2 }).taxBase).toBe(557_500_000);
  });
});

describe("2028년 장기보유공제 개정 경고", () => {
  it.each([["2027-12-31", false], ["2028-01-01", true], ["2029-01-01", true]])("양도일 %s → %s", (transferDate, on) => {
    expect(at({ transferDate }).notes.includes(REFORM)).toBe(on);
    expect(at({ transferDate, houses: 2 }).notes.includes(REFORM)).toBe(on);
  });

  it("비과세 0원 · 미등기 · 양도차손 · 빈 입력에는 안 붙는다", () => {
    for (const over of [{ transferWon: 1_200_000_000 }, { isUnregistered: true }, { transferWon: 700_000_000 }, { transferWon: 0 }]) {
      expect(at({ ...over, transferDate: "2028-01-01" }).notes).not.toContain(REFORM);
    }
  });
});
