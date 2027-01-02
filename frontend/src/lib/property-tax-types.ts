/**
 * 보유세 (재산세 + 종합부동산세) 계산 타입 정의 (2026 기준).
 * 권위 출처: 국세청 PDF 16개 (지방세법 §111 + 종부세법 §8/§9 + 합산배제 + 세율표 + 세액계산 흐름도).
 * - 재산세: 1세대1주택 9억 이하 특례 (0.05/0.1/0.2/0.35%) / 일반 (0.1/0.15/0.25/0.4%)
 * - 종부세: 2주택 이하 / 3주택 이상 7구간 누진
 * - 공정시장가액비율: 종부세 60%, 재산세 60% (1주택 43~45%)
 * - 1세대1주택 세액공제 한도 80% (연령 + 보유)
 * - 농어촌특별세: 종부세액의 20%
 */

export type Houses = 1 | 2 | 3;
export type PropertyTaxBranch = "empty" | "below-threshold" | "single-house" | "multi-house" | "corporation";

/**
 * 1세대 1주택자 5종 특례주택 (PDF #12 페이지 1·2·3 직접 박제, 세션 112).
 * 사용자가 1주택 보유 + 아래 5종 중 어느 하나(들)을 함께 소유 시 신청에 의해 1세대1주택자로 봄.
 * - 신청 효과: 기본공제 12억 + 세액공제 최대 80% (특례주택 제외 1주택 부분만 안분)
 * - 자격 본인 책임 (PDF 본문 자격 요건 사용자가 직접 확인 필요)
 *
 * 카테고리별 자격 (PDF #12 페이지 1·2 본문):
 * - temporary2:           ① 신규주택(일시적2주택) — 신규주택 취득일 ≤3년 (종전·신규 모두 조정대상지역이면 ≤2년, 시행령 §4의2①)
 * - inherited:            ② 상속주택 — 상속개시일 ≤5년 (5년 초과 시 지분율 ≤40% or 지분 공시가 ≤6억(수도권 밖 3억) 포함)
 * - ruralLowPrice:        ③ 지방저가주택 — 공시가 ≤4억 + 수도권 밖 (수도권은 가평·연천·강화·옹진만)
 * - populationDecline:    ④ 인구감소지역주택 — 기준시가(집+딸린 토지, 취득일과 과세기준일 모두) ≤9억(2025.8.13 이전 취득·수도권은 ≤4억) + 인구감소지역(수도권은 접경지역, 광역시는 군만) + 2024.1.4~2029.12.31 취득 + 기존 1주택과 다른 시·군·구. 수도권 밖 인구감소관심지역(광역시는 군만, 2025.11.28 이후 취득)은 ≤4억
 * - postCompletionUnsold: ⑤ 준공후미분양주택 — 전용 ≤85㎡ + 취득가 ≤7억(2026.2.26 이전 취득은 ≤6억) + 수도권 밖 + 2024.1.10~2027.12.31 + 양도자 사업주체/시공자 + 시·군·구청장 확인
 */
export interface SpecialHouseEntry {
  count: number;             // 채수 (0~3, normalize 에서 clamp)
  publishedAverage: number;  // 1주택당 평균 공시가 (만원, normalize 에서 ×10000 변환). 세션 113 의미 변경:
                             // - 기존(세션 112): publishedTotal (합계) — 사용자가 손으로 N채 합계 계산해서 입력
                             // - 신규(세션 113): publishedAverage (1주택당 평균) — count × 평균 자동 합산
                             // 공식 도구(홈택스·부동산계산기.com) 답습 = 주택별 개별 입력. 우리 도구는 손님 응대용 간이로 카테고리당 평균 1칸 단순화.
                             // 데이터 호환: count=1 케이스는 기존 합계 = 신규 평균이라 의미 동일 (세션 112 5종 기존 입력 무영향).
}
export interface InheritedSpecialHouseEntry extends SpecialHouseEntry {
  within5Years?: boolean;    // 상속개시일부터 5년이 안 됐는지 — 첫 집의 재산세 1주택 특례(지방세법 시행령 §110의2①8호)가 여기서 갈린다.
                             // 안 적으면 property-tax-homes.ts INHERITED_WITHIN_5_YEARS_DEFAULT
}
export interface SpecialHousesInput {
  temporary2?: SpecialHouseEntry;          // ① 일시적2주택
  inherited?: InheritedSpecialHouseEntry;  // ② 상속주택
  ruralLowPrice?: SpecialHouseEntry;       // ③ 지방저가주택
  populationDecline?: SpecialHouseEntry;   // ④ 인구감소지역주택
  postCompletionUnsold?: SpecialHouseEntry; // ⑤ 준공후미분양주택
}

