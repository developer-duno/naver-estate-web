"use client";

import type { SpecialHousesRateApplyInput } from "@/lib/property-tax-types";
import { applyOnce, RATE_APPLY_CONDITIONS, RATE_APPLY_NO_FIELD } from "./shared-texts";

interface Props {
  isCorporation: boolean;
  specialHousesRateApply: SpecialHousesRateApplyInput;
  onRateApplyEntryChange: (key: keyof SpecialHousesRateApplyInput, count: number) => void;
}

// 4종 줄 이름 — 조건 글은 shared-texts.ts(결과 안내와 함께 쓴다)
const RATE_APPLY_OPTIONS: Array<{ key: keyof SpecialHousesRateApplyInput; label: string }> = [
  { key: "inheritedRA", label: "① 상속주택" },
  { key: "unauthorizedLand", label: "② 무허가주택의 부속토지" },
  { key: "smallNewHouse", label: "③ 소형 신축주택" },
  { key: "postCompletionUnsoldRA", label: "④ 준공 후 미분양주택" },
];

const INPUT_CLASS =
  "w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-11 disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed";

export default function RateApplyExclusionFields({ isCorporation, specialHousesRateApply, onRateApplyEntryChange }: Props) {
  // PDF #13 4종 세율 특례주택: 비법인 시만 활성 (PDF 본문 "납세의무자" = 거주자)
  // 개인은 주택 수·1세대1주택 자격 무관 — 다주택자 절세 도구 (3주택+ → BRACKETS_2 다운판정)
  const disabled = isCorporation;
  return (
    <fieldset disabled={disabled} className={disabled ? "opacity-50" : ""}>
      <legend className="text-sm font-medium text-gray-700">
        세율을 정할 때 집 수에서 빼는 집 4종 (3주택 이상일 때 도움이 됩니다)
      </legend>
      <p className="mt-1 mb-2 text-xs text-gray-500">
        {disabled
          ? "법인을 켜면 이 계산기는 이 네 가지 집을 셈에 넣지 않습니다."
          : `해당하는 집이 몇 채인지 고르고, 모르면 0채로 두세요. 이 집들을 빼고 2채 이하가 되면 중과세율 대신 기본세율로 계산합니다. ${applyOnce("27")} 상속주택은 위의 5종과 여기에 모두 넣을 수 있습니다. 자격은 직접 확인하셔야 합니다.`}
      </p>
      <details className="rounded border border-gray-200 px-2 py-1.5 text-xs bg-white">
        <summary className="cursor-pointer text-gray-700">어떤 집이 해당하나요? (4종)</summary>
        <ul className="mt-2 space-y-1 text-gray-600 list-disc pl-4">
          {RATE_APPLY_CONDITIONS.map((c) => (
            <li key={c.label}><strong>{c.label}</strong>: {c.text}</li>
          ))}
        </ul>
        <p className="mt-2 text-gray-600">{RATE_APPLY_NO_FIELD} 이 계산기에는 아직 넣는 칸이 없습니다.</p>
      </details>
      <div className="mt-3 space-y-3">
        {RATE_APPLY_OPTIONS.map((opt) => {
          const count = specialHousesRateApply[opt.key]?.count ?? 0;
          return (
            <div key={opt.key} className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-center">
              <span className="text-sm text-gray-700">{opt.label}</span>
              <select
                aria-label={`${opt.label} 채수 (세율 산정 제외)`}
                value={count}
                onChange={(e) => onRateApplyEntryChange(opt.key, Number(e.target.value) || 0)}
                disabled={disabled}
                className={INPUT_CLASS}
              >
                {[0, 1, 2, 3].map((n) => (
                  <option key={n} value={n}>{n}채</option>
                ))}
              </select>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
