"use client";

import {
  NATIONAL_HOUSING_AREA_M2,
  NON_URBAN_EUPMYEON_AREA_M2,
  type AcquisitionHouses,
  type AcquisitionPropertyType,
} from "@/lib/acquisition-tax";

const RADIO_LABEL_CLASS = "flex items-center gap-2 min-h-11 px-3 rounded-md border border-gray-300";
// 집 수 네 칸 — 390px 이상이면 여백을 줄여 한 줄, 더 좁으면 2+2, 넓은 화면(sm)은 다른 칸과 같은 모양
const HOUSES_ROW_CLASS = "grid grid-cols-2 gap-1 break-keep min-[390px]:grid-cols-[repeat(4,auto)] sm:flex sm:flex-wrap sm:gap-2";
const HOUSES_LABEL_CLASS = "flex items-center justify-center gap-1.5 min-h-11 px-1 rounded-md border border-gray-300 sm:gap-2 sm:px-3";
const HOUSES_OPTIONS: AcquisitionHouses[] = [1, 2, 3, 4];

interface Props {
  propertyType: AcquisitionPropertyType;
  isCorporation: boolean;
  houses: AcquisitionHouses;
  isRegulatedArea: boolean;
  isFirstTime: boolean;
  areaM2: number;
  isNonUrbanEupMyeon: boolean;
  amountManwon: number;
  firstTimeDisabledReason: string | null;
  onPropertyTypeChange: (v: AcquisitionPropertyType) => void;
  onIsCorporationChange: (v: boolean) => void;
  onHousesChange: (v: AcquisitionHouses) => void;
  onIsRegulatedAreaChange: (v: boolean) => void;
  onIsFirstTimeChange: (v: boolean) => void;
  onAreaM2Change: (v: number) => void;
  onIsNonUrbanEupMyeonChange: (v: boolean) => void;
  onAmountChange: (v: number) => void;
}

export default function AcquisitionInputs(props: Props) {
  const {
    propertyType, isCorporation, houses, isRegulatedArea, isFirstTime, areaM2, isNonUrbanEupMyeon, amountManwon,
    firstTimeDisabledReason,
    onPropertyTypeChange, onIsCorporationChange, onHousesChange, onIsRegulatedAreaChange,
    onIsFirstTimeChange, onAreaM2Change, onIsNonUrbanEupMyeonChange, onAmountChange,
  } = props;
  const regulatedDisabled = isCorporation || houses === 1;
  // 읍·면 칸은 답이 갈리는 집(주택 · 85 초과~100㎡ 이하)에만 보인다 — 숨은 동안 값은 남지만 계산과 안내에는 영향이 없다
  const showEupMyeon = propertyType === "house"
    && areaM2 > NATIONAL_HOUSING_AREA_M2 && areaM2 <= NON_URBAN_EUPMYEON_AREA_M2;

  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 sm:p-6 space-y-5">
      <div className="rounded-md bg-blue-50 border border-blue-200 px-3 py-2 text-xs sm:text-sm text-blue-900 break-keep">
        <strong>일시적 2주택 안내:</strong> 기존 주택을 3년(두 집 모두 조정대상지역이면 2년) 안에 처분하면 신규 취득은 1주택 기준 표준세율로 과세됩니다.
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
        {showEupMyeon && (
          <div className="mt-1">
            <label className="flex items-center gap-2 min-h-11">
              <input
                type="checkbox"
                checked={isNonUrbanEupMyeon}
                onChange={(e) => onIsNonUrbanEupMyeonChange(e.target.checked)}
                aria-describedby="non-urban-eupmyeon-help"
              />
              <span className="text-sm text-gray-700 break-keep">수도권 밖 읍·면이고 도시지역이 아닌 곳의 집이에요</span>
            </label>
            <p id="non-urban-eupmyeon-help" className="text-xs text-gray-500 ml-6 mt-0.5 break-keep">
              이런 곳은 전용 100㎡ 이하까지 농어촌특별세가 붙지 않습니다. 읍·면이라도 주거·상업·공업·녹지지역이면 도시지역이라 85㎡ 기준입니다(토지이음에서 주소로 확인). 잘 모르면 켜지 마세요.
            </p>
          </div>
        )}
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
        <div className={HOUSES_ROW_CLASS}>
          {HOUSES_OPTIONS.map((n) => (
            <label key={n} className={`${HOUSES_LABEL_CLASS} ${isCorporation ? "text-gray-400" : "cursor-pointer hover:bg-gray-50"}`}>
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
            생애최초 주택 구입 감면 (200만원 한도)
          </span>
        </label>
        {firstTimeDisabledReason ? (
          <p id="first-time-disabled-reason" className="text-xs text-amber-700 ml-6 mt-0.5">
            {firstTimeDisabledReason}
          </p>
        ) : (
          <p className="text-xs text-gray-500 ml-6 mt-0.5 break-keep">본인과 배우자가 집을 가진 적이 없을 때 고르세요</p>
        )}
      </div>
    </section>
  );
}
