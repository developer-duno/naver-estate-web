import type { Page } from "@playwright/test";
import type { Complex, PublicPriceHistory } from "../../src/types";

const COMPLEX_A: Complex = {
  complex_no: "100000",
  complex_name: "테스트단지A",
  real_estate_type_name: "아파트",
  cortar_address: "서울시 강남구 역삼동",
  road_address: "서울시 강남구 테헤란로 100",
  total_household_count: 520,
  total_dong_count: 6,
  low_floor: 3,
  high_floor: 25,
  use_approve_ymd: "20100315",
  min_supply_area_m2: 59.5,
  max_supply_area_m2: 84.8,
  total_parking_count: 780,
  parking_count_by_household: 1.5,
  heat_method_type: "지역난방",
  heat_fuel_type: "열병합",
  construction_company: "A건설",
  floor_area_ratio: "250%",
  building_coverage_ratio: "18%",
  article_count: 42,
  nearby_median_price: 120000,
  recent_trades_6m: 12,
  // 대표 면적 단지(세션 479 B29 · 489 PR b2) — 최저~최고 + (N건) N = 거래 목록 길이 · 전세가율 범위
  rep_area_m2: 84,
  price_basis: "rep_area",
  area_prices: [
    {
      area_m2: 84, households: 300, trade_count: 3, price_min: 115000, price_max: 128000,
      trades: [
        { price: 128000, date: "2026-07-18", floor: 21, direct: false },
        { price: 99000, date: "2026-06-30", floor: 2, direct: true },
        { price: 115000, date: "2026-06-02", floor: 7, direct: false },
      ],
    },
  ],
  jeonse_rate_min: 58.6,
  jeonse_rate_max: 65.2,
  // 정부 전세 신고(세션 581) — 대표 면적 신규 건수 · 전세가율 = 신규 가운데 값 75,000 ÷ 128,000 ~ ÷ 115,000
  rep_jeonse_new_count: 5,
  area_price_range_source: "정부 실거래 최근 6개월 최저~최고(중개거래 기준), 전용 84㎡ 대는 소수점을 버린 같은 크기끼리 · 전세가율 = 정부 신고 신규 전세 최근 6개월 가운데 값(같은 면적) ÷ 정부 실거래 최저~최고",
  legacy_range: null,
  has_pool: false,
  management_office_tel: "02-555-1234",
};

const COMPLEX_B: Complex = {
  complex_no: "200000",
  complex_name: "테스트단지B",
  real_estate_type_name: "아파트",
  cortar_address: "서울시 서초구 반포동",
  road_address: "서울시 서초구 반포대로 200",
  total_household_count: 340,
  total_dong_count: 4,
  low_floor: 2,
  high_floor: 18,
  use_approve_ymd: "20160820",
  min_supply_area_m2: 84.8,
  max_supply_area_m2: 114.6,
  total_parking_count: 500,
  parking_count_by_household: 1.4,
  heat_method_type: "개별난방",
  heat_fuel_type: "도시가스",
  construction_company: "B건설",
  floor_area_ratio: "220%",
  building_coverage_ratio: "20%",
  article_count: 28,
  nearby_median_price: 180000,
  recent_trades_6m: 7,
  // 옛 값 단지(대표 면적 없음, 세션 479 B29 A') — 마지막 정부 섞인 줄 범위 + 그 달 · 전세가율 비움
  rep_area_m2: null,
  price_basis: "legacy_mixed",
  // 대표 면적은 없지만 범위 있는 면적이 있다(운영 3,631곳 꼴, 세션 491) — 비교표 표엔 안 쓰이고, 실거래가 추이 면적 고르기(defaultArea)만 이 114㎡ 를 고른다
  area_prices: [
    { area_m2: 114, households: 120, trade_count: 2, price_min: 176000, price_max: 186000, trades: [] },
  ],
  jeonse_rate_min: null,
  jeonse_rate_max: null,
  rep_jeonse_new_count: null,
  area_price_range_source: null,
  legacy_range: { lower: 170000, upper: 186000, month: "202503" },
  has_pool: true,
  management_office_tel: "02-555-5678",
};

/**
 * 비교표 실거래가 추이(세션 491 · 세션 583 부터 모두에게) — 띠 그래프 마지막 달 = 오늘 달(currentYm)이라
 * spec 이 이 시각으로 시계를 고정한다(page.clock.setFixedTime) — 사진이 달마다 바뀌지 않게.
 * 고정 달 202511~202609 는 이 시각 기준 24개월 창(202411~202610) 안이다.
 */
export const COMPARE_FIXED_NOW = new Date("2026-10-15T12:00:00+09:00");

const PUBLIC_HISTORY_A: PublicPriceHistory = {
  area_m2: 84,
  months: [
    { month: "202512", trade_count: 2, price_min: 118000, price_max: 124000, price_median: null },
    { month: "202602", trade_count: 1, price_min: 121000, price_max: 121000, price_median: null },
    { month: "202605", trade_count: 3, price_min: 122000, price_max: 130000, price_median: null },
    { month: "202609", trade_count: 2, price_min: 126000, price_max: 132000, price_median: null },
  ],
  two_year: { min: 118000, max: 132000, count: 8 },
  basis: null,
};

/** 단지 B = A 와 다른 가격대(같은 눈금이 사진에 보이게) */
const PUBLIC_HISTORY_B: PublicPriceHistory = {
  area_m2: 114,
  months: [
    { month: "202511", trade_count: 1, price_min: 165000, price_max: 165000, price_median: null },
    { month: "202603", trade_count: 2, price_min: 170000, price_max: 178000, price_median: null },
    { month: "202608", trade_count: 2, price_min: 176000, price_max: 186000, price_median: null },
  ],
  two_year: { min: 165000, max: 186000, count: 5 },
  basis: null,
};

async function fulfillJson(route: import("@playwright/test").Route, body: unknown) {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

/** 비교 화면은 단지 정보와 정부 실거래가 추이만 부른다 — 가격 통계·호가 추이·평형 주소는 가짜 응답을 두지 않는다(세션 583) */
export async function applyCompareMocks(page: Page): Promise<void> {
  await page.route("**/api/complexes/**", async (route) => {
    const url = new URL(route.request().url());
    const parts = url.pathname.split("/").filter(Boolean);
    const id = parts[2];
    const sub = parts[3];

    if (sub === "public-price-history") {
      return fulfillJson(route, id === "100000" ? PUBLIC_HISTORY_A : PUBLIC_HISTORY_B);
    }
    if (!sub) {
      if (id === "100000") return fulfillJson(route, COMPLEX_A);
      if (id === "200000") return fulfillJson(route, COMPLEX_B);
    }
    await route.fulfill({ status: 404, body: "not found" });
  });
}