/**
 * 세율 적용 시 주택 수 산정 제외 특례 (PDF #13 페이지 1~3 직접 박제, 세션 113).
 * 3주택 이상 보유자가 아래 4종 특례주택을 보유 시, 신청에 의해 해당 채수만큼
 * 세율 적용 주택 수에서 제외 → 남은 주택 수가 2 이하면 중과세율(BRACKETS_3) 대신
 * 기본세율(BRACKETS_2) 적용 (PDF "특례 적용 시 혜택" 박스 명시).
 *
 * PDF #12 와의 차이:
 * - PDF #12: 1세대1주택자 자격 인정 (12억 공제 + 세액공제 80% 안분)
 * - PDF #13: 자격 무관, 단순 세율 분기 (3주택→2주택 다운판정)
 * - 양립 가능: PDF #12 + PDF #13 동시 활성 (상속주택만 양쪽 카테고리에 존재)
 *
 * 카테고리별 자격 (PDF #13 페이지 1·2 본문):
 * - inheritedRA:        ① 상속주택 — 상속개시일 ≤5년 (5년 초과 시 지분율 ≤40% or 지분 공시가 ≤6억(수도권 밖 3억) 포함)
 * - unauthorizedLand:   ② 무허가주택의 부속토지 — 허가·신고 없는 무허가주택의 부속토지
 * - smallNewHouse:      ③ 소형 신축주택 — 2024.1.10~2027.12.31 취득 + 전용 ≤60㎡ + 6억(수도권 밖 3억) 이하 + 같은 기간 준공 + 아파트 제외(도시형 생활주택인 아파트는 포함) + 양도자 사업주체 + 첫 매매계약 + 미입주
 * - postCompletionUnsoldRA: ④ 준공 후 미분양주택 — 2024.1.10~2027.12.31 취득 + ≤85㎡ + 7억 이하(2026.2.26 이전 취득은 6억) + 수도권 밖 + 양도자 사업주체 + 첫 매매계약 + 시·군·구청장 확인
 *
 * 신청서: 종합부동산세법 시행규칙 별지 제27호 서식, 매년 9.16~9.30 신고.
 * 특례 신청 시 자격 본인 책임.
 */
export interface RateApplyExclusionEntry {
  count: number;          // 채수 (0~3, normalize 에서 clamp) — 세율 산정에서 제외할 주택 수
}
export interface SpecialHousesRateApplyInput {
  inheritedRA?: RateApplyExclusionEntry;         // ① 상속주택
  unauthorizedLand?: RateApplyExclusionEntry;    // ② 무허가주택 부속토지
  smallNewHouse?: RateApplyExclusionEntry;       // ③ 소형 신축주택
  postCompletionUnsoldRA?: RateApplyExclusionEntry; // ④ 준공 후 미분양주택
}

/**
 * 법인 9종 일반 누진세율 특례 카테고리 (PDF #14 페이지 2 표 직접 박제).
 * - public-charity-other: ① 공익법인등 (②에 해당하지 아니하는 경우) — 2주택 이하 기본세율 / 3주택 이상 중과세율
 * - public-charity-direct: ② 공익법인등 (직접 공익목적 사용 주택만 보유) — 항상 기본세율
 * - public-housing: ③ 공공주택사업자 — 항상 기본세율
 * - housing-association: ④ 주택조합 — 항상 기본세율
 * - redevelopment: ⑤ 정비사업시행자 — 항상 기본세율
 * - private-rental: ⑥ 민간건설임대사업자 — 항상 기본세율
 * - urban-development: ⑦ 도시개발사업시행자 — 항상 기본세율
 * - social-enterprise: ⑧ 사회적기업등 — 항상 기본세율
 * - clan: ⑨ 종중 — 항상 기본세율
 */
export type CorporationGeneralRateCategory =
  | "public-charity-other"
  | "public-charity-direct"
  | "public-housing"
  | "housing-association"
  | "redevelopment"
  | "private-rental"
  | "urban-development"
  | "social-enterprise"
  | "clan";

