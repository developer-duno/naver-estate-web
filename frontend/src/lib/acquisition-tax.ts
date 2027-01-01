/**
 * 취득세 계산 진입점 (지방세법 제11조/13조의2 + 지방세특례제한법 제36조의3 + 농특세법, 2026 기준 · 생애최초 감면은 2027 기준).
 * 도메인 주의: 기존 매물 표시용 acquisition_tax (article.py / estate.ts) 와 별개의 신규 도구.
 * 매물 표시는 네이버 추정값 string, 본 도구는 사용자 입력 정확 계산 number.
 */

import type { AcquisitionInput, AcquisitionResult } from "./acquisition-types";
import { EMPTY_RESULT, NATIONAL_HOUSING_AREA_M2 } from "./acquisition-types";
import { validateAmount } from "./brokerage";
import { 세액, 표준세율, 중과세율, 농특세율, 서민주택_면적한도, 교육세율, 생애최초가능, 생애최초_한도, 감면액_원, 법인주택세율 } from "./acquisition-brackets";

// types re-export (brokerage 패턴) — 외부 import 경로 통일
export type { AcquisitionInput, AcquisitionHouses, AcquisitionResult, AcquisitionPropertyType, AcquisitionNoticeKey, FirstHomeChoice } from "./acquisition-types";
export { EMPTY_RESULT, NATIONAL_HOUSING_AREA_M2, NON_URBAN_EUPMYEON_AREA_M2, DEFAULT_AREA_M2 } from "./acquisition-types";

// 오피스텔·상가 세율 (지방세법 제11조 제1항 제7호 나목)
const 비주택세율 = 0.04;

export function calculateAcquisitionTax(input: AcquisitionInput): AcquisitionResult {
  if (!validateAmount(input.amountWon) || input.amountWon === 0) return EMPTY_RESULT;

  if (input.propertyType === "commercial") return officetelBranch(input);
  if (input.propertyType === "officetel") return 생애최초가능(input) ? firstTimeBranch(input) : officetelBranch(input);

  // 법인의 주택 취득은 집 수·조정대상지역·생애최초를 보지 않는다
  if (input.isCorporation) return heavyBranch(input, 법인주택세율, "corporation");

  const heavyRate = 중과세율(input.houses, input.isRegulatedArea);
  if (heavyRate > 0) return heavyBranch(input, heavyRate, "multi-house");

  if (input.firstHome !== "none" && input.houses === 1 && input.amountWon > 1_200_000_000) {
    const std = standardBranch(input);
    return { ...std, branch: "first-time-rejected", notes: ["disclaimer", "first-time-rejected"] };
  }

  if (생애최초가능(input)) return firstTimeBranch(input);

  return standardBranch(input);
}

/** 농특세가 0 인 작은 주택(85㎡ 이하 · 읍·면 칸을 켜면 100㎡ 이하) — 오피스텔·상가는 면적이 작아도 아니다 */
function 서민주택(input: AcquisitionInput): boolean {
  return input.propertyType === "house"
    && input.area_m2 > 0 && input.area_m2 <= 서민주택_면적한도(input.isNonUrbanEupMyeon);
}

function standardBranch(input: AcquisitionInput): AcquisitionResult {
  const rate = 표준세율(input.amountWon);
  const baseTax = 세액(input.amountWon, rate);
  const ruralTax = 세액(input.amountWon, 농특세율(rate, input.area_m2, "standard", input.isNonUrbanEupMyeon));
  const educationTax = 세액(input.amountWon, 교육세율(rate));
  return buildResult({ input, baseTax, exemption: 0, ruralTax, educationTax, rate, branch: "standard" });
}

function heavyBranch(input: AcquisitionInput, rate: number, branch: "multi-house" | "corporation"): AcquisitionResult {
  const baseTax = 세액(input.amountWon, rate);
  const ruralTax = 세액(input.amountWon, 농특세율(rate, input.area_m2, "multi-house", input.isNonUrbanEupMyeon));
  const educationTax = 세액(input.amountWon, 교육세율(rate));
  return buildResult({ input, baseTax, exemption: 0, ruralTax, educationTax, rate, branch });
}

