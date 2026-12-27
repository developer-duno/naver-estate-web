/**
 * 양도소득세 계산 타입 정의 (소득세법 §95② + §104, 2026 기준).
 * 9 권위 출처 교차검증 (법제처 §95② 본문 + 국세청 표 + 흠택스 + 세무회계해온 + KB금융
 * + 한경 기사 + 부동산뱅크 표 + 조세심판원 조심2024인3295 + 정부 한시배제 발표).
 */

export type TransferBranch =
  | "empty" | "loss" | "unregistered"
  | "single-house-exempt" | "single-house-prorate" | "general";

export type TransferAppliedTable = "table1" | "table2" | "none";
export type TransferExemptionOverride = "auto" | "force-exclude" | "force-apply";

export type TransferNoticeKey =
  | "disclaimer" | "out-of-scope" | "loss-no-tax" | "unregistered-70"
  | "single-house-exempt-met" | "single-house-prorate"
  | "single-house-prorate-table1" | "single-house-prorate-no-deduction"
  | "single-house-fail-hold" | "single-house-fail-live"
  | "short-term-70" | "short-term-60"
  | "multi-heavy-suspended" | "multi-heavy-applied" | "multi-heavy-lowered"
  | "multi-heavy-short-hold" | "multi-heavy-contract-exempt" | "multi-heavy-file-after-2027"
  | "long-residence-deduction" | "long-term-reform-2028"
  | "local-income-tax" | "relief-rental-house" | "exemption-forced-after-end";

export interface TransferInput {
  transferWon: number;
  acquisitionWon: number;
  expensesWon: number;
  acquisitionDate: string;
  transferDate: string;
  holdYears: number;
  livedYears: number;
  houses: 1 | 2 | 3;
  isRegulatedAtTransfer: boolean;
  isRegulatedAtAcquisition: boolean;
  areaM2: number;
  isUnregistered: boolean;
  exemptionOverride: TransferExemptionOverride;
  /** 2026-05-10~12-31 양도분을 2027-01-01 이후에 신고 (부칙 제14조②). 없으면 false. 그 밖의 양도일이면 무시. */
  filedAfter2027?: boolean;
}

export interface TransferResult {
  branch: TransferBranch;
  gain: number;
  taxableGain: number;
  longTermDeduction: number;
  taxBase: number;
  baseTax: number;
  surchargeTax: number;
  totalTax: number;
  effectiveRate: number;
  appliedTable: TransferAppliedTable;
  appliedRate: number;
  notes: TransferNoticeKey[];
  /** 낮춘 중과 가산(§104⑧)으로 계산했을 때만: 본래 +20%p/+30%p 였을 때의 본세 (시행령 조건에 안 맞는 경우). */
  heavyFullRateTax?: number;
}

export const EMPTY_RESULT: TransferResult = {
  branch: "empty",
  gain: 0, taxableGain: 0, longTermDeduction: 0, taxBase: 0,
  baseTax: 0, surchargeTax: 0, totalTax: 0, effectiveRate: 0,
  appliedTable: "none", appliedRate: 0, notes: ["disclaimer"],
};
