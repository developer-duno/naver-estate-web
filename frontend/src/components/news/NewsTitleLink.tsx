import type { ReactNode } from "react";
import Link from "next/link";

/** 새 소식 링크 — 우리 장(`/news/<id>`)은 그대로, 정부 원문은 새 창 + ↗ */
export default function NewsTitleLink({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  if (href.startsWith("/")) {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      <span aria-hidden="true"> ↗</span>
      <span className="sr-only"> (정부 원문 · 새 창)</span>
    </a>
  );
}
