"use client";

import { useEffect, useRef, useState } from "react";
import BrandCard from "@/components/brand/BrandCard";
import type { VisitItemText } from "@/lib/library/visit-note";
import type { VisitState } from "@/lib/library/visit-storage";
import { countStatus, homeName, NO_HOME_TEXT, seenHomes, statusOf, visitText } from "@/lib/library/visit-summary";

export const COMPARE_ID = "visit-compare";
/** 「정말 지울까요?」가 떠 있는 시간 */
export const CONFIRM_MS = 4000;

const btnClass =
  "min-h-11 rounded-lg border px-2 text-sm font-bold break-keep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy";
const cellClass = "border-t border-brand-line-soft px-1.5 py-2.5 align-top [overflow-wrap:anywhere]";

interface Props {
  state: VisitState;
  items: readonly VisitItemText[];
  onClear: () => void;
}

/** 본 집을 나란히 견주는 표 · 글만 복사하기(막힌 브라우저면 글을 골라 둔다) · 두 번 눌러야 지워지는 모두 지우기 */
export default function VisitCompare({ state, items, onClear }: Props) {
  const homes = seenHomes(state, items);
  const [copy, setCopy] = useState<{ ok: boolean } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const textRef = useRef<HTMLPreElement>(null);

  // 복사가 막히면 글을 화면에 펴고 통째로 골라 둔다(누를 때마다 새 값이라 다시 눌러도 다시 고른다)
  useEffect(() => {
    if (copy && !copy.ok && textRef.current) window.getSelection()?.selectAllChildren(textRef.current);
  }, [copy]);

  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), CONFIRM_MS);
    return () => clearTimeout(t);
  }, [confirming]);

  const onCopy = async () => {
    let ok = true;
    try {
      await navigator.clipboard.writeText(visitText(state, items));
    } catch {
      ok = false;
    }
    setCopy({ ok });
  };

  const onDelete = () => {
    if (confirming) {
      onClear();
      setCopy(null);
    }
    setConfirming(!confirming);
  };

  return (
    <BrandCard as="section" id={COMPARE_ID} aria-labelledby="visit-compare-title" className="scroll-mt-32 p-[18px] sm:p-6">
      <h2 id="visit-compare-title" className="text-lg font-black tracking-tight text-brand-navy">
        본 집을 나란히
      </h2>
      {homes.length === 0 ? (
        <p className="mt-2 text-sm text-brand-muted">{NO_HOME_TEXT}</p>
      ) : (
        <table className="mt-3 w-full table-fixed text-left text-sm text-brand-navy">
          <thead>
            <tr>
              <th scope="col" className="px-1.5 py-2 align-top font-bold text-brand-muted">볼 것</th>
              {homes.map((h) => (
                <th key={h} scope="col" className="px-1.5 py-2 align-top font-black [overflow-wrap:anywhere]">
                  {homeName(state, h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id}>
                <th scope="row" className={`${cellClass} font-bold`}>{it.title}</th>
                {homes.map((h) => {
                  const status = statusOf(it, state.homes[h].marks[it.id]);
                  const tone =
                    status === "걸림" ? "font-bold text-brand-orange-text" : status === "안 봄" ? "text-brand-muted" : "";
                  return <td key={h} className={`${cellClass} ${tone}`}>{status}</td>;
                })}
              </tr>
            ))}
            <tr>
              <th scope="row" className={`${cellClass} font-black`}>모두 걸리는 것</th>
              {homes.map((h) => (
                <td key={h} className={`${cellClass} font-black`}>{countStatus(state, h, items, "걸림")}</td>
              ))}
            </tr>
          </tbody>
        </table>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" onClick={onCopy} className={`${btnClass} border-brand-line bg-white text-brand-navy hover:bg-brand-bg`}>
          글만 복사하기
        </button>
        <button
          type="button"
          onClick={onDelete}
          className={`${btnClass} ${
            confirming
              ? "border-brand-orange-text bg-brand-orange-text text-white"
              : "border-brand-line bg-white text-brand-navy hover:bg-brand-bg"
          }`}
        >
          {confirming ? "정말 지울까요? 한 번 더" : "모두 지우기"}
        </button>
      </div>
      <p role="status" aria-live="polite" className="mt-2 text-sm text-brand-muted empty:hidden">
        {copy && (copy.ok ? "복사했어요. 문자나 메모장에 붙여 넣으세요." : "글을 골라 두었어요. 길게 눌러 복사하세요.")}
      </p>
      {copy && !copy.ok && (
        <pre ref={textRef} className="mt-2 whitespace-pre-wrap rounded-lg bg-brand-bg p-3 font-sans text-sm text-brand-navy">
          {visitText(state, items)}
        </pre>
      )}
    </BrandCard>
  );
}
