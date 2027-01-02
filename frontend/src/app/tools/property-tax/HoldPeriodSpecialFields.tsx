"use client";

import type { HoldPeriodSpecialMode } from "@/lib/property-tax-types";

interface Props {
  houses: 1 | 2 | 3;
  isSingleHouseEligible: boolean;
  isCorporation: boolean;
  holdPeriodSpecialMode: HoldPeriodSpecialMode;
  originalAcquisitionYear: number;
  onHoldPeriodSpecialModeChange: (v: HoldPeriodSpecialMode) => void;
  onOriginalAcquisitionYearChange: (v: number) => void;
}

const INPUT_CLASS =
  "w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-11 disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed";

const MODE_OPTIONS: Array<{ value: HoldPeriodSpecialMode; label: string; hint: string }> = [
  { value: "none", label: "신청 안 함", hint: "넣으신 보유기간 그대로 계산합니다." },
  { value: "planned", label: "신청 예정", hint: "9월 16~30일에 신청할 것으로 보고 계산합니다." },
  { value: "applied", label: "이미 신청 완료", hint: "전에 신청한 것이 이어지는 것으로 보고 계산합니다." },
];

export default function HoldPeriodSpecialFields(props: Props) {
  const {
    houses, isSingleHouseEligible, isCorporation,
    holdPeriodSpecialMode, originalAcquisitionYear,
    onHoldPeriodSpecialModeChange, onOriginalAcquisitionYearChange,
  } = props;

  const disabled = !(houses === 1 && isSingleHouseEligible && !isCorporation);
  const currentYear = new Date().getFullYear();

  return (
    <div className="space-y-2 pt-2 border-t border-gray-200">
      <div>
        <span className={`text-sm font-medium ${disabled ? "text-gray-400" : "text-gray-700"}`}>
          보유기간을 더 길게 인정받는 집 (재개발·재건축으로 헐린 집 · 배우자에게 상속받은 집)
        </span>
        <div className="mt-2 flex flex-col sm:flex-row gap-2">
          {MODE_OPTIONS.map((opt) => (
            <label key={opt.value} className="flex items-center gap-2 min-h-11 flex-1">
              <input
                type="radio"
                name="holdPeriodSpecialMode"
                value={opt.value}
                checked={holdPeriodSpecialMode === opt.value}
                onChange={() => onHoldPeriodSpecialModeChange(opt.value)}
                disabled={disabled}
                aria-label={opt.label}
              />
              <span className={`text-sm ${disabled ? "text-gray-400" : "text-gray-700"}`}>{opt.label}</span>
            </label>
          ))}
        </div>
        <p className="text-xs text-gray-500 mt-1">
          {MODE_OPTIONS.find((o) => o.value === holdPeriodSpecialMode)?.hint}
        </p>
      </div>
      {holdPeriodSpecialMode !== "none" && !disabled && (
        <label className="block">
          <span className="text-xs text-gray-600">원래 집을 산 해 (헐린 집이나 세상을 떠난 배우자가 산 해)</span>
          <input
            type="number"
            min={1900}
            max={currentYear}
            value={originalAcquisitionYear || ""}
            onChange={(e) => onOriginalAcquisitionYearChange(Number(e.target.value) || 0)}
            placeholder={`예: ${currentYear - 15}`}
            className={INPUT_CLASS}
            aria-label="원래 집을 산 해"
          />
          <span className="text-xs text-gray-500 mt-1 block">
            해만 넣으므로 보유기간이 1년까지 다를 수 있습니다.
          </span>
        </label>
      )}
    </div>
  );
}
