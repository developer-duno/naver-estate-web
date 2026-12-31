/**
 * 소비자 화면 섹션 S0~S3(세션 482 PR 1b) — 정상 1 + 빈 자료(카드 숨김) 1씩, 설계 예시값 그대로 나오는지.
 * 세션 524 B40 PR 1: 카드 제목 짧게 · 머리 한 줄 요약 삭제 · 거래 목록 5건 + 모두 보기.
 * 실행: npx vitest run src/components/complex/consumer/__tests__/sections.test.tsx
 */
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import ConsumerHeader from "../ConsumerHeader";
import NeighborhoodSection from "../NeighborhoodSection";
import PriceRangeSection from "../PriceRangeSection";
import PriceTrendSection, { BAND_AXIS_W, JEONSE_MIN_SPAN, MonthBands, axisRange, trendPoints } from "../PriceTrendSection";
import { END_YM, HOOD, OFFICIAL, SUBWAY, makeComplex, makeHistory, makeTrend } from "./fixtures";

/** 서버 공개 요약 빵부스러기 — 링크 재료(compact 기본값 판정·링크 주소 확인용) */
const BREADCRUMB = {
  sido: "대전", sigungu_code: "30200", sigungu_name: "유성구",
  dong_code: "3020012300", dong_name: "봉명동", dong_has_page: true,
};

vi.mock("next/navigation", () => ({ usePathname: () => "/complex/6139" }));

const AREAS = makeComplex().area_prices!;

describe("S0 머리", () => {
  const header = {
    starred: false, onBack: () => {}, onToggleFavorite: () => {}, isCompared: false, compareFull: false, onToggleCompare: () => {},
  };
  it("뒤로·유형 배지·주소 칩 — 한 줄 요약(consumer-summary)은 없다(세션 524 B40 PR 1)", () => {
    render(<ConsumerHeader complex={makeComplex()} {...header} />);
    // 세션 483 PR 3b: 이름은 서버 h1 이 바로 위에 있어 머리 줄에서 뺀다 — 버튼 이름표에만 남는다
    expect(screen.queryByText("자연")).toBeNull();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByRole("button", { name: "자연 비교 추가" })).toBeInTheDocument();
    // 사용승인·세대수·동수는 서버 쪽(세션 524 부터 띠 사실 줄)에 있어 머리 칩에서 뺐다(맹점🟠4⑤) — 주소 칩만
    expect(screen.queryByText("1997년 사용승인")).toBeNull();
    expect(screen.queryByText("199세대")).toBeNull();
    expect(screen.queryByText("1개동")).toBeNull();
    expect(screen.getByRole("button", { name: "이전 페이지" })).toBeInTheDocument();
    expect(screen.getByText("아파트")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "단지 기본 사실" }).textContent).toBe("대전 유성구 봉명동");
    // 범위·한도 요약은 '한눈에 보기' 큰 줄 · 대출 판 큰 줄로 옮겼다(뜻 = LoanEstimateSection·ConsumerComplexView 시험)
    expect(screen.queryByTestId("consumer-summary")).toBeNull();
  });
  it("★·비교는 서버 단추 자리(complex-title-actions · 남색 띠 안)로 옮겨 가 띠 모양(navy) — 머리 줄엔 없음(맹점🟠4④)", async () => {
    const slot = document.createElement("div");
    slot.id = "complex-title-actions";
    document.body.appendChild(slot);
    try {
      const { container } = render(<ConsumerHeader complex={makeComplex()} {...header} />);
      expect(await within(slot).findByRole("button", { name: "자연 비교 추가" })).toBeInTheDocument();
      const star = within(slot).getByRole("button", { name: "즐겨찾기 추가" });
      expect(star.textContent).toBe("☆즐겨찾기");
      expect(star.className).toContain("min-h-11");
      expect(within(container).queryByRole("button", { name: "자연 비교 추가" })).toBeNull();
      expect(within(container).getByRole("button", { name: "이전 페이지" })).toBeInTheDocument();
    } finally {
      slot.remove();
    }
  });
});

