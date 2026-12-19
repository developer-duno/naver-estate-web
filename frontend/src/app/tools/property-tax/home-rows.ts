/** 보유세 계산기 「집 한 줄」 — 화면 값(만원·%)과 엔진 입력 바꾸기 (세션 569). 집 1 = 1주택 화면의 칸과 같은 값이다. */

import type { PropertyTaxHome } from "@/lib/property-tax-types";

export interface HomeRow {
  publishedManwon: number;
  ownershipPercent: number;          // 0 = 빈칸 = 100%
  excluded: boolean;                 // 합산배제 신고한 집 (2주택 이상 화면에만 있다)
  prevYearPublishedManwon: number;
  prevYearPropertyTaxManwon: number;
  prevYearSingleRate: boolean;
}

export const EMPTY_HOME_ROW: HomeRow = {
  publishedManwon: 0, ownershipPercent: 0, excluded: false,
  prevYearPublishedManwon: 0, prevYearPropertyTaxManwon: 0, prevYearSingleRate: false,
};

export const MAX_HOMES = 10;

/** 세션 568: 「작년엔 1주택 특례세율로 냈어요」 칸이 보이는 조건 — 작년 재산세액을 넣음 · 법인 아님 · 공시 9억 이하.
 *  (1주택 화면은 「올해 특례세율 대상 아님」을 더 본다 — PropertyTaxCalculator) */
export function isPrevYearSingleRateVisible(row: HomeRow, isCorporation: boolean): boolean {
  return row.prevYearPropertyTaxManwon > 0 && !isCorporation && row.publishedManwon <= 90_000;
}

/** 엔진 입력으로 — 특례 체크는 칸이 보일 때만 넘긴다(보이다가 사라진 뒤 옛 체크가 남아 계산되지 않게) */
export function toPropertyTaxHome(row: HomeRow, isCorporation: boolean): PropertyTaxHome {
  return {
    publishedPriceWon: row.publishedManwon * 10_000,
    ownershipRatio: row.ownershipPercent > 0 && row.ownershipPercent <= 100 ? row.ownershipPercent / 100 : 1,
    excluded: row.excluded,
    prevYearPublishedPriceWon: row.prevYearPublishedManwon > 0 ? row.prevYearPublishedManwon * 10_000 : undefined,
    // 세션 549 B50-2: 작년 재산세액(만원 · 소수 입력 가능 → 원은 반올림)
    prevYearPropertyTax: row.prevYearPropertyTaxManwon > 0 ? Math.round(row.prevYearPropertyTaxManwon * 10_000) : undefined,
    prevYearSingleRate: row.prevYearSingleRate && isPrevYearSingleRateVisible(row, isCorporation),
  };
}
