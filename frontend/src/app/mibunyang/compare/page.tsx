"use client";

import { Fragment, useState, useCallback, useEffect, useRef, useMemo, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { useQueries } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { getMbApartmentDetail, getMbUnsoldHistory } from "@/lib/api";
import { compareCellText, compareRowsFor } from "@/lib/mb-compare-utils";
import { exportMbCompareToXlsx } from "@/lib/mb-compare-export";
import { isUnsoldHidden } from "@/lib/mb-unsold-hidden";
import { trackGoal } from "@/lib/visit-stats/track";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useMbCompareHistory } from "@/hooks/useMbCompareHistory";
import { useMbCompareBookmarks } from "@/hooks/useMbCompareBookmarks";
import type { UnsoldDataset } from "@/components/mb/MbCompareUnsoldChart";
import type { MbCompareHistoryItem, MbCompareBookmarkItem } from "@/lib/storage";
import MbCompareHistory from "@/components/mb/MbCompareHistory";
import { MbSourcesFooter } from "@/components/mb/MbSourcesFooter";
import { MbUnsoldNote } from "@/components/mb/MbUnsoldNote";
import PromptModal from "@/components/PromptModal";
import Skeleton, { SkeletonPage } from "@/components/Skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Scale } from "lucide-react";
import { COMPARE_TEXT_COLORS } from "@/lib/constants";

// 레이더 그림(종합 점수·가중치)은 공인 기준이 아니라서 지웠다(세션 472 PR 3) — 값 + 출처 각주만
const LazyMbComparePriceChart = dynamic(
  () => import("@/components/mb/MbComparePriceChart"),
  { ssr: false, loading: () => (
    <div role="status" aria-label="로딩 중" className="py-4">
      <span className="sr-only">차트 로딩...</span>
      <Skeleton className="h-80 w-full" />
    </div>
  ) },
);
const LazyMbCompareUnsoldChart = dynamic(
  () => import("@/components/mb/MbCompareUnsoldChart"),
  { ssr: false, loading: () => (
    <div role="status" aria-label="로딩 중" className="py-4">
      <span className="sr-only">차트 로딩...</span>
      <Skeleton className="h-80 w-full" />
    </div>
  ) },
);

function CompareContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const goBack = useSmartBack();
  const MAX_COMPARE = 4;
  // ids 는 주소 글자에서만 정해지므로 memo 로 고정한다 — 렌더 중 만든 배열에 아래에서 메서드(map·join 등)를
  // 부르면 react-hooks 검사(React Compiler)가 그 배열이 바뀔 수 있다고 보고, 그 사이에 선언된 useState setter 까지
  // 한 묶음으로 잡아 useCallback 들을 "보존 불가"로 판정한다(B19 실측).
  const idsParam = searchParams.get("ids") ?? "";
  const ids = useMemo(() => idsParam.split(",").filter(Boolean).slice(0, MAX_COMPARE), [idsParam]);
  const [isExporting, setIsExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const { history: compareHistory, add: addHistory, remove: removeHistory, clear: clearHistory } = useMbCompareHistory();
  const { bookmarks, add: addBookmark, remove: removeBookmark, clear: clearBookmarks, isBookmarked } = useMbCompareBookmarks();
  const historySaved = useRef(false);
  // "복사됨" 표시 자동 해제 타이머 — 연속 클릭 시 이전 타이머 정리 + 언마운트 cleanup (CopyButton 패턴)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idsKey = ids.join(",");

  // ids 변경 시 ref 리셋 (같은 컴포넌트 내 pill 클릭으로 URL만 변경될 때)
  useEffect(() => {
    historySaved.current = false;
  }, [idsKey]);

  const queries = useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.mb.apartmentDetail(id),
      queryFn: () => getMbApartmentDetail(id),
    })),
  });

  const historyQueries = useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.mb.unsoldHistory(id),
      queryFn: () => getMbUnsoldHistory(id),
    })),
  });

  const isLoading = queries.some((q) => q.isLoading);
  const apartments = queries.map((q) => q.data).filter((d): d is NonNullable<typeof d> => !!d);
  const failedIds = ids.filter((_, i) => queries[i]?.isError);
  const hasAnyError = failedIds.length > 0;

  // 비교 데이터 로드 완료 시 히스토리 자동 저장
  useEffect(() => {
    if (apartments.length >= 2 && !historySaved.current) {
      historySaved.current = true;
      addHistory({ ids: apartments.map((a) => a.id), names: apartments.map((a) => a.name) });
    }
  }, [apartments, addHistory]);

  const currentIds = useMemo(() => apartments.map((a) => a.id), [apartments]);
  const alreadyBookmarked = isBookmarked(currentIds);

  const handleBookmark = useCallback(() => {
    if (apartments.length < 2 || alreadyBookmarked) return;
    setPromptOpen(true);
  }, [apartments.length, alreadyBookmarked]);

  const handleBookmarkConfirm = useCallback(
    (label: string) => {
      setPromptOpen(false);
      addBookmark({
        ids: currentIds,
        names: apartments.map((a) => a.name),
        label: label.trim() || undefined,
      });
    },
    [currentIds, apartments, addBookmark],
  );

  const handleSelectCompare = useCallback(
    (item: MbCompareHistoryItem | MbCompareBookmarkItem) => {
      router.push(`/mibunyang/compare?ids=${item.ids.join(",")}`);
    },
    [router],
  );

  const unsoldDatasets: UnsoldDataset[] = apartments.map((apt) => {
    const idx = ids.indexOf(apt.id);
    const hq = historyQueries[idx];
    // 미분양 수 비공개 단지는 옛 추정 점을 그리지 않는다(세션 502 · 👤 결정) — 단지 순서·색이 비교표 열과 맞도록 데이터셋은 남기고 점만 비운다
    const hidden = isUnsoldHidden(apt);
    return {
      apartmentId: apt.id,
      apartmentName: apt.name,
      items: hidden ? [] : hq?.data?.items ?? [],
      isError: hidden ? false : !!hq?.isError,
    };
  });

  const compareRows = compareRowsFor(apartments);

  // 추이 차트 "다시 시도" — 실패한 추이 쿼리만 재조회 (성공분 불필요 재호출 방지)
  const retryUnsoldHistory = useCallback(() => {
    historyQueries.forEach((q) => { if (q.isError) q.refetch(); });
  }, [historyQueries]);

  const handleExport = useCallback(async () => {
    if (apartments.length < 2) return;
    setIsExporting(true);
    try { await exportMbCompareToXlsx(apartments); } catch { /* */ } finally { setIsExporting(false); }
  }, [apartments]);

  const handlePrint = useCallback(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  }, []);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      trackGoal("share");
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      alert("복사에 실패했습니다");
    }
  }, []);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  if (ids.length === 0) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16">
        <EmptyState
          icon={Scale}
          title="비교할 아파트를 선택해주세요."
          description="미분양 목록에서 ✓ 체크박스로 아파트를 골라 비교 버튼을 누르거나, 즐겨찾기에서 비교에 추가해주세요."
          action={
            <button type="button" onClick={goBack} className="text-sm text-blue-600 hover:underline">← 미분양 목록</button>
          }
        />
      </div>
    );
  }

  if (ids.length < 2 && !isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16">
        <EmptyState
          icon={Scale}
          title="비교할 아파트를 2개 이상 선택해주세요."
          description="아파트를 하나 더 선택하면 나란히 비교할 수 있어요."
          action={
            <button type="button" onClick={goBack} className="text-sm text-blue-600 hover:underline">← 미분양 목록</button>
          }
        />
      </div>
    );
  }

  if (isLoading) {
    return <SkeletonPage message="비교 데이터 로딩 중..." />;
  }

  if (apartments.length === 0) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-20 text-center">
        <p className="bg-red-50 text-red-700 rounded-md px-4 py-3 mb-4 inline-block">
          비교 데이터를 불러오지 못했습니다.
        </p>
        <div>
          <button
            type="button"
            onClick={() => queries.forEach((q) => q.refetch())}
            className="text-sm text-blue-600 hover:underline"
          >
            다시 시도
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-6">
      {hasAnyError && (
        <div role="alert" className="mb-4 bg-red-50 text-red-700 text-sm rounded-md px-3 py-2 flex items-center justify-between no-print">
          <span>{failedIds.length}개 아파트 정보를 불러오지 못했습니다.</span>
          <button
            type="button"
            onClick={() => queries.forEach((q) => q.refetch())}
            className="text-red-700 underline"
          >
            다시 시도
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 md:gap-4 mb-6">
        {/* 터치 44px: 패딩+동치 음수마진 = 히트영역만 확장, 레이아웃 불변 (세션 299) */}
        <button onClick={goBack} aria-label="이전 페이지" className="px-3.5 py-2 -mx-3.5 -my-2 text-gray-400 hover:text-gray-600 text-xl no-print">
          &#8592;
        </button>
        <h1 className="text-xl md:text-2xl font-bold text-gray-900">미분양 단지 비교</h1>
        <span className="text-gray-500 text-sm">
          ({apartments.length}개 아파트{ids.length !== apartments.length && ` / 선택 ${ids.length}개`})
        </span>
        <div className="ml-auto flex flex-wrap gap-2 no-print">
          <button
            onClick={handleCopy}
            className="px-3 py-1.5 text-sm border border-gray-300 rounded-md hover:bg-gray-50"
          >
            {copied ? "복사됨" : "URL 복사"}
          </button>
          <button
            onClick={handlePrint}
            className="px-3 py-1.5 text-sm border border-gray-300 rounded-md hover:bg-gray-50"
          >
            인쇄
          </button>
          <button
            onClick={handleExport}
            disabled={apartments.length < 2 || isExporting}
            className="px-3 py-1.5 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50"
          >
            {isExporting ? "생성 중..." : "엑셀"}
          </button>
          <button
            onClick={handleBookmark}
            disabled={alreadyBookmarked}
            className="px-3 py-1.5 text-sm border border-amber-300 rounded-md hover:bg-amber-50 disabled:opacity-50 disabled:bg-amber-50"
          >
            {alreadyBookmarked ? "★ 저장됨" : "☆ 저장"}
          </button>
        </div>
      </div>

      {/* 최근 비교 / 저장된 비교 */}
      <div className="mb-4 no-print">
        <MbCompareHistory
          history={compareHistory}
          bookmarks={bookmarks}
          onSelectHistory={handleSelectCompare}
          onRemoveHistory={removeHistory}
          onClearHistory={clearHistory}
          onSelectBookmark={handleSelectCompare}
          onRemoveBookmark={removeBookmark}
          onClearBookmarks={clearBookmarks}
        />
      </div>

      {/* 북마크 이름 입력 모달 */}
      <PromptModal
        isOpen={promptOpen}
        title="비교 북마크 이름"
        placeholder="빈칸이면 자동 생성"
        onConfirm={handleBookmarkConfirm}
        onCancel={() => setPromptOpen(false)}
      />

      {/* 비교 테이블 (데스크톱) */}
      <div className="hidden md:block overflow-x-auto bg-white rounded-lg shadow-sm border">
        <table className="w-full text-sm border-collapse">
          <thead className="bg-gray-100 border-b-2 border-gray-300">
            <tr>
              <th className="px-4 py-3 text-left font-semibold text-gray-700 min-w-35">항목</th>
              {apartments.map((apt, i) => (
                <th
                  key={apt.id}
                  className={`px-4 py-3 text-center font-semibold ${COMPARE_TEXT_COLORS[i]} min-w-40 cursor-pointer hover:underline`}
                  onClick={() => router.push(`/mibunyang/${apt.id}`)}
                >
                  {apt.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {compareRows.map((row, ri) => (
              <tr key={ri} className={ri % 2 === 0 ? "bg-white" : "bg-gray-50/60"}>
                <td className="px-4 py-2 font-medium text-gray-700 border-r border-gray-200">
                  {row.label}
                </td>
                {apartments.map((apt) => (
                  <td key={apt.id} className="px-4 py-2 text-center text-gray-600">
                    {compareCellText(row, apt) || "-"}
                    {row.unsold && <MbUnsoldNote apartment={apt} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 비교 카드 (모바일) */}
      <div className="md:hidden space-y-4">
        {apartments.map((apt, ci) => (
          <div key={apt.id} className="bg-white rounded-lg shadow-sm border p-4">
            <button
              onClick={() => router.push(`/mibunyang/${apt.id}`)}
              className={`${COMPARE_TEXT_COLORS[ci]} hover:underline font-semibold text-base mb-3 block`}
            >
              {apt.name}
            </button>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              {compareRows.map((row, ri) => (
                <Fragment key={ri}>
                  <dt className="text-gray-500 text-xs">{row.label}</dt>
                  <dd className="text-gray-800">
                    {compareCellText(row, apt) || "-"}
                    {row.unsold && <MbUnsoldNote apartment={apt} />}
                  </dd>
                </Fragment>
              ))}
            </dl>
          </div>
        ))}
      </div>

      {/* 차트 섹션 */}
      <div className="mt-6 space-y-6">
        <LazyMbComparePriceChart apartments={apartments} />
        {/* 그릴 점이 하나도 없으면(전부 비공개·추정) 추이 칸을 그리지 않는다 — '데이터 없음'으로 읽히지 않게(세션 502·596). 실패는 다시 시도를 위해 그린다 */}
        {unsoldDatasets.some((d) => d.items.length > 0 || d.isError) && (
          <LazyMbCompareUnsoldChart datasets={unsoldDatasets} onRetry={retryUnsoldHistory} />
        )}
      </div>

      {/* 값의 자료·법령 출처 — 상세 화면과 같은 각주(세션 472 PR 3) */}
      <div className="mt-6">
        <MbSourcesFooter />
      </div>
    </div>
  );
}

export default function MbComparePage() {
  return (
    <Suspense fallback={<SkeletonPage />}>
      <CompareContent />
    </Suspense>
  );
}
