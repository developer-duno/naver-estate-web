/**
 * 소비자 화면 시험 자료 — 설계서 예시값(단지 6139 「자연」 59㎡, 대전 유성구)을 본뜬 **가짜 자료**(세션 482 PR 1b).
 * 실제 운영 값을 복사한 것이 아니다. 시험 기대값: 1억 5,700만~1억 8,000만 · 3건 · 2년 1억 4,700만~2억 ·
 * 공시 1억 1,300만 "63~72%" · 관리비 약 19만 원 · 유성구 비규제 70% = 1억 990만.
 */
import type {
  AreaPrice,
  AreaRent,
  AreaTrade,
  Complex,
  KaptInfo,
  NeighborhoodInfo,
  OfficialPriceResponse,
  PublicPriceHistory,
  RegionTrend,
  SubwayNearResponse,
} from "@/types";

export const END_YM = "202610";

export function makeComplex(overrides: Partial<Complex> = {}): Complex {
  return {
    complex_no: "6139",
    complex_name: "자연",
    cortar_no: "3020012300",
    real_estate_type_name: "아파트",
    sido: "대전",
    sigungu: "유성구",
    address: "대전 유성구 봉명동",
    use_approve_ymd: "19970101",
    total_household_count: 199,
    total_dong_count: 1,
    rep_area_m2: 59,
    region_name: "유성구",
    area_price_range_source: "정부 실거래 최근 6개월 최저~최고(중개거래 기준), 전용 59㎡ 대는 소수점을 버린 같은 크기끼리",
    area_prices: [
      // 옛 응답 칸(B29 #807 로 사라짐) — 남아 와도 화면에 안 나오는지 가드 — 중위 17200 (sections.test "1억 7,200만 없음" 단언 재료)
      { area_m2: 59, households: 116, price_median: 17200, trade_count: 3, price_min: 15700, price_max: 18000, trades: [] } as AreaPrice,
      { area_m2: 84, households: 71, trade_count: 2, price_min: 22000, price_max: 23000, trades: [] },
      { area_m2: 42, households: 12, trade_count: null, price_min: null, price_max: null, trades: [] },
    ],
    ...overrides,
  };
}

/** 59㎡ 정부 전세 신고(세션 581) — 신규 7 · 갱신 3 · 구분 없음 1(일부러 서로 다른 건수) · 목록은 BE 처럼 계약일 내림차순 */
export function makeRent(overrides: Partial<AreaRent> = {}): AreaRent {
  return {
    area_m2: 59, new_count: 7, renew_count: 3, unknown_count: 1,
    deposit_min: 15500, deposit_max: 16800, deposit_median: 16000,
    rate_min: 80, rate_max: 106.7, sale_low: 15000, sale_count: 9,
    deals: [
      { deposit: 16200, date: "2026-12-15", floor: 6, kind: "신규" },
      { deposit: 14300, date: "2026-12-03", floor: 2, kind: "갱신" },
      { deposit: 15900, date: "2026-11-22", floor: 11, kind: null },
      { deposit: 16500, date: "2026-11-09", floor: null, kind: "신규" },
      { deposit: 16800, date: "2026-10-30", floor: 8, kind: "신규" },
      { deposit: 16000, date: "2026-10-21", floor: 9, kind: "신규" },
      { deposit: 14100, date: "2026-10-02", floor: 3, kind: "갱신" },
      { deposit: 15500, date: "2026-09-14", floor: 4, kind: "신규" },
      { deposit: 15800, date: "2026-09-01", floor: 5, kind: "신규" },
      { deposit: 14000, date: "2026-08-08", floor: 7, kind: "갱신" },
      { deposit: 15700, date: null, floor: 1, kind: "신규" },
    ],
    ...overrides,
  };
}

/** 부동산원 시군구 값 — 카드의 지역 줄 재료 */
export const REGION = { region_name: "다라구", region_jeonse_ratio: 72.4, region_jeonse_period: "2026.11" };

/**
 * 59㎡ 2년 거래(세션 600) — 서버처럼 최신순·같은 날은 비싼 것부터. 12건 = 중개 11(지하층 1 포함) + 직거래 1.
 * 그림에 칠하는 거래 10건, 거래 있는 층 8곳(일부러 서로 다른 수) · 12층이 3건
 */
