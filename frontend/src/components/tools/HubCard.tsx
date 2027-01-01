import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import BrandCard from "@/components/brand/BrandCard";
import type { LibraryEntry } from "@/lib/library/registry";

/** 계산기 모음 한 화면의 흰 카드 — 제목 줄 + 내용 */
export default function HubCard({ id, title, note, children }: { id: string; title: string; note?: string; children: ReactNode }) {
  return (
    <BrandCard as="section" aria-labelledby={id} className="p-4 sm:p-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id={id} className="text-lg font-black text-brand-navy">{title}</h2>
        {note && <span className="text-[13px] text-brand-muted">{note}</span>}
      </div>
      {children}
    </BrandCard>
  );
}

const rowCls = "flex min-h-14 items-center gap-3 rounded-xl py-2 hover:bg-brand-bg";

function RowBody({ mark, markCls, title, desc }: { mark: ReactNode; markCls: string; title: string; desc: string }) {
  return (
    <>
      <span aria-hidden className={`flex size-11 shrink-0 items-center justify-center rounded-[10px] font-black ${markCls}`}>
        {mark}
      </span>
      <span className="min-w-0 flex-1 break-keep">
        <span className="block text-[15px] font-bold text-brand-navy">{title}</span>
        <span className="block text-[13px] text-brand-muted">{desc}</span>
      </span>
      <span aria-hidden className="shrink-0 text-brand-muted">›</span>
    </>
  );
}

/** 열린 자료만 차례대로 — 쇼츠가 있는 자료는 바로 아래에 쇼츠 줄 */
export function HubLibraryCard({ items }: { items: readonly LibraryEntry[] }) {
  return (
    <HubCard id="tools-library" title="자료실" note={items.some((x) => x.video) ? "영상과 함께 보는 자료" : undefined}>
      <ul>
        {items.map((x, i) => (
          <Fragment key={x.id}>
            <li>
              <Link href={x.path} className={rowCls}>
                <RowBody mark={i + 1} markCls="bg-brand-orange-soft text-brand-orange-text" title={x.title} desc={x.homeDesc} />
              </Link>
            </li>
            {x.video && (
              <li>
                <a href={x.video.url} target="_blank" rel="noopener noreferrer" className={rowCls}>
                  <RowBody mark="▶" markCls="bg-brand-navy text-white" title={x.video.title} desc="유튜브로 열립니다" />
                  <span className="sr-only">(새 창)</span>
                </a>
              </li>
            )}
          </Fragment>
        ))}
      </ul>
    </HubCard>
  );
}
