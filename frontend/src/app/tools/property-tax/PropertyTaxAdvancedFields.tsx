"use client";

import type { CorporationGeneralRateCategory, SpecialHousesInput, SpecialHousesRateApplyInput, HoldPeriodSpecialMode, PropertyTaxInput } from "@/lib/property-tax-types";
import RateApplyExclusionFields from "./RateApplyExclusionFields";
import HoldPeriodSpecialFields from "./HoldPeriodSpecialFields";
import { INHERITED_WITHIN_5_YEARS_DEFAULT } from "@/lib/property-tax-homes";
import { applyOnce, SPECIAL_HOUSE_APPLY, SPECIAL_HOUSE_CONDITIONS, SPECIAL_HOUSE_DECREE_NOTE } from "./shared-texts";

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
  onOwnershipPercentChange: (v: number) => void;
  onCoOwnerTypeChange: (v: CoOwnerType) => void;
  onIsCorporationChange: (v: boolean) => void;
  onIsSpouseJointSingleHouseChange: (v: boolean) => void;
  onCorporationGeneralRateCategoryChange: (v: CorporationGeneralRateCategory | "") => void;
  onSpecialHouseEntryChange: (key: keyof SpecialHousesInput, field: "count" | "publishedAverage", value: number) => void;
  onInheritedWithin5YearsChange: (v: boolean) => void;
  onRateApplyEntryChange: (key: keyof SpecialHousesRateApplyInput, count: number) => void;
  onIsReligiousSpecialChange: (v: boolean) => void;
  onHoldPeriodSpecialModeChange: (v: HoldPeriodSpecialMode) => void;
  onOriginalAcquisitionYearChange: (v: number) => void;
}