export const FLOOR_TRADES: AreaTrade[] = [
  { price: 17200, date: "2026-07-20", floor: 12, direct: false },
  { price: 16900, date: "2026-07-20", floor: 5, direct: false },
  { price: 14000, date: "2026-06-11", floor: 2, direct: true },
  { price: 18000, date: "2026-05-30", floor: 12, direct: false },
  { price: 15700, date: "2026-03-02", floor: 9, direct: false },
  { price: 16000, date: "2026-01-15", floor: 14, direct: false },
  { price: 14700, date: "2025-12-08", floor: 12, direct: false },
  { price: 16500, date: "2025-10-10", floor: 10, direct: false },
  { price: 17000, date: "2025-08-01", floor: 15, direct: false },
  { price: 16200, date: "2025-06-01", floor: 11, direct: false },
  { price: 20000, date: "2025-04-01", floor: 20, direct: false },
  { price: 15000, date: "2025-03-01", floor: -1, direct: false },
];

export function makeHistory(area = 59): PublicPriceHistory {
  return {
    area_m2: area,
    months: [
      { month: "202411", trade_count: 2, price_min: 15200, price_max: 18000, price_median: 16000 },
      { month: "202512", trade_count: 1, price_min: 14700, price_max: 14700, price_median: 14700 },
      { month: "202602", trade_count: 1, price_min: 16000, price_max: 16000, price_median: 16000 },
      { month: "202604", trade_count: 2, price_min: 16500, price_max: 17000, price_median: 16700 },
      { month: "202605", trade_count: 2, price_min: 17500, price_max: 20000, price_median: 18000 },
      { month: "202606", trade_count: 2, price_min: 15700, price_max: 17200, price_median: 16500 },
      { month: "202607", trade_count: 2, price_min: 16000, price_max: 16500, price_median: 16200 },
    ],
    two_year: { min: 14700, max: 20000, count: 12 },
    basis: `최근 2년 전용 ${area}㎡ 대 정부 실거래 최저~최고(달마다 직거래 제외) · 국토교통부 실거래`,
  };
}

export function makeTrend(): RegionTrend {
  const items = Array.from({ length: 24 }, (_, i) => {
    const t = 2024 * 12 + 9 + i; // 202410 부터
    return {
      period: `${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, "0")}`,
      jeonse_ratio: i === 0 ? 69.2 : i === 23 ? 69.5454 : 68 + (i % 3),
      sale_price_median: i === 0 ? 40000 : i === 23 ? 40600 : 39500 + i * 20,
    };
  });
  return { region_code: "30200", region_name: "유성구", source: "한국부동산원 전국주택가격동향조사", items };
}

export const OFFICIAL: OfficialPriceResponse = {
  complex_no: "6139",
  year: "2026",
  items: [
    { prvuse_ar: 59.9, price_median: 113_000_000, ho_count: 116 },
    { prvuse_ar: 84.9, price_median: 160_000_000, ho_count: 71 },
  ],
};

export const KAPT: KaptInfo = {
  kapt_code: "A1",
  kapt_name: "자연",
  corridor_type: "계단식",
  cost_month: "202607",
  common_cost: null,
  individual_cost: null,
  total_cost: null,
  cost_per_household: 190_000,
  household_count: 199,
};

/** K-apt 기본정보 새 다섯 칸(세션 583) — KAPT 에는 일부러 없다(옛 서버 응답 = 복도만). 가짜 값 */
export const ABOUT = {
  builder: "가나건설",
  office_tel: "0410004033",
  heat_type: "개별난방",
  road_address: "충청남도 아산시 배방읍 가나로 1-2",
  top_floor: 27,
} satisfies Partial<KaptInfo>;

export const SUBWAY: SubwayNearResponse = {
  stations: [
    { station_name: "갑천", lines: ["대전1호선"], distance_m: 1100 },
    { station_name: "유성온천", lines: ["대전1호선"], distance_m: 1400 },
    { station_name: "월평", lines: ["대전1호선"], distance_m: 1420 },
  ],
};

export const HOOD: NeighborhoodInfo = {
  emd_cd: "3020054000",
  emd_nm: "온천2동",
  year: 2024,
  population: 54325,
  avg_age: 36.2,
  one_person_pct: 55,
  households: 30000,
  house_mix: { apt_pct: 40, officetel_pct: 1, row_pct: 2, detached_pct: 52 },
  old_house_pct: 56,
  old_house_cutoff: "2004년 이전",
  corp_cnt: 4819,
  worker_cnt: 20000,
  broker_pct: null,
  flood: { affected: true, pop: 100 },
  landslide: { affected: true, pop: 10 },
  source: "국가데이터처 SGIS 센서스 2024 (온천2동 기준)",
};
