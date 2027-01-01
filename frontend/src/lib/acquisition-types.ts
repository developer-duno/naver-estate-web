/**
 * 취득세 계산 타입 정의 (지방세법 + 시행령 + 지방세특례제한법 + 농특세법, 2026 기준)
 * 기존 매물 표시용 acquisition_tax (article.py / estate.ts) 와 별개의 신규 도구.
 * 매물 표시는 네이버 추정값 string, 본 도구는 사용자 입력 정확 계산 number.
 *
 * 100줄 룰 회피 사유: brokerage 패턴(통합)과 의도적 비대칭. acquisition은 6분기 +
 * EMPTY_RESULT 12줄 + 타입 5종으로 본체 100줄 위협 → 별도 파일 분리.
 */

/** commercial = 상가와 그 밖의 건물 — 오피스텔과 세율은 같지만 생애최초 감면 대상이 아니다 */
export type AcquisitionPropertyType = "house" | "officetel" | "commercial";

/**
 * 생애최초 감면에서 고른 것 — under40 = 잔금일에 40세 미만(300만원), over40 = 40세 이상(200만원),
 * over40-300 = 40세 이상이지만 작은 빌라·오피스텔이나 인구감소지역이라 300만원.
 */
export type FirstHomeChoice = "none" | "under40" | "over40" | "over40-300";

/** 이번에 사는 집까지 넣은 집 수 — 4 = 4주택 이상 */
export type AcquisitionHouses = 1 | 2 | 3 | 4;

export interface AcquisitionInput {
  amountWon: number;              // 매매가 (실거래가, 원 단위)
  propertyType: AcquisitionPropertyType;
  houses: AcquisitionHouses;
  isRegulatedArea: boolean;
  firstHome: FirstHomeChoice;
  isCorporation?: boolean;        // 법인이 사는 경우(옵션, 없으면 개인) — 주택이면 집 수·지역과 무관하게 12%
  area_m2: number;                // 전용면적 — UI 초기값 84 (가장 흔한 매물)
  /**
   * 수도권 밖 + 읍·면 + 도시지역 아님, 셋을 모두 갖춘 곳의 집(옵션, 없으면 아님) — 농특세가 0 인 면적이 100㎡ 까지로 넓어진다.
   * 근거 = 농어촌특별세법 제4조 제11호 · 같은 법 시행령 제4조 제5항 · 주택법 제2조 제6호.
   */
  isNonUrbanEupMyeon?: boolean;
}

export type AcquisitionNoticeKey =
  | "multi-house-rural"
  | "first-time-applied"
  | "first-time-over85"
  | "first-time-officetel"
  | "first-time-2026"
  | "area-85-exempt"
  | "area-100-exempt"
  | "first-time-rejected"
  | "corporation-heavy"
  | "corporation-metro"
  | "disclaimer";

export interface AcquisitionResult {
  baseTax: number;
  exemption: number;
  ruralTax: number;
  educationTax: number;
  total: number;
  effectiveRate: number;
  appliedRate: number;
  branch: "standard" | "multi-house" | "corporation" | "first-time" | "officetel" | "first-time-rejected" | "empty";
  area_m2: number;
  /** 2027-01-01 개정으로 감면액이 달라진 결과인가 — 화면의 「2027년 개정」 꼬리표가 본다 */
  usesAmendedRule: boolean;
  notes: AcquisitionNoticeKey[];
}

// EMPTY_RESULT — validateAmount 실패 또는 amountWon=0 시 진입점 반환
export const EMPTY_RESULT: AcquisitionResult = {
  baseTax: 0,
  exemption: 0,
  ruralTax: 0,
  educationTax: 0,
  total: 0,
  effectiveRate: 0,
  appliedRate: 0,
  branch: "empty",
  area_m2: 0,
  usesAmendedRule: false,
  notes: ["disclaimer"],
};

// 면적 가드 임계값 — 상수화로 매트릭스/테스트와 일관
export const NATIONAL_HOUSING_AREA_M2 = 85;
// 국민주택규모 예외 — 수도권 밖 읍·면의 도시지역이 아닌 곳 (주택법 제2조 제6호)
export const NON_URBAN_EUPMYEON_AREA_M2 = 100;
export const DEFAULT_AREA_M2 = 84;
