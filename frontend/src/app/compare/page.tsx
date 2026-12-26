"use client";

import { Fragment, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useQueries } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { getComplex, getPriceStats } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { M2_TO_PYEONG } from "@/lib/constants";
import { complexPriceText, jeonseRateText } from "@/lib/range-price";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useSessionToken } from "@/hooks/useSessionToken";
import { calcAvgPricePerPyeong } from "@/lib/compare-utils";
import LoadingSpinner from "@/components/LoadingSpinner";
import ComparePublicTrend, { usePublicTrend, type PublicTrendTarget } from "@/components/compare/ComparePublicTrend";
import { isOfficetel } from "@/components/complex/consumer/consumer-format";
import { defaultArea } from "@/components/complex/consumer/ConsumerComplexView";
import { SkeletonPage } from "@/components/Skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Scale } from "lucide-react";
import type { Complex, PriceStats } from "@/types";

const LazyCompareCharts = dynamic(
  () => import("@/components/CompareCharts"),
  { ssr: false },
);

/* ── 포맷 유틸 ── */

function formatArea(m2?: number): string {
  if (!m2) return "-";
  return `${m2.toFixed(0)}m² (${(m2 / M2_TO_PYEONG).toFixed(0)}평)`;
}

function formatCount(n?: number): string {
  return n ? n.toLocaleString() : "-";
}

function formatYear(ymd?: string): string {
  if (!ymd) return "-";
  const y = ymd.slice(0, 4);
  const m = ymd.slice(4, 6);
  return m ? `${y}.${m}` : y;
}

function formatPrice(price?: number): string {
  if (!price) return "-";
  if (price >= 10000) return `${(price / 10000).toFixed(1)}억`;
  return `${price.toLocaleString()}만`;
}

const JEONSE_ROW_LABEL = "전세가율(이 단지, 같은 면적)";

/** 정부 전세 건수 칸이 응답에 없다(옛 서버 응답·직접 조회) — 그 전세가율은 아래 출처(정부 신고 신규 전세)와 다른 재료라 그리지 않는다(세션 581) */
function jeonseRangeAbsent(c: Complex): boolean {
  return c.rep_jeonse_new_count === undefined;
}

/* ── 비교 테이블 행 정의 (기본 23행, 평당가는 동적 삽입) ── */

const BASE_ROWS: { label: string; render: (c: Complex) => ReactNode }[] = [
  { label: "주소", render: (c) => c.cortar_address || "-" },
  { label: "도로명주소", render: (c) => c.road_address || "-" },
  { label: "유형", render: (c) => c.real_estate_type_name || "-" },
  { label: "세대수", render: (c) => formatCount(c.total_household_count) },
  { label: "동수", render: (c) => formatCount(c.total_dong_count) },
  { label: "최저층", render: (c) => c.low_floor ? `${c.low_floor}층` : "-" },
  { label: "최고층", render: (c) => c.high_floor ? `${c.high_floor}층` : "-" },
  { label: "준공일", render: (c) => formatYear(c.use_approve_ymd) },
  { label: "최소 공급면적", render: (c) => formatArea(c.min_supply_area_m2) },
  { label: "최대 공급면적", render: (c) => formatArea(c.max_supply_area_m2) },
  { label: "총 주차", render: (c) => formatCount(c.total_parking_count) },
  { label: "세대당 주차", render: (c) => c.parking_count_by_household ? `${c.parking_count_by_household}대` : "-" },
  { label: "난방", render: (c) => c.heat_method_type || "-" },
  { label: "난방 연료", render: (c) => c.heat_fuel_type || "-" },
  { label: "시공사", render: (c) => c.construction_company || "-" },
  { label: "용적률", render: (c) => c.floor_area_ratio ? `${c.floor_area_ratio}%` : "-" },
  { label: "건폐율", render: (c) => c.building_coverage_ratio ? `${c.building_coverage_ratio}%` : "-" },
  // 평당가는 "건폐율" 다음에 동적 삽입 (compareRows useMemo 의 findIndex 참조)
  { label: "매물수", render: (c) => formatCount(c.article_count) },
  // 대표 면적 최저~최고(세션 479 B29 범위화) — 단지 대시보드 시세 칸과 같은 글자, (N건) = 거래 목록 길이
  { label: "대표 면적 시세", render: (c) => complexPriceText(c, true) ?? "-" },
  { label: JEONSE_ROW_LABEL, render: (c) => jeonseRateText(c) ?? "-" },
  // 정부 지역 값(세션 473) — 각 단지의 시군구, 부동산원 최신 달
  { label: "시군구 전세가율(부동산원)", render: (c) => c.region_jeonse_ratio != null
    ? `${c.region_jeonse_ratio}%${c.region_jeonse_period ? ` (${c.region_jeonse_period})` : ""}`
    : "-" },
  { label: "수영장", render: (c) => c.has_pool ? "있음" : "없음" },
  { label: "관리사무소", render: (c) => c.management_office_tel || "-" },
];

