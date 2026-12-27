"use client";

import { Suspense, useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import VisitStatsStrip from "./VisitStatsStrip";
import { useConsent, visitStatsId } from "@/lib/visit-stats/consent";
import { sendPendingForgets } from "@/lib/visit-stats/forget";
import { isExcluded } from "@/lib/visit-stats/screen";
import { onCalculatorInput, onScreen } from "@/lib/visit-stats/track";

/** 방문 통계 — 스위치(NEXT_PUBLIC_GA_ID)가 없으면 아무것도 그리지 않고 아무 일도 하지 않는다(세션 584) */
export default function VisitStats() {
  const id = visitStatsId();
  return id ? <VisitStatsOn id={id} /> : null;
}

function VisitStatsOn({ id }: { id: string }) {
  const pathname = usePathname();
  const consent = useConsent();

  // 지난번에 실패한 삭제 요청을 다시 보낸다
  useEffect(() => {
    void sendPendingForgets();
  }, []);

  return (
    <>
      <Suspense fallback={null}>
        <ScreenTracker id={id} />
      </Suspense>
      {consent === null && !isExcluded(pathname) && <VisitStatsStrip id={id} />}
    </>
  );
}

function ScreenTracker({ id }: { id: string }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const consent = useConsent();
  const agreed = consent === undefined ? undefined : consent?.answer === "agree";

  useEffect(() => {
    if (agreed !== undefined) onScreen(id, pathname, search, agreed);
  }, [id, pathname, search, agreed]);

  useEffect(() => {
    const onInput = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("#main-content")) onCalculatorInput(pathname);
    };
    document.addEventListener("input", onInput);
    return () => document.removeEventListener("input", onInput);
  }, [pathname]);

  return null;
}