export type PropertyTaxNoticeKey =
  | "disclaimer"                  // 면책 안내
  | "single-house-special-rate"   // 1세대1주택 9억 이하 특례 세율 적용
  | "single-house-deduction-12e"  // 1세대1주택 종부세 공제 12억
  | "general-deduction-9e"        // 일반 종부세 공제 9억
  | "below-comprehensive-threshold" // 종부세 과세표준 0 (공제 미만)
  | "fair-market-ratio-60"        // 공정시장가액비율 60% 적용 (일반·종부세 공통)
  | "single-house-fair-market-ratio" // 1세대1주택 재산세 차등 공정시장가액비율 (43~45%) 자동 적용 (v3-A ①)
  | "comprehensive-property-tax-credit" // 종부세 공제할 재산세액 자동 차감 (이중과세 방지, v3-A ②)
  | "multi-heavy-25e"             // 3주택 이상 + 과세표준 12억 초과 = 중과 세율 (열쇠 이름의 25e 는 옛 이름)
  | "age-deduction-eligible"      // 연령 세액공제 가능 (1주택만)
  | "hold-deduction-eligible"     // 보유 세액공제 가능 (1주택만)
  | "rural-tax-20"                // 농어촌특별세 종부세액의 20% 별도
  | "tax-burden-cap-150"          // 재산세+종부세 150% 상한 미반영 (작년 공시가격 미입력 시, 종부세법 §10)
  | "tax-burden-cap-applied"      // 재산세+종부세 150% 상한을 견줌 (작년 공시가격 입력 시 — 걸리든 아니든, 종부세법 §10)
  | "tax-burden-cap-corp-excluded" // 법인 단일세율은 150% 상한 없음 (종부세법 §10 단서)
  | "property-tax-base-cap-not-input" // 재산세 과세표준상한 안내 (작년 공시가격 미입력 시, 지방세법 §110③)
  | "property-tax-base-cap-applied"   // 재산세 과세표준상한 자동 적용됨 (작년 공시가격 입력 시, 지방세법 §110③)
  | "property-tax-old-cap-not-input"  // 옛 세부담상한 안내 (2028년까지 · 작년 재산세액 미입력 시, 부칙 <19230> 제15조)
  | "property-tax-old-cap-applied"    // 옛 세부담상한 자동 적용됨 (2028년까지 · 작년 재산세액 입력 시)
  | "property-tax-old-cap-prev-recalculated" // 작년 특례세율 세액을 일반세율로 다시 계산해 옛 세부담상한에 씀 (시행령 §118 3호, 세션 568)
  | "exclusion-applied"           // 합산배제 신청 주택 N채 → effectiveHouses 산정 (B-2)
  | "ownership-applied"           // 공동명의 본인 지분 N% → 종부세 본인 몫 산정 (B-3)
  | "ownership-single-house-warning" // 다른 세대와 공유 + 1세대1주택 체크 — 12억 공제 조건 안내 (B-3 · 세션 535 글 바로잡음)
  | "co-owner-same-household-9e"  // 같은 세대와 공유 + 1세대1주택 체크 — 종부세는 1세대1주택자가 아니라 각자 9억·세액공제 없음 (세션 535)
  | "spouse-joint-single-house-applied" // 부부 공동명의 1주택자 특례 — 1인 합산 12억 공제 + 세액공제 80% (B-5)
  | "corporation-flat-rate-applied" // 법인 단일세율 적용 (2.7% / 5.0%) (B-4)
  | "corporation-no-credit"       // 법인 1주택 공제·세액공제 자동 차단 안내 (B-4)
  | "corporation-general-rate-applied" // 법인 9종 일반 누진세율 특례 적용 (PDF #14 카테고리 라디오, 세션 111)
  | "tax-burden-cap-special-houses-same-price" // 상한의 작년 세금을 셀 때 특례주택의 작년 공시가격을 올해와 같다고 봄 (세션 604)
  | "special-houses-applied"      // 1세대1주택 5종 특례주택 자격 적용 — 12억 공제 + 세액공제 안분 (PDF #12, 세션 112)
  | "special-houses-credit-prorated" // 세액공제에서 대체취득·상속·지방 저가 집의 몫을 뺌 ((합산 공시가격 − 그 집들) / 합산 공시가격)
  | "special-houses-corp-blocked" // 5종 특례주택 법인 자동 차단 안내 (PDF #12 "거주자" 명시)
  | "special-houses-multi-house-blocked" // 5종 특례주택 다주택자 자동 차단 안내 (PDF #12 "1주택" 강제)
  | "special-houses-spouse-joint-priority" // 5종 특례주택 + 부부 공동명의 1주택자 특례 양립 — B-5 우선 적용 (안분 비활성)
  | "special-houses-price-missing" // 5종 특례주택 채수만 있고 공시가격이 0 — 그 집의 세금이 계산에서 빠짐 (세션 604)
  | "special-houses-property-tax-general" // 5종 특례주택 때문에 첫 집의 재산세 1주택 혜택(43~45% · 특례세율)이 빠짐 (지방세법 §111의2 · 시행령 §110의2, 세션 604)
  | "rate-apply-house-not-entered" // 1주택인데 세율용 4종 채수만 있음 — 그 집의 값과 세금이 계산에서 빠짐 (세션 604)
  | "rate-apply-exclusion-applied"  // PDF #13 4종 세율 특례주택 신청 적용 — 세율 산정 주택 수에서 N채 제외 (세션 113)
  | "rate-apply-exclusion-downgraded" // PDF #13 효과 발동 — 3주택 이상 → 2주택 이하 다운판정으로 BRACKETS_3 → BRACKETS_2 전환 (세션 113)
  | "rate-apply-exclusion-no-effect" // PDF #13 신청했으나 효과 없음 안내 — 원래 2주택 이하이거나 제외 후에도 3주택 이상 (세션 113)
  | "rate-apply-exclusion-corp-blocked" // PDF #13 법인 자동 차단 안내 — PDF 본문 "납세의무자" = 거주자 (세션 113)
  | "religious-property-tax-exempt"     // PDF #15 향교·종교단체 재산세 면세 안내 (지특법 §50, 세션 114)
  | "religious-comprehensive-payer-shift" // PDF #15 종부세 납세자 변경 안내 (조특법 §104조의13, 세션 114)
  | "religious-filing-deadline"         // PDF #15 9.16~9.30 별지 제64호의13서식 신고 의무 안내 (세션 114)
  | "religious-joint-liability-cap"     // PDF #15 향교재단 명의신탁물건 공시가격 한도 연대납세 안내 (세션 114)
  | "hold-period-special-eligible"    // PDF #16 보유기간 계산 특례 신청 가능 안내 (재개발·배우자 상속, 세션 115)
  | "hold-period-special-planned"     // PDF #16 신청 예정 — 9.16~9.30 신청 필수 경고 (세션 115)
  | "hold-period-special-applied"     // PDF #16 이미 신청 완료 가정 — 자동 유지 안내 (세션 115)
  | "hold-period-precision-warn"      // PDF #16 연도 단위 입력 ±1년 오차 + 양도세 도구와 산식 차이 안내 (세션 115)
  | "consult-experts";            // 세무사 상담 권장

