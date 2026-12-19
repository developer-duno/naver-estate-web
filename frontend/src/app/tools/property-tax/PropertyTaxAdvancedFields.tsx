"use client";

import type { CorporationGeneralRateCategory, SpecialHousesInput, SpecialHousesRateApplyInput, HoldPeriodSpecialMode, PropertyTaxInput } from "@/lib/property-tax-types";
import RateApplyExclusionFields from "./RateApplyExclusionFields";
import HoldPeriodSpecialFields from "./HoldPeriodSpecialFields";

export type CoOwnerType = NonNullable<PropertyTaxInput["coOwnerType"]>;

/** 「함께 가진 사람」 칸이 보이는 조건 (세션 535) — 법인 아님 · 부부 특례 체크 안 함 · 지분 1~99% · 1주택 · 1세대1주택 체크.
 *  1주택 체크를 안 하면 어느 쪽이든 9억이라 칸이 필요 없다. 결과 카드 요약 줄도 같은 조건을 쓴다. */
export function isCoOwnerFieldVisible(p: {
  houses: number; ownershipPercent: number; isCorporation: boolean; isSingleHouseEligible: boolean; isSpouseJointSingleHouse: boolean;
}): boolean {
  return !p.isCorporation && !p.isSpouseJointSingleHouse && p.houses === 1 && p.isSingleHouseEligible
    && p.ownershipPercent > 0 && p.ownershipPercent < 100;
}

export const CO_OWNER_LABEL: Record<CoOwnerType, string> = {
  "same-household": "같은 세대(배우자 등)",
  "other-household": "다른 세대 사람",
};

interface Props {
  houses: 1 | 2 | 3;
  excludedHouses: number;
  ownershipPercent: number;
  coOwnerType: CoOwnerType;
  isCorporation: boolean;
  isSingleHouseEligible: boolean;
  isSpouseJointSingleHouse: boolean;
  corporationGeneralRateCategory: CorporationGeneralRateCategory | "";
  specialHouses: SpecialHousesInput;
  specialHousesRateApply: SpecialHousesRateApplyInput;
  isReligiousSpecial: boolean;
  holdPeriodSpecialMode: HoldPeriodSpecialMode;
  originalAcquisitionYear: number;
  onExcludedHousesChange: (v: number) => void;
  onOwnershipPercentChange: (v: number) => void;
  onCoOwnerTypeChange: (v: CoOwnerType) => void;
  onIsCorporationChange: (v: boolean) => void;
  onIsSpouseJointSingleHouseChange: (v: boolean) => void;
  onCorporationGeneralRateCategoryChange: (v: CorporationGeneralRateCategory | "") => void;
  onSpecialHouseEntryChange: (key: keyof SpecialHousesInput, field: "count" | "publishedAverage", value: number) => void;
  onRateApplyEntryChange: (key: keyof SpecialHousesRateApplyInput, count: number) => void;
  onIsReligiousSpecialChange: (v: boolean) => void;
  onHoldPeriodSpecialModeChange: (v: HoldPeriodSpecialMode) => void;
  onOriginalAcquisitionYearChange: (v: number) => void;
}

// PDF #12 페이지 1·2 본문 박제 — 5종 카테고리 라벨 + 자격 요건 (UI 안내)
const SPECIAL_HOUSE_OPTIONS: Array<{
  key: keyof SpecialHousesInput;
  label: string;
  qualification: string;
}> = [
  { key: "temporary2", label: "① 일시적2주택 (신규주택)", qualification: "신규주택 취득일 ≤3년 (종전·신규 모두 조정대상지역이면 ≤2년)" },
  { key: "inherited", label: "② 상속주택", qualification: "상속개시일 ≤5년 (5년 초과 시 지분 ≤40% or 지분 공시가 ≤6억(수도권 밖 3억) 포함)" },
  { key: "ruralLowPrice", label: "③ 지방저가주택", qualification: "공시가 ≤4억 + 수도권 밖 (수도권은 가평·연천·강화·옹진만)" },
  { key: "populationDecline", label: "④ 인구감소지역주택", qualification: "기준시가(집+딸린 토지, 취득일과 과세기준일 모두) ≤9억(2025.8.13 이전 취득·수도권은 ≤4억) + 인구감소지역(수도권은 접경지역, 광역시는 군만) + 2024~2026.12.31 취득 + 기존 1주택과 다른 시·군·구. 수도권 밖 인구감소관심지역(광역시는 군만, 2025.11.28 이후 취득)은 ≤4억" },
  { key: "postCompletionUnsold", label: "⑤ 준공후미분양주택", qualification: "전용 ≤85㎡ + 취득가 ≤7억(2026.2.26 이전 취득은 ≤6억) + 수도권 밖 + 2024.1.10~2026.12.31 + 양도자 사업주체/시공자 + 시·군·구청장 확인" },
];

