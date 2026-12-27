/**
 * 면적별 시세(B27) 화면 회귀 — 세션 474 PR 5. 매물 상세 단지 카드·비교 그래프·면적 묶음 도우미(옛 대시보드 부분은 세션 583 에 화면과 함께 뺐다)
 *
 * 픽스처 = 단지 6139(자연, 대전 유성 궁동) 운영 실측: 대표 59㎡(116세대) 중위 1억 7,200만(3건) ·
 * 84㎡ 2억 2,000만(1건) · 42㎡ 거래 없음 · 59㎡ 전세 시세 없음 · 시군구 전세가율 71.2%.
 * 실행: npx vitest run src/components/complex/__tests__/AreaPriceB27.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { TestQueryProvider } from "@/test-setup";
import InfoCards from "@/components/article/InfoCards";
import CompareCharts from "@/components/CompareCharts";
import { areaGroupOf, areaGroupRange, sameAreaFilters } from "@/lib/area-group";
import type { AreaPrice, AreaTrade, Article, Complex } from "@/types";

// 차트 선 이름(범례)만 글자로 보이게 — Recharts 는 jsdom 에서 그려지지 않는다
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ComposedChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Line: ({ name }: { name?: string }) => (name ? <div data-testid="line-name">{name}</div> : null),
  // 범위 띠·거래 점도 범례 이름이 있으면 같은 자리에(세션 489 B29 — 정부 실거래는 선 대신 띠 + 점)
  Area: ({ name }: { name?: string }) => (name ? <div data-testid="line-name">{name}</div> : null),
  Scatter: ({ name }: { name?: string }) => (name ? <div data-testid="line-name">{name}</div> : null),
  BarChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Bar: () => null,
  Cell: () => null,
  LabelList: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}));

const mockGetPriceHistory = vi.fn();
vi.mock("@/lib/api", () => ({
  getPriceHistory: (...args: unknown[]) => mockGetPriceHistory(...args),
  getPriceStats: vi.fn().mockResolvedValue({ complex_no: "X", total_articles: 0, by_area: [], by_floor: [] }),
  getPyeongDetails: vi.fn().mockResolvedValue({ pyeong_details: [] }),
}));

/** 옛 화면(중위)용 출처 — 화면은 더 이상 읽지 않는다(세션 489 PR b2 G) */
const OLD_SOURCE =
  "정부 실거래 최근 6개월, 전용 59㎡ 대는 소수점을 버린 같은 크기끼리";
/** 범위 화면 출처(BE area_price_range_source 정본 글자) */
const SOURCE =
  "정부 실거래 최근 6개월 최저~최고(중개거래 기준), 전용 59㎡ 대는 소수점을 버린 같은 크기끼리 · 전세가율 = 정부 신고 신규 전세 최근 6개월 가운데 값(같은 면적) ÷ 정부 실거래 최저~최고";

/** 6139 59㎡ 라이브 API 실측(10-31 06:5x) — 거래일 내림차순 */
const T59: AreaTrade[] = [
  { price: 15700, date: "2026-06-26", floor: 4, direct: false },
  { price: 17200, date: "2026-06-05", floor: 8, direct: false },
  { price: 18000, date: "2026-05-05", floor: 7, direct: false },
];

const C6139: Complex = {
  complex_no: "6139",
  complex_name: "자연",
  rep_area_m2: 59,
  // 옛 칸(중위·잡 건수) — 화면이 읽지 않는 것을 단언하려고 일부러 다른 값으로 둔다
  nearby_median_price: 17200,
  recent_trades_6m: 9,
  // BE 가 평형표의 모든 묶음을 대표 먼저·거래 수 순으로 준다(보완 ①) — 거래 없는 42 는 null · trades []
  area_prices: [
    // 옛 응답 칸(B29 #807 로 사라짐) — 남아 와도 화면에 안 나오는지 가드 — 중위 17200 이 와도 1억 7,200만이 안 보이는지
    { area_m2: 59, households: 116, price_median: 17200, trade_count: 3, price_min: 15700, price_max: 18000, trades: T59 } as AreaPrice,
    { area_m2: 84, households: 70, trade_count: 1, price_min: 22000, price_max: 22000,
      trades: [{ price: 22000, date: "2026-07-10", floor: 12, direct: false }] },
    { area_m2: 42, households: 12, trade_count: null, price_min: null, price_max: null, trades: [] },
  ],
  area_price_source: OLD_SOURCE,
  area_price_range_source: SOURCE,
  region_jeonse_ratio: 71.2,
  region_name: "대전 유성구",
  region_jeonse_source: "한국부동산원 전국주택가격동향조사",
  region_jeonse_period: "2026.09",
};

describe("area-group 도우미", () => {
  it("면적 묶음 필터 = N 이상 N+1 미만(서버 <= 비교라 N+0.999) · 경쟁 매물 필터", () => {
    expect(areaGroupRange(84)).toEqual({ min_area_m2: 84, max_area_m2: 84.999 });
    expect(sameAreaFilters("매매", 84.97)).toEqual({ trade_types: "매매", min_area_m2: 84, max_area_m2: 84.999 });
    expect(sameAreaFilters("매매", null)).toEqual({ trade_types: "매매" });
    expect(sameAreaFilters(undefined, undefined)).toBeUndefined();
  });

  it("areaGroupOf = 소수점 버림 · 못 읽음 null", () => {
    expect(areaGroupOf("84.94")).toBe(84);
    expect(areaGroupOf("84.99")).toBe(84);
    expect(areaGroupOf(59.98)).toBe(59);
    expect(areaGroupOf("")).toBeNull();
    expect(areaGroupOf("0")).toBeNull();
    expect(areaGroupOf(undefined)).toBeNull();
  });
});

