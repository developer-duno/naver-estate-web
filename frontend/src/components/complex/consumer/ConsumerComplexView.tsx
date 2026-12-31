"use client";

/**
 * 단지 화면 「C 질문형」(세션 482 PR 1b, 설계 design-pr1b.md §3) — 비로그인·회원·중개사·관리자 모두 이 한 장(세션 583).
 * 세션 524 B40 PR 1 순서(휴대폰 한 열): 머리 → 최근 거래 → 전세는 얼마인가(세션 581, 자료가 있을 때만) → 2년 동안 어떻게 변했나 → 이 집을 담보로(대출 판) → 이 단지는(세션 583, 자료가 있을 때만) → 주변은 어떤가.
 * 네이버 재료는 쓰지 않는다 — 단지 응답(비로그인이면 BE 가 걷어냄)·공시가격·K-apt·지하철·동네·공개 가격 기록·지역 흐름만.
 * 공시가격·지하철은 서버 요약을 initialData 로 받아 브라우저가 다시 부르지 않는다(세션 483 PR 3b). 관리비 숫자는 '한눈에 보기' 표(서버)가 보여 주고,
 * 여기서 부르는 K-apt 자료는 「이 단지는」 상자에만 쓴다(덤 정보라 받는 중·실패면 상자를 안 그린다).
 */
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Complex, OfficialPriceResponse, SubwayNearResponse } from "@/types";
import type { ClientSeed } from "@/types/public-summary";
import { basisToYm } from "@/lib/seo/complex-page";
import {
  getComplexKapt,
  getComplexNeighborhood,
  getComplexSubway,
  getOfficialPrices,
  getPublicPriceHistory,
  getRegionTrend,
} from "@/lib/api/complex";
import { queryKeys } from "@/lib/query-keys";
import { zoneOfCortar } from "@/lib/loan/regulation-codes";
import BrandCard from "@/components/brand/BrandCard";
import AboutSection, { hasAboutCard, kaptTopFloor } from "./AboutSection";
import ConsumerHeader from "./ConsumerHeader";
import JeonseSection, { hasJeonseCard } from "./JeonseSection";
import LoanEstimateSection from "./LoanEstimateSection";
import NeighborhoodSection from "./NeighborhoodSection";
import PriceRangeSection from "./PriceRangeSection";
import PriceTrendSection from "./PriceTrendSection";
import {
  currentYm,
  hasRange,
  isOfficetel,
  officialForArea,
  priceStage,
  representativeOfficial,
  wonToManwon,
} from "./consumer-format";

/** 실패한 쿼리가 있으면 그것만 다시 받는 함수, 없으면 undefined(보완 A-4) */
function retryOf(...qs: { isError: boolean; refetch: () => unknown }[]): (() => void) | undefined {
  if (!qs.some((q) => q.isError)) return undefined;
  return () => qs.forEach((q) => { if (q.isError) void q.refetch(); });
}

export const CONSUMER_SOURCE_LINE = "출처: 국토교통부 실거래가·공시가격, K-apt, 한국부동산원, 국가데이터처 SGIS";

interface Props {
  complex: Complex;
  starred: boolean;
  onBack: () => void;
  onToggleFavorite: () => void;
  isCompared: boolean;
  compareFull: boolean;
  onToggleCompare: () => void;
  printButton?: ReactNode;
  /** 띠 그래프 마지막 달(시험용 고정) — 없으면 서버 기준월(seed.basis_ym), 그것도 없으면 오늘 달 */
  endYm?: string;
  /** 서버 공개 요약 중 화면 재료(세션 483 PR 3b) — 공시가격·지하철 initialData · 지역·동 링크 · 기준월 */
  seed?: ClientSeed | null;
}

/** 넓은 화면 격자 — 왼쪽 카드 행 수(+남는 1fr 행)와 대출 판 걸침. 순번 = 전세 카드·「이 단지는」 상자 중 있는 수(0·1·2) */
const LG_ROWS = [
  { grid: "lg:grid-rows-[repeat(4,auto)_1fr]", loan: "lg:row-span-5" },
  { grid: "lg:grid-rows-[repeat(5,auto)_1fr]", loan: "lg:row-span-6" },
  { grid: "lg:grid-rows-[repeat(6,auto)_1fr]", loan: "lg:row-span-7" },
];

