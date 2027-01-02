"use client";

import type { ReactNode } from "react";
import type { CorporationGeneralRateCategory, SpecialHousesInput, SpecialHousesRateApplyInput, HoldPeriodSpecialMode } from "@/lib/property-tax-types";
import PropertyTaxAdvancedFields, { type CoOwnerType } from "./PropertyTaxAdvancedFields";
import PublishedPriceWarning from "./PublishedPriceWarning";

interface Props {
  publishedManwon: number;
  houses: 1 | 2 | 3;
  isSingleHouseEligible: boolean;
  ageYears: number;
  holdYears: number;
  prevYearPublishedManwon: number;
  prevYearPropertyTaxManwon: number;
  prevYearSingleRate: boolean;
  prevYearSingleRateVisible: boolean;
  ownershipPercent: number;
  coOwnerType: CoOwnerType;
  isCorporation: boolean;
  isSpouseJointSingleHouse: boolean;
  corporationGeneralRateCategory: CorporationGeneralRateCategory | "";
  specialHouses: SpecialHousesInput;
  specialHousesRateApply: SpecialHousesRateApplyInput;
  isReligiousSpecial: boolean;
  holdPeriodSpecialMode: HoldPeriodSpecialMode;
  originalAcquisitionYear: number;
  /** 2주택 이상이면 집마다 한 줄 — 있으면 아래 한 채용 칸(공시가격·작년 공시가격·작년 재산세액)은 그리지 않는다 (세션 569) */
  homeRows?: ReactNode;