describe("InfoCards 라벨 (세션 474 B27)", () => {
  it("대표 면적이 있으면 '대표 면적 시세(59㎡)' · '전세가율(이 단지, 같은 면적)' · 매물은 '같은 면적 기준'", () => {
    // 옛 응답 칸(B29 #807 로 사라짐) — 남아 와도 화면에 안 나오는지 가드 — 매물 article_jeonse_ratio 68.2 · 단지 jeonse_rate 61
    render(
      <InfoCards
        article={{ article_no: "A1", complex_no: "6139", trade_type_name: "전세", article_jeonse_ratio: 68.2,
          article_jeonse_ratio_min: 66.7, article_jeonse_ratio_max: 76.4 } as Article}
        complex={{ ...C6139, jeonse_rate: 61, jeonse_rate_min: 72, jeonse_rate_max: 80, rep_jeonse_new_count: 7 } as Complex}
      />,
    );
    expect(screen.getByText("대표 면적 시세(59㎡)")).toBeInTheDocument();
    // F — 비교표와 같은 글자(세션 489 B29) · 중위 1억 7,200만은 안 읽는다
    expect(screen.getByText("1억 5,700만 ~ 1억 8,000만 (3건)")).toBeInTheDocument();
    expect(screen.queryByText("1억 7,200만")).toBeNull();
    expect(screen.getByText("전세가율(이 단지, 같은 면적)")).toBeInTheDocument();
    expect(screen.getByText("72%~80% (신규 7건)")).toBeInTheDocument();
    expect(screen.getByText("전세가율(매물, 같은 면적 기준)")).toBeInTheDocument();
    expect(screen.getByText("66.7%~76.4%")).toBeInTheDocument();   // C — 보증금 ÷ 최고 ~ 최저
    expect(screen.queryByText(/68\.2|61%/)).toBeNull();
    expect(screen.queryByText("주변시세")).toBeNull();
  });

  it("H — 매물 상세 단지 카드: 칸이 없으면(직접 조회 폴백·비로그인) 그 줄을 그리지 않는다 · 값 null 이면 비움", () => {
    // 옛 응답 칸(B29 #807 로 사라짐) — 남아 와도 화면에 안 나오는지 가드 — 단지 jeonse_rate 61
    render(
      <InfoCards
        article={{ article_no: "A1", complex_no: "6139", trade_type_name: "전세", article_jeonse_ratio_min: null, article_jeonse_ratio_max: null }}
        complex={{ ...C6139, area_prices: undefined, jeonse_rate: 61 } as Complex}
      />,
    );
    expect(screen.queryByText("대표 면적 시세(59㎡)")).toBeNull();
    expect(screen.queryByText("전세가율(이 단지, 같은 면적)")).toBeNull();
    expect(screen.queryByText("전세가율(매물, 같은 면적 기준)")).toBeNull();
    expect(document.body.textContent).not.toMatch(/불러오지|못 불러|중위/);
  });
});

describe("InfoCards 옛 값 표시 (보완 F2 → 세션 489 B29 A')", () => {
  it("옛 값 단지는 legacy_range 범위 + 작은 줄 · 전세가율 비움", () => {
    // 옛 응답 칸(B29 #807 로 사라짐) — 남아 와도 화면에 안 나오는지 가드 — 단지 jeonse_rate 53.6
    render(
      <InfoCards
        article={{ article_no: "A1", complex_no: "C8", trade_type_name: "매매" }}
        complex={{ complex_no: "C8", complex_name: "옛값단지", nearby_median_price: 15000, jeonse_rate: 53.6, price_basis: "legacy_mixed",
          jeonse_rate_min: null, jeonse_rate_max: null, legacy_range: { lower: 12000, upper: 18000, month: "202503" } } as Complex}
      />,
    );
    expect(screen.getByText("1억 2,000만 ~ 1억 8,000만 (2025년 3월 거래 · 면적 섞임 · 직거래 포함 · 그 뒤 거래 없음)")).toBeInTheDocument();
    expect(screen.queryByText(/53\.6|옛 값\)|1억 5,000만/)).toBeNull();
  });

  it("legacy_range 가 null 이면 '— (최근 거래 없음)'", () => {
    render(
      <InfoCards
        article={{ article_no: "A1", complex_no: "C8", trade_type_name: "매매" }}
        complex={{ complex_no: "C8", complex_name: "옛값단지", nearby_median_price: 15000, price_basis: "legacy_mixed", legacy_range: null }}
      />,
    );
    expect(screen.getByText("— (최근 거래 없음)")).toBeInTheDocument();
  });
});

describe("CompareCharts 계열 이름 (보완 F5)", () => {
  beforeEach(() => {
    mockGetPriceHistory.mockReset();
  });

  it("그 단지 그래프 면적을 붙인다 — '자연 (59㎡)' · 면적 모르면 '(면적 섞임)'", async () => {
    mockGetPriceHistory.mockImplementation((no: string) => Promise.resolve({
      complex_no: no,
      area_m2: no === "6139" ? 59 : null,
      items: [{ trade_type: "A1", trade_type_label: "매매", price_upper: 1, price_lower: 1, price_avg: 1, base_month: "202605" }],
    }));
    render(
      <CompareCharts complexes={[{ complex_no: "6139", complex_name: "자연" }, { complex_no: "9", complex_name: "옛단지" }]} expandAll />,
      { wrapper: TestQueryProvider },
    );
    await waitFor(() => {
      const names = screen.getAllByTestId("line-name").map((el) => el.textContent);
      expect(names).toEqual(expect.arrayContaining(["자연 (59㎡) 매매", "옛단지 (면적 섞임) 매매"]));
    });
  });
});