// 5종 줄 이름 — 조건 글은 shared-texts.ts(결과 안내와 함께 쓴다)
// max = 고를 수 있는 채수. 법이 한 채라고 적은 종류만 1 (종부세법 시행령 §4의2① 「다른 1주택」·③ 「1주택」 · 조특법 §71의2② 「1채」),
// 상속(같은 조 ②)과 준공후미분양(조특법 §98의9②)은 법에 채수가 없어 칸의 한도 3
const SPECIAL_HOUSE_OPTIONS: Array<{ key: keyof SpecialHousesInput; label: string; max: 1 | 3 }> = [
  { key: "temporary2", label: "① 일시적2주택 (신규주택)", max: 1 },
  { key: "inherited", label: "② 상속주택", max: 3 },
  { key: "ruralLowPrice", label: "③ 지방저가주택", max: 1 },
  { key: "populationDecline", label: "④ 인구감소지역주택", max: 1 },
  { key: "postCompletionUnsold", label: "⑤ 준공후미분양주택", max: 3 },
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
    houses, ownershipPercent, coOwnerType, isCorporation,
    isSingleHouseEligible, isSpouseJointSingleHouse, corporationGeneralRateCategory,
    specialHouses, specialHousesRateApply, isReligiousSpecial,
    holdPeriodSpecialMode, originalAcquisitionYear,
    onOwnershipPercentChange, onCoOwnerTypeChange, onIsCorporationChange,
    onIsSpouseJointSingleHouseChange, onCorporationGeneralRateCategoryChange,
    onSpecialHouseEntryChange, onInheritedWithin5YearsChange, onRateApplyEntryChange, onIsReligiousSpecialChange,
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
        {houses === 1 ? "해당하면 펼쳐서 입력 (합산배제·공동명의·법인)" : "해당하면 펼쳐서 입력 (법인·세율 특례)"}
      </summary>
      <div className="mt-3 space-y-4">
        <label className="flex items-center gap-2 min-h-11">
          <input
            type="checkbox"
            checked={isCorporation}
            onChange={(e) => onIsCorporationChange(e.target.checked)}
          />
          <span className="text-sm text-gray-700">
            법인이 가진 집 (단일세율 2.7%·5.0% · 1주택 공제와 세액공제 없음)
          </span>
        </label>

        <div>
          <label htmlFor="corporationGeneralRateCategoryAdv" className="block text-sm font-medium text-gray-700 mb-1.5">
            일반 누진세율로 신고한 법인 (해당할 때만)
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
              ? "위의 「법인이 가진 집」을 켜면 고를 수 있습니다."
              : `단일세율 대신 일반 누진세율로 계산하고 9억원 공제와 세부담 상한 150%를 적용합니다. ①은 3주택 이상이면 중과세율, ②~⑨는 집 수와 상관없이 기본세율입니다. ${applyOnce("28", "신고")} 자격은 직접 확인하셔야 합니다.`}
          </p>
        </div>

        {/* 2주택 이상이면 합산배제·지분은 집 줄(PropertyTaxHomeRows)에서 받는다 (세션 569) */}
        {houses === 1 && (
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
                ? "법인은 지분을 넣지 않습니다."
                : isSpouseJointSingleHouse
                  ? "부부 공동명의 1주택자 특례는 한 사람이 모두 가진 것으로 보고 계산하므로 지분을 넣지 않습니다."
                  : "종부세는 사람마다 따로 매깁니다(종합부동산세법 §8①). 넣으신 공시가격(집 전체)에 내 지분을 곱해 종부세를 계산하고, 재산세도 내 지분만큼만 보여 드립니다."}
            </p>
          </div>
        )}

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
                ? "1주택이고 1세대 1주택자일 때 켤 수 있습니다(법인 제외)."
                : `한 사람이 모두 가진 것으로 보고 계산합니다. ${applyOnce("30")} 세대의 다른 사람에게 집이 없고 배우자에게 다른 집이 없어야 합니다.`}
            </span>
          </span>
        </label>

        {/* 1세대1주택 5종 특례주택 (PDF #12, 세션 112) — 1주택 자격 + 비법인 시만 활성 */}
        <fieldset disabled={specialHousesDisabled} className={specialHousesDisabled ? "opacity-50" : ""}>
          <legend className="text-sm font-medium text-gray-700">
            집 한 채와 함께 가져도 1세대 1주택으로 보는 집 5종
          </legend>
          <p className="mt-1 mb-2 text-xs text-gray-500">
            {sameHouseholdShared
              ? "같은 세대가 함께 가진 집은 이 특례 대상이 아닙니다"
              : specialHousesDisabled
                ? "1주택이고 1세대 1주택자일 때 넣을 수 있습니다(법인 제외)."
                : `해당하는 집만 넣고, 모르면 비워 두세요. 12억원 공제와 세액공제(최대 80%)를 적용합니다. ${SPECIAL_HOUSE_APPLY} 자격은 직접 확인하셔야 합니다.`}
          </p>
          <details className="rounded border border-gray-200 px-2 py-1.5 text-xs bg-white">
            <summary className="cursor-pointer text-gray-700">어떤 집이 해당하나요? (5종)</summary>
            <ul className="mt-2 space-y-1 text-gray-600 list-disc pl-4">
              {SPECIAL_HOUSE_CONDITIONS.map((c) => (
                <li key={c.label}><strong>{c.label}</strong>: {c.text}</li>
              ))}
            </ul>
            <p className="mt-2 text-gray-600">{SPECIAL_HOUSE_DECREE_NOTE}</p>
          </details>
          <p className="mt-2 mb-1 text-xs text-gray-500">
            몇 채인지 고르고 한 채의 공시가격을 넣으세요. 2채 이상이면 평균 공시가격으로 셈해서, 집마다 값이 다르면 재산세가 조금 달라질 수 있습니다.
            집의 일부만 가졌으면 내 몫의 금액을 넣으세요. 이때는 그 집의 재산세가 실제보다 적게 나올 수 있습니다.
          </p>
          {isSpouseJointSingleHouse && !specialHousesDisabled && (
            <p className="mt-2 mb-1 text-xs font-medium text-amber-800">
              「부부 공동명의 1주택자 특례 신청」을 켠 동안에는 여기 넣은 집이 금액에 더해지지 않습니다.
            </p>
          )}
          <div className="mt-2 space-y-3">
            {SPECIAL_HOUSE_OPTIONS.map((opt) => {
              const entry = specialHouses[opt.key];
              const count = entry?.count ?? 0;
              const publishedAverage = entry?.publishedAverage ?? 0;
              const autoTotal = count * publishedAverage;
              return (
                <div key={opt.key} className="space-y-1">
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2 items-center">
                    <span className="text-sm text-gray-700">
                      {opt.label}
                      {opt.max === 1 && <span className="block text-xs text-gray-500">한 채만 됩니다</span>}
                    </span>
                    <select
                      aria-label={`${opt.label} 채수`}
                      value={count}
                      onChange={(e) => onSpecialHouseEntryChange(opt.key, "count", Number(e.target.value) || 0)}
                      disabled={specialHousesDisabled}
                      className={INPUT_CLASS}
                    >
                      {[0, 1, 2, 3].filter((n) => n <= opt.max).map((n) => (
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
                  {opt.key === "inherited" && count > 0 && (
                    <label className="flex items-start gap-2 min-h-11 sm:pl-2">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={specialHouses.inherited?.within5Years ?? INHERITED_WITHIN_5_YEARS_DEFAULT}
                        onChange={(e) => onInheritedWithin5YearsChange(e.target.checked)}
                        disabled={specialHousesDisabled}
                      />
                      <span className="text-sm text-gray-700">
                        상속받은 지 5년이 안 됨 (올해 6월 1일 기준)
                        <span className="block text-xs text-gray-500">
                          5년이 지났으면 체크를 빼 주세요. 재산세를 매길 때 집 수에 들어가서 원래 집의 재산세가 늘어납니다.
                        </span>
                      </span>
                    </label>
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
              켜면 재산세 면제와 종부세를 내는 사람에 대한 안내가 나옵니다. 계산 결과는 바뀌지 않습니다.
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