export type HoldPeriodSpecialMode = "none" | "planned" | "applied";

/** 집 여러 채 입력의 한 줄 (세션 569) — 공시가격·작년 공시가격은 집 전체, 작년 재산세액은 내 몫 */
export interface PropertyTaxHome {
  publishedPriceWon: number;          // 공시가격 (원, 집 전체). 0 = 아직 안 넣은 줄(세금 0 · 주택 수에는 들어감)
  ownershipRatio?: number;            // 내 지분 (0 < x ≤ 1, 없으면 1)
  excluded?: boolean;                 // 합산배제 신고한 집 — 재산세는 내고, 종부세(과세표준·주택 수·공제할 재산세·150% 상한)에서는 뺀다
  prevYearPublishedPriceWon?: number; // 작년 공시가격 (원, 집 전체)
  prevYearPropertyTax?: number;       // 작년 재산세액 (원, 내 몫)
  prevYearSingleRate?: boolean;       // 작년엔 이 집을 1주택 특례세율로 냈는지 (시행령 §118 3호)
}

export interface PropertyTaxInput {
  homes?: PropertyTaxHome[];      // 집 여러 채 (세션 569). 2개 이상일 때만 씀 — 그때는 아래 공시가격·주택 수·지분·합산배제·작년 값 대신 이 줄들로 계산한다
  publishedPriceWon: number;      // 공시가격 (원, 집 한 채 전체 — 공동명의면 지분은 ownershipRatio 로)
  houses: Houses;                 // 보유 주택 수 (3 = "3주택 이상" 의미)
  isSingleHouseEligible: boolean; // 1세대1주택자 여부 (공제 12억 + 특례세율)
  ageYears: number;               // 연령 (1주택 세액공제용, 0=공제없음)
  holdYears: number;              // 보유연수 (1주택 세액공제용, 0=공제없음)
  prevYearPublishedPriceWon?: number; // 작년 공시가격 (원, 옵션, publishedPriceWon 과 같은 기준 · 지분 곱하기 전) — 재산세 과세표준상한(지방세법 §110③)과 재산세+종부세 150% 상한(종부세법 §10)에 씀
  prevYearPropertyTax?: number;   // 작년 재산세액 (원, 옵션, 고지서의 재산세 — 공동명의면 내 몫) — 옛 세부담상한(종전 §122 · 부칙 <19230> 제15조) 적용용
  prevYearSingleRate?: boolean;   // 작년 재산세를 1주택 특례세율로 냈는지 (옵션, 세션 568) — 올해 특례세율이 빠지면 작년 세액을 일반세율로 다시 계산(시행령 §118 3호)
  taxYear?: number;               // 과세연도 (옵션, 없으면 이 계산기 기준 연도 2026) — 옛 세부담상한은 2028년까지만
  excludedHouses?: number;        // 합산배제 신청 주택 수 (옵션, 임대등록·종교/사원용 등) — 종부세 산정 전용
  ownershipRatio?: number;        // 공동명의 본인 지분 비율 (0 < x ≤ 1, 옵션) — 재산세(집 전체 세액 × 지분)·종부세 모두에 적용
  // 함께 가진 사람 (옵션, 세션 535). 지분 < 100% 일 때만 뜻이 있음 · 안 주면 same-household(세금을 적게 잡지 않는 쪽).
  // same-household = 같은 세대 공유 → 종부세 1세대1주택자 아님(각자 9억·세액공제 없음) / other-household = 지금 동작(12억)
  coOwnerType?: "same-household" | "other-household";
  isCorporation?: boolean;        // 법인 보유 여부 (옵션) — 단일세율 + 공제·세액공제 자동 off
  isSpouseJointSingleHouse?: boolean; // 부부 공동명의 1주택자 특례 신청 (옵션, B-5) — 1인 합산 12억 공제 + 세액공제 80%
  corporationGeneralRateCategory?: CorporationGeneralRateCategory; // 법인 9종 일반 누진세율 특례 카테고리 (옵션, 세션 111). isCorporation=true && 카테고리 선택 시 단일세율 → 누진세율 + 공제 9억 + 세부담 상한 150%
  specialHouses?: SpecialHousesInput; // 1세대1주택자 5종 특례주택 (옵션, PDF #12, 세션 112). houses=1 + isSingleHouseEligible + 비법인 시만 활성. 신청 시 1주택 자격 인정 + 세액공제 안분
  specialHousesRateApply?: SpecialHousesRateApplyInput; // 세율 적용 시 주택 수 산정 제외 4종 특례주택 (옵션, PDF #13, 세션 113). 비법인 시만 활성. 신청 시 세율 산정 주택 수에서 제외 (3주택+ → BRACKETS_2 다운판정)
  holdPeriodSpecialMode?: HoldPeriodSpecialMode; // PDF #16 보유기간 특례 신청 상태 (옵션, 세션 115). "none" 기본 / "planned" 신청 예정 / "applied" 이미 신청 완료. effectiveHoldYears 자동 재계산은 Calculator 단계, 산식은 push 만 영향
  originalAcquisitionYear?: number; // PDF #16 원래 주택 취득연도 (옵션, 멸실 주택 또는 사망 배우자 취득일 기준, 세션 115). Calculator 단계에서 holdYears 와 max 비교
}