/* 모바일 카드뷰 탭 분류 — BASE_ROWS + 동적 평당가 레이블과 정확히 일치해야 함 */
const ROW_CATEGORIES = {
  basic: new Set([
    "주소", "도로명주소", "유형", "세대수", "동수",
    "최저층", "최고층", "준공일", "최소 공급면적", "최대 공급면적",
  ]),
  price: new Set([
    "평당가", "매물수", "대표 면적 시세", "전세가율(이 단지, 같은 면적)", "시군구 전세가율(부동산원)",
  ]),
  facility: new Set([
    "총 주차", "세대당 주차", "난방", "난방 연료", "시공사",
    "용적률", "건폐율", "수영장", "관리사무소",
  ]),
} as const;

type MobileTab = keyof typeof ROW_CATEGORIES;

const MOBILE_TAB_LABELS: Record<MobileTab, string> = {
  basic: "기본",
  price: "가격",
  facility: "시설",
};

/*
 * 비교 화면 값들의 자료 출처 (세션 472 PR 3 — 판정 ★ 대신 값 + 출처 각주).
 * 근거: 단지 정보·평형(관리비·세대 구성) = 네이버 단지/평형 API(backend services/enricher.py),
 * 매물수·평당가·현재 평균가·층별·면적별 가격 = 살아 있는 매물 호가 집계(backend db/price_queries.py FROM articles),
 * 대표 면적 시세·가격 추이 기본선 = complex_area_trade_stats(국토교통부 실거래가 면적별, crawler/service_public.py) ·
 * 전세가율 = 정부 전세 신고의 신규 계약(complex_area_rent_stats) ÷ 정부 실거래 최저~최고(backend db/area_price_queries.py rent_rate_range).
 */
const COMPARE_SOURCES_FOOTER_TEXT =
  "출처: 단지 정보·평형별 관리비·세대 구성 = 네이버부동산 단지 정보 · 매물수·평당가·현재 평균가·층별·면적별 가격 = 네이버부동산 매물 호가 집계(실거래가 아님) · 대표 면적 시세·가격 추이 기본선 = 국토교통부 실거래가(공공데이터포털)";

// 이 단지 전세가율 행을 그릴 때만 위·아래 각주 끝에 붙는다 — 로그인·비로그인 같은 글자(정부 자료, 세션 581)
const COMPARE_JEONSE_SOURCE_TEXT =
  " · 전세가율 = 정부 신고 신규 전세 최근 6개월 가운데 값(같은 면적) ÷ 정부 실거래 최저~최고(중개거래 기준)";

/*
 * 비로그인 손님 화면(세션 490) — 백엔드가 비로그인 응답에서 네이버 재료 칸을 빼고(public_fields.for_viewer)
 * 가격 통계·추이·평형 API 는 로그인 전용(401)이라, 네이버 자료 행·차트·상세 상자를 그리지 않는다.
 * 남는 값의 출처 = 위 각주의 공공 부분만.
 */
