"use client";

import { LawChangeTag } from "@/components/tools/LawChangeNote";
import {
  NATIONAL_HOUSING_AREA_M2,
  NON_URBAN_EUPMYEON_AREA_M2,
  type AcquisitionHouses,
  type AcquisitionPropertyType,
  type FirstHomeChoice,
} from "@/lib/acquisition-tax";

const RADIO_LABEL_CLASS = "flex items-center gap-2 min-h-11 px-3 rounded-md border border-gray-300";
// 집 수 네 칸 — 390px 이상이면 여백을 줄여 한 줄, 더 좁으면 2+2, 넓은 화면(sm)은 다른 칸과 같은 모양
const HOUSES_ROW_CLASS = "grid grid-cols-2 gap-1 break-keep min-[390px]:grid-cols-[repeat(4,auto)] sm:flex sm:flex-wrap sm:gap-2";
const HOUSES_LABEL_CLASS = "flex items-center justify-center gap-1.5 min-h-11 px-1 rounded-md border border-gray-300 sm:gap-2 sm:px-3";
const HOUSES_OPTIONS: AcquisitionHouses[] = [1, 2, 3, 4];
const FIRST_HOME_OPTIONS = [
  { value: "none", label: "해당 없음" },
  { value: "under40", label: "40세 미만" },
  { value: "over40", label: "40세 이상" },
] as const;
/** 40세 이상의 300만원 체크 — 값과 면적이 작은 집에 들 수 있으면 두 경우를 함께 묻고, 아니면 인구감소지역만 묻는다 */
const LIMIT_300_TEXT = {
  small: {
    label: "작은 빌라·오피스텔이거나 인구감소지역이에요 (300만원까지)",
    help: "전용 60㎡ 이하이고 3억원(수도권 6억원) 이하인 연립·다세대·도시형 생활주택·오피스텔, 같은 값 이하 다가구주택의 60㎡ 이하 호, 인구감소지역의 집·오피스텔이 해당합니다.",
  },
  other: {
    label: "인구감소지역의 집·오피스텔이에요 (300만원까지)",
    help: "이 값과 면적에서는 인구감소지역으로 지정된 시·군·구의 집과 오피스텔만 300만원까지입니다.",
  },
};

interface Props {
  propertyType: AcquisitionPropertyType;
  isCorporation: boolean;
  houses: AcquisitionHouses;
  isRegulatedArea: boolean;
  firstHome: FirstHomeChoice;
  /** 작은 빌라·오피스텔 300만원에 들 수 있는 값과 면적인가 */
  smallHome: boolean;
  /** 생애최초 제목 옆 꼬리표 글자 (없으면 안 그린다) */
  lawTag: string | null;
  areaM2: number;
  isNonUrbanEupMyeon: boolean;
  amountManwon: number;
  firstTimeDisabledReason: string | null;
  onPropertyTypeChange: (v: AcquisitionPropertyType) => void;
  onIsCorporationChange: (v: boolean) => void;
  onHousesChange: (v: AcquisitionHouses) => void;
  onIsRegulatedAreaChange: (v: boolean) => void;
  onFirstHomeChange: (v: FirstHomeChoice) => void;
  onAreaM2Change: (v: number) => void;
  onIsNonUrbanEupMyeonChange: (v: boolean) => void;
  onAmountChange: (v: number) => void;
}

export default function AcquisitionInputs(props: Props) {
  const {
    propertyType, isCorporation, houses, isRegulatedArea, firstHome, smallHome, lawTag, areaM2, isNonUrbanEupMyeon, amountManwon,
    firstTimeDisabledReason,
    onPropertyTypeChange, onIsCorporationChange, onHousesChange, onIsRegulatedAreaChange,
    onFirstHomeChange, onAreaM2Change, onIsNonUrbanEupMyeonChange, onAmountChange,
  } = props;
  const regulatedDisabled = isCorporation || houses === 1;
  const firstTimeDisabled = firstTimeDisabledReason !== null;
  const isOver40 = firstHome === "over40" || firstHome === "over40-300";
  const limit300 = smallHome ? LIMIT_300_TEXT.small : LIMIT_300_TEXT.other;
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
          <option value="officetel">오피스텔 (4.6%)</option>
          <option value="commercial">상가·그 밖의 건물 (4.6%)</option>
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
        {propertyType === "officetel" && (
          <p className="mt-1 text-xs text-gray-500 break-keep">
            오피스텔을 살 때 「1주택」은 집을 가진 적이 없다는 뜻입니다. 집이 있으면 2주택 이상을 고르세요. 오피스텔 세율은 집 수와 관계없이 4%입니다.
          </p>
        )}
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

      <fieldset aria-describedby={firstTimeDisabled ? "first-time-disabled-reason" : undefined}>
        <legend className={`block text-sm font-medium mb-1.5 ${firstTimeDisabled ? "text-gray-400" : "text-gray-700"}`}>
          생애최초 구입 감면{lawTag && <> <LawChangeTag label={lawTag} /></>}
        </legend>
        <div className="grid grid-cols-[repeat(3,auto)] gap-1 break-keep sm:flex sm:flex-wrap sm:gap-2">
          {FIRST_HOME_OPTIONS.map(({ value, label }) => {
            // 금액 글은 지금 고른 값에서 만든다 — 300만원 체크를 켜면 「40세 이상」 칸도 함께 바뀐다
            const limit = value === "none" ? null : value === "under40" || firstHome === "over40-300" ? "300만원까지" : "200만원까지";
            return (
              <label key={value} className={`${HOUSES_LABEL_CLASS} ${firstTimeDisabled ? "text-gray-400" : "cursor-pointer hover:bg-gray-50"}`}>
                <input
                  type="radio"
                  name="firstHome"
                  value={value}
                  checked={value === "over40" ? isOver40 : firstHome === value}
                  onChange={() => onFirstHomeChange(value)}
                  disabled={firstTimeDisabled}
                />
                <span className="flex flex-col text-sm leading-tight sm:flex-row sm:items-baseline sm:gap-1">
                  <span>{label}</span>{" "}
                  {limit && <span className={`text-xs sm:text-sm ${firstTimeDisabled ? "" : "text-gray-500"}`}>{limit}</span>}
                </span>
              </label>
            );
          })}
        </div>
        {firstTimeDisabled ? (
          <p id="first-time-disabled-reason" className="mt-1 text-xs text-amber-700 break-keep">
            {firstTimeDisabledReason}
          </p>
        ) : (
          <p className="mt-1 text-xs text-gray-500 break-keep">
            본인과 배우자가 집을 가진 적이 없고, 본인이 살 집이나 오피스텔을 살 때 고르세요. 2027년 1월 1일 이후 잔금분부터입니다. 이 계산기는 잔금일(먼저 등기하면 등기일)의 만 나이로 셈합니다. 법에는 나이를 재는 날이 따로 적혀 있지 않습니다.
          </p>
        )}
        {isOver40 && (
          <div className="mt-2">
            <label className="flex items-center gap-2 min-h-11">
              <input
                type="checkbox"
                checked={firstHome === "over40-300"}
                onChange={(e) => onFirstHomeChange(e.target.checked ? "over40-300" : "over40")}
                disabled={firstTimeDisabled}
                aria-describedby="first-home-300-help"
              />
              <span className={`text-sm break-keep ${firstTimeDisabled ? "text-gray-400" : "text-gray-700"}`}>{limit300.label}</span>
            </label>
            <p id="first-home-300-help" className="text-xs text-gray-500 ml-6 mt-0.5 break-keep">{limit300.help}</p>
          </div>
        )}
      </fieldset>
    </section>
  );
}