  onPublishedManwonChange: (v: number) => void;
  onHousesChange: (v: 1 | 2 | 3) => void;
  onIsSingleHouseEligibleChange: (v: boolean) => void;
  onAgeYearsChange: (v: number) => void;
  onHoldYearsChange: (v: number) => void;
  onPrevYearPublishedManwonChange: (v: number) => void;
  onPrevYearPropertyTaxManwonChange: (v: number) => void;
  onPrevYearSingleRateChange: (v: boolean) => void;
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

const INPUT_CLASS =
  "w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-11";
const RADIO_LABEL_CLASS =
  "flex items-center gap-2 min-h-11 px-3 rounded-md border border-gray-300 cursor-pointer hover:bg-gray-50";

export default function PropertyTaxInputs(props: Props) {
  const {
    publishedManwon, houses, isSingleHouseEligible, ageYears, holdYears,
    prevYearPublishedManwon, prevYearPropertyTaxManwon,
    prevYearSingleRate, prevYearSingleRateVisible,
    ownershipPercent, coOwnerType, isCorporation, isSpouseJointSingleHouse,
    corporationGeneralRateCategory, specialHouses, specialHousesRateApply, isReligiousSpecial,
    holdPeriodSpecialMode, originalAcquisitionYear, homeRows,
    onPublishedManwonChange, onHousesChange, onIsSingleHouseEligibleChange,
    onAgeYearsChange, onHoldYearsChange,
    onPrevYearPublishedManwonChange, onPrevYearPropertyTaxManwonChange,
    onPrevYearSingleRateChange, onOwnershipPercentChange, onCoOwnerTypeChange, onIsCorporationChange,
    onIsSpouseJointSingleHouseChange, onCorporationGeneralRateCategoryChange,
    onSpecialHouseEntryChange, onInheritedWithin5YearsChange, onRateApplyEntryChange, onIsReligiousSpecialChange,
    onHoldPeriodSpecialModeChange, onOriginalAcquisitionYearChange,
  } = props;

  const singleActive = isSingleHouseEligible && houses === 1;
  // 부부 공동명의 특례가 실제로 걸리는 조건(엔진 normalizeInput 과 같음) — 엔진은 이때 지분 1(집 전체)로 계산하므로
  // 「작년 재산세액」도 두 분 합계(집 전체)로 받는다 (세션 549 검사관 🔴1)
  const spouseJointActive = isSpouseJointSingleHouse && singleActive && !isCorporation;

  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 sm:p-6 space-y-5">
      <div className="rounded-md bg-blue-50 border border-blue-200 px-3 py-2 text-xs sm:text-sm text-blue-900">
        <strong>계산 기준:</strong> 지방세법 §111, 종합부동산세법 §8·§9와 국세청 안내 자료 16개
      </div>

      {!homeRows && (
        <div>
          <label htmlFor="publishedManwon" className="block text-sm font-medium text-gray-700 mb-1.5">
            공시가격 (만원)
          </label>
          <PublishedPriceWarning />
          <input
            id="publishedManwon"
            type="number"
            inputMode="numeric"
            autoComplete="off"
            min={0}
            value={publishedManwon || ""}
            onChange={(e) => onPublishedManwonChange(Number(e.target.value) || 0)}
            placeholder="예: 100000 (10억원 공시)"
            className={INPUT_CLASS}
          />
        </div>
      )}

      <fieldset>
        <legend className="block text-sm font-medium text-gray-700 mb-1.5">보유 주택수</legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3].map((n) => (
            <label key={n} className={RADIO_LABEL_CLASS}>
              <input
                type="radio"
                name="houses"
                value={n}
                checked={houses === n}
                onChange={() => onHousesChange(n as 1 | 2 | 3)}
              />
              <span className="text-sm">{n === 3 ? "3주택 이상" : `${n}주택`}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {homeRows}

      <label className="flex items-center gap-2 min-h-11">
        <input
          type="checkbox"
          checked={isSingleHouseEligible}
          onChange={(e) => onIsSingleHouseEligibleChange(e.target.checked)}
          disabled={houses !== 1}
        />
        <span className={`text-sm ${houses !== 1 ? "text-gray-400" : "text-gray-700"}`}>
          1세대1주택자 (공제 12억 + 특례세율 + 연령/보유 세액공제)
        </span>
      </label>

      <PropertyTaxAdvancedFields
        houses={houses}
        ownershipPercent={ownershipPercent}
        coOwnerType={coOwnerType}
        isCorporation={isCorporation}
        isSingleHouseEligible={isSingleHouseEligible}
        isSpouseJointSingleHouse={isSpouseJointSingleHouse}
        corporationGeneralRateCategory={corporationGeneralRateCategory}
        specialHouses={specialHouses}
        specialHousesRateApply={specialHousesRateApply}
        isReligiousSpecial={isReligiousSpecial}
        holdPeriodSpecialMode={holdPeriodSpecialMode}
        originalAcquisitionYear={originalAcquisitionYear}
        onOwnershipPercentChange={onOwnershipPercentChange}
        onCoOwnerTypeChange={onCoOwnerTypeChange}
        onIsCorporationChange={onIsCorporationChange}
        onIsSpouseJointSingleHouseChange={onIsSpouseJointSingleHouseChange}
        onCorporationGeneralRateCategoryChange={onCorporationGeneralRateCategoryChange}
        onSpecialHouseEntryChange={onSpecialHouseEntryChange}
        onInheritedWithin5YearsChange={onInheritedWithin5YearsChange}
        onRateApplyEntryChange={onRateApplyEntryChange}
        onIsReligiousSpecialChange={onIsReligiousSpecialChange}
        onHoldPeriodSpecialModeChange={onHoldPeriodSpecialModeChange}
        onOriginalAcquisitionYearChange={onOriginalAcquisitionYearChange}
      />

      {singleActive ? (
        <>
          <div>
            <label htmlFor="ageYears" className="block text-sm font-medium text-gray-700 mb-1.5">
              연령 (만 나이)
            </label>
            <input
              id="ageYears"
              type="number"
              inputMode="numeric"
              autoComplete="off"
              min={0}
              max={120}
              value={ageYears || ""}
              onChange={(e) => onAgeYearsChange(Number(e.target.value) || 0)}
              placeholder="예: 65 (60세+ 20% / 65세+ 30% / 70세+ 40%)"
              className={INPUT_CLASS}
            />
            <p className="mt-1 text-xs text-gray-500">올해 6월 1일 기준. 60세 미만은 연령 세액공제 없음 (한도 80%)</p>
          </div>
          <div>
            <label htmlFor="holdYears" className="block text-sm font-medium text-gray-700 mb-1.5">
              보유연수
            </label>
            <input
              id="holdYears"
              type="number"
              inputMode="decimal"
              autoComplete="off"
              min={0}
              step={0.1}
              value={holdYears || ""}
              onChange={(e) => onHoldYearsChange(Number(e.target.value) || 0)}
              placeholder="예: 10 (5년+ 20% / 10년+ 40% / 15년+ 50%)"
              className={INPUT_CLASS}
            />
            <p className="mt-1 text-xs text-gray-500">올해 6월 1일 기준. 5년 미만은 보유 세액공제 없음 (연령+보유 합산 한도 80%)</p>
          </div>
        </>
      ) : (
        <div className="rounded-md bg-gray-50 border border-gray-200 px-3 py-2 text-xs text-gray-600">
          <strong>다주택자 또는 1세대1주택 미적용:</strong> 연령·보유 세액공제 없음 (1세대1주택자에게만 적용).
        </div>
      )}

      {!homeRows && (
        <>
          <div>
            <label htmlFor="prevYearPublishedManwon" className="block text-sm font-medium text-gray-700 mb-1.5">
              작년 공시가격 (만원, 선택)
            </label>
            <input
              id="prevYearPublishedManwon"
              type="number"
              inputMode="numeric"
              autoComplete="off"
              min={0}
              value={prevYearPublishedManwon || ""}
              onChange={(e) => onPrevYearPublishedManwonChange(Number(e.target.value) || 0)}
              placeholder="예: 80000 (8억 원 — 집 한 채 전체의 작년 공시가격)"
              className={INPUT_CLASS}
            />
            <p className="mt-1 text-xs text-gray-500">
              부동산 공시가격 알리미에서 작년 가격 확인. 입력하시면 두 가지 상한이 함께 적용됩니다. ① <strong>재산세 과세표준상한</strong>(지방세법 §110③) — 올해 재산세 과세표준이 「작년 공시가격 × 올해 공정시장가액비율 + 올해 과세표준의 5%」를 넘지 않도록 제한. ② <strong>재산세 + 종부세 1.5배 상한</strong>(종합부동산세법 §10) — 두 세금의 합이 작년의 1.5배를 넘으면 넘는 만큼 종부세를 깎음. 작년 세금은 이 칸으로 자동 계산하니 고지서를 찾지 않으셔도 됩니다. 비워두면 두 상한 모두 미적용.
              <span className="block mt-1">
                집이 둘 이상이면 위 「공시가격」 칸에 넣은 집들의 작년 공시가격을 같은 기준으로(합계를 넣으셨으면 작년 합계) 넣으세요. 작년엔 갖고 있지 않던 집도 작년 공시가격을 넣습니다. 작년에 없던 새 집(신축)이 있으면 작년 공시가격이 없으니 이 칸을 비워 두세요 (상한 없이 계산합니다).
              </span>
            </p>
          </div>
          <div>
            <label htmlFor="prevYearPropertyTaxManwon" className="block text-sm font-medium text-gray-700 mb-1.5">
              작년 재산세액 (만원, 선택)
            </label>
            <input
              id="prevYearPropertyTaxManwon"
              type="number"
              inputMode="decimal"
              step="any"
              autoComplete="off"
              min={0}
              value={prevYearPropertyTaxManwon || ""}
              onChange={(e) => onPrevYearPropertyTaxManwonChange(Number(e.target.value) || 0)}
              placeholder={spouseJointActive
                ? "예: 120 (120만원 — 두 분 작년 7월·9월 고지서 「재산세」 합계, 집 전체)"
                : "예: 120 (120만원 — 작년 7월·9월 고지서 「재산세」 합계, 공동명의면 내 몫)"}
              className={INPUT_CLASS}
            />
            {prevYearSingleRateVisible && (
              <label className="mt-1 flex items-start gap-2 min-h-11">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={prevYearSingleRate}
                  onChange={(e) => onPrevYearSingleRateChange(e.target.checked)}
                />
                <span className="text-sm text-gray-700">
                  작년엔 1주택 특례세율로 냈어요
                  <span className="block text-xs text-gray-500 mt-0.5">
                    작년 공시가격이 9억 원 이하였고, 올해는 1세대 1주택이 아니어서(같은 세대 가족이 집을 산 경우 포함) 특례가 빠졌을 때만 체크하세요. 작년 세금을 일반세율로 다시 계산해 상한을 정합니다(지방세법 시행령 §118 3호 · 작년과 지분이 같을 때).
                  </span>
                </span>
              </label>
            )}
            <p className="mt-1 text-xs text-gray-500">
              해당될 때만 입력: 2024년 1월 1일 전에 재산세가 과세된 주택이고 작년에도 {spouseJointActive ? "두 분이" : "본인이"} 재산세를 낸 경우.{" "}
              {spouseJointActive
                ? <>부부 공동명의 특례라 <strong>두 분 작년 재산세 합계(집 전체)</strong>를 넣으세요</>
                : <>공동명의면 내 몫을 넣으세요</>}
              {" "}— 작년 7월·9월 두 고지서의 「재산세」 칸 합계(도시지역분·지방교육세 제외 · 20만원 이하라 7월에 한 번에 냈으면 그 금액).
              2028년까지는 옛 <strong>세부담상한</strong>(작년 재산세의 105%·110%·130%)도 함께 적용되어, 과세표준상한으로 낸 세액과 비교해 낮은 쪽을 자동 적용합니다 (지방세법 부칙 제15조). 비워두면 옛 상한 미적용.
              올해 1주택 특례세율·감면을 새로 받게 됐다면 법은 작년 기준액을 올해 조건으로 다시 계산하므로(시행령 §118 3호) 실제 재산세는 이 결과보다 낮을 수 있습니다.
            </p>
          </div>
        </>
      )}
    </section>
  );
}
