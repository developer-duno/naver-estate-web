/**
 * 「계산 기준」·문답의 숫자 = 계산 함수·상수(세션 570) — 예시 말고 기준 글도 세율이 바뀌면 빨강이 되게.
 * 글을 통째로 베끼지 않는다: 낱말로 그 줄을 찾아 비율·금액만 뽑아 맞댄다.
 * 실행: npx vitest run src/app/tools/__tests__/how-it-works-basis.test.ts
 */
import { describe, it, expect } from "vitest";
import { calculateAcquisitionTax, type AcquisitionInput } from "@/lib/acquisition-tax";
import { 감면액_300_원, 감면액_원 } from "@/lib/acquisition-brackets";
import { calculateTransferTax, EXEMPTION_END_DATE, type TransferInput } from "@/lib/transfer-tax";
import {
  BASIC_DEDUCTION, HEAVY_RATE_2_HOUSES, HEAVY_RATE_3_HOUSES, HIGH_VALUE_THRESHOLD, PROGRESSIVE_BRACKETS,
  SHORT_TERM_1Y_TO_2Y, SHORT_TERM_UNDER_1Y, computeTable1Rate, computeTable2TotalRate,
} from "@/lib/transfer-brackets";
import { HOUSE_LEASE_BRACKETS, HOUSE_SALE_BRACKETS, NEGOTIABLE_MAX_RATE, OFFICETEL_RATE, type BrokerageBracket } from "@/lib/brokerage-brackets";
import {
  COMPREHENSIVE_BRACKETS_2, COMPREHENSIVE_BRACKETS_3, FAIR_MARKET_RATIO, GENERAL_DEDUCTION, MAX_TOTAL_CREDIT,
  PROPERTY_TAX_BRACKETS_GENERAL, PROPERTY_TAX_BRACKETS_SINGLE, RURAL_TAX_RATE, SINGLE_HOUSE_DEDUCTION,
  SINGLE_HOUSE_FMR_3E, SINGLE_HOUSE_FMR_6E, SINGLE_HOUSE_FMR_OVER, ageDeductionRate, holdDeductionRate,
} from "@/lib/property-tax-brackets";
import { howItWorks as acquisition } from "../acquisition-tax/how-it-works";
import { howItWorks as transfer } from "../transfer-tax/how-it-works";
import { howItWorks as property } from "../property-tax/how-it-works";
import { howItWorks as brokerage } from "../brokerage-fee/how-it-works";
import { moneyTokens, percentTokens, wonExact, pct } from "./example-tokens";

/** 낱말이 든 「계산 기준」 줄 — 꼭 하나여야 한다 */
function line(basis: string[], word: string): string {
  const hit = basis.filter((s) => s.includes(word));
  expect(hit, `「${word}」 줄`).toHaveLength(1);
  return hit[0];
}
/** 「0.1~0.4%」 */
const span = (low: number, high: number, digits = 2) => `${(low * 100).toFixed(digits)}~${(high * 100).toFixed(digits)}%`;

