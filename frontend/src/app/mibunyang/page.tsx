"use client";

import { useCallback, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { getMbApartments, getMbUnsold, getMbRegions, getMbTrades, getMbPresale, getMbCompetition, getMbOfficetelRental } from "@/lib/api";
import MbRegionSelector from "@/components/mb/MbRegionSelector";
import { SkeletonPage } from "@/components/Skeleton";
import { PAGE_SIZE } from "@/lib/constants";
import { useMbCompare } from "@/hooks/useMbCompare";
import { useMbFavorites } from "@/hooks/useMbFavorites";
import { useMbViewMode } from "@/hooks/useMbViewMode";
import { useMbSearchHistory } from "@/hooks/useMbSearchHistory";
import { useMbCompareHistory } from "@/hooks/useMbCompareHistory";
import { useMbCompareBookmarks } from "@/hooks/useMbCompareBookmarks";
import MbCompareFloatingBar from "@/components/mb/MbCompareFloatingBar";
import MbSearchHistory from "@/components/mb/MbSearchHistory";
import MbCompareHistory from "@/components/mb/MbCompareHistory";
import MbFavoritesTab from "@/components/mb/MbFavoritesTab";
import MbApartmentsTab from "@/components/mb/MbApartmentsTab";
import MbUnsoldTab from "@/components/mb/MbUnsoldTab";
import MbRegionsTab from "@/components/mb/MbRegionsTab";
import MbTradesTab from "@/components/mb/MbTradesTab";
import MbPresaleTab, { PRESALE_SEGMENTS, type PresaleSegment } from "@/components/mb/MbPresaleTab";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { MB_APT_SORT_OPTIONS, MB_TRADE_SORT_OPTIONS } from "@/lib/mb-sort-options";
import type { MbSearchHistoryItem, MbCompareHistoryItem, MbCompareBookmarkItem } from "@/lib/storage";

const TABS = [
  { key: "presale", label: "분양" },
  { key: "apartments", label: "미분양 단지" },
  { key: "unsold", label: "미분양만" },
  { key: "regions", label: "지역 통계" },
  { key: "trades", label: "실거래" },
  { key: "favorites", label: "즐겨찾기" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

const SEGMENT_KEYS = PRESALE_SEGMENTS.map((s) => s.key) as PresaleSegment[];

export default function MibunyangPage() {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <MibunyangContent />
    </Suspense>
  );
}

function MibunyangContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const compare = useMbCompare();
  const { favorites, toggle: toggleFavorite } = useMbFavorites();
  // 세션351 근본수정: viewMode 를 이 페이지가 단일 소유하고 자식 3곳(MbApartmentsTab·
  // MbPresaleTab·MbUnsoldTab)에 props 로 내려준다. 예전엔 각 자식이 useMbViewMode() 를
  // 독립 호출해 서로 다른 React state 인스턴스를 가졌다 — 자식이 지도 모드로 판정해
  // naver.maps.Map 을 생성하는 순간에도 이 페이지의 isFullscreenMap(풀스크린 높이 클래스)
  // 판정은 아직 이전 값일 수 있어, 지도 컨테이너가 0~1px 인 채로 생성되는 레이스가 있었다
  // (idle 트리거로 재계산은 강제했으나 애초에 풀스크린 클래스 자체가 안 붙는 경우는
  // 못 고쳤음 — 라이브 재현으로 확인). 단일 소유로 이 레이스 자체를 제거.
  const { viewMode, setViewMode } = useMbViewMode();
  const { history: mbHistory, add: addMbHistory, remove: removeMbHistory, clear: clearMbHistory } = useMbSearchHistory();
  const { history: compareHistory, remove: removeCompareHistory, clear: clearCompareHistory } = useMbCompareHistory();
  const { bookmarks: compareBookmarks, remove: removeCompareBookmark, clear: clearCompareBookmarks } = useMbCompareBookmarks();

  const handleCompareSelect = useCallback(
    (item: MbCompareHistoryItem | MbCompareBookmarkItem) => {
      router.push(`/mibunyang/compare?ids=${item.ids.join(",")}`);
    },
    [router],
  );

  const region = searchParams.get("region") ?? "";
  const gu = searchParams.get("gu") ?? "";
  const tab = (searchParams.get("tab") as TabKey) || "presale";
  const page = Number(searchParams.get("page")) || 1;
  const rawSort = searchParams.get("sort_by") ?? "";
  // 단지 목록 두 탭에서 고르기에 없는 값(옛 주소의 unsold_rate_desc 등)은 기본 정렬로 — 고르기 글자와 실제 차례를 맞춘다
  const sortBy = (tab === "apartments" || tab === "unsold") && !MB_APT_SORT_OPTIONS.some((o) => o.v === rawSort) ? "" : rawSort;
  const keyword = searchParams.get("q") ?? "";
  const segRaw = searchParams.get("seg") as PresaleSegment | null;
  const segment: PresaleSegment = segRaw && SEGMENT_KEYS.includes(segRaw) ? segRaw : "private";

  useEffect(() => {
    document.title = region
      ? `미분양 현황 - ${region} | 아파트·오피스텔`
      : "미분양 현황 | 아파트·오피스텔";
  }, [region]);

  const updateParams = useCallback(
    (updates: Record<string, string | undefined>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(updates)) {
        if (v) params.set(k, v);
        else params.delete(k);
      }
      router.replace(`/mibunyang?${params}`, { scroll: false });
    },
    [router, searchParams],
  );

  const handleSearch = useCallback(
    (r: string, g?: string, kw?: string) => {
      addMbHistory({ region: r, gu: g, keyword: kw });
      const params = new URLSearchParams();
      params.set("region", r);
      if (g) params.set("gu", g);
      params.set("tab", tab);
      params.set("page", "1");
      if (sortBy) params.set("sort_by", sortBy);
      if (kw) params.set("q", kw);
      router.replace(`/mibunyang?${params}`, { scroll: false });
    },
    [router, tab, sortBy, addMbHistory],
  );

  const handleMbHistorySelect = useCallback(
    (item: MbSearchHistoryItem) => {
      handleSearch(item.region, item.gu, item.keyword);
    },
    [handleSearch],
  );

  const handleTabChange = useCallback(
    (t: TabKey) => {
      const updates: Record<string, string | undefined> = { tab: t, page: "1" };
      if (t === "regions" || t === "trades") {
        updates.q = undefined;
      }
      // 탭별 BE 정렬 Literal 이 달라 다른 탭의 정렬값이 그대로 전달되면 422 → 목록 전체 에러.
      // 대상 탭에서 유효하지 않으면 리셋. 유효값 SSOT = lib/mb-sort-options.ts (BE 짝꿍 주석 그쪽).
      // 정렬을 안 쓰는 탭(favorites·regions)으로의 이동은 보존 — 둘러보고 돌아와도 정렬 유지.
      // 분양 탭은 세그먼트별 정렬셋이 다시 갈리므로(민간/공공=presale, 분양결과=competition)
      // 무조건 리셋해 422 차단 (세그먼트 전환 시 handleSegmentChange 도 동일).
      const APT_SORTS = MB_APT_SORT_OPTIONS.map((o) => o.v);
      const TRADE_SORTS = MB_TRADE_SORT_OPTIONS.map((o) => o.v);
      if (t === "presale") {
        updates.sort_by = undefined;
      } else {
        const validSorts = t === "trades" ? TRADE_SORTS : (t === "apartments" || t === "unsold") ? APT_SORTS : null;
        // 주소에 남은 값으로 판정한다 — 거른 sortBy 로 보면 옛 값이 다음 탭까지 따라가 422
        if (rawSort && validSorts && !validSorts.includes(rawSort)) {
          updates.sort_by = undefined;
        }
      }
      updateParams(updates);
    },
    [rawSort, updateParams],
  );

  const handleSegmentChange = useCallback(
    (seg: PresaleSegment) => {
      // 세그먼트 전환 시 정렬 리셋 — 민간/공공(presale)과 분양결과(competition)의 BE 정렬
      // Literal 이 달라 그대로 전달되면 422. 페이지도 1로.
      updateParams({ seg, sort_by: undefined, page: "1" });
    },
    [updateParams],
  );

  const handleSortChange = useCallback(
    (newSort: string) => updateParams({ sort_by: newSort || undefined, page: "1" }),
    [updateParams],
  );

  const handlePageChange = useCallback(
    (p: number) => updateParams({ page: String(p) }),
    [updateParams],
  );

  const hasRegion = region.length >= 2;

  // 지도뷰 풀스크린 여부 — 지도 있는 탭(presale/apartments/unsold) + 지도모드일 때만 max-w 해제.
  const MAP_TABS = ["presale", "apartments", "unsold"] as const;
  const isFullscreenMap = viewMode === "map" && MAP_TABS.includes(tab as typeof MAP_TABS[number]);

  const apartmentsQuery = useQuery({
    queryKey: queryKeys.mb.apartments(region, gu || undefined, page, sortBy || undefined, keyword || undefined),
    queryFn: () => getMbApartments(region, gu || undefined, page, PAGE_SIZE, sortBy || undefined, keyword || undefined),
    enabled: hasRegion && tab === "apartments",
    placeholderData: keepPreviousData,
  });

  const unsoldQuery = useQuery({
    queryKey: queryKeys.mb.unsold(region, gu || undefined, page, sortBy || undefined, keyword || undefined),
    queryFn: () => getMbUnsold(region, gu || undefined, page, PAGE_SIZE, sortBy || undefined, keyword || undefined),
    enabled: hasRegion && tab === "unsold",
    placeholderData: keepPreviousData,
  });

  const regionsQuery = useQuery({
    queryKey: queryKeys.mb.regions(region, gu || undefined),
    queryFn: () => getMbRegions(region, gu || undefined),
    enabled: hasRegion && tab === "regions",
    placeholderData: keepPreviousData,
  });

  const tradesQuery = useQuery({
    queryKey: queryKeys.mb.trades(region, gu || undefined, undefined, page, sortBy || undefined),
    queryFn: () => getMbTrades(region, gu || undefined, undefined, page, PAGE_SIZE, sortBy || undefined),
    enabled: hasRegion && tab === "trades",
    placeholderData: keepPreviousData,
  });

  // 분양 탭 — region 선택적(전국 조회). 민간/공공(presale) + 분양결과(competition) 세그먼트.
  const onPresale = tab === "presale";
  const presaleQuery = useQuery({
    queryKey: queryKeys.mb.presale(segment, region || undefined, gu || undefined, page, sortBy || undefined, keyword || undefined),
    queryFn: () => getMbPresale(segment === "public" ? "public" : "private", region || undefined, gu || undefined, page, PAGE_SIZE, sortBy || undefined, keyword || undefined),
    enabled: onPresale && segment !== "competition",
    placeholderData: keepPreviousData,
  });
  const competitionQuery = useQuery({
    queryKey: queryKeys.mb.competition(region || undefined, gu || undefined, page, sortBy || undefined, keyword || undefined),
    queryFn: () => getMbCompetition(region || undefined, gu || undefined, page, PAGE_SIZE, sortBy || undefined, keyword || undefined),
    enabled: onPresale && segment === "competition",
    placeholderData: keepPreviousData,
  });
  const officetelRentalQuery = useQuery({
    queryKey: queryKeys.mb.officetelRental(region || undefined, page),
    queryFn: () => getMbOfficetelRental(region || undefined, page, PAGE_SIZE),
    enabled: onPresale && segment === "officetel_rental",
    placeholderData: keepPreviousData,
  });

  return (
    <div className={isFullscreenMap ? "flex flex-col h-[calc(100vh-56px)]" : "max-w-7xl mx-auto px-4 py-6"}>
      {!isFullscreenMap && <h1 className="text-2xl font-bold text-gray-900 mb-6">미분양 현황</h1>}

      <div className={`bg-white rounded-lg shadow-sm border p-4 ${isFullscreenMap ? "mb-2 flex-none" : "mb-6"}`}>
        <MbRegionSelector onSearch={handleSearch} defaultRegion={region} defaultGu={gu} defaultKeyword={keyword} />
        <MbSearchHistory
          history={mbHistory}
          onSelect={handleMbHistorySelect}
          onRemove={removeMbHistory}
          onClear={clearMbHistory}
        />
        <MbCompareHistory
          history={compareHistory}
          bookmarks={compareBookmarks}
          onSelectHistory={handleCompareSelect}
          onRemoveHistory={removeCompareHistory}
          onClearHistory={clearCompareHistory}
          onSelectBookmark={handleCompareSelect}
          onRemoveBookmark={removeCompareBookmark}
          onClearBookmarks={clearCompareBookmarks}
        />
      </div>

      {/* 탭바 — 항상 표시 (즐겨찾기 탭은 지역 불필요) */}
      <Tabs value={tab} onValueChange={(v) => handleTabChange(v as TabKey)} className={`gap-0${isFullscreenMap ? " flex flex-col flex-1 min-h-0" : ""}`}>
        {/* relative wrapper: 우측 페이드로 가로 스크롤 가능 힌트 (모바일 360px 탭 잘림 인지, 세션294) */}
        <div className="relative mb-4">
          <TabsList className="flex gap-1 overflow-x-auto bg-transparent p-0 h-auto rounded-none w-full justify-start">
            {TABS.map((t) => (
              <TabsTrigger
                key={t.key}
                value={t.key}
                className="px-4 py-2 text-sm font-medium rounded-t-md rounded-b-none whitespace-nowrap transition-colors flex-none h-auto border-0 bg-gray-100 text-gray-600 hover:bg-gray-200 data-[state=active]:bg-blue-600 data-[state=active]:text-white data-[state=active]:shadow-none"
              >
                {t.label}
                {t.key === "favorites" && favorites.length > 0 && (
                  <span className="ml-1 text-xs">({favorites.length})</span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
          {/* 우측 페이드 — md 이상은 탭이 다 보이므로 숨김 */}
          <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-8 bg-linear-to-r from-transparent to-white md:hidden" aria-hidden="true" />
        </div>

        {/* 분양 탭 — 지역 선택 불필요 (전국 조회), 세그먼트 민간/공공/분양결과 */}
        <TabsContent value="presale" className={`mt-0${isFullscreenMap ? " flex flex-col flex-1 min-h-0 overflow-hidden" : ""}`}>
          <MbPresaleTab
            segment={segment}
            onSegmentChange={handleSegmentChange}
            presaleQuery={presaleQuery}
            competitionQuery={competitionQuery}
            officetelRentalQuery={officetelRentalQuery}
            page={page}
            sort={sortBy}
            onSortChange={handleSortChange}
            onPageChange={handlePageChange}
            isInCompare={compare.isInCompare}
            onCompareToggle={(id, name) => compare.toggle({ id, name })}
            compareFull={compare.isFull}
            region={region}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
          />
        </TabsContent>

        {/* 즐겨찾기 탭 — 지역 선택 불필요 */}
        <TabsContent value="favorites" className="mt-0">
          <MbFavoritesTab favorites={favorites} onRemove={toggleFavorite} />
        </TabsContent>

        {/* 4탭 — 지역 미선택 시 안내 */}
        {!hasRegion ? (
          <>
            {(["apartments", "unsold", "regions", "trades"] as const).map((k) => (
              <TabsContent key={k} value={k} className="mt-0">
                <div className="text-center py-16">
                  <p className="text-lg text-gray-500 mb-1">지역을 선택해주세요</p>
                  <p className="text-sm text-gray-400 mb-6">아래에서 바로 선택하거나, 상단의 시/도 드롭다운을 이용하세요</p>
                  <div className="flex flex-wrap justify-center gap-2 max-w-md mx-auto">
                    {["서울", "경기", "부산", "인천", "대구", "대전"].map((sido) => (
                      <button
                        key={sido}
                        onClick={() => handleSearch(sido)}
                        className="px-4 py-2 border border-blue-200 text-blue-600 rounded-md bg-blue-50 hover:bg-blue-100 text-sm font-medium transition-colors"
                      >
                        {sido}
                      </button>
                    ))}
                  </div>
                </div>
              </TabsContent>
            ))}
          </>
        ) : (
          <>
            <TabsContent value="apartments" className={`mt-0${isFullscreenMap ? " flex flex-col flex-1 min-h-0 overflow-hidden" : ""}`}>
              <MbApartmentsTab
                query={apartmentsQuery}
                page={page}
                sort={sortBy}
                onSortChange={handleSortChange}
                onPageChange={handlePageChange}
                isInCompare={compare.isInCompare}
                onCompareToggle={(id, name) => compare.toggle({ id, name })}
                compareFull={compare.isFull}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
              />
            </TabsContent>

            <TabsContent value="unsold" className={`mt-0${isFullscreenMap ? " flex flex-col flex-1 min-h-0 overflow-hidden" : ""}`}>
              <MbUnsoldTab
                query={unsoldQuery}
                page={page}
                sort={sortBy}
                onSortChange={handleSortChange}
                onPageChange={handlePageChange}
                isInCompare={compare.isInCompare}
                onCompareToggle={(id, name) => compare.toggle({ id, name })}
                compareFull={compare.isFull}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
              />
            </TabsContent>

            <TabsContent value="regions" className="mt-0">
              <MbRegionsTab query={regionsQuery} />
            </TabsContent>

            <TabsContent value="trades" className="mt-0">
              <MbTradesTab
                query={tradesQuery}
                page={page}
                sort={sortBy}
                onSortChange={handleSortChange}
                onPageChange={handlePageChange}
              />
            </TabsContent>
          </>
        )}
      </Tabs>

      <MbCompareFloatingBar list={compare.list} onRemove={compare.remove} onClear={compare.clear} />
      {compare.list.length > 0 && <div className="pb-16" />}
    </div>
  );
}

