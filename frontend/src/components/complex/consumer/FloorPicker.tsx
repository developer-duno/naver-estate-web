"use client";

import { useState } from "react";

const BOX = "h-11 rounded-[10px] border border-brand-line bg-white text-center text-base font-bold text-brand-navy";

/** 층 고르기 — 단추 둘과 숫자 칸으로 1층~꼭대기 모든 층에 간다(그림 속 층은 탭에 넣지 않는다) */
export default function FloorPicker({ label, floor, top, onPick }: {
  label: string; floor: number; top: number; onPick: (floor: number) => void;
}) {
  // 다 적기 전(「25」의 「2」)에 건물이 바뀌지 않게 — 칸을 떠나거나 Enter 를 눌러야 고른다
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const n = Number.parseInt(draft ?? "", 10);
    setDraft(null);
    if (!Number.isNaN(n)) onPick(n);
  };
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-2" data-testid="consumer-floor-picker">
      <b className="text-sm text-brand-navy">{label}</b>
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label="한 층 아래" disabled={floor <= 1} onClick={() => onPick(floor - 1)} className={`${BOX} w-11 disabled:opacity-40`}>−</button>
        <input
          inputMode="numeric" aria-label="층 번호" value={draft ?? String(floor)} className={`${BOX} w-14`}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") commit(); }}
        />
        <span className="text-xs text-brand-muted">층</span>
        <button type="button" aria-label="한 층 위" disabled={floor >= top} onClick={() => onPick(floor + 1)} className={`${BOX} w-11 disabled:opacity-40`}>+</button>
      </div>
    </div>
  );
}
