"use client";

import type { TransferResult } from "@/lib/transfer-tax";
import TransferNotices from "./TransferNotices";
import CopyButton from "@/components/CopyButton";

interface Props {
  result: TransferResult;
}

const hasShortRate = (r: TransferResult) => r.notes.some((n) => n === "short-term-60" || n === "short-term-70");
// 보유 2년 미만은 단기세율과 중과 중 큰 쪽을 낸다(§104⑨). 중과가 이겼으면 이름표도 중과로 적는다.
const heavyBeatShort = (r: TransferResult) => hasShortRate(r) && r.surchargeTax > 0 && r.baseTax > Math.floor(r.taxBase * r.appliedRate);

// R11: 본세 라벨에 사유 prefix (미등기/단기/중과 구분, 누진 일반은 R12 fix 후 정확 rate)
// R15: 비과세·양도차손은 baseTax 0인데 "(0%)" 만 보이면 사유 모호 → branch 별 명시 라벨
function formatBaseTaxLabel(result: TransferResult, lowered: string): string {
  if (result.branch === "single-house-exempt") return "본세 (비과세)";
  if (result.branch === "loss") return "본세 (양도차손)";
  const ratePct = (result.appliedRate * 100).toFixed(1).replace(/\.0$/, "");
  if (result.branch === "unregistered") return `본세 (미등기 ${ratePct}%)`;
  if (heavyBeatShort(result)) return "본세 (중과)";
  if (hasShortRate(result)) return `본세 (단기 ${ratePct}%)`;
  if (result.notes.includes("multi-heavy-applied")) return `본세 (중과 ${ratePct}%)`;
  if (result.notes.includes("multi-heavy-lowered")) return `본세 (낮춘 중과 ${ratePct}%${lowered})`;
  return `본세 (${ratePct}%)`;
}

const BRANCH_TEXT: Record<TransferResult["branch"], { color: string; label: string }> = {
  "empty": { color: "gray", label: "입력값이 부족합니다 (양도가액·취득가액 필요)" },
  "loss": { color: "gray", label: "양도차손 발생, 산출세액 0원" },
  "unregistered": { color: "red", label: "미등기 양도 — 70% 단일세율 적용" },
  "single-house-exempt": { color: "green", label: "1세대1주택 비과세 충족, 산출세액 0원" },
  "single-house-prorate": { color: "purple", label: "12억 초과 안분 + 표2 장특공" },
  "general": { color: "blue", label: "일반 양도소득세 (표1 장특공 + 누진세율)" },
};

// 안분 분기는 쓴 공제 표로 글을 고른다 (세션 531 B46 ① — table2 글은 e2e 가 붙잡음).
const PRORATE_LABEL: Record<TransferResult["appliedTable"], string> = {
  "table2": "12억 초과 안분 + 표2 장특공",
  "table1": "12억 초과 안분 + 표1 장특공",
  "none": "12억 초과 안분 (보유 3년 미만 · 장특공 없음)",
};

const APPLIED_TABLE_LABEL: Record<TransferResult["appliedTable"], string> = {
  "table1": "표1 (일반)", "table2": "표2 (1세대1주택)", "none": "장특공 미적용",
};

const COLOR_CLASS: Record<string, string> = {
  gray: "bg-gray-50 border-gray-200 text-gray-900",
  red: "bg-red-50 border-red-200 text-red-900",
  green: "bg-green-50 border-green-200 text-green-900",
  purple: "bg-purple-50 border-purple-200 text-purple-900",
  blue: "bg-blue-50 border-blue-200 text-blue-900",
};

const DECREE_PENDING = "낮춘 중과의 시행령 조건은 아직 정해지지 않음 (2026-12-27 확인)";

