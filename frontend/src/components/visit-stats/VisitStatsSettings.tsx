"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { visitStatsId } from "@/lib/visit-stats/consent";

// 창은 처음 누를 때만 불러온다 — 바닥글은 모든 화면에 실린다(OpinionButton 과 같은 꼴)
const VisitStatsDialog = dynamic(() => import("./VisitStatsDialog"), { ssr: false });

/** 바닥글 「방문 통계 설정」 — 스위치가 없으면 그리지 않는다(세션 584) */
export default function VisitStatsSettings() {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const id = visitStatsId();
  if (!id) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="text-white hover:text-brand-orange hover:underline"
      >
        방문 통계 설정
      </button>
      {mounted && <VisitStatsDialog id={id} open={open} onOpenChange={setOpen} />}
    </>
  );
}
