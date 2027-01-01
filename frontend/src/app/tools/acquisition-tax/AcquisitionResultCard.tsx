"use client";

import type { AcquisitionResult } from "@/lib/acquisition-tax";
import { fmt, pct } from "@/lib/acquisition-format";
import type { LawChangePhase } from "@/lib/law-change";
import { LawChangeTag } from "@/components/tools/LawChangeNote";
import AcquisitionNotices from "./AcquisitionNotices";
import CopyButton from "@/components/CopyButton";

interface Props {
  result: AcquisitionResult;
  /** 개정으로 달라진 감면액 옆에 붙는 꼬리표 글자 (없으면 안 그린다) */
  lawTag: string | null;
  lawPhase: LawChangePhase;
}

export default function AcquisitionResultCard({ result, lawTag, lawPhase }: Props) {
  if (result.branch === "empty") {
    return (
      <section
        role="status"
        aria-live="polite"
        className="rounded-lg border border-gray-200 bg-gray-50 p-6 text-center text-sm text-gray-500"
      >
        매매가를 입력하면 결과가 표시됩니다.
      </section>
    );
  }

  const { baseTax, exemption, ruralTax, educationTax, total, effectiveRate, usesAmendedRule } = result;
  const baseTaxAfter = baseTax - exemption;
  // 2026년 잔금분 안내는 그 신고가 끝날 무렵(큰 띠 단계)까지만 보인다
  const notes = lawPhase === "big" ? result.notes : result.notes.filter((key) => key !== "first-time-2026");

  return (
    <section role="status" aria-live="polite" className="rounded-lg border border-gray-200 bg-white p-4 sm:p-6 space-y-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Row label="본세 (감면 후)" value={fmt(baseTaxAfter)} />
        <Row label="감면액" value={exemption > 0 ? `−${fmt(exemption)}` : "−"} tag={usesAmendedRule ? lawTag : null} />
        <Row label="농어촌특별세" value={fmt(ruralTax)} />
        <Row label="지방교육세" value={fmt(educationTax)} />
      </dl>

      <div className="rounded-md bg-blue-50 border border-blue-200 px-4 py-3 flex items-baseline justify-between flex-wrap gap-2">
        <span className="text-sm text-blue-900">합계</span>
        <span className="text-2xl font-bold text-blue-900">{fmt(total)}원</span>
        <span className="text-xs text-blue-700">실효 {pct(effectiveRate)}</span>
        <CopyButton
          className="self-center"
          label="취득세 결과 복사"
          text={`[그집얼마] 취득세 합계: ${fmt(total)}원\n※ 참고용 추정치입니다. 정확한 세액은 세무사 상담을 권장합니다.`}
        />
      </div>

      <AcquisitionNotices notes={notes} exemption={exemption} />
    </section>
  );
}

function Row({ label, value, tag }: { label: string; value: string; tag?: string | null }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="flex flex-wrap items-center gap-1 text-xs text-gray-500">
        {label}
        {tag && <LawChangeTag label={tag} />}
      </dt>
      <dd className="text-sm font-semibold text-gray-900">{value}</dd>
    </div>
  );
}
