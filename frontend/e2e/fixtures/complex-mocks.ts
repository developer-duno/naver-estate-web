import type { Page, Route } from "@playwright/test";
import type { Complex, KaptInfo, NeighborhoodInfo, PublicPriceHistory, RegionTrend } from "../../src/types";

const COMPLEX: Complex = {
  complex_no: "100000",
  complex_name: "테스트단지",
  real_estate_type_name: "아파트",
  cortar_no: "1168010100",
  sido: "서울",
  sigungu: "강남구",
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
  nearby_median_price: 120000,
  recent_trades_6m: 12,
  // 시세 범위 화면(세션 479 B29 · 489 PR b2) — 대표 면적 최저~최고 + 거래 목록 · 전세가율 범위 · 새 출처 글자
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
    {
      area_m2: 59, households: 220, trade_count: 2, price_min: 93000, price_max: 97000,
      trades: [
        { price: 97000, date: "2026-07-05", floor: 15, direct: false },
        { price: 93000, date: "2026-05-21", floor: 4, direct: false },
      ],
    },
  ],
  // 정부 전세 신고(세션 581) — 84㎡ 신규 5건 · 가운데 값 75,000 ÷ 매매 128,000 ~ ÷ 115,000
  jeonse_rate_min: 58.6,
  jeonse_rate_max: 65.2,
  rep_jeonse_new_count: 5,
  area_rents: [
    {
      area_m2: 84, new_count: 5, renew_count: 1, unknown_count: 0,
      deposit_min: 72000, deposit_max: 78000, deposit_median: 75000,
      rate_min: 58.6, rate_max: 65.2, sale_low: 115000, sale_count: 2,
      deals: [
        { deposit: 78000, date: "2026-07-20", floor: 18, kind: "신규" },
        { deposit: 75000, date: "2026-07-02", floor: 9, kind: "신규" },
        { deposit: 70000, date: "2026-06-24", floor: 5, kind: "갱신" },
        { deposit: 76000, date: "2026-06-11", floor: 14, kind: "신규" },
        { deposit: 74000, date: "2026-05-30", floor: 6, kind: "신규" },
        { deposit: 72000, date: "2026-05-08", floor: 3, kind: "신규" },
      ],
    },
  ],
  region_name: "강남구",
  region_jeonse_ratio: 51.2,
  region_jeonse_period: "2026.09",
  area_price_range_source: "정부 실거래 최근 6개월 최저~최고(중개거래 기준), 전용 84㎡ 대는 소수점을 버린 같은 크기끼리 · 전세가율 = 정부 신고 신규 전세 최근 6개월 가운데 값(같은 면적) ÷ 정부 실거래 최저~최고",
  legacy_range: null,
  // 로그인 응답에만 있는 매물 칸 — 화면에 나오면 안 된다(세션 583)
  article_count: 2,
};

// 단지 화면이 따로 부르는 공개 자료 다섯 가지(공시가격·지하철은 서버 요약 fixtures/public-summary-mocks.mjs "100000" 이 준다)
const HISTORY: PublicPriceHistory = {
  area_m2: 84,
  months: [
    { month: "202411", trade_count: 2, price_min: 104000, price_max: 109000, price_median: 106500 },
    { month: "202505", trade_count: 1, price_min: 111000, price_max: 111000, price_median: 111000 },
    { month: "202512", trade_count: 2, price_min: 112000, price_max: 119000, price_median: 115500 },
    { month: "202606", trade_count: 1, price_min: 115000, price_max: 115000, price_median: 115000 },
    { month: "202607", trade_count: 1, price_min: 128000, price_max: 128000, price_median: 128000 },
  ],
  two_year: { min: 104000, max: 128000, count: 7 },
  // 층을 쌓은 건물(세션 600) — 위 달별 값과 같은 중개 7건 + 직거래 1건 · 최신순
  trades: [
    { price: 128000, date: "2026-07-18", floor: 21, direct: false },
    { price: 99000, date: "2026-06-30", floor: 2, direct: true },
    { price: 115000, date: "2026-06-02", floor: 7, direct: false },
    { price: 119000, date: "2025-12-20", floor: 19, direct: false },
    { price: 112000, date: "2025-12-04", floor: 7, direct: false },
    { price: 111000, date: "2025-05-15", floor: 11, direct: false },
    { price: 109000, date: "2024-11-22", floor: 23, direct: false },
    { price: 104000, date: "2024-11-03", floor: 3, direct: false },
  ],
  basis: "최근 2년 전용 84㎡ 대 정부 실거래 최저~최고(달마다 직거래 제외) · 국토교통부 실거래",
};