/**
 * 생애최초 감면 — 주택은 표준세율, 오피스텔은 4% 취득세에서 뺀다.
 * 지방교육세: 작은 주택은 감면 뒤 취득세의 10%(감사원 감심2025-1844 의 신고액과 같은 식).
 * 한계: 85㎡ 초과 주택과 오피스텔의 지방교육세·농특세는 감면 전 기준 그대로다 — 공식 답을 확인하면 바꾼다(화면 안내에도 적음).
 */
function firstTimeBranch(input: AcquisitionInput): AcquisitionResult {
  const isOfficetel = input.propertyType === "officetel";
  const rate = isOfficetel ? 비주택세율 : 표준세율(input.amountWon);
  const baseTaxBeforeExemption = 세액(input.amountWon, rate);
  const exemption = Math.min(baseTaxBeforeExemption, 생애최초_한도(input.firstHome));
  const ruralTax = 세액(input.amountWon, 농특세율(rate, input.area_m2, isOfficetel ? "officetel" : "standard", input.isNonUrbanEupMyeon));
  const educationTax = 서민주택(input)
    ? Math.floor((baseTaxBeforeExemption - exemption) / 10)
    : 세액(input.amountWon, 교육세율(rate));
  return buildResult({ input, baseTax: baseTaxBeforeExemption, exemption, ruralTax, educationTax, rate, branch: "first-time" });
}

function officetelBranch(input: AcquisitionInput): AcquisitionResult {
  const rate = 비주택세율;
  const baseTax = 세액(input.amountWon, rate);
  const ruralTax = 세액(input.amountWon, 농특세율(rate, input.area_m2, "officetel", input.isNonUrbanEupMyeon));
  const educationTax = 세액(input.amountWon, 교육세율(rate));
  return buildResult({ input, baseTax, exemption: 0, ruralTax, educationTax, rate, branch: "officetel" });
}

function buildResult(opts: {
  input: AcquisitionInput;
  baseTax: number;
  exemption: number;
  ruralTax: number;
  educationTax: number;
  rate: number;
  branch: AcquisitionResult["branch"];
}): AcquisitionResult {
  const total = opts.baseTax - opts.exemption + opts.ruralTax + opts.educationTax;
  const effectiveRate = opts.input.amountWon > 0 ? total / opts.input.amountWon : 0;

  const isOfficetel = opts.input.propertyType === "officetel";
  // 2026년까지는 오피스텔이 대상이 아니었고 40세 미만도 대부분 200만원까지였다 — 그보다 더 빠진 결과만 새 규칙
  const usesAmendedRule = opts.exemption > 0
    && (isOfficetel || (opts.input.firstHome === "under40" && opts.exemption > 감면액_원));

  const notes: AcquisitionResult["notes"] = ["disclaimer"];
  if (opts.branch === "multi-house") notes.push("multi-house-rural");
  if (opts.branch === "corporation") notes.push("corporation-heavy");
  if (opts.branch === "officetel" && opts.input.isCorporation) notes.push("corporation-metro");
  if (opts.branch === "first-time") {
    notes.push(isOfficetel ? "first-time-officetel" : 서민주택(opts.input) ? "first-time-applied" : "first-time-over85", "first-time-2026");
  }
  // 농특세 면적 비과세 안내 — 주택 분기 공통 (한도 이하, 중과세율 무관). 85m² 이하는 읍·면 칸이 켜져 있어도 옛 안내
  if (서민주택(opts.input)) {
    notes.push(opts.input.area_m2 <= NATIONAL_HOUSING_AREA_M2 ? "area-85-exempt" : "area-100-exempt");
  }

  return {
    baseTax: opts.baseTax,
    exemption: opts.exemption,
    ruralTax: opts.ruralTax,
    educationTax: opts.educationTax,
    total,
    effectiveRate,
    appliedRate: opts.rate,
    branch: opts.branch,
    area_m2: opts.input.area_m2,
    usesAmendedRule,
    notes,
  };
}
