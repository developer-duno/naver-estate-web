import { useId } from "react";
import type { VisitItemText } from "@/lib/library/visit-note";
import { MEMO_MAX, type Mark } from "@/lib/library/visit-storage";
import { isMemoOpen } from "@/lib/library/visit-summary";

const CHOICES = [
  { s: "ok", label: "괜찮아요", on: "border-brand-navy bg-brand-navy text-white" },
  { s: "no", label: "걸려요", on: "border-brand-orange-text bg-brand-orange-text text-white" },
] as const;

interface Props {
  item: VisitItemText;
  mark: Mark | undefined;
  onPress: (s: "ok" | "no") => void;
  onMemo: (text: string) => void;
}

/** 수첩의 한 가지 — 제목 · 설명 · 단추 둘(다시 누르면 풀림) · 적는 칸(늘 적는 두 가지는 처음부터, 나머지는 「걸려요」일 때만) */
export default function VisitItem({ item, mark, onPress, onMemo }: Props) {
  const memoId = useId();
  return (
    <li className="border-t border-brand-line-soft py-4 first:border-t-0 first:pt-0 last:pb-0">
      <h3 className="text-base font-black text-brand-navy">
        {item.title}
        {item.first && (
          <span className="ml-2 inline-block rounded bg-brand-orange-soft px-1.5 py-0.5 text-xs font-bold text-brand-orange-text">
            먼저 볼 것
          </span>
        )}
      </h3>
      <p className="mt-1 text-sm leading-relaxed break-keep text-brand-muted">{item.desc}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {CHOICES.map(({ s, label, on }) => (
          <button
            key={s}
            type="button"
            aria-pressed={mark?.s === s}
            aria-label={`${item.title} ${label}`}
            onClick={() => onPress(s)}
            className={`min-h-11 rounded-lg border px-3 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2 ${
              mark?.s === s ? on : "border-brand-line bg-white text-brand-navy hover:bg-brand-bg"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {isMemoOpen(item, mark) && (
        <div className="mt-3">
          <label htmlFor={memoId} className="text-sm font-bold text-brand-navy">
            <span className="sr-only">{item.title} </span>
            {item.always ? "숫자나 들은 답을 적어요" : "무엇이 걸리나요?"}
          </label>
          <textarea
            id={memoId}
            rows={2}
            maxLength={MEMO_MAX}
            value={mark?.t ?? ""}
            onChange={(e) => onMemo(e.target.value)}
            className="mt-1.5 block w-full rounded-lg border border-brand-line bg-white px-3 py-2 text-base text-brand-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy"
          />
        </div>
      )}
    </li>
  );
}
