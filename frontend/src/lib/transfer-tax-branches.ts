/**
 * 양도세 6분기 branch 함수 (loss/unregistered/single-exempt/single-prorate/general).
 * 메인 진입점 transfer-tax.ts 100줄 룰 회피용 분리. 산식 상수는 transfer-brackets.
 */

import {
  type TransferInput, type TransferResult, type TransferNoticeKey,
  EMPTY_RESULT,
} from "./transfer-tax-types";
import {
  applyProgressive, computeTable1Deduction, computeTable2Deduction,
  PROGRESSIVE_BRACKETS,
  SHORT_TERM_UNDER_1Y, SHORT_TERM_1Y_TO_2Y,
  HIGH_VALUE_THRESHOLD, BASIC_DEDUCTION,
  LONG_RESIDENCE_DEDUCTION, LONG_RESIDENCE_FROM, LONG_RESIDENCE_MIN_YEARS, LONG_RESIDENCE_MAX_PRICE,
} from "./transfer-brackets";

function buildResult(over: Partial<TransferResult>): TransferResult {
  const merged = { ...EMPTY_RESULT, ...over } as TransferResult;
  merged.effectiveRate = merged.gain > 0 ? merged.totalTax / merged.gain : 0;
  return merged;
}

export function lossBranch(): TransferResult {
  return buildResult({ branch: "loss", notes: ["disclaimer", "out-of-scope", "loss-no-tax"] });
}

export function unregisteredBranch(gain: number): TransferResult {
  // 미등기: 70% 단독, 장특공·기본공제 모두 배제 (소득세법 §104①).
  const taxBase = gain;
  const baseTax = Math.floor(taxBase * 0.70);
  return buildResult({
    branch: "unregistered", gain, taxableGain: gain, taxBase,
    baseTax, totalTax: baseTax, appliedRate: 0.70,
    notes: ["disclaimer", "unregistered-70"],
  });
}

export function singleHouseExemptBranch(gain: number): TransferResult {
  return buildResult({
    branch: "single-house-exempt", gain, taxableGain: 0,
    notes: ["disclaimer", "single-house-exempt-met"],
  });
}

// 오래 산 1세대1주택 (§103① 단서). 「보유기간 중 거주기간」이라 보유 연수도 10년 이상이어야 한다.
function isLongResidence(input: TransferInput): boolean {
  return input.transferDate >= LONG_RESIDENCE_FROM
    && Math.min(input.holdYears, input.livedYears) >= LONG_RESIDENCE_MIN_YEARS
    && input.transferWon <= LONG_RESIDENCE_MAX_PRICE;
}

export function singleHouseProrateBranch(input: TransferInput, gain: number): TransferResult {
  // 12억 안분: gain × (transferWon - 12억) / transferWon.
  const taxableGain = Math.floor(gain * (input.transferWon - HIGH_VALUE_THRESHOLD) / input.transferWon);
  // 공제 표: 보유 3년 미만 = 없음(§95② 본문) · 거주 2년 이상 = 표2(§95② 단서·시행령 §159의4) · 그 밖 = 표1.
  let appliedTable: TransferResult["appliedTable"];
  let longTermDeduction: number;
  let prorateNote: TransferNoticeKey;
  if (input.holdYears < 3) {
    appliedTable = "none";
    longTermDeduction = 0;
    prorateNote = "single-house-prorate-no-deduction";
  } else if (input.livedYears >= 2) {
    appliedTable = "table2";
    longTermDeduction = computeTable2Deduction(input.holdYears, input.livedYears, taxableGain);
    prorateNote = "single-house-prorate";
  } else {
    appliedTable = "table1";
    longTermDeduction = computeTable1Deduction(input.holdYears, taxableGain);
    prorateNote = "single-house-prorate-table1";
  }
  const longResidence = isLongResidence(input);
  const basicDeduction = longResidence ? LONG_RESIDENCE_DEDUCTION : BASIC_DEDUCTION;
  const taxBase = Math.max(0, taxableGain - longTermDeduction - basicDeduction);
  const baseTax = Math.floor(applyProgressive(taxBase));
  const appliedRate = PROGRESSIVE_BRACKETS.find((b) => taxBase <= b.max)?.rate ?? 0;
  const notes: TransferNoticeKey[] = ["disclaimer", prorateNote];
  if (longResidence) notes.push("long-residence-deduction");
  if (baseTax > 0) notes.push("local-income-tax");
  return buildResult({
    branch: "single-house-prorate", gain, taxableGain, longTermDeduction, taxBase,
    baseTax, totalTax: baseTax, appliedTable, appliedRate,
    notes,
  });
}

// fullHeavyRate = 낮춘 가산(§104⑧)을 쓴 경우에만 넘기는 본래 가산(§104⑦) — 두 세액을 나란히 보여 주려고.
export function generalBranch(
  input: TransferInput, gain: number, shortRate: number, heavyAddRate: number, fullHeavyRate?: number,
): TransferResult {
  // 단기·중과 시 장특공 미적용. 한시배제 시 표1 적용 가능.
  // 중과의 근거: 2027년까지 양도 = §95② 본문 괄호(「제104조제7항 각 호에 따른 자산은 제외」) · 2028년부터 = 개정 §95④2호(법률 제22151호)가
  // 「제104조제7항 각 호에 따른 자산」을 새 공제에서도 뺀다. 둘 다 자산으로 정하므로 낮춘 가산(§104⑧)을 써도 0.
  const longTermDeduction = (shortRate > 0 || heavyAddRate > 0)
    ? 0
    : computeTable1Deduction(input.holdYears, gain);
  const taxBase = Math.max(0, gain - longTermDeduction - BASIC_DEDUCTION);
  const progressiveTax = applyProgressive(taxBase);
  const surchargeTax = Math.floor(taxBase * heavyAddRate);
  const shortTax = taxBase * shortRate;
  // 단기·중과 경합 → max (소득세법 §104⑨).
  const finalTax = (shortRate > 0 && heavyAddRate > 0)
    ? Math.max(progressiveTax + surchargeTax, shortTax)
    : (shortRate > 0) ? shortTax
    : progressiveTax + surchargeTax;
  const baseTax = Math.floor(finalTax);
  const notes: TransferNoticeKey[] = ["disclaimer"];
  if (shortRate === SHORT_TERM_UNDER_1Y) notes.push("short-term-70");
  else if (shortRate === SHORT_TERM_1Y_TO_2Y) notes.push("short-term-60");
  if (input.houses >= 2 && input.isRegulatedAtTransfer) {
    if (fullHeavyRate !== undefined) notes.push("multi-heavy-lowered");
    else notes.push(heavyAddRate > 0 ? "multi-heavy-applied" : "multi-heavy-suspended");
  }
  if (baseTax > 0) notes.push("local-income-tax");
  // R12: 누진 일반 케이스 progressiveRate fallback (singleHouseProrateBranch L51 패턴 답습).
  const progressiveRate = PROGRESSIVE_BRACKETS.find((b) => taxBase <= b.max)?.rate ?? 0;
  return buildResult({
    branch: "general", gain, taxableGain: gain, longTermDeduction, taxBase,
    baseTax, surchargeTax: heavyAddRate > 0 ? surchargeTax : 0, totalTax: baseTax,
    appliedTable: longTermDeduction > 0 ? "table1" : "none",
    appliedRate: shortRate > 0 ? shortRate : (heavyAddRate > 0 ? heavyAddRate : 0) || progressiveRate,
    notes,
    ...(fullHeavyRate !== undefined && {
      heavyFullRateTax: Math.floor(progressiveTax + Math.floor(taxBase * fullHeavyRate)),
    }),
  });
}