describe("S1 최근 거래(옛 얼마짜리 집인가)", () => {
  const base = { name: "자연", areaPrices: AREAS, selected: 59, onSelect: () => {}, twoYear: { min: 14700, max: 20000 } };

  it("면적 칩 · 2년 막대 · 2년 최저/최고만 — 범위 숫자·공시가·관리비는 서버 '한눈에 보기'로 옮겼다(세션 483 PR 3b)", () => {
    const { container } = render(<PriceRangeSection {...base} />);
    expect(screen.getByTestId("consumer-range-bar")).toBeInTheDocument();
    expect(screen.getByText("2년 최저 1억 4,700만")).toBeInTheDocument();
    expect(screen.getByText("2년 최고 2억")).toBeInTheDocument();
    expect(screen.getByText("주황 띠 = 전용 59㎡ 최근 6개월 거래 범위")).toBeInTheDocument();
    expect(screen.queryByTestId("consumer-range")).toBeNull(); // 큰 범위 숫자 줄 삭제
    expect(container.textContent).not.toMatch(/1억 5,700만|1억 1,300만|약 19만 원|공시가격|관리비/);
    expect(container.textContent).not.toMatch(/중위|1억 7,200만/); // 이 단지 중위값(17200)은 어디에도 없다
  });

  it("공시가격 작은 상자 — 고른 면적 공시가격 · '실거래의 N~M%', 면적을 바꾸면 따라 바뀐다(맹점🟠4①②, #773 그대로)", () => {
    const { rerender } = render(<PriceRangeSection {...base} official={OFFICIAL} />);
    const box = () => screen.getByTestId("consumer-official-box").textContent;
    expect(box()).toBe("공시가격 20261억 1,300만 · 실거래의 63~72%");
    rerender(<PriceRangeSection {...base} official={OFFICIAL} selected={84} />);
    expect(box()).toBe("공시가격 20261억 6,000만 · 실거래의 70~73%");
  });

  it("거래 없는 면적 칩은 흐리게 '거래 없음'·누를 수 없음 · 다른 면적을 누르면 onSelect", () => {
    const onSelect = vi.fn();
    render(<PriceRangeSection {...base} onSelect={onSelect} />);
    const dim = screen.getByRole("button", { name: /42㎡ · 거래 없음/ });
    expect(dim).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /84㎡/ }));
    expect(onSelect).toHaveBeenCalledWith(84);
  });

  it("2년 중개 거래가 있는 면적은 6개월 범위가 없어도 누를 수 있다 · 없는 면적은 '최근 2년 중개 거래 없음' · 면적표에 없는 면적도 그린다(세션 600)", () => {
    const onSelect = vi.fn();
    const { rerender } = render(<PriceRangeSection {...base} onSelect={onSelect} tradeAreas={[59, 84, 42, 101]} />);
    fireEvent.click(screen.getByRole("button", { name: "42㎡ · 12세대" }));
    fireEvent.click(screen.getByRole("button", { name: "101㎡" }));
    expect(onSelect.mock.calls).toEqual([[42], [101]]);
    rerender(<PriceRangeSection {...base} onSelect={onSelect} tradeAreas={[59, 84]} />);
    expect(screen.getByRole("button", { name: "42㎡ · 최근 2년 중개 거래 없음" })).toBeDisabled();
  });

  it("6개월이 하나도 없는 단지도 2년 거래가 있으면 면적 줄이 나온다 · 공시가격은 고른 면적(비율 없이)(세션 600)", () => {
    const none = AREAS.map((a) => ({ ...a, price_min: null, price_max: null }));
    const props = { ...base, areaPrices: none, selected: 84, official: OFFICIAL, trades: [{ price: 20000, date: "2025-03-02", floor: 3, direct: false }] };
    render(<PriceRangeSection {...props} tradeAreas={[84]} />);
    expect(screen.getByRole("group", { name: "면적 고르기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /59㎡/ })).toBeDisabled();
    expect(screen.getByTestId("consumer-trade-count").textContent).toBe("전용 84㎡ · 최근 2년 중개 거래 1건");
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("최근 6개월 중개 거래 없음 · 2년 범위 1억 4,700만~2억");
    expect(screen.getByTestId("consumer-official-box").textContent).toBe("공시가격 2026 · 전용 84㎡1억 6,000만");
  });

  it("거래 목록이 있으면 표 — 직거래는 '직거래'(#773 부터 라이브에 보이던 표 그대로)", () => {
    const areas = makeComplex({
      area_prices: [{
        ...AREAS[0],
        trades: [
          { price: 17200, date: "2026-06-21", floor: 5, direct: false },
          { price: 14000, date: "2026-06-02", floor: 2, direct: true },
        ],
      }],
    }).area_prices!;
    render(<PriceRangeSection {...base} areaPrices={areas} />);
    const table = screen.getByTestId("consumer-trades");
    expect(within(table).getByText("2026.06.21")).toBeInTheDocument();
    expect(within(table).getByText("5층")).toBeInTheDocument();
    expect(within(table).getByText("직거래")).toBeInTheDocument();
  });

  /** 거래 n건(최신순) — 날짜가 하루씩 앞으로 */
  const tradesOf = (n: number, base = 15000) =>
    Array.from({ length: n }, (_, i) => ({ price: base + i * 100, date: `2026-06-${String(28 - i).padStart(2, "0")}`, floor: i + 1, direct: false }));

  it("거래 목록은 최근 5건 + 「N건 모두 보기 ▾」 → 전부 + 「접기 ▴」 → 다시 5건(세션 524 B40 PR 1)", () => {
    const areas = makeComplex({ area_prices: [{ ...AREAS[0], trades: tradesOf(7) }] }).area_prices!;
    render(<PriceRangeSection {...base} areaPrices={areas} />);
    const rows = () => screen.getByTestId("consumer-trades").querySelectorAll("tbody tr").length;
    expect(rows()).toBe(5);
    expect(screen.getByTestId("consumer-trades").textContent).toContain("2026.06.28"); // 최신(맨 앞)부터
    const btn = screen.getByRole("button", { name: "7건 모두 보기 ▾" });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(btn.getAttribute("aria-controls")).toBe(screen.getByTestId("consumer-trades").id);
    fireEvent.click(btn);
    expect(rows()).toBe(7);
    expect(screen.getByRole("button", { name: "접기 ▴" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "접기 ▴" }));
    expect(rows()).toBe(5);
  });

  it("거래가 5건 이하면 단추 없음", () => {
    const areas = makeComplex({ area_prices: [{ ...AREAS[0], trades: tradesOf(5) }] }).area_prices!;
    render(<PriceRangeSection {...base} areaPrices={areas} />);
    expect(screen.getByTestId("consumer-trades").querySelectorAll("tbody tr")).toHaveLength(5);
    expect(screen.queryByTestId("consumer-trades-toggle")).toBeNull();
  });

  it("펼친 뒤 면적을 바꾸면 다시 접힌다 · 그 면적 거래 수가 단추 글자", () => {
    const areas = makeComplex({
      area_prices: [{ ...AREAS[0], trades: tradesOf(7) }, { ...AREAS[1], trades: tradesOf(9, 22000) }],
    }).area_prices!;
    function Harness() {
      const [sel, setSel] = useState<number | null>(59);
      return <PriceRangeSection {...base} areaPrices={areas} selected={sel} onSelect={setSel} />;
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "7건 모두 보기 ▾" }));
    expect(screen.getByTestId("consumer-trades").querySelectorAll("tbody tr")).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: /84㎡/ }));
    expect(screen.getByTestId("consumer-trades").querySelectorAll("tbody tr")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "9건 모두 보기 ▾" })).toHaveAttribute("aria-expanded", "false");
  });

  it("A 펼침 → B → 다시 A = A 는 접힌 채(5줄 · 「N건 모두 보기 ▾」) — 면적이 바뀌는 순간 접힘(세션 524 검사 🟡①)", () => {
    const areas = makeComplex({
      area_prices: [{ ...AREAS[0], trades: tradesOf(7) }, { ...AREAS[1], trades: tradesOf(9, 22000) }],
    }).area_prices!;
    function Harness() {
      const [sel, setSel] = useState<number | null>(59);
      return <PriceRangeSection {...base} areaPrices={areas} selected={sel} onSelect={setSel} />;
    }
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "7건 모두 보기 ▾" }));
    expect(screen.getByTestId("consumer-trades").querySelectorAll("tbody tr")).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: /84㎡/ }));
    fireEvent.click(screen.getByRole("button", { name: /59㎡/ }));
    expect(screen.getByTestId("consumer-trades").querySelectorAll("tbody tr")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "7건 모두 보기 ▾" })).toHaveAttribute("aria-expanded", "false");
  });

  it("거래 목록이 비면 표 생략", () => {
    render(<PriceRangeSection {...base} />);
    expect(screen.queryByTestId("consumer-trades")).toBeNull();
  });

  it("2년 최저=최고(막대 못 그림)면 '2년 거래' 한 줄", () => {
    render(<PriceRangeSection {...base} twoYear={{ min: 17000, max: 17000 }} />);
    expect(screen.queryByTestId("consumer-range-bar")).toBeNull();
    expect(screen.getByText("2년 거래 1억 7,000만")).toBeInTheDocument();
  });

  const empty = AREAS.map((a) => ({ ...a, price_min: null, price_max: null }));
  it("6개월·2년 모두 없으면 '최근 2년 중개 거래 기록 없음'", () => {
    render(<PriceRangeSection {...base} areaPrices={empty} selected={null} twoYear={null} />);
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("최근 2년 중개 거래 기록 없음");
    expect(screen.queryByTestId("consumer-range-bar")).toBeNull();
  });

  it("6개월 없고 2년 있으면 '최근 6개월 거래 없음 · 2년 범위' (보완 F5)", () => {
    render(<PriceRangeSection {...base} areaPrices={empty} selected={59} twoYear={{ min: 14700, max: 20000 }} />);
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("전용 59㎡ · 최근 6개월 중개 거래 없음 · 2년 범위 1억 4,700만~2억");
  });

  it("고른 면적에만 2년 거래가 없으면 그 면적을 적는다 — 단지 전체에 없다고 읽히지 않게(B91)", () => {
    render(<PriceRangeSection {...base} areaPrices={empty} selected={84} twoYear={null} />);
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("전용 84㎡ · 최근 2년 중개 거래 기록 없음");
  });

  it("2년 답을 받기 전엔 '2년 기록 없음'을 단정하지 않는다", () => {
    render(<PriceRangeSection {...base} areaPrices={empty} selected={59} twoYear={null} twoYearReady={false} />);
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("전용 59㎡ · 최근 6개월 중개 거래 없음");
  });

  it("오피스텔은 '정부 실거래 자료를 아직 받지 않아요' (보완 F4)", () => {
    render(<PriceRangeSection {...base} areaPrices={empty} selected={null} twoYear={null} officetel />);
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("오피스텔은 정부 실거래 자료를 아직 받지 않아요");
  });
});