export default function TransferResultCard({ result }: Props) {
  const branchInfo = BRANCH_TEXT[result.branch];
  const empty = result.branch === "empty";
  const won = (n: number) => `${n.toLocaleString()}원`;
  // 낮춘 중과(§104⑧)는 시행령 조건이 아직 없어 두 세액을 나란히 보여 주고, 복사 글에도 둘 다 넣는다. 두 값이 같으면(둘 다 0원 등) 한 값으로.
  const cases = result.heavyFullRateTax === undefined || result.heavyFullRateTax === result.totalTax ? null : [
    { label: "시행령 조건에 맞으면", tax: result.totalTax },
    { label: "맞지 않으면", tax: result.heavyFullRateTax },
  ];
  const lowered = cases ? " · 조건에 맞을 때" : ""; // 표의 본세·중과 줄은 낮춘 쪽 값이다
  // 단기세율이 이겼으면 이 줄은 실제로 더해진 돈이 아니라 견준 값이다
  const surchargeLabel = hasShortRate(result) && !heavyBeatShort(result) ? "중과 가산분 (단기세율과 비교용)" : `중과로 늘어난 세금${lowered}`;
  const copyTax = cases
    ? `${cases.map((c) => `${c.label} ${won(c.tax)}`).join(" · ")}\n※ ${DECREE_PENDING}`
    : won(result.totalTax);
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4 sm:p-6 space-y-3" aria-live="polite">
      <div className={`rounded-md border px-3 py-2 text-sm ${COLOR_CLASS[branchInfo.color]}`}>
        <strong>분기:</strong> {result.branch === "single-house-prorate" ? PRORATE_LABEL[result.appliedTable] : branchInfo.label}
      </div>
      {!empty && (
        <>
          <table className="w-full text-sm">
            <tbody>
              <tr><td className="py-1.5 text-gray-600">양도차익</td><td className="py-1.5 text-right">{result.gain.toLocaleString()}원</td></tr>
              <tr><td className="py-1.5 text-gray-600">장기보유공제 ({APPLIED_TABLE_LABEL[result.appliedTable]})</td><td className="py-1.5 text-right">{result.longTermDeduction.toLocaleString()}원</td></tr>
              <tr><td className="py-1.5 text-gray-600">과세표준</td><td className="py-1.5 text-right">{result.taxBase.toLocaleString()}원</td></tr>
              <tr><td className="py-1.5 text-gray-600">{formatBaseTaxLabel(result, lowered)}</td><td className="py-1.5 text-right">{result.baseTax.toLocaleString()}원</td></tr>
              {/* R13: 단기+중과 동시 케이스 (#8) — surchargeTax 를 별도 행으로 표시 (단기세 적용 시에도 노출). 「가산세」는 신고를 늦게 낼 때 붙는 돈이라 쓰지 않는다 */}
              {result.surchargeTax > 0 && (
                <tr><td className="py-1.5 text-gray-600">{surchargeLabel}</td><td className="py-1.5 text-right">{result.surchargeTax.toLocaleString()}원</td></tr>
              )}
            </tbody>
          </table>
          <div className="rounded-md bg-blue-50 border border-blue-200 px-3 py-3 text-center">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-blue-700">산출세액 (지방소득세 별도 약 10%)</div>
              <CopyButton
                label="양도세 결과 복사"
                text={`[그집얼마] 양도세 산출세액: ${copyTax}\n※ 참고용 추정치입니다. 정확한 세액은 세무사 상담을 권장합니다.`}
              />
            </div>
            {cases ? (
              <>
                <dl className="mt-2 grid grid-cols-2 gap-2">
                  {cases.map((c) => (
                    <div key={c.label} className="rounded-md bg-white border border-blue-200 px-1 py-2">
                      <dt className="text-xs text-blue-700">{c.label}</dt>
                      <dd className="mt-1 text-base sm:text-2xl font-bold text-blue-900 whitespace-nowrap">{won(c.tax)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-blue-700">{DECREE_PENDING}</p>
              </>
            ) : (
              <div className="text-2xl font-bold text-blue-900 mt-1">{won(result.totalTax)}</div>
            )}
          </div>
          <TransferNotices notes={result.notes} />
        </>
      )}
    </section>
  );
}
