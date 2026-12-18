"use client";

import type { CorporationGeneralRateCategory, SpecialHousesInput, SpecialHousesRateApplyInput, HoldPeriodSpecialMode } from "@/lib/property-tax-types";
import PropertyTaxAdvancedFields, { type CoOwnerType } from "./PropertyTaxAdvancedFields";

interface Props {
  publishedManwon: number;
  houses: 1 | 2 | 3;
  isSingleHouseEligible: boolean;
  ageYears: number;
  holdYears: number;
  prevYearComprehensiveTaxManwon: number;
  prevYearPublishedManwon: number;
  prevYearPropertyTaxManwon: number;
  prevYearSingleRate: boolean;
  prevYearSingleRateVisible: boolean;
  excludedHouses: number;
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

  onPublishedManwonChange: (v: number) => void;
  onHousesChange: (v: 1 | 2 | 3) => void;
  onIsSingleHouseEligibleChange: (v: boolean) => void;
  onAgeYearsChange: (v: number) => void;
  onHoldYearsChange: (v: number) => void;
  onPrevYearComprehensiveTaxManwonChange: (v: number) => void;
  onPrevYearPublishedManwonChange: (v: number) => void;
  onPrevYearPropertyTaxManwonChange: (v: number) => void;
  onPrevYearSingleRateChange: (v: boolean) => void;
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

const INPUT_CLASS =
  "w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-11";
const RADIO_LABEL_CLASS =
  "flex items-center gap-2 min-h-11 px-3 rounded-md border border-gray-300 cursor-pointer hover:bg-gray-50";

export default function PropertyTaxInputs(props: Props) {
  const {
    publishedManwon, houses, isSingleHouseEligible, ageYears, holdYears,
    prevYearComprehensiveTaxManwon, prevYearPublishedManwon, prevYearPropertyTaxManwon,
    prevYearSingleRate, prevYearSingleRateVisible,
    excludedHouses, ownershipPercent, coOwnerType, isCorporation, isSpouseJointSingleHouse,
    corporationGeneralRateCategory, specialHouses, specialHousesRateApply, isReligiousSpecial,
    holdPeriodSpecialMode, originalAcquisitionYear,
    onPublishedManwonChange, onHousesChange, onIsSingleHouseEligibleChange,
    onAgeYearsChange, onHoldYearsChange,
    onPrevYearComprehensiveTaxManwonChange, onPrevYearPublishedManwonChange, onPrevYearPropertyTaxManwonChange,
    onPrevYearSingleRateChange, onExcludedHousesChange, onOwnershipPercentChange, onCoOwnerTypeChange, onIsCorporationChange,
    onIsSpouseJointSingleHouseChange, onCorporationGeneralRateCategoryChange,
    onSpecialHouseEntryChange, onRateApplyEntryChange, onIsReligiousSpecialChange,
    onHoldPeriodSpecialModeChange, onOriginalAcquisitionYearChange,
  } = props;

  const singleActive = isSingleHouseEligible && houses === 1;
  // 부부 공동명의 특례가 실제로 걸리는 조건(엔진 normalizeInput 과 같음) — 엔진은 이때 지분 1(집 전체)로 계산하므로
  // 「작년 재산세액」도 두 분 합계(집 전체)로 받는다 (세션 549 검사관 🔴1)
  const spouseJointActive = isSpouseJointSingleHouse && singleActive && !isCorporation;

  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 sm:p-6 space-y-5">
      <div className="rounded-md bg-blue-50 border border-blue-200 px-3 py-2 text-xs sm:text-sm text-blue-900">
        <strong>표준 계산:</strong> 지방세법 §111 + 종부세법 §8/§9 기준 (국세청 PDF 16개 권위 출처).
      </div>

      <div>
        <label htmlFor="publishedManwon" className="block text-sm font-medium text-gray-700 mb-1.5">
          공시가격 (만원)
        </label>
        <div className="rounded-md bg-yellow-50 border border-yellow-200 px-3 py-2 mb-2 text-xs text-yellow-900">
          ⚠️ <strong>시세가 아닌 공시가격</strong>입니다. 시세의 약 70~80% 수준이며{" "}
          <a
            href="https://www.realtyprice.kr/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-yellow-700"
          >
            부동산공시가격알리미
          </a>
          에서 확인 가능합니다.
        </div>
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
        excludedHouses={excludedHouses}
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
        onExcludedHousesChange={onExcludedHousesChange}
        onOwnershipPercentChange={onOwnershipPercentChange}
        onCoOwnerTypeChange={onCoOwnerTypeChange}
        onIsCorporationChange={onIsCorporationChange}
        onIsSpouseJointSingleHouseChange={onIsSpouseJointSingleHouseChange}
        onCorporationGeneralRateCategoryChange={onCorporationGeneralRateCategoryChange}
        onSpecialHouseEntryChange={onSpecialHouseEntryChange}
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
            <p className="mt-1 text-xs text-gray-500">60세 미만은 연령 세액공제 없음 (한도 80%)</p>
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
            <p className="mt-1 text-xs text-gray-500">5년 미만은 보유 세액공제 없음 (연령+보유 합산 한도 80%)</p>
          </div>
        </>
      ) : (
        <div className="rounded-md bg-gray-50 border border-gray-200 px-3 py-2 text-xs text-gray-600">
          <strong>다주택자 또는 1세대1주택 미적용:</strong> 연령·보유 세액공제 없음 (1세대1주택자에게만 적용).
        </div>
      )}

      <div>
        <label htmlFor="prevYearComprehensiveTaxManwon" className="block text-sm font-medium text-gray-700 mb-1.5">
          전년도 종부세+농특세 합계 (만원, 선택)
        </label>
        <input
          id="prevYearComprehensiveTaxManwon"
          type="number"
          inputMode="numeric"
          autoComplete="off"
          min={0}
          value={prevYearComprehensiveTaxManwon || ""}
          onChange={(e) => onPrevYearComprehensiveTaxManwonChange(Number(e.target.value) || 0)}
          placeholder="예: 100 (100만원 = 작년 종합부동산세+농어촌특별세 합계, 재산세 제외)"
          className={INPUT_CLASS}
        />
        <p className="mt-1 text-xs text-gray-500">
          입력하시면 종합부동산세법 §10 의 <strong>세부담 상한 150% cap</strong>이 자동 적용됩니다 (올해 종부세+농특세가 작년의 1.5배를 넘지 않도록 자동 제한). 재산세는 별도 상한(아래)이 적용되므로 여기엔 <strong>종부세+농특세만</strong> 입력해 주세요. 비워두면 cap 미적용.
        </p>
      </div>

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
          부동산 공시가격 알리미에서 작년 가격 확인. 입력하시면 지방세법 §110③ 의 <strong>재산세 과세표준상한</strong>이 자동 적용됩니다 (올해 재산세 과세표준이 「작년 공시가격 × 올해 공정시장가액비율 + 올해 과세표준의 5%」를 넘지 않도록 제한). 비워두면 상한 미적용.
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
    </section>
  );
}
