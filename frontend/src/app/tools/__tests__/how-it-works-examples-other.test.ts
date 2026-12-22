/**
 * 「이렇게 계산해요」 예시 숫자 = 계산 함수 값(세션 570) — 후순위 대출·중개수수료·평㎡.
 * 예시 글의 금액·비율을 순서대로 뽑아, 같은 입력으로 계산 함수를 부른 값으로 만든 목록과 맞댄다.
 * 실행: npx vitest run src/app/tools/__tests__/how-it-works-examples-other.test.ts
 */
import { describe, it, expect } from "vitest";
import { calcSecondMortgage, formatWonKorean } from "@/lib/second-mortgage";
import { calculateBrokerageFee } from "@/lib/brokerage";
import { M2_TO_PYEONG, convertArea } from "@/lib/constants";
import { howItWorks as loan } from "../second-mortgage/how-it-works";
import { howItWorks as brokerage } from "../brokerage-fee/how-it-works";
import { howItWorks as area } from "../area-converter/how-it-works";
import { moneyTokens, percentTokens, wonExact, pct } from "./example-tokens";

describe("후순위 대출 예시 — 시세 5억 · 남은 대출 2억 · 비율 70%", () => {
  const priceWon = 500_000_000;
  const debtWon = 200_000_000;
  const ltvPct = 70;
  const r = calcSecondMortgage({ priceWon, debtWon, ltvPct, ratePct: 5 });

  it("금액이 계산기 결과(화면 글자 그대로)와 같다 — 한도 1억 5,000만원", () => {
    if (r.status !== "ok") throw new Error("계산이 끝나지 않음");
    expect(moneyTokens(loan.example)).toEqual([
      formatWonKorean(priceWon), formatWonKorean(debtWon), formatWonKorean(priceWon),
      formatWonKorean((priceWon * ltvPct) / 100), formatWonKorean(debtWon),
      formatWonKorean(r.limitWon), formatWonKorean(r.limitWon),
    ]);
    expect(formatWonKorean(r.limitWon)).toBe("1억 5,000만원");
  });

  it("비율은 고른 70% 뿐이고 금리 숫자는 쓰지 않는다(금융위 등록 전)", () => {
    expect(percentTokens(loan.example)).toEqual([`${ltvPct}%`, `${ltvPct}%`]);
  });
});

describe("중개수수료 예시 — 주택 매매 7억원 · 일반과세", () => {
  const amountWon = 700_000_000;
  const r = calculateBrokerageFee({ tradeType: "sale", propertyType: "house", amountWon, taxType: "general" });
  const bracket = r.bracket ?? { min: -1, max: -1, rate: -1, cap: null };

  it("금액이 구간·수수료·부가세·합계와 같다 — 308만원", () => {
    expect(r.bracket).not.toBeNull();
    expect(moneyTokens(brokerage.example)).toEqual([
      wonExact(amountWon), wonExact(bracket.min), wonExact(bracket.max),
      wonExact(r.feeBeforeTax), wonExact(r.vat), wonExact(r.total),
    ]);
    expect(wonExact(r.total)).toBe("308만원");
  });

  it("요율이 그 구간 요율과 같다", () => {
    expect(percentTokens(brokerage.example)).toEqual([pct(bracket.rate, 1)]);
  });
});

describe("평·㎡ 예시와 단추 값 표", () => {
  it("84㎡ 예시가 환산 함수 값(25.4평)·계수와 같다", () => {
    const line = area.example.join(" ");
    const pyeong = convertArea("84", "m²", "평");
    expect(pyeong).toBe("25.4");
    expect(line).toContain(`84 ÷ ${M2_TO_PYEONG} = 약 ${(84 / M2_TO_PYEONG).toFixed(2)}이라`);
    expect(line).toContain(`${pyeong}평입니다`);
  });

  it("표의 값이 단추마다 환산 함수 값과 같다", () => {
    const rows = area.table?.rows ?? [];
    expect(rows).toHaveLength(4);
    for (const [m2Btn, py, pyBtn, m2] of rows) {
      expect(py).toBe(`${convertArea(m2Btn.replace("㎡", ""), "m²", "평")}평`);
      expect(m2).toBe(`${convertArea(pyBtn.replace("평", ""), "평", "m²")}㎡`);
    }
  });
});
