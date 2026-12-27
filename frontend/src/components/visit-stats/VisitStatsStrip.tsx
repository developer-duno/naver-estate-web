"use client";

import { useEffect, useId, useRef } from "react";
import VisitStatsForm from "./VisitStatsForm";
import { answerStats } from "@/lib/visit-stats/forget";

/**
 * 화면 맨 아래에 한 번 뜨는 동의 띠. 본문을 막지 않고 초점도 빼앗지 않는다.
 * 띠 높이를 --visit-strip-h 로 알려 주면 globals.css 가 의견 단추·비교 막대·쪽지를 그만큼 올린다(휴대폰 폭에서 의견 단추는 숨긴다).
 */
export default function VisitStatsStrip({ id }: { id: string }) {
  const headingId = useId();
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--visit-strip-h", `${strip.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--visit-strip-h");
    };
  }, []);

  return (
    <section
      ref={ref}
      data-visit-strip
      aria-labelledby={headingId}
      className="no-print fixed inset-x-0 bottom-0 z-40 flex max-h-[80dvh] [@media(max-height:500px)]:max-h-[55dvh] flex-col border-t-2 border-brand-orange bg-white shadow-lg"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-col px-4 pt-3.5 pb-4">
        <VisitStatsForm headingId={headingId} onAnswer={(answer, boxes) => answerStats(id, answer, boxes)} />
      </div>
    </section>
  );
}
