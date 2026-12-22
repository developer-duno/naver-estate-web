"use client";

import type { AcquisitionHouses, AcquisitionPropertyType } from "@/lib/acquisition-tax";

const RADIO_LABEL_CLASS = "flex items-center gap-2 min-h-11 px-3 rounded-md border border-gray-300";
const HOUSES_OPTIONS: AcquisitionHouses[] = [1, 2, 3, 4];

interface Props {
  propertyType: AcquisitionPropertyType;
  isCorporation: boolean;
  houses: AcquisitionHouses;
  isRegulatedArea: boolean;
  isFirstTime: boolean;
  areaM2: number;
  amountManwon: number;
  firstTimeDisabledReason: string | null;
  onPropertyTypeChange: (v: AcquisitionPropertyType) => void;
  onIsCorporationChange: (v: boolean) => void;
  onHousesChange: (v: AcquisitionHouses) => void;
  onIsRegulatedAreaChange: (v: boolean) => void;
  onIsFirstTimeChange: (v: boolean) => void;
  onAreaM2Change: (v: number) => void;
  onAmountChange: (v: number) => void;
}

export default function AcquisitionInputs(props: Props) {
  const {
    propertyType, isCorporation, houses, isRegulatedArea, isFirstTime, areaM2, amountManwon,
    firstTimeDisabledReason,
    onPropertyTypeChange, onIsCorporationChange, onHousesChange, onIsRegulatedAreaChange,
    onIsFirstTimeChange, onAreaM2Change, onAmountChange,
  } = props;
  const regulatedDisabled = isCorporation || houses === 1;

  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 sm:p-6 space-y-5">
      <div className="rounded-md bg-blue-50 border border-blue-200 px-3 py-2 text-xs sm:text-sm text-blue-900">
        <strong>일시적 2주택 안내:</strong> 기존 주택을 3년 이내 처분하면 신규 취득은 1주택 기준 표준세율로 과세됩니다.
        본 계산기는 처분 시점 분기를 다루지 않습니다.
      </div>

      <div>
        <label htmlFor="propertyType" className="block text-sm font-medium text-gray-700 mb-1.5">매물 유형</label>
        <select
          id="propertyType"
          value={propertyType}
          onChange={(e) => onPropertyTypeChange(e.target.value as AcquisitionPropertyType)}
          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-11"
        >
          <option value="house">주택 (아파트·단독·다세대)</option>
          <option value="officetel-commercial">오피스텔·상가 (4.6%)</option>
        </select>
      </div>

      <div>
        <label htmlFor="amountManwon" className="block text-sm font-medium text-gray-700 mb-1.5">매매가 (만원)</label>
        <input
          id="amountManwon"
          type="number"
          inputMode="numeric"
          autoComplete="off"
          min={0}
          value={amountManwon || ""}
          onChange={(e) => onAmountChange(Number(e.target.value) || 0)}
          placeholder="예: 50000 (5억원)"
          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-11"
        />
      </div>

      <div>
        <label htmlFor="areaM2" className="block text-sm font-medium text-gray-700 mb-1.5">전용면적 (m²)</label>
        <input
          id="areaM2"
          type="number"
          inputMode="decimal"
          autoComplete="off"
          min={0}
          step={0.01}
          value={areaM2 || ""}
          onChange={(e) => onAreaM2Change(Number(e.target.value) || 0)}
          placeholder="예: 84.99"
          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-11"
        />
        <p className="mt-1 text-xs text-gray-500">전용 85㎡ 이하 주택은 농어촌특별세가 붙지 않습니다 (가진 집 수와 관계없이 · 오피스텔·상가 제외)</p>
      </div>

      <fieldset>
        <legend className="block text-sm font-medium text-gray-700 mb-1.5">사는 사람</legend>
        <div className="flex flex-wrap gap-2">
          {[false, true].map((corp) => (
            <label key={String(corp)} className={`${RADIO_LABEL_CLASS} cursor-pointer hover:bg-gray-50`}>
              <input
                type="radio"
                name="buyer"
                value={corp ? "corporation" : "individual"}
                checked={isCorporation === corp}
                onChange={() => onIsCorporationChange(corp)}
              />
              <span className="text-sm">{corp ? "법인" : "개인"}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={`block text-sm font-medium mb-1.5 ${isCorporation ? "text-gray-400" : "text-gray-700"}`}>
          집 수 (이번에 사는 집 포함)
        </legend>
        <div className="flex flex-wrap gap-2">
          {HOUSES_OPTIONS.map((n) => (
            <label key={n} className={`${RADIO_LABEL_CLASS} ${isCorporation ? "text-gray-400" : "cursor-pointer hover:bg-gray-50"}`}>
              <input
                type="radio"
                name="houses"
                value={n}
                checked={houses === n}
                onChange={() => onHousesChange(n)}
                disabled={isCorporation}
              />
              <span className="text-sm">{n === 4 ? "4주택 이상" : `${n}주택`}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="flex items-center gap-2 min-h-11">
        <input
          type="checkbox"
          checked={isRegulatedArea}
          onChange={(e) => onIsRegulatedAreaChange(e.target.checked)}
          disabled={regulatedDisabled}
        />
        <span className={`text-sm ${regulatedDisabled ? "text-gray-400" : "text-gray-700"}`}>
          조정대상지역 (다주택 중과 적용)
        </span>
      </label>

      <div>
        <label className="flex items-center gap-2 min-h-11">
          <input
            type="checkbox"
            checked={isFirstTime}
            onChange={(e) => onIsFirstTimeChange(e.target.checked)}
            disabled={firstTimeDisabledReason !== null}
            aria-describedby={firstTimeDisabledReason ? "first-time-disabled-reason" : undefined}
          />
          <span className={`text-sm ${firstTimeDisabledReason ? "text-gray-400" : "text-gray-700"}`}>
            무주택 생애최초 감면 (200만원 한도)
          </span>
        </label>
        {firstTimeDisabledReason && (
          <p id="first-time-disabled-reason" className="text-xs text-amber-700 ml-6 mt-0.5">
            {firstTimeDisabledReason}
          </p>
        )}
      </div>
    </section>
  );
}
