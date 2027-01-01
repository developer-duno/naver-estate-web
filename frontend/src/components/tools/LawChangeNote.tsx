import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatKoreanDate, type LawChange, type LawChangePhase } from "@/lib/law-change";

/**
 * 「이번에 바뀌었습니다」 띠(세션 603) — big 은 펼친 파란 상자, small 은 접힌 회색 한 줄, off 는 그리지 않는다.
 * 훅이 없어 첫 HTML 에 글이 다 들어간다(접혀 있어도). 접는 줄 모양은 ToolNotesFold 와 같다.
 */
export default function LawChangeNote({ change, phase }: { change: LawChange; phase: LawChangePhase }) {
  if (phase === "off") return null;

  const body = (
    <>
      <ul className="mt-1 list-disc pl-5 leading-relaxed">
        {change.points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <p className="mt-2 text-xs">
        계산기 고친 날 {formatKoreanDate(change.appliedDate)} · 근거 {change.basis}
      </p>
      {change.href && (
        <Link href={change.href.path} className="-mb-2 inline-flex min-h-11 items-center font-semibold underline">
          {change.href.label}
        </Link>
      )}
    </>
  );

  if (phase === "big") {
    return (
      <div
        role="note"
        className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-left text-sm text-blue-900 break-keep"
      >
        <p className="font-semibold">{change.title}</p>
        {body}
      </div>
    );
  }

  return (
    <div role="note" className="rounded-lg border border-gray-200 bg-gray-50 px-4 text-left text-sm text-gray-600 break-keep">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-bold text-gray-700 [&::-webkit-details-marker]:hidden">
          <span>{change.smallTitle}</span>
          <span aria-hidden className="transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="pb-3">{body}</div>
      </details>
    </div>
  );
}

/** 바뀐 값 이름 옆의 작은 꼬리표 — 글자는 자료의 tagLabel 을 받아 그대로 그린다 */
export function LawChangeTag({ label }: { label: string }) {
  return (
    <Badge variant="outline" className="-my-0.5 align-middle">
      {label}
    </Badge>
  );
}