const NAVER_ROW_LABELS = new Set([
  "난방", "난방 연료", "시공사", "평당가", "매물수", "수영장", "관리사무소",
]);

const COMPARE_SOURCES_FOOTER_PUBLIC_TEXT =
  "출처: 단지 기본 정보(세대수·동수·층·주차·용적률·건폐율) = 건축물대장 기준 · 대표 면적 시세·실거래가 추이 = 국토교통부 실거래가(공공데이터포털)";
// 실거래가 추이 카드를 안 그렸을 때(전부 오피스텔 등) — 그 낱말만 빠진다
const COMPARE_SOURCES_FOOTER_PUBLIC_NO_TREND_TEXT =
  "출처: 단지 기본 정보(세대수·동수·층·주차·용적률·건폐율) = 건축물대장 기준 · 대표 면적 시세 = 국토교통부 실거래가(공공데이터포털)";

const COMPARE_REGION_FOOTNOTE_TEXT =
  "시군구 전세가율: 한국부동산원 전국주택가격동향조사, 아파트 중위 매매가격 대비 전세가격(각 단지의 시군구, 기준 달은 값 옆 괄호)";

/* ── 메인 컴포넌트 ── */

function CompareContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const goBack = useSmartBack();
  const { sessionToken, tokenReady } = useSessionToken();
  const idsStr = searchParams.get("ids") || "";
  const ids = idsStr.split(",").filter(Boolean).slice(0, 4);

  const queries = useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.complex(id),
      queryFn: () => getComplex(id),
      enabled: !!id,
    })),
  });

  const loading = queries.some((q) => q.isLoading);
  // React Query는 데이터 변경 없으면 동일 참조 반환 → 안정적 키로 memo
  const complexIds = queries.map((q) => q.data?.complex_no).filter(Boolean).join(",");
  const complexes = useMemo(
    () => queries.map((q) => q.data).filter(Boolean) as Complex[],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [complexIds],
  );
  const failedIds = ids.filter((_, i) => queries[i]?.isError);
  const hasAnyError = failedIds.length > 0;
  // 받은 단지 전부 정부 전세 건수 칸이 없으면 이 단지 전세가율 행을 숨긴다(H — 칸 없음과 값 없음 "-" 구분). memo 키가 아니라 응답에서 바로
  const loadedComplexes = queries.map((q) => q.data).filter(Boolean) as Complex[];
  const jeonseHidden = loadedComplexes.length > 0 && loadedComplexes.every(jeonseRangeAbsent);
  // 비로그인으로 확정(토큰 해석 끝 + 토큰 없음) — 네이버 자료 행·차트·상세 상자를 그리지 않는다(세션 490)
  const publicView = tokenReady && !sessionToken;
  // 비로그인 실거래가 추이(세션 491) — 오피스텔은 정부 실거래를 받지 않아 칸·호출 없음(단지 화면과 같은 판정). 전부 오피스텔이면 카드도 없음
  // 면적 = 단지 화면과 같은 defaultArea(대표 면적이 없어도 범위 있는 면적) — 고를 면적이 없으면 칸·호출 없음
  const trendTargets: PublicTrendTarget[] = complexes.flatMap((c) => {
    const area = isOfficetel(c) ? null : defaultArea(c);
    return area == null ? [] : [{ complex_no: c.complex_no, complex_name: c.complex_name, area }];
  });
  // 기록 없는 단지는 칸을 안 그린다(사장님 11-01) — 그릴 칸이 하나도 없으면 카드도 없고 출처는 짧은 글자
  const publicTrend = usePublicTrend(trendTargets, publicView && complexes.length >= 2);
  const publicTrendShown = publicView && complexes.length >= 2 && publicTrend.cells.length > 0;

  /* 가격 통계 (React Query 캐시 공유 — CompareCharts와 동일 queryKey) */
  const statsQueries = useQueries({
    queries: ids.map((id) => ({
      queryKey: queryKeys.priceStats(id),
      queryFn: () => getPriceStats(id, sessionToken),
      // tokenReady 가드 (B2 게이트): 토큰 해석 후 실행 — 승인 중개사 잠금 오인 차단
      // 비로그인이면 부르지 않는다 — 로그인 전용 API 라 401 만 돌아온다(세션 490)
      enabled: tokenReady && !!sessionToken,
      staleTime: 60_000,
    })),
  });
  const statsLoading = statsQueries.some((q) => q.isLoading);
  // useQueries 결과 배열은 렌더마다 새 참조라, 문자열 키로만 memo 한다.
  // memo 안에서는 키 문자열만 읽는다(react-hooks 검사가 의존성 = 본문 입력 일치를 요구).
  const idsKey = ids.join(",");
  const statsErrorKey = statsQueries.map((q) => (q.isError ? "1" : "0")).join(",");
  const statsErrorMap = useMemo(() => {
    const m: Record<string, boolean> = {};
    const flags = statsErrorKey.split(",");
    idsKey.split(",").filter(Boolean).forEach((id, i) => { if (flags[i] === "1") m[id] = true; });
    return m;
  }, [idsKey, statsErrorKey]);

  /* 평당가 맵: { [complex_no]: 만원/평 } — 단지별 평당가(정수 또는 빈칸)를 키로 만든 뒤 memo */
  const ppKey = statsQueries
    .map((q) => {
      const data = q.data as PriceStats | undefined;
      const pp = data ? calcAvgPricePerPyeong(data) : null;
      return pp == null ? "" : String(pp);
    })
    .join(",");
  const pricePerPyeong: Record<string, number> = useMemo(() => {
    const map: Record<string, number> = {};
    const pps = ppKey.split(",");
    idsKey.split(",").filter(Boolean).forEach((id, i) => {
      if (pps[i]) map[id] = Number(pps[i]);
    });
    return map;
  }, [idsKey, ppKey]);

  /* 비교 행: 기본 23행 + 평당가 동적 삽입 */
  const compareRows = useMemo(() => {
    const ppRow = {
      label: "평당가",
      render: (c: Complex) => {
        if (statsErrorMap[c.complex_no]) {
          return <span className="text-xs text-gray-400">불러오기 실패</span>;
        }
        const pp = pricePerPyeong[c.complex_no];
        if (pp != null) return formatPrice(pp);
        if (statsLoading) {
          return (
            <span
              className="inline-block w-16 h-4 bg-gray-200 rounded animate-pulse align-middle"
              aria-label="평당가 로딩 중"
            />
          );
        }
        return "-";
      },
    };
    // 평당가는 "건폐율" 행 다음(= 매물수 앞)에 삽입. BASE_ROWS 순서가 바뀌어도
    // 위치가 따라가도록 라벨로 찾는다. 못 찾으면(라벨 변경 등) 기존 위치 17로 폴백.
    // 정부 전세 건수 칸이 모든 단지 응답에 없으면(옛 서버) 이 단지 전세가율 행을 그리지 않는다 — 시군구(부동산원) 행만 남는다
    // 비로그인으로 확정이면 네이버 자료 행(평당가 포함)을 그리지 않는다(세션 490)
    const rows = BASE_ROWS.filter((r) => !(jeonseHidden && r.label === JEONSE_ROW_LABEL))
      .filter((r) => !(publicView && NAVER_ROW_LABELS.has(r.label)));
    if (publicView) return rows;
    const bcrIdx = rows.findIndex((r) => r.label === "건폐율");
    rows.splice(bcrIdx >= 0 ? bcrIdx + 1 : 17, 0, ppRow);
    return rows;
  }, [pricePerPyeong, statsLoading, statsErrorMap, jeonseHidden, publicView]);

  /* ── 인쇄/엑셀 ── */
  const [expandAll, setExpandAll] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>("basic");

  const mobileRows = useMemo(
    () => compareRows.filter((r) => ROW_CATEGORIES[mobileTab].has(r.label)),
    [compareRows, mobileTab],
  );

  const handlePrint = useCallback(() => {
    setExpandAll(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print();
      });
    });
  }, []);

  // afterprint 복원 + 3초 백업
  useEffect(() => {
    const restore = () => setExpandAll(false);
    window.addEventListener("afterprint", restore);
    return () => window.removeEventListener("afterprint", restore);
  }, []);

  const handleExport = useCallback(async () => {
    setIsExporting(true);
    try {
      const { exportCompareToXlsx } = await import("@/lib/compare-export");
      await exportCompareToXlsx(complexes, compareRows);
    } catch (err) {
      alert(err instanceof Error ? err.message : "엑셀 다운로드에 실패했습니다");
    } finally {
      setIsExporting(false);
    }
  }, [complexes, compareRows]);

  if (ids.length < 2) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16">
        <EmptyState
          icon={Scale}
          title="비교할 단지가 2개 이상 필요해요"
          description="검색 결과에서 ✓ 체크박스로 단지를 골라 비교 버튼을 누르거나, 단지 상세 페이지에서 비교에 추가해주세요."
          action={
            <button
              type="button"
              onClick={goBack}
              className="text-sm text-blue-600 hover:underline"
            >
              ← 돌아가기
            </button>
          }
        />
      </div>
    );
  }

  // 로그인 확인 전에는 표를 그리지 않는다 — publicView 가 아직 false 라 비로그인 손님에게 네이버 행·차트가
  // 잠깐 그려졌다 사라지던 깜빡임(세션 490 검사관 🟡1 → 세션 493)
  if (loading || !tokenReady) return <SkeletonPage message="단지 정보를 불러오는 중..." />;

  if (complexes.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center">
        <p className="bg-red-50 text-red-700 rounded-md px-4 py-3 mb-4 inline-block">
          비교 단지 정보를 불러오지 못했습니다.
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
          <span>{failedIds.length}개 단지 정보를 불러오지 못했습니다.</span>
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
        <h1 className="text-xl md:text-2xl font-bold">단지 비교</h1>
        <span className="text-gray-500 text-sm">
          ({complexes.length}개 단지{ids.length !== complexes.length && ` / 선택 ${ids.length}개`})
        </span>
        <div className="ml-auto flex flex-wrap gap-2 no-print">
          <button
            onClick={() => router.push("/search")}
            className="px-3 py-1.5 text-sm border border-blue-300 text-blue-600 rounded-md hover:bg-blue-50"
          >
            다른 단지 검색
          </button>
          <button
            onClick={handlePrint}
            className="px-3 py-1.5 text-sm border border-gray-300 rounded-md hover:bg-gray-50"
          >
            인쇄
          </button>
          <button
            onClick={handleExport}
            disabled={isExporting}
            className="px-3 py-1.5 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50"
          >
            {isExporting ? "생성 중..." : "엑셀"}
          </button>
        </div>
      </div>

      {/* 비교 테이블 (데스크톱) */}
      <div className="hidden md:block print-show-md overflow-x-auto bg-white rounded-lg shadow-sm border">
        <table className="w-full text-sm border-collapse">
          <thead className="bg-gray-100 border-b-2 border-gray-300">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 w-28 sticky left-0 bg-gray-100 z-10">항목</th>
              {complexes.map((c) => (
                <th key={c.complex_no} className="px-4 py-3 text-center min-w-45">
                  <button
                    onClick={() => router.push(`/complex/${c.complex_no}`)}
                    className="text-blue-600 hover:underline font-semibold text-sm"
                  >
                    {c.complex_name}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {compareRows.map((row, i) => (
              <tr key={row.label} className={i % 2 === 0 ? "bg-white" : "bg-gray-50/60"}>
                <td className="px-4 py-2 text-xs font-semibold text-gray-600 whitespace-nowrap border-r border-gray-200 sticky left-0 bg-inherit z-10">
                  {row.label}
                </td>
                {complexes.map((c) => (
                  <td
                    key={c.complex_no}
                    className="px-4 py-2 text-center border-r border-gray-100 last:border-r-0 text-gray-700"
                  >
                    {row.render(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 비교 카드 (모바일) */}
      <div className="md:hidden print-hide-md space-y-4">
        <Tabs value={mobileTab} onValueChange={(v) => setMobileTab(v as MobileTab)}>
          <TabsList
            aria-label="비교 항목 분류"
            className="flex gap-1.5 bg-gray-100 rounded-lg p-1 sticky top-14 z-10 w-full h-auto"
          >
            {(Object.keys(MOBILE_TAB_LABELS) as MobileTab[]).map((key) => (
              <TabsTrigger
                key={key}
                value={key}
                className="flex-1 text-xs font-medium px-2 py-1.5 rounded-md transition-colors text-gray-600 hover:text-gray-900 data-[state=active]:bg-white data-[state=active]:text-blue-600 data-[state=active]:shadow-sm"
              >
                {MOBILE_TAB_LABELS[key]}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value={mobileTab} className="mt-4 space-y-4">
            {complexes.map((c) => (
              <div key={c.complex_no} className="bg-white rounded-lg shadow-sm border p-4">
                <button
                  onClick={() => router.push(`/complex/${c.complex_no}`)}
                  className="text-blue-600 hover:underline font-semibold text-base mb-3 block"
                >
                  {c.complex_name}
                </button>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                  {mobileRows.map((row) => (
                    <Fragment key={row.label}>
                      <dt className="text-gray-500 text-xs">{row.label}</dt>
                      <dd className="text-gray-800">{row.render(c)}</dd>
                    </Fragment>
                  ))}
                </dl>
              </div>
            ))}
          </TabsContent>
        </Tabs>
      </div>

      {/* 차트 섹션 */}
      {/* 비로그인으로 확정이면 차트·상세 상자(전부 네이버 자료·로그인 전용 API)를 그리지 않는다(세션 490) */}
      {complexes.length >= 2 && !publicView && (
        <div className="mt-8" data-testid="compare-charts">
          <LazyCompareCharts
            complexes={complexes.map((c) => ({
              complex_no: c.complex_no,
              complex_name: c.complex_name,
            }))}
            expandAll={expandAll}
            accessToken={sessionToken}
            tokenReady={tokenReady}
          />
        </div>
      )}
      {/* 비로그인 = 그 자리에 공개 실거래가 추이만(단지마다 작은 그래프, 세션 491) — 오피스텔 칸은 안 그림 */}
      {publicTrendShown && (
        <div className="mt-8">
          <ComparePublicTrend trend={publicTrend} />
        </div>
      )}

      {/* 값의 자료 출처 각주 (세션 472 PR 3) */}
      <p className="mt-8 text-xs leading-relaxed text-gray-500" data-testid="compare-sources-footer">
        {publicView
          ? publicTrendShown ? COMPARE_SOURCES_FOOTER_PUBLIC_TEXT : COMPARE_SOURCES_FOOTER_PUBLIC_NO_TREND_TEXT
          : COMPARE_SOURCES_FOOTER_TEXT}
        {!jeonseHidden && COMPARE_JEONSE_SOURCE_TEXT}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-gray-500" data-testid="compare-region-footnote">
        {COMPARE_REGION_FOOTNOTE_TEXT}
      </p>
    </div>
  );
}

export default function ComparePage() {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <CompareContent />
    </Suspense>
  );
}
