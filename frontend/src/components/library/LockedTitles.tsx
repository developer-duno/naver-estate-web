import { VISIT_LOCKED, VISIT_LOCKED_NOTE } from "@/lib/library/visit-note";

/** 뒤 스무 가지 — 제목만(단추·설명 없음). 서버가 그린다 */
export default function LockedTitles() {
  const total = VISIT_LOCKED.reduce((n, g) => n + g.items.length, 0);
  return (
    <section aria-labelledby="visit-locked" className="rounded-2xl border border-dashed border-brand-muted p-[18px] sm:p-6">
      <h2 id="visit-locked" className="text-lg font-black tracking-tight text-brand-navy">여기부터 {total}가지</h2>
      <p className="mt-1 text-sm font-bold text-brand-navy">{VISIT_LOCKED_NOTE}</p>
      {VISIT_LOCKED.map((g) => (
        <div key={g.name} className="mt-4 border-t border-brand-line pt-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-sm font-black text-brand-navy">{g.name}</h3>
            <span className="text-sm text-brand-muted">{g.items.length}가지</span>
          </div>
          <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm text-brand-muted">
            {g.items.map((it) => (
              <li key={it.id}>{it.title}</li>
            ))}
          </ul>
        </div>
      ))}
      <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-brand-line pt-4">
        <h3 className="text-sm font-black text-brand-navy">종이로 쓰기</h3>
        <span className="text-sm text-brand-muted">A4 두 쪽 PDF</span>
      </div>
    </section>
  );
}