describe("S2 2년 동안 어떻게 변했나", () => {
  it("띠 7개(1건 달은 점) · 지역 문장 설계 예시 그대로", () => {
    const { container } = render(<PriceTrendSection history={makeHistory()} trend={makeTrend()} endYm={END_YM} />);
    const bands = screen.getByTestId("consumer-bands");
    expect(bands.querySelectorAll("[data-month]")).toHaveLength(7);
    expect(bands.querySelectorAll("circle")).toHaveLength(2); // 202512·202602 = 1건
    expect(bands.querySelector('[data-month="202501"]')).toBeNull(); // 빈 달은 비움
    expect(bands.textContent).toContain("24.11");
    expect(bands.textContent).toContain("26.10");
    // 빵부스러기가 없으면(기본 compact = 플래그 && 빵부스러기 → false) #773 그대로 — 문장 + 2년 선 그래프(결정 28)
    expect(screen.getByTestId("consumer-region-sentence").textContent).toBe(
      "유성구 아파트는 2년 동안 중위 매매가 4억→4억 600만 · 전세가율 69.2%→69.5%",
    );
    expect(container.textContent).toContain("한국부동산원 전국주택가격동향조사 2024.10~2026.09");
    expect(container.querySelector('a[href^="/region"]')).toBeNull();
  });

  it("두 선 양 끝 값 라벨 — 4억 / 4억 600만 · 69.2% / 69.5%(빵부스러기 없음 = 그래프 있음)", () => {
    render(<PriceTrendSection history={null} trend={makeTrend()} endYm={END_YM} />);
    const sale = screen.getByTestId("trend-sale_price_median");
    const jeonse = screen.getByTestId("trend-jeonse_ratio");
    expect(Array.from(sale.querySelectorAll("text")).map((t) => t.textContent)).toEqual(["4억", "4억 600만"]);
    expect(Array.from(jeonse.querySelectorAll("text")).map((t) => t.textContent)).toEqual(["69.2%", "69.5%"]);
  });

  it("지역 페이지가 열린 뒤(compact) = 한 줄(전세가율 처음→끝) + 시군구 허브 링크 · 선 그래프 없음", () => {
    const { container } = render(
      <PriceTrendSection history={null} trend={makeTrend()} endYm={END_YM} breadcrumb={BREADCRUMB} compact />,
    );
    expect(screen.getByTestId("consumer-region-sentence").textContent).toBe(
      "유성구 아파트 2년 중위 매매가 4억→4억 600만 · 전세가율 69.2%→69.5% · 한국부동산원 전국주택가격동향조사 2024.10~2026.09 유성구 지역 정보",
    );
    expect(container.querySelector("[data-testid^='trend-']")).toBeNull();
    expect(container.querySelector('a[href="/region/30200"]')).not.toBeNull();
  });

  it("기본 compact(결정 30) — 빵부스러기가 있으면 한 줄 + 허브 링크(동 페이지 유무 무관), 없으면 선 그래프", () => {
    const { container, rerender } = render(
      <PriceTrendSection history={null} trend={makeTrend()} endYm={END_YM} breadcrumb={{ ...BREADCRUMB, dong_has_page: false }} />,
    );
    expect(container.querySelector("[data-testid^='trend-']")).toBeNull();
    expect(container.querySelector('a[href="/region/30200"]')).not.toBeNull();
    rerender(<PriceTrendSection history={null} trend={makeTrend()} endYm={END_YM} breadcrumb={BREADCRUMB} />);
    expect(container.querySelector('a[href="/region/30200"]')).not.toBeNull();
    rerender(<PriceTrendSection history={null} trend={makeTrend()} endYm={END_YM} breadcrumb={null} />);
    expect(container.querySelector("[data-testid^='trend-']")).not.toBeNull();
    expect(container.querySelector('a[href^="/region"]')).toBeNull();
  });

  it("축 범위 — 전세가율은 최소 5%p(좁으면 가운데 ±2.5), 그 밖은 최소~최대 + 10% 여백 · 0부터 아님", () => {
    expect(JEONSE_MIN_SPAN).toBe(5);
    expect(axisRange([69.1, 70.1], 5).map((v) => +v.toFixed(2))).toEqual([67.1, 72.1]);
    expect(axisRange([60, 70], 5)).toEqual([59, 71]);
    expect(axisRange([40000, 40600])).toEqual([39940, 40660]);
  });

  it("전세가율 69.1~70.1 이면 y 차이가 그림 칸 높이의 20% 이하(1%p ÷ 5%p) — 과장 없음", () => {
    const items = Array.from({ length: 24 }, (_, i) => ({
      period: `2025${String((i % 12) + 1).padStart(2, "0")}`,
      jeonse_ratio: i === 3 ? 69.1 : i === 17 ? 70.1 : 69.6,
      sale_price_median: 40000,
    }));
    const ys = trendPoints(items, "jeonse_ratio").map((p) => p.y);
    const plot = 96 - 16 - 16;
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(plot * 0.2 + 1e-9);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(plot * 0.19);
  });

  it("둘 다 비면 카드 숨김", () => {
    const { container } = render(
      <PriceTrendSection history={{ ...makeHistory(), months: [], two_year: null }} trend={{ ...makeTrend(), items: [] }} endYm={END_YM} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("지역만 있으면 띠 없이 지역만", () => {
    render(<PriceTrendSection history={null} trend={makeTrend()} endYm={END_YM} />);
    expect(screen.queryByTestId("consumer-bands")).toBeNull();
    expect(screen.getByTestId("consumer-region-sentence")).toBeInTheDocument();
  });

  // 세션 491 — 비교표가 세로 범위를 밖에서 넣는다(단지끼리 같은 눈금). 안 넣으면 그 단지 two_year 그대로
  it("MonthBands range 를 넣으면 눈금이 그 범위 · 안 넣으면 그 단지 2년 범위", () => {
    const { unmount } = render(<MonthBands history={makeHistory()} endYm={END_YM} range={{ min: 10000, max: 25000 }} />);
    const wide = screen.getByTestId("consumer-bands");
    expect(wide.textContent).toContain("2억5,000만");
    expect(wide.textContent).toContain("1억");
    expect(wide.textContent).not.toContain("1억4,700만");
    // 같은 달(202605 최고 2억)의 띠 위쪽이 넓은 범위에선 맨 위가 아니다
    const topWide = Number(wide.querySelector('[data-month="202605"]')!.getAttribute("y"));
    unmount();
    render(<MonthBands history={makeHistory()} endYm={END_YM} />);
    const own = screen.getByTestId("consumer-bands");
    expect(own.textContent).toContain("2억");
    expect(own.textContent).toContain("1억4,700만");
    expect(Number(own.querySelector('[data-month="202605"]')!.getAttribute("y"))).toBeLessThan(topWide);
  });

  // 세션 491 사장님 "눈금 글자를 그래프 왼쪽 바깥으로" — 최고·최저 글자는 오른쪽 끝을 띠 영역 시작 왼쪽에 둔다(겹침 0)
  it("MonthBands 최고·최저 글자는 띠 영역 왼쪽 바깥 — 띠·점은 모두 그 오른쪽", () => {
    render(<MonthBands history={makeHistory()} endYm={END_YM} />);
    const bands = screen.getByTestId("consumer-bands");
    const labels = ["max", "min"].map((k) => bands.querySelector(`[data-axis="${k}"]`)!);
    for (const t of labels) {
      expect(t.getAttribute("text-anchor")).toBe("end");
      expect(Number(t.getAttribute("x"))).toBeLessThan(BAND_AXIS_W);
    }
    const lefts = [
      ...Array.from(bands.querySelectorAll("rect[data-month]")).map((r) => Number(r.getAttribute("x"))),
      ...Array.from(bands.querySelectorAll("circle[data-month]")).map((c) => Number(c.getAttribute("cx")) - Number(c.getAttribute("r"))),
    ];
    expect(lefts.length).toBeGreaterThan(0);
    expect(Math.min(...lefts)).toBeGreaterThanOrEqual(BAND_AXIS_W);
  });
});

describe("S3 주변은 어떤가", () => {
  it("지하철 3역 · 동네 숫자 · 위험 칩 2 — 동 페이지 없는 작은 동(기본 compact false)엔 #773 그대로(결정 28·30)", () => {
    const { container } = render(
      <NeighborhoodSection stations={SUBWAY.stations} neighborhood={HOOD} breadcrumb={{ ...BREADCRUMB, dong_has_page: false }} />,
    );
    expect(screen.getByText("갑천역")).toBeInTheDocument();
    expect(screen.getByText("1.1km")).toBeInTheDocument();
    expect(screen.getByText("대전1호선 · 직선거리")).toBeInTheDocument();
    expect(screen.getByText("5만 4,325명")).toBeInTheDocument();
    expect(screen.getByText(/평균 36세/)).toBeInTheDocument();
    expect(screen.getByText("55%")).toBeInTheDocument();
    expect(screen.getByText("사업체 4,819곳")).toBeInTheDocument();
    expect(screen.getByText("2004년 이전 집")).toBeInTheDocument();
    expect(screen.getByText("아파트 40% · 오피스텔 1% · 다세대 2% · 단독 52%")).toBeInTheDocument();
    expect(screen.getByText("홍수 위험지도 영향 동")).toBeInTheDocument();
    expect(screen.getByText("산사태 위험지도 영향 동")).toBeInTheDocument();
    expect(screen.getByText(HOOD.source)).toBeInTheDocument();
    expect(container.querySelector('a[href^="/region"]')).toBeNull();
  });

  it("기본 compact(결정 30) — 동 페이지 있는 동 = 한 줄 + 동 페이지 링크 · 없는 동 = 전부(링크 0) · 빵부스러기 없음 = 전부", () => {
    const { container, rerender } = render(<NeighborhoodSection stations={[]} neighborhood={HOOD} breadcrumb={BREADCRUMB} />);
    expect(container.querySelector('a[href="/region/30200/3020012300"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/위험지도|사업체/);
    rerender(<NeighborhoodSection stations={[]} neighborhood={HOOD} breadcrumb={{ ...BREADCRUMB, dong_has_page: false }} />);
    expect(container.textContent).toContain("사업체 4,819곳");
    expect(container.textContent).toContain("홍수 위험지도 영향 동");
    expect(container.querySelector('a[href^="/region"]')).toBeNull();
    rerender(<NeighborhoodSection stations={[]} neighborhood={HOOD} breadcrumb={null} />);
    expect(container.textContent).toContain("사업체 4,819곳");
  });

  it("위험 영향 없으면 칩 없음", () => {
    render(<NeighborhoodSection stations={[]} neighborhood={{ ...HOOD, flood: { affected: false }, landslide: null }} />);
    expect(screen.queryByText(/위험지도 영향 동/)).toBeNull();
    expect(screen.queryByTestId("consumer-subway")).toBeNull();
  });

  it("지역 페이지가 열린 뒤(compact) = 동네 한 줄 + 동 페이지 링크(없으면 허브) · 칸·띠·위험지도 없음", () => {
    const { container, rerender } = render(
      <NeighborhoodSection stations={SUBWAY.stations} neighborhood={HOOD} breadcrumb={BREADCRUMB} compact />,
    );
    expect(screen.getByTestId("consumer-neighborhood").textContent).toBe(
      `온천2동 사는 사람 5만 4,325명 · 1인 가구 55% · 아파트 40% · ${HOOD.source} 동네 정보 더 보기`,
    );
    expect(container.textContent).not.toMatch(/위험지도|사업체|단독 52%/);
    expect(container.querySelector('a[href="/region/30200/3020012300"]')).not.toBeNull();
    rerender(<NeighborhoodSection stations={SUBWAY.stations} neighborhood={HOOD} breadcrumb={{ ...BREADCRUMB, dong_has_page: false }} compact />);
    expect(container.querySelector('a[href="/region/30200"]')).not.toBeNull();
  });

  it("동네 없으면 지하철만", () => {
    render(<NeighborhoodSection stations={SUBWAY.stations} neighborhood={null} />);
    expect(screen.queryByTestId("consumer-neighborhood")).toBeNull();
    expect(screen.getByTestId("consumer-subway")).toBeInTheDocument();
  });

  it("둘 다 없으면 카드 숨김", () => {
    const { container } = render(<NeighborhoodSection stations={[]} neighborhood={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