describe("취득세 「계산 기준」", () => {
  const at = (over: Partial<AcquisitionInput>) => calculateAcquisitionTax({
    amountWon: 1_000_000_000, propertyType: "house", houses: 1, isRegulatedArea: false, firstHome: "none", area_m2: 110, ...over,
  });
  const rate = (over: Partial<AcquisitionInput>) => pct(at(over).appliedRate);

  it("집 수별 중과세율 — 2주택 조정 · 3주택 조정·그 밖 · 4주택 이상(지역 무관)", () => {
    expect(percentTokens([line(acquisition.basis, "4주택 이상")])).toEqual([
      rate({ houses: 2, isRegulatedArea: true }), rate({ houses: 3, isRegulatedArea: true }), rate({ houses: 3 }), rate({ houses: 4 }),
    ]);
    expect(rate({ houses: 4, isRegulatedArea: true })).toBe(rate({ houses: 4 }));
  });

  it("표준세율 — 양끝 비율과 「소수점 둘째 자리까지 반올림」", () => {
    const s = line(acquisition.basis, "9억원 초과 3%");
    expect(percentTokens([s])).toEqual([rate({ amountWon: 600_000_000 }), rate({})]);
    expect(s).toContain("소수점 둘째 자리까지 반올림");
    for (const amountWon of [700_000_000, 800_000_000, 850_000_000]) {
      const percent = (amountWon * 2) / 300_000_000 - 3;
      expect(at({ amountWon }).appliedRate).toBe(Number((Math.round(percent * 100) / 10_000).toFixed(4)));
    }
  });

  it("법인 세율", () => {
    expect(percentTokens([line(acquisition.basis, "법인이 집을 사면")])).toEqual([rate({ isCorporation: true })]);
  });

  it("농어촌특별세·지방교육세 비율", () => {
    const rural = (over: Partial<AcquisitionInput>) => pct(at(over).ruralTax / 1_000_000_000).replace(/^1%$/, "1.0%");
    expect(percentTokens([line(acquisition.basis, "농어촌특별세는 전용")])).toEqual([
      rural({}), rate({ houses: 3 }), rural({ houses: 3 }), rate({ houses: 4 }), rural({ houses: 4 }), rural({ propertyType: "officetel" }),
    ]);
    const std = at({});
    const officetel = at({ propertyType: "officetel" });
    expect(at({ propertyType: "commercial" })).toEqual(officetel);
    expect(percentTokens([line(acquisition.basis, "지방교육세는 표준세율이면")])).toEqual([
      pct(std.educationTax / std.baseTax), pct(at({ isCorporation: true }).educationTax / 1_000_000_000),
      pct(officetel.appliedRate), pct(officetel.educationTax / officetel.baseTax), pct(officetel.effectiveRate),
    ]);
  });

  it("생애최초 — 계산기가 쓰는 한도와 12억원 경계", () => {
    const s = line(acquisition.basis, "생애최초 감면은");
    expect(moneyTokens([s])).toEqual(["12억원", wonExact(감면액_원)]);
    expect(at({ firstHome: "over40" }).exemption).toBe(감면액_원);
    for (const propertyType of ["house", "officetel"] as const) {
      expect(at({ propertyType, firstHome: "over40", amountWon: 1_200_000_000 }).exemption).toBe(감면액_원);
      expect(at({ propertyType, firstHome: "over40", amountWon: 1_200_010_000 }).exemption).toBe(0);
    }
  });

  it("생애최초 — 40세 미만과 작은 빌라·인구감소지역은 300만원, 오피스텔은 4%", () => {
    const s = line(acquisition.basis, "잔금일에 만 40세 미만이면");
    const limit = wonExact(at({ firstHome: "under40" }).exemption);
    expect(limit).toBe(wonExact(감면액_300_원));
    expect(at({ firstHome: "over40-300" }).exemption).toBe(감면액_300_원);
    expect(moneyTokens([s])).toEqual([limit, "3억원", "6억원", limit]);
    expect(percentTokens([s])).toEqual([rate({ propertyType: "officetel", firstHome: "under40" })]);
  });

  it("생애최초 — 전용 85㎡ 이하(읍·면 100㎡ 이하) 집의 지방교육세는 감면 뒤 취득세의 10%", () => {
    const s = line(acquisition.basis, "생애최초 감면을 받는 전용");
    for (const over of [{ area_m2: 85 }, { area_m2: 100, isNonUrbanEupMyeon: true }]) {
      const r = at({ firstHome: "under40", ...over });
      expect(percentTokens([s])).toEqual([pct(r.educationTax / (r.baseTax - r.exemption))]);
    }
  });

  it("문답 「감면이 안 보여요」 — 금액 경계와 꼽은 까닭마다 계산 함수의 감면이 0", () => {
    const { a } = acquisition.faq.filter((f) => f.q.includes("감면이 안 보여요"))[0];
    expect(moneyTokens([a])).toEqual([wonExact(1_200_000_000)]);
    const exemption = (over: Partial<AcquisitionInput>) => at({ firstHome: "over40", ...over }).exemption;
    expect(exemption({ amountWon: 1_200_000_000 })).toBe(감면액_원);
    expect(exemption({ amountWon: 1_200_010_000 })).toBe(0);
    for (const [word, over] of [["2주택 이상", { houses: 2 }], ["법인", { isCorporation: true }], ["상가", { propertyType: "commercial" }]] as [string, Partial<AcquisitionInput>][]) {
      expect(a).toContain(word);
      expect(exemption(over), word).toBe(0);
    }
    expect(a).not.toContain("오피스텔"); // 2027년부터 오피스텔은 감면이 된다
    expect(exemption({ propertyType: "officetel" })).toBe(감면액_원);
  });
});

