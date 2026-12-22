/**
 * 「이렇게 계산해요」 예시 숫자 = 계산 함수 값(세션 570) — 취득세·양도세·보유세.
 * 예시 글의 금액·비율을 순서대로 뽑아, 같은 입력으로 계산 함수를 부른 값으로 만든 목록과 맞댄다.
 * 뒷날 세율·공제가 바뀌어 계산 함수 값이 달라지면 여기서 빨강이 된다(글도 같이 고칠 것).
 * 실행: npx vitest run src/app/tools/__tests__/how-it-works-examples-tax.test.ts
 */
import { describe, it, expect } from "vitest";
import { calculateAcquisitionTax } from "@/lib/acquisition-tax";
import { fmt } from "@/lib/acquisition-format";
import { calculateTransferTax, computeHoldYears } from "@/lib/transfer-tax";
import { BASIC_DEDUCTION, HIGH_VALUE_THRESHOLD } from "@/lib/transfer-brackets";
import { calculatePropertyTax } from "@/lib/property-tax";
import { howItWorks as acquisition } from "../acquisition-tax/how-it-works";
import { howItWorks as transfer } from "../transfer-tax/how-it-works";
import { howItWorks as property } from "../property-tax/how-it-works";
import { moneyTokens, percentTokens, wonExact, pct } from "./example-tokens";

describe("취득세 예시 — 7억원 · 1주택 · 전용 84㎡", () => {
  const amountWon = 700_000_000;
  const r = calculateAcquisitionTax({
    amountWon, propertyType: "house", houses: 1, isRegulatedArea: false, isFirstTime: false, area_m2: 84,
  });

  it("금액이 결과 카드 값(만원 반올림)과 같다 — 합계 1,286만원", () => {
    expect(moneyTokens(acquisition.example)).toEqual([
      wonExact(amountWon), `${fmt(r.baseTax)}원`, wonExact(r.ruralTax), `${fmt(r.educationTax)}원`, `${fmt(r.total)}원`,
    ]);
    expect(`${fmt(r.total)}원`).toBe("1,286만원");
  });

  it("비율이 적용 세율·교육세 비율·실효세율과 같다", () => {
    expect(percentTokens(acquisition.example)).toEqual([
      pct(r.appliedRate, 2), pct(r.educationTax / r.baseTax, 0), pct(r.effectiveRate, 1),
    ]);
  });
});

describe("양도세 예시 — 1주택 · 8억 취득 · 15억 양도 · 10년 보유·거주", () => {
  const acquisitionDate = "2016-03-01";
  const transferDate = "2026-03-01";
  const r = calculateTransferTax({
    transferWon: 1_500_000_000, acquisitionWon: 800_000_000, expensesWon: 0,
    acquisitionDate, transferDate, holdYears: computeHoldYears(acquisitionDate, transferDate), livedYears: 10,
    houses: 1, isRegulatedAtTransfer: false, isRegulatedAtAcquisition: false, areaM2: 84,
    isUnregistered: false, exemptionOverride: "auto",
  });

  it("금액이 양도차익·과세 몫·공제·과세표준·본세와 같다 — 본세 256만 5,000원", () => {
    expect(moneyTokens(transfer.example)).toEqual([
      wonExact(800_000_000), wonExact(1_500_000_000), wonExact(r.gain), wonExact(HIGH_VALUE_THRESHOLD),
      wonExact(r.taxableGain), wonExact(r.longTermDeduction), wonExact(BASIC_DEDUCTION),
      wonExact(r.taxBase), wonExact(r.baseTax),
    ]);
    expect(wonExact(r.baseTax)).toBe("256만 5,000원");
  });

  it("표2 공제율과 세율 구간이 계산 결과와 같다", () => {
    expect(r.appliedTable).toBe("table2");
    expect(percentTokens(transfer.example)).toEqual([pct(r.longTermDeduction / r.taxableGain, 0), pct(r.appliedRate, 0)]);
  });
});

describe("보유세 예시 — 공시가격 15억 · 1세대1주택", () => {
  const publishedPriceWon = 1_500_000_000;
  const r = calculatePropertyTax({ publishedPriceWon, houses: 1, isSingleHouseEligible: true, ageYears: 0, holdYears: 0 });

  it("금액이 재산세·종부세·공제할 재산세액·농특세·합계와 같다 — 합계 276만 1,200원", () => {
    expect(moneyTokens(property.example)).toEqual([
      wonExact(publishedPriceWon), wonExact(r.propertyTaxBase), wonExact(900_000_000), wonExact(r.propertyTax),
      wonExact(r.comprehensiveTaxBase), wonExact(r.comprehensiveTaxBeforeDeduction),
      wonExact(r.comprehensivePropertyTaxCredit), wonExact(r.comprehensiveTax), wonExact(r.ruralTax),
      wonExact(r.grandTotal),
    ]);
    expect(wonExact(r.grandTotal)).toBe("276만 1,200원");
  });

  it("비율이 공정시장가액비율·재산세율·종부세 비율·종부세율과 같다", () => {
    expect(percentTokens(property.example)).toEqual([
      pct(r.appliedRate.propertyFairMarketRatio, 0), pct(r.appliedRate.property, 1),
      pct(r.comprehensiveTaxBase / (publishedPriceWon - r.comprehensiveDeduction), 0), pct(r.appliedRate.comprehensive, 1),
    ]);
  });
});
