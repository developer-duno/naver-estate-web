"use client";

import { useState } from "react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { KAKAO, type InstallGuide } from "./install-device";

const buttonCls =
  "flex min-h-12 w-full items-center justify-center rounded-xl px-4 text-base font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-orange focus-visible:ring-offset-2";
const mainCls = `${buttonCls} bg-brand-navy text-white`;
const subCls = `${buttonCls} bg-brand-bg text-brand-navy`;
const textCls = "mt-3 break-keep text-base leading-relaxed text-brand-navy";

interface Props {
  guide: InstallGuide;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 닫힌 뒤 초점을 「두기」로 돌려준다 — 여는 단추가 창 밖에 있어 창이 스스로 못 찾는다 */
  returnFocus: () => void;
}

/** 휴대폰이 설치 창을 못 띄울 때 여는 안내 — 아이폰 방법 · 앱 안 · 그 밖의 안드로이드 */
export default function InstallGuideSheet({ guide, open, onOpenChange, returnFocus }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        onCloseAutoFocus={returnFocus}
        className="mx-auto max-h-[85svh] max-w-lg gap-0 overflow-y-auto rounded-t-3xl px-5 pt-7 pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
      >
        <SheetTitle className="break-keep text-xl font-black text-brand-navy">
          {guide.kind === "inapp" ? `${guide.app} 안에서는 둘 수 없습니다` : "바탕화면에 두는 방법"}
        </SheetTitle>
        {guide.kind === "inapp" ? (
          <InAppBody app={guide.app} />
        ) : (
          <>
            <SheetDescription asChild className={textCls}>
              <div>
                {guide.kind === "ios" ? (
                  <ol className="list-decimal space-y-1 pl-6">
                    {/* 애플 도움말: 기본 배치에서는 공유가 iOS 26 「더 보기」(점 세 개) · iOS 27 「페이지 메뉴」(줄 세 개) 안에 있다 */}
                    <li>
                      공유 단추를 누르세요. 네모에서 화살표가 올라가는 그림입니다. 안 보이면 점 세 개(…)나 줄 세 개 단추를 누른 뒤
                      「공유」를 누르세요.
                    </li>
                    <li>「홈 화면에 추가」를 누르세요.</li>
                    <li>오른쪽 위 「추가」를 누르세요.</li>
                  </ol>
                ) : (
                  <p>브라우저 메뉴에서 「홈 화면에 추가」를 눌러 주세요.</p>
                )}
                {/* 둔 것을 저장하지 않아 이미 둔 사람에게도 이 창이 열린다 · 이름 = manifest 의 short_name */}
                <p className="mt-3">이미 두셨다면 바탕화면의 「그집얼마」 아이콘을 눌러 주세요.</p>
              </div>
            </SheetDescription>
            <SheetClose className={`mt-6 ${mainCls}`}>알겠습니다</SheetClose>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/**
 * 앱 안 화면 — 카카오톡만 바깥 브라우저를 여는 주소가 알려져 있다(카카오 공식 글에는 없어 안 열릴 수 있다 → 누른 뒤 「주소 복사」가 나온다).
 * 다른 앱은 여는 길을 확인하지 못해 「주소 복사」부터 보인다.
 */
function InAppBody({ app }: { app: string }) {
  const [tried, setTried] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const url = window.location.href;
  const canOpen = app === KAKAO;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <SheetDescription className={textCls}>크롬이나 사파리로 열면 바탕화면에 둘 수 있습니다.</SheetDescription>
      <div className="mt-6 space-y-2">
        {canOpen && (
          <a
            href={`kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`}
            onClick={() => setTried(true)}
            className={mainCls}
          >
            다른 브라우저로 열기
          </a>
        )}
        {(!canOpen || tried) && (
          <button type="button" onClick={() => void copy()} className={canOpen ? subCls : mainCls}>
            주소 복사
          </button>
        )}
        <div role="status" className="break-keep text-sm text-brand-muted">
          {copied === true && "주소를 복사했습니다. 크롬이나 사파리에 붙여 넣어 주세요."}
          {copied === false && (
            <>
              복사하지 못했습니다. 아래 주소를 길게 눌러 복사해 주세요.
              <span className="mt-1 block select-all break-all text-brand-navy">{url}</span>
            </>
          )}
        </div>
        <SheetClose className={subCls}>닫기</SheetClose>
      </div>
    </>
  );
}
