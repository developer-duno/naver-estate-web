import Link from "next/link";
import { openLibrary } from "@/lib/library/registry";

const linkClass = "inline-flex min-h-11 items-center rounded-lg px-3.5 text-sm font-black";

/** 자료 맨 위 번호 줄 — 머리말 바로 아래에 붙어 따라온다. 열린 번호만 그린다 */
export default function NumberNav({ current }: { current: string }) {
  return (
    <nav aria-label="자료 번호" className="no-print sticky top-14 z-30 border-t border-white/15 bg-brand-navy text-white">
      <ul className="mx-auto flex max-w-5xl gap-1.5 overflow-x-auto px-4 py-1.5">
        <li className="shrink-0">
          <Link href="/library" className={`${linkClass} bg-white text-brand-navy`}>자료실</Link>
        </li>
        {openLibrary().map((x, i) => (
          <li key={x.id} className="shrink-0">
            <Link
              href={x.path}
              aria-current={x.id === current ? "page" : undefined}
              className={`${linkClass} ${x.id === current ? "bg-brand-orange text-brand-navy" : "bg-white/15 text-white"}`}
            >
              {i + 1} {x.short}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
