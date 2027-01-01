"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { installGuide, type InstallGuide } from "./install-device";
import { INSTALL_BAR_PATH } from "./install-path";
import { canPlaceIcon, showInstallPrompt, subscribeInstall } from "./install-signal";

// 안내 창은 처음 누를 때만 불러온다 — 모든 화면에 실리는 부품이라 첫 화면 짐을 늘리지 않으려고
const InstallGuideSheet = dynamic(() => import("./InstallGuideSheet"), { ssr: false });

/**
 * 계산기·자료실 화면 맨 아래에 늘 떠 있는 「바탕화면에 두기」 띠(세션 604 · 사장님 결정 — 닫기 단추 없음).
 * 휴대폰·태블릿에서만 보이고, 기기를 알기 전(서버 그림·첫 그리기)에는 그리지 않는다.
 * 띠 높이를 --install-bar-h 로 알려 주면 globals.css 가 바닥글·의견 단추·쪽지를 그만큼 올린다.
 * 방문 통계 띠나 비교 막대가 뜨면 globals.css 가 이 띠를 숨기고, 높이가 0 으로 재어져 나머지도 제자리로 간다.
 */
export default function InstallBar() {
  const pathname = usePathname();
  const canPlace = useSyncExternalStore(subscribeInstall, canPlaceIcon, () => false);
  const show = canPlace && INSTALL_BAR_PATH.test(pathname ?? "");
  const ref = useRef<HTMLElement>(null);
  const placeRef = useRef<HTMLButtonElement>(null);
  const [guide, setGuide] = useState<InstallGuide | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const bar = ref.current;
    if (!show || !bar) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty("--install-bar-h", `${bar.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--install-bar-h");
    };
  }, [show]);

  // 연 채로 다른 화면에 가거나 띠가 사라지면 닫는다 — 안 그러면 돌아왔을 때 누르지 않은 창이 저절로 열린다
  useEffect(() => () => setOpen(false), [show, pathname]);

  if (!show) return null;

  const place = async () => {
    if (await showInstallPrompt()) return;
    setGuide(installGuide());
    setOpen(true);
  };

  return (
    <>
      <section
        ref={ref}
        data-install-bar
        aria-label="바탕화면에 두기"
        className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-brand-orange bg-brand-orange-soft pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto flex max-w-3xl items-center gap-2.5 px-3.5 py-[9px]">
          <Image src="/icon-192.png" alt="" width={38} height={38} unoptimized className="shrink-0" />
          <p className="min-w-0 flex-1 break-keep text-[15px] font-bold leading-snug text-brand-navy">
            바탕화면에 두고 바로 열기
          </p>
          <button
            ref={placeRef}
            type="button"
            onClick={() => void place()}
            className="min-h-11 shrink-0 rounded-lg bg-brand-navy px-[18px] text-[15px] font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:ring-offset-2"
          >
            두기
          </button>
        </div>
      </section>
      {guide && (
        <InstallGuideSheet guide={guide} open={open} onOpenChange={setOpen} returnFocus={() => placeRef.current?.focus()} />
      )}
    </>
  );
}