describe("양도세 「계산 기준」", () => {
  it("공제·세율 숫자가 상수와 같다", () => {
    expect(moneyTokens([line(transfer.basis, "세금이 0원")])[0]).toBe(wonExact(HIGH_VALUE_THRESHOLD));
    expect(percentTokens([line(transfer.basis, "(표1)")])).toEqual([
      pct(computeTable1Rate(3) / 3), pct(computeTable1Rate(99)),
      pct(computeTable2TotalRate(3, 0) / 3), pct((computeTable2TotalRate(3, 3) - computeTable2TotalRate(3, 0)) / 3), pct(computeTable2TotalRate(99, 99)),
    ]);
    const progressive = line(transfer.basis, "8구간");
    expect(moneyTokens([progressive])).toEqual([wonExact(BASIC_DEDUCTION)]);
    expect(percentTokens([progressive])).toEqual([pct(PROGRESSIVE_BRACKETS[0].rate), pct(PROGRESSIVE_BRACKETS[PROGRESSIVE_BRACKETS.length - 1].rate)]);
    expect(PROGRESSIVE_BRACKETS).toHaveLength(8);
    expect(percentTokens([line(transfer.basis, "1년 미만에 팔면")])).toEqual([pct(SHORT_TERM_UNDER_1Y), pct(SHORT_TERM_1Y_TO_2Y)]);
    expect(percentTokens([line(transfer.basis, "세대가 가진 집이")])).toEqual([pct(HEAVY_RATE_2_HOUSES), pct(HEAVY_RATE_3_HOUSES)]);
    const [y, m, d] = EXEMPTION_END_DATE.split("-").map(Number);
    expect(line(transfer.basis, "강제 적용")).toContain(`${y}년 ${m}월 ${d}일까지`);
  });

  const at = (over: Partial<TransferInput>) => calculateTransferTax({
    transferWon: 1_000_000_000, acquisitionWon: 500_000_000, expensesWon: 0, acquisitionDate: "2016-03-01", transferDate: "2026-08-01",
    holdYears: 10, livedYears: 0, houses: 1, isRegulatedAtTransfer: false, isRegulatedAtAcquisition: false, areaM2: 84,
    isUnregistered: false, exemptionOverride: "auto", ...over,
  });

  it("중과가 붙으면 장기보유공제가 0 이고, 「강제 적용」이면 중과가 빠진다", () => {
    const heavy = at({ houses: 2, isRegulatedAtTransfer: true });
    expect(heavy.surchargeTax).toBeGreaterThan(0);
    expect(heavy.longTermDeduction).toBe(0);
    const forced = at({ houses: 2, isRegulatedAtTransfer: true, exemptionOverride: "force-exclude" });
    expect(forced.surchargeTax).toBe(0);
    expect(forced.longTermDeduction).toBeGreaterThan(0);
  });

  it("문답 「1주택인데 세금이 나와요」의 세 까닭은 셋 다 결과 안내로 나온다", () => {
    expect(at({}).totalTax).toBe(0);
    const over12 = at({ transferWon: 1_500_000_000 });
    const short = at({ holdYears: 1 });
    const notLived = at({ isRegulatedAtAcquisition: true, livedYears: 1 });
    for (const r of [over12, short, notLived]) expect(r.totalTax).toBeGreaterThan(0);
    expect(over12.notes).toContain("single-house-prorate-table1");
    expect(short.notes).toContain("single-house-fail-hold");
    expect(notLived.notes).toContain("single-house-fail-live");
  });
});