// PDF #14 페이지 2 표 직접 박제 — 9 카테고리 라벨 (UI 표시 + Notice 본문 동일)
const CORP_GENERAL_OPTIONS: Array<{ value: CorporationGeneralRateCategory; label: string }> = [
  { value: "public-charity-other", label: "① 공익법인등 (②에 해당하지 않음) — 다주택 시 중과세율" },
  { value: "public-charity-direct", label: "② 공익법인등 (직접 공익목적 사용 주택만 보유)" },
  { value: "public-housing", label: "③ 공공주택사업자" },
  { value: "housing-association", label: "④ 주택조합" },
  { value: "redevelopment", label: "⑤ 정비사업시행자" },
  { value: "private-rental", label: "⑥ 민간건설임대사업자" },
  { value: "urban-development", label: "⑦ 도시개발사업시행자" },
  { value: "social-enterprise", label: "⑧ 사회적기업등" },
  { value: "clan", label: "⑨ 종중(宗中)" },
];

const INPUT_CLASS =
  "w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-11 disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed";

export default function PropertyTaxAdvancedFields(props: Props) {
  const {
    houses, excludedHouses, ownershipPercent, coOwnerType, isCorporation,
    isSingleHouseEligible, isSpouseJointSingleHouse, corporationGeneralRateCategory,
    specialHouses, specialHousesRateApply, isReligiousSpecial,
    holdPeriodSpecialMode, originalAcquisitionYear,
    onExcludedHousesChange, onOwnershipPercentChange, onCoOwnerTypeChange, onIsCorporationChange,
    onIsSpouseJointSingleHouseChange, onCorporationGeneralRateCategoryChange,
    onSpecialHouseEntryChange, onRateApplyEntryChange, onIsReligiousSpecialChange,
    onHoldPeriodSpecialModeChange, onOriginalAcquisitionYearChange,
  } = props;

  const advancedDisabled = isCorporation;
  // B-5 부부 공동명의 1주택자 특례: houses === 1 + 1세대1주택 자격 + 법인 아닐 때만 활성
  const spouseJointDisabled = !(houses === 1 && isSingleHouseEligible && !isCorporation);
  // 부부 토글 켜진 동안 ownershipPercent 자동 disabled (1인 합산 납세이므로 지분 % 무의미)
  const ownershipDisabled = advancedDisabled || isSpouseJointSingleHouse;
  // 세션 535: 「함께 가진 사람」 칸 — 같은 세대 공유로 계산되는 동안은 종부세 1세대1주택자가 아니다
  const coOwnerVisible = isCoOwnerFieldVisible({ houses, ownershipPercent, isCorporation, isSingleHouseEligible, isSpouseJointSingleHouse });
  const sameHouseholdShared = coOwnerVisible && coOwnerType === "same-household";
  // 5종 특례주택: 1주택 + 1세대1주택 자격 + 비법인 시만 활성 (PDF #12 본문 자격) · 같은 세대 공유면 대상 아님(넣어도 안 먹음)
  const specialHousesDisabled = !(houses === 1 && isSingleHouseEligible && !isCorporation) || sameHouseholdShared;

  return (
    <details className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium text-gray-700">
        해당하면 펼쳐서 입력 (합산배제·공동명의·법인)
      </summary>
      <div className="mt-3 space-y-4">
        <label className="flex items-center gap-2 min-h-11">
          <input
            type="checkbox"
            checked={isCorporation}
            onChange={(e) => onIsCorporationChange(e.target.checked)}
          />
          <span className="text-sm text-gray-700">
            법인 보유 (단일세율 2.7% / 5.0%, 1주택 공제·세액공제 자동 차단)
          </span>
        </label>

        <div>
          <label htmlFor="corporationGeneralRateCategoryAdv" className="block text-sm font-medium text-gray-700 mb-1.5">
            법인 9종 일반 누진세율 특례 (선택, PDF #14)
          </label>
          <select
            id="corporationGeneralRateCategoryAdv"
            value={corporationGeneralRateCategory}
            onChange={(e) => onCorporationGeneralRateCategoryChange(e.target.value as CorporationGeneralRateCategory | "")}
            disabled={!isCorporation}
            className={INPUT_CLASS}
          >
            <option value="">선택 안 함 (단일세율 적용)</option>
            {CORP_GENERAL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-gray-500">
            {!isCorporation
              ? "법인 토글 ON 시 활성화 (개인은 해당 없음)"
              : "신청 시 단일세율 → 일반 누진세율 + 공제 9억 + 세부담 상한 150% 적용. 매년 9.16~9.30 별지 제28호 서식 신고. ①번은 다주택 시 중과세율, ②~⑨번은 항상 기본세율 일률. 자격 확인 본인 책임."}
          </p>
        </div>

        {houses > 1 && (
          <div>
            <label htmlFor="excludedHousesAdv" className="block text-sm font-medium text-gray-700 mb-1.5">
              합산배제 신청 주택 수 (선택)
            </label>
            <select
              id="excludedHousesAdv"
              value={excludedHouses}
              onChange={(e) => onExcludedHousesChange(Number(e.target.value) || 0)}
              disabled={advancedDisabled}
              className={INPUT_CLASS}
            >
              {Array.from({ length: houses + 1 }, (_, i) => (
                <option key={i} value={i}>
                  {i === 0 ? "0채 (미적용)" : `${i}채 임대등록·종교/사원용 등`}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-gray-500">
              {advancedDisabled
                ? "법인은 합산배제 신청 불가 (자동 비활성화)"
                : "종부세법 §8② — 합산배제 신청한 주택은 종부세 산정에서 제외 (재산세 영향 없음)."}
            </p>
          </div>
        )}

        <div>
          <label htmlFor="ownershipPercentAdv" className="block text-sm font-medium text-gray-700 mb-1.5">
            공동명의 본인 지분 (%, 선택)
          </label>
          <input
            id="ownershipPercentAdv"
            type="number"
            inputMode="decimal"
            autoComplete="off"
            min={1}
            max={100}
            step={1}
            value={ownershipPercent || ""}
            onChange={(e) => onOwnershipPercentChange(Number(e.target.value) || 0)}
            disabled={ownershipDisabled}
            placeholder="예: 50 (부부 공동명의 50%) — 비워두면 100%"
            className={INPUT_CLASS}
          />
          <p className="mt-1 text-xs text-gray-500">
            {advancedDisabled
              ? "법인은 지분 개념 없음 (자동 비활성화)"
              : isSpouseJointSingleHouse
                ? "부부 공동명의 1주택자 특례 적용 중 — 1인 합산 납세이므로 지분 % 무효 (자동 비활성화)"
                : "종부세법 §9 (인별 과세) — 입력한 공시가격(호 전체)에 본인 지분 %를 곱해 종부세를 계산하고, 재산세도 내 지분만큼만 보여 드립니다."}
          </p>
        </div>

        {/* 세션 535: 함께 가진 사람 — 같은 세대면 각자 9억·세액공제 없음 / 다른 세대면 12억 (지분 + 1세대1주택 체크일 때만) */}
        {coOwnerVisible && (
          <fieldset>
            <legend className="block text-sm font-medium text-gray-700 mb-1.5">함께 가진 사람</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(CO_OWNER_LABEL) as CoOwnerType[]).map((v) => (
                <label key={v} className="flex items-center gap-2 min-h-11 px-3 rounded-md border border-gray-300 bg-white cursor-pointer hover:bg-gray-50">
                  <input
                    type="radio"
                    name="coOwnerType"
                    value={v}
                    checked={coOwnerType === v}
                    onChange={() => onCoOwnerTypeChange(v)}
                  />
                  <span className="text-sm">{CO_OWNER_LABEL[v]}</span>
                </label>
              ))}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              같은 세대가 함께 가진 집은 각자 9억 원을 빼고 계산합니다. 다른 세대와 함께 가졌고 내가 1세대 1주택이면 12억 원을 뺍니다. 배우자는 따로 살아도 같은 세대로 봅니다.
            </p>
          </fieldset>
        )}

        <label className="flex items-start gap-2 min-h-11">
          <input
            type="checkbox"
            checked={isSpouseJointSingleHouse}
            onChange={(e) => onIsSpouseJointSingleHouseChange(e.target.checked)}
            disabled={spouseJointDisabled}
            className="mt-1"
          />
          <span className={`text-sm ${spouseJointDisabled ? "text-gray-400" : "text-gray-700"}`}>
            부부 공동명의 1주택자 특례 신청 (1인 합산 12억 공제 + 세액공제 최대 80%)
            <span className="block text-xs text-gray-500 mt-0.5">
              {spouseJointDisabled
                ? "1주택 + 1세대1주택자 자격 충족 시만 활성화 (법인 제외)"
                : "신청 시 1인 합산 납세, 매년 9.16~9.30 신청 (별지 제30호 서식). 자격 요건 (다른 세대원 무주택 + 배우자 다른 주택 무) 본인 책임."}
            </span>
          </span>
        </label>

        {/* 1세대1주택 5종 특례주택 (PDF #12, 세션 112) — 1주택 자격 + 비법인 시만 활성 */}
        <fieldset disabled={specialHousesDisabled} className={specialHousesDisabled ? "opacity-50" : ""}>
          <legend className="text-sm font-medium text-gray-700">
            1세대1주택 5종 특례주택 (PDF #12 — 1주택 + 특례주택 = 1주택 자격 인정)
          </legend>
          <p className="mt-1 mb-2 text-xs text-gray-500">
            {sameHouseholdShared
              ? "같은 세대가 함께 가진 집은 이 특례 대상이 아닙니다"
              : specialHousesDisabled
                ? "1주택 + 1세대1주택자 자격 충족 + 비법인 시만 활성화 (PDF #12 거주자 1주택 전제)"
                : "5종 중 본인 케이스 1~2개만 입력 가능 (모르면 비움 → 미적용). 신청 시 12억 공제 + 세액공제 최대 80% (안분). 매년 9.16~9.30 신청 (별지 제24호 서식). 자격 본인 책임."}
          </p>
          <details className="rounded border border-gray-200 px-2 py-1.5 text-xs bg-white">
            <summary className="cursor-pointer text-gray-700">5종 자격 안내 펼치기 (PDF #12 본문)</summary>
            <ul className="mt-2 space-y-1 text-gray-600 list-disc pl-4">
              {SPECIAL_HOUSE_OPTIONS.map((opt) => (
                <li key={opt.key}><strong>{opt.label}</strong>: {opt.qualification}</li>
              ))}
            </ul>
          </details>
          <p className="mt-2 mb-1 text-xs text-gray-500">
            세션 113 자동화: 카테고리당 <strong>1주택당 평균 공시가</strong>만 입력하시면 채수 × 평균 = 합계가 자동 계산됩니다 (홈택스·부동산계산기.com 답습).
          </p>
          <div className="mt-2 space-y-3">
            {SPECIAL_HOUSE_OPTIONS.map((opt) => {
              const entry = specialHouses[opt.key];
              const count = entry?.count ?? 0;
              const publishedAverage = entry?.publishedAverage ?? 0;
              const autoTotal = count * publishedAverage;
              return (
                <div key={opt.key} className="space-y-1">
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2 items-center">
                    <span className="text-sm text-gray-700">{opt.label}</span>
                    <select
                      aria-label={`${opt.label} 채수`}
                      value={count}
                      onChange={(e) => onSpecialHouseEntryChange(opt.key, "count", Number(e.target.value) || 0)}
                      disabled={specialHousesDisabled}
                      className={INPUT_CLASS}
                    >
                      {[0, 1, 2, 3].map((n) => (
                        <option key={n} value={n}>{n}채</option>
                      ))}
                    </select>
                    <input
                      aria-label={`${opt.label} 1주택당 평균 공시가 (만원)`}
                      type="number"
                      inputMode="numeric"
                      autoComplete="off"
                      min={0}
                      value={publishedAverage || ""}
                      onChange={(e) => onSpecialHouseEntryChange(opt.key, "publishedAverage", Number(e.target.value) || 0)}
                      disabled={specialHousesDisabled || count === 0}
                      placeholder="1주택당 평균 공시가 (만원)"
                      className={INPUT_CLASS}
                    />
                  </div>
                  {count > 0 && publishedAverage > 0 && (
                    <p className="text-xs text-blue-700 sm:pl-2">
                      자동 합산: {count}채 × {publishedAverage.toLocaleString()}만원 = <strong>{autoTotal.toLocaleString()}만원</strong>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>

        {/* PDF #13 4종 세율 특례주택 (세션 113) — 비법인 시 항상 활성, 주택 수·자격 무관 */}
        <RateApplyExclusionFields
          isCorporation={isCorporation}
          specialHousesRateApply={specialHousesRateApply}
          onRateApplyEntryChange={onRateApplyEntryChange}
        />

        {/* PDF #15 향교·종교단체 직접사용 (세션 114) — 산식 무영향, 안내 4 카드만 push */}
        <label className="flex items-start gap-2 min-h-11 pt-2 border-t border-gray-200">
          <input
            type="checkbox"
            className="mt-1"
            checked={isReligiousSpecial}
            onChange={(e) => onIsReligiousSpecialChange(e.target.checked)}
          />
          <span className="text-sm text-gray-700">
            향교·종교단체 직접 사용
            <span className="block text-xs text-gray-500 mt-0.5">
              지특법 §50 (재산세 면세) + 조특법 §104조의13 (종부세 납세자 변경) 안내 4 카드 표시. 산식 결과는 변경되지 않습니다 (수익사업·직접사용 판정은 세무 영역).
            </span>
          </span>
        </label>

        {/* PDF #16 보유기간 계산 특례 (세션 115) — 라디오 3상태 + 원래 취득연도 */}
        <HoldPeriodSpecialFields
          houses={houses}
          isSingleHouseEligible={isSingleHouseEligible}
          isCorporation={isCorporation}
          holdPeriodSpecialMode={holdPeriodSpecialMode}
          originalAcquisitionYear={originalAcquisitionYear}
          onHoldPeriodSpecialModeChange={onHoldPeriodSpecialModeChange}
          onOriginalAcquisitionYearChange={onOriginalAcquisitionYearChange}
        />
      </div>
    </details>
  );
}