/** 종부세 세부담 상한의 근거 (종부세법 §10 · 시행령 §5②, 원) — 작년 세금은 작년 공시가격으로 다시 계산한 값(고지서 금액 아님) */
export interface ComprehensiveTaxBurdenCapBasis {
  prevPropertyTax: number;          // 작년 재산세액상당액 (내 몫)
  prevComprehensiveTax: number;     // 작년 종부세액상당액 (농특세 제외)
  capAmount: number;                // 상한액 = floor((작년 재산세 + 작년 종부세) × 1.5)
}

/** 집 여러 채 결과의 한 줄 — 화면에 집마다 재산세를 적을 때 씀 (순서 = 넣은 줄 순서) */
export interface HomePropertyTax {
  publishedPriceWon: number;        // 넣은 공시가격 (0 = 빈 줄)
  propertyTax: number;              // 내 몫 재산세
  rate: number;                     // 적용된 재산세 누진세율
  ownershipRatio: number;
  excluded: boolean;
  hasPrevPublished: boolean;        // 작년 공시가격을 넣었는지 (안내 글에 「집 N」을 적는 데 씀)
  hasPrevTax: boolean;              // 작년 재산세액을 넣었는지
  prevYearTaxRecalc?: { from: number; to: number };
}

export interface PropertyTaxResult {
  homes?: HomePropertyTax[];      // 집 여러 채로 계산했을 때만 (세션 569) — 재산세 값들은 이 집들의 합
  branch: PropertyTaxBranch;
  // 재산세
  propertyTaxBase: number;        // 재산세 과세표준 = 공시 × 60%
  propertyTaxWhole: number;       // 집 한 채 전체 재산세 산출세액 (누진공제 적용)
  propertyTax: number;            // 내 몫 재산세 = floor(propertyTaxWhole × 지분) (지분이 없으면 같은 값) + specialHousesPropertyTax
  specialHousesPropertyTax?: number; // propertyTax 가운데 5종 특례주택 몫 — 특례주택을 셈에 넣었을 때만 (세션 604)
  // 종부세
  comprehensiveDeduction: number; // 종부세 공제금액 (12억/9억/0)
  comprehensiveTaxBase: number;   // 종부세 과세표준 = max(0, 내 몫 공시가격 합(5종 특례주택 포함) - 공제) × 60%
  comprehensiveTaxBeforeDeduction: number; // 종부세 산출세액 (공제할 재산세액 적용 전)
  comprehensivePropertyTaxCredit: number;  // 공제할 재산세액 — 종부세법 시행령 §4의3 ① · 시행규칙 별지 제35호서식 (이중과세 방지)
  comprehensiveTaxCredit: number; // 1세대1주택 세액공제 (연령+보유, 한도 80%, 공제할 재산세액 차감 후 기준 — 대법원 2019두39796)
  comprehensiveTax: number;       // 종부세 최종 (공제할 재산세액 + 세액공제 차감 후 · 세부담 상한까지 반영)
  // 합계
  totalTax: number;               // 보유세 합계 (재산세 + 종부세)
  ruralTax: number;               // 농어촌특별세 (종부세 × 20%)
  grandTotal: number;             // 총 부담 (재산세 + 상한 뒤 종부세 + 농특세)
  uncappedGrandTotal: number;     // 종부세를 깎기 전 총 부담 (안 걸렸으면 grandTotal 과 같음)
  wasCapped: boolean;             // 상한(재산세 과세표준상한 · 옛 세부담상한 · 종부세 150%) 중 하나라도 실제 걸렸는지
  comprehensiveWasCapped: boolean; // 종부세 세부담 상한 150%(종부세법 §10)가 실제 걸렸는지 — 결과 카드 「1.5배를 넘어 깎았습니다」 줄 전용 (세션 549)
  comprehensiveCapCut: number;    // 세부담 상한으로 깎은 종부세 (농특세 제외, 안 걸렸으면 0) — 결과 카드 표시용 (세션 569)
  comprehensiveCapBasis?: ComprehensiveTaxBurdenCapBasis; // 세부담 상한 근거 — 작년 공시가격을 넣어 상한을 견준 때만(걸리든 아니든)
  prevYearTaxRecalc?: { from: number; to: number }; // 작년 재산세액을 일반세율로 다시 계산했을 때만 (넣은 값 → 다시 계산한 값, 원, 시행령 §118 3호)
  effectiveRate: number;          // 공시가격 대비 실효세율 (상한 뒤 grandTotal 기준)
  appliedRate: {                  // 적용된 누진세율 (UI 표시용)
    property: number;
    comprehensive: number;
    propertyFairMarketRatio: number; // 재산세 적용 공정시장가액비율 (1주택 0.43~0.45 또는 일반 0.60)
  };
  notes: PropertyTaxNoticeKey[];
}

export const EMPTY_PROPERTY_TAX_RESULT: PropertyTaxResult = {
  branch: "empty",
  propertyTaxBase: 0, propertyTaxWhole: 0, propertyTax: 0,
  comprehensiveDeduction: 0, comprehensiveTaxBase: 0,
  comprehensiveTaxBeforeDeduction: 0, comprehensivePropertyTaxCredit: 0, comprehensiveTaxCredit: 0, comprehensiveTax: 0,
  totalTax: 0, ruralTax: 0, grandTotal: 0,
  uncappedGrandTotal: 0, wasCapped: false, comprehensiveWasCapped: false, comprehensiveCapCut: 0,
  effectiveRate: 0,
  appliedRate: { property: 0, comprehensive: 0, propertyFairMarketRatio: 0 },
  notes: ["disclaimer"],
};
