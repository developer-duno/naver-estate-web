import Link from "next/link";
import type { LibraryEntry } from "@/lib/library/registry";

/** 자료 하나에 붙이는 우리 화면 — 자료실 카드 아래와 자료 맨 끝이 같이 쓴다 */
export default function NextScreen({ next }: { next: LibraryEntry["next"] }) {
  return (
    <>
      <h3 className="text-base font-black text-brand-navy">{next.title}</h3>
      <p className="mt-1 text-sm text-brand-muted">{next.desc}</p>
      <Link
        href={next.href}
        className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-brand-orange-text underline underline-offset-4"
      >
        {next.label}
      </Link>
    </>
  );
}
