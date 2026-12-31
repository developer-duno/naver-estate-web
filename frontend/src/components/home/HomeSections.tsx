import type { ReactNode } from "react";
import HomeToolCards, { type ToolCard } from "@/components/HomeToolCards";
import HomeLoanPanel from "./HomeLoanPanel";
import HomeRegionLinks from "./HomeRegionLinks";
import HomeRegionTrend from "./HomeRegionTrend";
import HomeGuide from "./HomeGuide";
import HomeHero from "./HomeHero";

/** 대기 화면에서 지역 시세 카드 자리 — 실제 카드의 로딩 상태와 같은 모양(브라우저 저장소·요청 0) */
function TrendPlaceholder() {
  return (
    <section aria-labelledby="home-trend" className="rounded-2xl bg-brand-navy p-5 text-white sm:p-7">
      <h2 id="home-trend" className="text-[19px] font-black sm:text-xl">지역 시세 흐름</h2>
      <p className="mt-1 text-[13px] text-brand-on-navy-muted">한국부동산원 주택가격동향 · 최근 24개월 · 중위 매매가</p>
      <div className="mt-4 h-11" aria-hidden />
      <div className="mt-4 flex h-[180px] items-center justify-center text-sm text-brand-on-navy-muted">불러오는 중...</div>
      <p className="mt-2 text-xs text-brand-on-navy-muted">출처: 한국부동산원 주택가격동향</p>
    </section>
  );
}

/**
 * 홈 빈 화면(검색어 없음) 칸 묶음(세션 508) — Suspense 대기 화면(정적 프리렌더 = 봇이 받는 첫 HTML)과
 * SearchExperience renderEmpty 가 **같은 컴포넌트**를 그린다(모양이 같아 깜빡임 없음).
 * interactive=false(대기 화면)면 브라우저 저장소·세션·요청을 쓰는 칸(지역 시세 차트)은 자리만 둔다.
 * 즐겨찾기는 세션 509 부터 검색 상자(HomeSearchBox — 대화형 판만) 안에 있다.
 * news = 서버가 그려 넘긴 「부동산 새 소식」 칸(세션 582 · 두 판이 같은 것을 같은 자리에 · 못 받으면 아무것도 안 그림).
 * libraryCard = 자료실 수첩이 열렸을 때만 서버가 넘기는 「계산기 모음」 끝 칸(세션 600).
 * 머리(HomeHero · h1)도 세션 525 부터 여기 맨 위 — 대기 화면(첫 HTML)에 그대로 들어가고, 검색 결과 화면엔 안 그려진다(h1 하나).
 */
export default function HomeSections({
  search,
  interactive,
  news,
  libraryCard,
}: {
  search: ReactNode;
  interactive: boolean;
  news?: ReactNode;
  libraryCard?: ToolCard;
}) {
  return (
    <>
      <HomeHero />
      <div className="bg-brand-navy text-white">
        <div className="mx-auto max-w-[1160px] px-4 pb-[88px] sm:px-6 sm:pb-[120px]">{search}</div>
      </div>
      <div className="mx-auto flex max-w-[1160px] flex-col gap-10 px-4 sm:gap-14 sm:px-6">
        <div className="-mt-16 sm:-mt-[72px]">
          <HomeLoanPanel />
        </div>
        {news}
        <HomeRegionLinks />
        {interactive ? <HomeRegionTrend /> : <TrendPlaceholder />}
        <HomeToolCards libraryCard={libraryCard} />
        <HomeGuide />
      </div>
    </>
  );
}
