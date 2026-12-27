"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

/** 새 소식을 못 받았을 때 「다시 시도」 — 지금 주소를 서버에서 다시 그린다(실패한 답은 저장되지 않아 바로 새로 받는다) */
export default function NewsRetryButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
      className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-brand-navy px-5 text-sm font-bold text-white hover:bg-brand-navy/90 disabled:opacity-60"
    >
      {pending ? "불러오는 중..." : "다시 시도"}
    </button>
  );
}