const TREND: RegionTrend = {
  region_code: "11680",
  region_name: "강남구",
  source: "한국부동산원 전국주택가격동향조사",
  items: [
    { period: "202410", jeonse_ratio: 49.8, sale_price_median: 230000 },
    { period: "202510", jeonse_ratio: 50.4, sale_price_median: 241000 },
    { period: "202609", jeonse_ratio: 51.2, sale_price_median: 252000 },
  ],
};

// 한 세대 24.5만원 = 서버 요약 kapt_cost.monthly_total 245000 과 같은 값(다르면 관리비 자세히 보기가 안 그려진다)
const KAPT: KaptInfo = {
  kapt_code: "A10000000",
  kapt_name: "테스트단지",
  corridor_type: "계단식",
  builder: "가나건설",
  office_tel: "0200001234",
  heat_type: "지역난방",
  road_address: "서울특별시 강남구 테헤란로 100",
  top_floor: 25,
  cost_month: "202607",
  common_cost: 52_000_000,
  individual_cost: 75_400_000,
  total_cost: 127_400_000,
  cost_per_household: 245_000,
  household_count: 520,
};

const HOOD: NeighborhoodInfo = {
  emd_cd: "1123064000", emd_nm: "역삼1동", year: 2024,
  population: 35000, avg_age: 37.4, one_person_pct: 58, households: 21000,
  house_mix: { apt_pct: 32, officetel_pct: 18, row_pct: 30, detached_pct: 20 },
  old_house_pct: 41, old_house_cutoff: "2004년 이전", corp_cnt: 21000, worker_cnt: 210000, broker_pct: null,
  flood: null, landslide: null,
  source: "국가데이터처 SGIS 센서스 2024 (역삼1동 기준)",
};

const PUBLIC: Record<string, unknown> = {
  "public-price-history": HISTORY,
  "region-trend": TREND,
  kapt: KAPT,
  neighborhood: HOOD,
};

async function fulfillJson(route: Route, body: unknown): Promise<void> {
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

export async function applyComplexMocks(page: Page): Promise<void> {
  await page.route("**/api/complexes/**", async (route) => {
    const url = new URL(route.request().url());
    const parts = url.pathname.split("/").filter(Boolean);
    const sub = parts[3];

    if (!sub) return fulfillJson(route, COMPLEX);
    if (sub in PUBLIC) return fulfillJson(route, PUBLIC[sub]);

    // 매물·평형·호가는 이 화면이 부르지 않는다(세션 583) — complex-visual.spec 이 요청 0 을 확인한다
    await route.fulfill({ status: 404, body: "not found" });
  });

  await page.route("**/api/live/**", async (route) => {
    await route.fulfill({ status: 404, body: "not found" });
  });

  // Header role 결정성 — fetchProfile 1순위 (백엔드 /api/users/me) mock.
  // 응답이 admin 이면 setUserRole('admin') → "관리자" 뱃지 렌더 (Header.tsx L240·370).
  // is_approved_broker: 실서버도 관리자에게 true 를 준다 — 그래도 단지 화면은 모두와 같다(세션 583).
  await page.route("**/api/users/me", async (route) => {
    await fulfillJson(route, { role: "admin", email: "admin@test", is_approved_broker: true });
  });

  // Header role 결정성 — fetchRoleFromSupabase fallback (Supabase PostgREST) mock.
  // supabase-js .single() 은 array[0] 을 추출하므로 PostgREST 응답 형식 그대로.
  await page.route("**/rest/v1/user_profiles**", async (route) => {
    await fulfillJson(route, [{ role: "admin" }]);
  });
}
