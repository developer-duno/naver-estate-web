/**
 * 취득세 요율표 + 헬퍼 함수 (지방세법 제11조 + 시행령 + 농특세법, 2026 기준).
 * 표준세율: 1주택 매매. 중과세율: 다주택 조정대상지역.
 * 농특세: 주택 면적 ≤85m² 비과세(수도권 밖 읍·면의 도시지역이 아닌 곳은 ≤100m²). 교육세: 표준 시 baseTax×10%, 중과 시 매매가×4%×10%.
 *
 * 위택스 도메인 검증값 (acquisition-tax.test.ts witax-cases) 으로 박제 정확성 보장.
 */

import type { AcquisitionHouses, AcquisitionInput, FirstHomeChoice } from "./acquisition-types";
import { NATIONAL_HOUSING_AREA_M2, NON_URBAN_EUPMYEON_AREA_M2 } from "./acquisition-types";

// 생애최초 취득세 감면 한도 (지방세특례제한법 제36조의3 제1항 · 법률 제22178호, 2027-01-01 시행)
export const 감면액_원 = 2_000_000;
// 잔금일에 40세 미만이거나, 작은 빌라·오피스텔이거나, 인구감소지역인 경우
export const 감면액_300_원 = 3_000_000;

// 다주택 중과 시 교육세 산출 기준 (고정 4%)
const HEAVY_EDU_BASE_RATE = 0.04;

/**
 * 표준세율 (1주택 매매, 지방세법 제11조 제1항 제8호).
 * 6억 이하: 1%. 6~9억: (amountWon × 2/3억 - 3) / 100 을 소수점 다섯째 자리에서 반올림해
 * 넷째 자리까지(같은 호 나목 — 7억 = 0.0167). 9억 초과: 3%.
 */
export function 표준세율(amountWon: number): number {
  if (amountWon <= 600_000_000) return 0.01;
  if (amountWon <= 900_000_000) {
    // 만분율로 바꿔 정수로 반올림: (amountWon × 2 / 3억 - 3) × 100
    return Math.round(amountWon * 2 / 3_000_000 - 300) / 10_000;
  }
  return 0.03;
}

/**
 * 매매가 × 세율(원 미만 버림). 세율을 십만분율 정수로 바꿔 곱한다 — 소수로 곱하면 1원이 샌다
 * (6억 2,325만원 × 0.0116 = 7,229,699.99… → 7,229,699). 십만분율 = 교육세율 0.00167 까지 정수.
 */
export function 세액(amountWon: number, rate: number): number {
  return Math.floor(amountWon * Math.round(rate * 100_000) / 100_000);
}

// 법인이 주택을 살 때 세율 — 집 수·지역과 무관 (지방세법 제13조의2 제1항 제1호: 4% + 2% × 4)
export const 법인주택세율 = 0.12;

/**
 * 중과세율 (다주택, 지방세법 제13조의2 제1항 제2호·제3호). houses = 이번에 사는 집까지 넣은 수.
 * 1주택: 0 (표준). 2주택 조정: 8%, 비조정: 0 (표준 fallback).
 * 3주택: 조정 12%, 비조정 8%. 4주택 이상: 지역과 무관 12%.
 */
export function 중과세율(houses: AcquisitionHouses, isRegulatedArea: boolean): number {
  if (houses === 1) return 0;
  if (houses === 2) return isRegulatedArea ? 0.08 : 0;
  if (houses === 3) return isRegulatedArea ? 0.12 : 0.08;
  return 0.12;
}

/**
 * 서민주택 면적 한도(m² · 이하면 농특세 0) — 국민주택규모와 같다 (농특세법 시행령 제4조 제5항 → 주택법 제2조 제6호).
 * 보통 85, 수도권 밖 읍·면의 도시지역이 아닌 곳은 100. 세율과 안내 글이 이 함수 하나를 같이 쓴다.
 */
export function 서민주택_면적한도(isNonUrbanEupMyeon: boolean | undefined): number {
  return isNonUrbanEupMyeon ? NON_URBAN_EUPMYEON_AREA_M2 : NATIONAL_HOUSING_AREA_M2;
}

/**
 * 농특세율 (농특세법 제5조 + 농특세법 시행령 제4조).
 * 한도 = 85m²(읍·면 예외 100m² · 위 서민주택_면적한도).
 * standard + 면적 ≤한도: 0 (비과세). standard + 면적 >한도: 0.2%.
 * multi-house 8%: 0.6%, 12%(법인 주택 포함): 1.0% (단, 면적 ≤한도 는 중과세율 무관 비과세).
 * officetel: 0.2% 고정(면적·지역을 안 본다).
 *
 * 면적 비과세: 국민주택규모(85m² · 읍·면 예외 100m²) 이하는 다주택 중과(8%/12%)여도 농특세 0.
 * 근거 = 위택스 미리계산 실측 2026-12-22: 10억 85m² 이하 3주택 84,000,000 · 4주택 124,000,000(농특세 0).
 */
export function 농특세율(
  rate: number,
  area_m2: number,
  branch: "standard" | "multi-house" | "officetel",
  isNonUrbanEupMyeon: boolean | undefined,
): number {
  if (branch === "officetel") return 0.002;
  // 국민주택규모 이하는 standard·multi-house 공통 비과세 (중과세율 무관)
  if (area_m2 > 0 && area_m2 <= 서민주택_면적한도(isNonUrbanEupMyeon)) return 0;
  if (branch === "multi-house") {
    if (rate >= 0.12) return 0.01;
    if (rate >= 0.08) return 0.006;
    return 0.002;
  }
  // standard (면적 >한도)
  return 0.002;
}

/**
 * 교육세율 (지방세법 제151조 — 본세의 10%).
 * 표준 시: baseTax × 10% (= amountWon × 표준세율 × 10%).
 * 중과 시: amountWon × 4% × 10% = amountWon × 0.4% (고정 산출 기준).
 */
export function 교육세율(rate: number): number {
  // 중과 (8%, 12%) 시 교육세 산출 기준은 4% 고정
  if (rate >= 0.08) return HEAVY_EDU_BASE_RATE * 0.1;
  // 표준 / 오피스텔(4%) 시 baseTax × 10% = amountWon × rate × 10%
  return rate * 0.1;
}

/** 고른 것에 따른 감면 한도(원) */
export function 생애최초_한도(choice: FirstHomeChoice): number {
  if (choice === "none") return 0;
  return choice === "over40" ? 감면액_원 : 감면액_300_원;
}

/**
 * 생애최초 감면 가능 여부 (지방세특례제한법 제36조의3, 2027 기준).
 * 고른 값 있음 + 개인 + 1주택 + 주택이나 오피스텔 + 12억 이하.
 */
export function 생애최초가능(input: AcquisitionInput): boolean {
  return input.firstHome !== "none"
    && !input.isCorporation
    && input.houses === 1
    && input.propertyType !== "commercial"
    && input.amountWon > 0
    && input.amountWon <= 1_200_000_000;
}