describe("중개수수료 「계산 기준」", () => {
  it.each([["주택 매매는", HOUSE_SALE_BRACKETS], ["주택 전세·월세는", HOUSE_LEASE_BRACKETS]] as [string, BrokerageBracket[]][])(
    "%s — 구간 요율과 한도가 요율표와 같다", (word, brackets) => {
      const s = line(brokerage.basis, word);
      expect(percentTokens([s])).toEqual(brackets.map((b) => pct(b.rate)));
      expect([...s.matchAll(/한도 (\d+만원)/g)].map((m) => m[1])).toEqual(brackets.flatMap((b) => (b.cap == null ? [] : [wonExact(b.cap)])));
      const tops = brackets.slice(0, -1).map((b) => (b.max === 50_000_000 ? "5천만원 미만" : `${wonExact(b.max)} 미만`));
      expect(s.match(/\S+원 미만/g)).toEqual(tops);
    });

  it("오피스텔·협의 요율", () => {
    expect(percentTokens([line(brokerage.basis, "주거용 오피스텔")])).toEqual([pct(OFFICETEL_RATE.sale), pct(OFFICETEL_RATE.lease)]);
    expect(percentTokens([line(brokerage.basis, "그 밖의 오피스텔")])).toEqual([pct(NEGOTIABLE_MAX_RATE), pct(NEGOTIABLE_MAX_RATE)]);
  });
});

describe("보유세 「계산 기준」", () => {
  it("공정시장가액비율·공제금액·세율 폭·세액공제가 상수와 같다", () => {
    expect(percentTokens([line(property.basis, "재산세 과세표준은")])).toEqual([
      pct(SINGLE_HOUSE_FMR_3E), pct(SINGLE_HOUSE_FMR_6E), pct(SINGLE_HOUSE_FMR_OVER), pct(FAIR_MARKET_RATIO),
    ]);
    const last = <T,>(xs: T[]) => xs[xs.length - 1];
    const rates = line(property.basis, "재산세 세율은");
    expect(rates).toContain(span(PROPERTY_TAX_BRACKETS_GENERAL[0].rate, last(PROPERTY_TAX_BRACKETS_GENERAL).rate, 1));
    expect(rates).toContain(span(PROPERTY_TAX_BRACKETS_SINGLE[0].rate, last(PROPERTY_TAX_BRACKETS_SINGLE).rate));
    const base = line(property.basis, "종합부동산세 과세표준은");
    expect(percentTokens([base.replace(") × ", " ")])).toEqual([pct(FAIR_MARKET_RATIO)]);
    expect(moneyTokens([base])).toEqual([wonExact(SINGLE_HOUSE_DEDUCTION), wonExact(GENERAL_DEDUCTION)]);
    const comp = line(property.basis, "종합부동산세 세율은");
    const firstOver12 = COMPREHENSIVE_BRACKETS_3.filter((b) => b.max > 1_200_000_000)[0];
    expect(comp).toContain(span(COMPREHENSIVE_BRACKETS_2[0].rate, last(COMPREHENSIVE_BRACKETS_2).rate, 1));
    expect(comp).toContain(span(firstOver12.rate, last(COMPREHENSIVE_BRACKETS_3).rate, 1));
    expect(percentTokens([line(property.basis, "나이(60세")])).toEqual([
      ...[60, 65, 70].map((a) => pct(ageDeductionRate(a))), ...[5, 10, 15].map((h) => pct(holdDeductionRate(h))), pct(MAX_TOTAL_CREDIT),
    ]);
    expect(percentTokens([line(property.basis, "농어촌특별세는")])).toEqual([pct(RURAL_TAX_RATE)]);
  });
});