/** 서버가 준 공시가격·지하철은 거의 안 바뀐다(공시 연 1회·역 고정) — 하루 동안 다시 받지 않는다 */
const SEED_STALE_MS = 86_400_000;

/**
 * 기본 면적 = 대표 면적(범위가 있을 때) → 범위가 있는 첫 면적 → (6개월 범위가 하나도 없으면) 2년 거래가 있는 면적(tradeArea) →
 * 대표 면적 → 면적 목록 첫 면적 → null.
 * 6개월 범위가 없어도 면적을 골라 두어야 2년 범위(B1)를 부를 수 있다(보완 F5). tradeArea = 서버 '한눈에 보기'와 같은 면적 —
 * 대표 면적만 보면 다른 면적에 거래가 있는데도 이 카드가 「기록 없음」이라 적는다(B91 · 22908).
 */
export function defaultArea(complex: Complex, tradeArea: number | null = null): number | null {
  const list = complex.area_prices ?? [];
  const rep = list.find((a) => a.area_m2 === complex.rep_area_m2);
  if (hasRange(rep)) return rep.area_m2;
  return list.find(hasRange)?.area_m2 ?? tradeArea ?? complex.rep_area_m2 ?? list[0]?.area_m2 ?? null;
}

export default function ConsumerComplexView({ complex, endYm, seed: rawSeed, ...header }: Props) {
  const no = complex.complex_no;
  // 다른 단지 재료가 섞이지 않게 — 번호가 같을 때만 쓴다
  const seed = rawSeed && rawSeed.complex_no === no ? rawSeed : null;
  const [area, setArea] = useState<number | null>(() => defaultArea(complex, seed?.trade_area ?? null));
  // 손님이 눌러 고른 면적인가 — 저절로 고른 처음 면적과 가른다(전세 카드가 따를지 정한다)
  const [chosen, setChosen] = useState(false);
  const chooseArea = (m2: number) => {
    setArea(m2);
    setChosen(true);
  };
  const areaPrices = complex.area_prices ?? [];
  const selected = areaPrices.find((a) => a.area_m2 === area);

  // initialData = 서버 요약과 같은 모양인 두 쿼리만(공시가격·지하철) — 관리비·가격 기록은 모양이 달라 넣지 않는다(v2 🟡)
  const officialSeed: OfficialPriceResponse | undefined = seed
    ? { complex_no: no, year: seed.official_price?.year ?? null, items: seed.official_price?.items ?? [] }
    : undefined;
  const subwaySeed: SubwayNearResponse | undefined = seed ? { stations: seed.subway ?? [] } : undefined;
  const officialQuery = useQuery({
    queryKey: queryKeys.officialPrices(no),
    queryFn: () => getOfficialPrices(no),
    staleTime: officialSeed ? SEED_STALE_MS : 60_000,
    initialData: officialSeed,
  });
  const subwayQuery = useQuery({
    queryKey: queryKeys.complexSubway(no),
    queryFn: () => getComplexSubway(no),
    staleTime: subwaySeed ? SEED_STALE_MS : 60_000,
    initialData: subwaySeed,
  });
  const hoodQuery = useQuery({ queryKey: queryKeys.complexNeighborhood(no), queryFn: () => getComplexNeighborhood(no), staleTime: 60_000 });
  const kaptQuery = useQuery({ queryKey: queryKeys.complexKapt(no), queryFn: () => getComplexKapt(no), staleTime: 60_000 });
  // 오피스텔은 정부 실거래를 받지 않는다 — 공개 가격 기록을 부르지 않고 대출 카드도 숨긴다(보완 F4)
  const officetel = isOfficetel(complex);
  const historyQuery = useQuery({
    queryKey: queryKeys.publicPriceHistory(no, area),
    queryFn: () => getPublicPriceHistory(no, area),
    enabled: area != null && !officetel,
    staleTime: 60_000,
  });
  const trendQuery = useQuery({ queryKey: queryKeys.regionTrend(no), queryFn: () => getRegionTrend(no), staleTime: 60_000 });

  const zone = zoneOfCortar(complex.cortar_no);
  const regionLabel = complex.region_name || trendQuery.data?.region_name || complex.sigungu;
  // 면적을 바꾼 직후 옛 면적 기록이 잠깐 남지 않게 — 응답 면적이 지금 선택과 같을 때만 쓴다
  const history = historyQuery.data && historyQuery.data.area_m2 === area ? historyQuery.data : null;
  const twoYear = history?.two_year ? { min: history.two_year.min, max: history.two_year.max } : null;
  // 2년 범위 답을 받았나 — 받기 전·실패면 "2년 기록 없음"을 단정하지 않는다
  const twoYearReady = area == null || history != null;

  // 왼쪽 열 카드 수 = 머리·최근 거래·(전세)·2년·(이 단지는)·주변 — 괄호 친 카드가 있는 만큼 행을 늘린다
  const rows = LG_ROWS[Number(hasJeonseCard(complex, area, chosen)) + Number(hasAboutCard(kaptQuery.data, complex.high_floor))];

  // 대출 판 집값 단계(결정 12) — 6개월 범위가 있으면 다시 시도 단추를 안 둔다
  const stage = priceStage(selected, twoYear);

  // 직접 입력 단계의 참고 글자 — 선택 면적 ±1㎡ 공시가격(면적을 모르면 대표 평형)
  const officialItems = officialQuery.data?.items ?? [];
  const officialItem = area != null ? officialForArea(officialItems, area) : representativeOfficial(officialItems);

  return (
    <div className="space-y-4">
      {/* 휴대폰 한 열 = DOM 순서 그대로(order 로 뒤집지 않는다). 넓은 화면(lg+) 2열 — 대출 판만 오른쪽 열 1행부터 끝 행까지,
          나머지는 왼쪽 열에 차례로(오른쪽이 차 있어 자동으로 왼쪽). 왼쪽 카드 행은 auto, 마지막 1fr 행이 대출 판의 남는 높이를 받아
          계산기를 펼쳐도 왼쪽 카드 사이 간격이 그대로다(세션 524 B40 PR 1). 인쇄하면 카드가 쪽 사이에서 잘리지 않는다. */}
      <div
        className={`grid grid-cols-1 gap-4 items-start *:print:break-inside-avoid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] ${rows.grid}`}
        data-testid="consumer-grid"
      >
        <ConsumerHeader complex={complex} {...header} />
        <PriceRangeSection
          name={complex.complex_name}
          areaPrices={areaPrices}
          tradeAreas={seed?.trade_areas}
          selected={area}
          onSelect={chooseArea}
          twoYear={twoYear}
          twoYearReady={twoYearReady}
          trades={history?.trades}
          tradesLoading={historyQuery.isLoading}
          highFloor={complex.high_floor}
          kaptTop={kaptTopFloor(kaptQuery.data)}
          kaptLoading={kaptQuery.isLoading}
          official={officialQuery.data}
          officetel={officetel}
          onRetry={retryOf(officialQuery, historyQuery)}
        />
        <JeonseSection complex={complex} selected={area} chosen={chosen} />
        <PriceTrendSection
          history={officetel ? null : history}
          trend={trendQuery.data}
          endYm={endYm ?? basisToYm(seed?.basis_ym) ?? currentYm()}
          onRetry={retryOf(historyQuery, trendQuery)}
          breadcrumb={seed?.breadcrumb ?? null}
        />
        <div
          className={`min-w-0 lg:col-start-2 lg:row-start-1 ${rows.loan}`}
          data-testid="consumer-loan-col"
        >
          {officetel ? (
            <BrandCard className="p-4" data-testid="consumer-loan-skip">
              <p className="text-xs text-brand-muted">오피스텔(비주택) 담보대출은 주택 규칙과 달라 계산하지 않아요</p>
            </BrandCard>
          ) : (
            <LoanEstimateSection
              areaPrices={areaPrices}
              tradeAreas={seed?.trade_areas}
              selected={area}
              onSelect={chooseArea}
              zone={zone}
              sido={complex.sido}
              regionLabel={regionLabel}
              twoYear={twoYear}
              twoYearReady={twoYearReady}
              officialManwon={officialItem ? wonToManwon(officialItem.price_median) : null}
              onRetry={stage.kind === "6m" ? undefined : retryOf(historyQuery, officialQuery)}
            />
          )}
        </div>
        <AboutSection kapt={kaptQuery.data} highFloor={complex.high_floor} />
        <NeighborhoodSection
          stations={subwayQuery.data?.stations ?? []}
          neighborhood={hoodQuery.data}
          onRetry={retryOf(subwayQuery, hoodQuery)}
          breadcrumb={seed?.breadcrumb ?? null}
        />
      </div>
      <p className="text-xs text-brand-muted">{CONSUMER_SOURCE_LINE}</p>
    </div>
  );
}
