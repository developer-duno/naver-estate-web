/**
 * 전세 카드 「전세는 얼마인가」(세션 581) — 정부 전세 신고. 사장님 결정 2026-12-26: 계산은 신규만 · 100% 넘어도 숫자와 사실 한 줄 ·
 * 신규가 없으면 시군구 값만. 글자는 그림 원본(mockup-s581-jeonse·-over)과 지시서 6~9번 그대로.
 * 실행: npx vitest run src/components/complex/consumer/__tests__/JeonseSection.test.tsx
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { AreaRent, Complex } from "@/types";
import JeonseSection, { hasJeonseCard } from "../JeonseSection";
import { AreaChips } from "../PriceRangeSection";
import { REGION, makeComplex, makeRent } from "./fixtures";

const NO_NEW: Partial<AreaRent> = {
  new_count: 0, deposit_min: null, deposit_max: null, deposit_median: null, rate_min: null, rate_max: null,
};
const RENEW_ONLY = makeRent({
  ...NO_NEW, renew_count: 1, unknown_count: 0, deals: [{ deposit: 14300, date: "2026-11-22", floor: 2, kind: "갱신" }],
});

/** 거래 목록이 있는 59㎡ 매매(중개 한 건) — 「중개 매매」라는 말은 이때만 붙는다 */
const TRADED: Complex["area_prices"] = [{ area_m2: 59, trade_count: 1, price_min: 15000, price_max: 15000,
  trades: [{ price: 15000, date: "2026-11-02", floor: 3, direct: false }] }];

function view(overrides: Partial<Complex>, selected: number | null = 59) {
  return render(<JeonseSection complex={makeComplex({ ...REGION, ...overrides })} selected={selected} />);
}

const box = () => screen.getByTestId("consumer-jeonse-box");
const note = () => screen.getByTestId("consumer-jeonse-note").textContent;

describe("JeonseSection", () => {
  it("건수 · 보증금 범위 · 전세가율 상자(견준 매매 건수·지역 값) · 안내와 출처", () => {
    view({ area_rents: [makeRent()] });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("전세는 얼마인가");
    expect(screen.getByTestId("consumer-jeonse-deposit")).toHaveTextContent("전용 59㎡ · 최근 6개월 신규 전세 7건1억 5,500만 ~ 1억 6,800만");
    expect(within(box()).getByText("전세가율 · 매매 9건과 비교")).toBeInTheDocument();
    expect(within(box()).getByText("80% ~ 106.7%")).toBeInTheDocument();
    expect(within(box()).getByText("다라구 아파트 72.4% (2026.11)")).toBeInTheDocument();
    expect(note()).toBe("전세가율은 신규 계약만으로 계산해요. 갱신 계약은 목록에만 보여요. 출처: 국토교통부 전월세 실거래가 · 지역 값은 한국부동산원");
  });

  it("보증금이 한 값이면 하나만", () => {
    view({ area_rents: [makeRent({ new_count: 1, deposit_min: 20000, deposit_max: 20000 })] });
    expect(screen.getByTestId("consumer-jeonse-deposit").textContent).toBe("전용 59㎡ · 최근 6개월 신규 전세 1건2억");
  });

  it("계약 목록 4줄 + 모두 보기 · 구분 세 가지 · 층·날짜가 없으면 비움/날짜 미상", () => {
    view({ area_rents: [makeRent()] });
    const rows = () => within(screen.getByTestId("consumer-rents")).getAllByRole("row").slice(1)
      .map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
    expect(rows()).toEqual([
      ["2026.12.15", "6층", "1억 6,200만", "신규"],
      ["2026.12.03", "2층", "1억 4,300만", "갱신"],
      ["2026.11.22", "11층", "1억 5,900만", "구분 없음"],
      ["2026.11.09", "", "1억 6,500만", "신규"],
    ]);
    const toggle = screen.getByTestId("consumer-rents-toggle");
    expect(toggle).toHaveTextContent("계약 11건 모두 보기 ▾");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(rows()).toHaveLength(11);
    expect(rows()[10]).toEqual(["날짜 미상", "1층", "1억 5,700만", "신규"]);
    expect(toggle).toHaveTextContent("접기 ▴");
  });

  it("4건 이하면 펼치기 단추가 없다", () => {
    view({ area_rents: [makeRent({ deals: makeRent().deals.slice(0, 4) })] });
    expect(screen.queryByTestId("consumer-rents-toggle")).toBeNull();
  });

  it("면적을 바꿨다 돌아오면 목록은 접힌 채", () => {
    const complex = makeComplex({ area_rents: [makeRent(), makeRent({ area_m2: 84 })] });
    const { rerender } = render(<JeonseSection complex={complex} selected={59} />);
    fireEvent.click(screen.getByTestId("consumer-rents-toggle"));
    rerender(<JeonseSection complex={complex} selected={84} />);
    rerender(<JeonseSection complex={complex} selected={59} />);
    expect(screen.getByTestId("consumer-rents-toggle")).toHaveAttribute("aria-expanded", "false");
  });

  it.each([
    [16000, "전세 가운데 값 1억 6,000만이 중개 매매 최저 거래 1억 5,000만보다 높아요"],
    [15000, "전세 가운데 값 1억 5,000만이 중개 매매 최저 거래 1억 5,000만과 같아요"],
  ])("사실 한 줄 — 가운데 값 %i · 매매 최저 1억 5,000만", (deposit_median, text) => {
    view({ area_prices: TRADED, area_rents: [makeRent({ deposit_median })] });
    const line = screen.getByTestId("consumer-jeonse-over");
    expect(line.textContent).toBe(text);
    expect(line).toHaveClass("text-brand-orange-text");
    // 금액 + 조사가 한 덩어리 — 줄 가운데서 안 끊긴다
    for (const span of Array.from(line.querySelectorAll("span"))) expect(span).toHaveClass("whitespace-nowrap");
    expect(line.querySelectorAll("span")).toHaveLength(2);
  });

  it("사실 한 줄 — 억 단위로 떨어지면 「1억이」", () => {
    view({ area_prices: TRADED, area_rents: [makeRent({ deposit_median: 10000, sale_low: 9000 })] });
    expect(screen.getByTestId("consumer-jeonse-over").textContent).toBe("전세 가운데 값 1억이 중개 매매 최저 거래 9,000만보다 높아요");
  });

  // 신고가 짝수 건이면 가운데 값에 반 만원이 나온다(신고는 만원 단위라 .5 뿐 · 20000.4 는 보이는 금액이 같은 경우의 안전장치)
  it.each([
    [20000.5, 20000, "전세 가운데 값 2억 1만이 중개 매매 최저 거래 2억보다 높아요"],
    [20000.4, 20000, "전세 가운데 값 2억이 중개 매매 최저 거래 2억과 같아요"],
  ])("사실 한 줄 — 가운데 값 %d 는 만원으로 반올림해 보인다", (deposit_median, sale_low, text) => {
    view({ area_prices: TRADED, area_rents: [makeRent({ deposit_median, sale_low })] });
    expect(screen.getByTestId("consumer-jeonse-over").textContent).toBe(text);
  });

  it("거래 목록이 있으면 「중개 매매」, 비면 직거래가 섞였을 수 있어 「매매」라고만 한다", () => {
    const area_rents = [makeRent({ deposit_median: 16000 })];
    const { unmount } = view({ area_prices: TRADED, area_rents });
    expect(within(box()).getByText("전세가율 · 중개 매매 9건과 비교")).toBeInTheDocument();
    unmount();
    view({ area_rents });
    expect(within(box()).getByText("전세가율 · 매매 9건과 비교")).toBeInTheDocument();
    expect(screen.getByTestId("consumer-jeonse-over").textContent).toBe("전세 가운데 값 1억 6,000만이 매매 최저 거래 1억 5,000만보다 높아요");
  });

  it("사실 한 줄 — 반올림하면 같아도 원래 값이 최저보다 낮으면 줄 없음", () => {
    view({ area_rents: [makeRent({ deposit_median: 20000.5, sale_low: 20001 })] });
    expect(screen.queryByTestId("consumer-jeonse-over")).toBeNull();
  });

  it("사실 한 줄 — 가운데 값이 최저보다 낮으면 줄 없음", () => {
    view({ area_rents: [makeRent({ deposit_median: 14999 })] });
    expect(screen.queryByTestId("consumer-jeonse-over")).toBeNull();
  });

  it("단지 전체에 신규가 없으면 지역 값만 — 「이 단지는」", () => {
    view({ area_rents: [] });
    expect(box().textContent).toBe("다라구 아파트 전세가율 (2026.11)72.4%");
    expect(note()).toBe("이 단지로 확인된 최근 6개월 신규 전세 신고가 없어 지역 값만 보여요. 출처: 국토교통부 전월세 실거래가 · 지역 값은 한국부동산원");
    expect(screen.queryByTestId("consumer-rents")).toBeNull();
  });

  it("다른 면적에는 신규가 있으면 「전용 59㎡는」 · 갱신 계약은 목록에 보인다", () => {
    view({ area_rents: [makeRent({ area_m2: 84 }), RENEW_ONLY] });
    expect(note()).toBe(
      "전용 59㎡로 확인된 최근 6개월 신규 전세 신고가 없어 지역 값만 보여요. 출처: 국토교통부 전월세 실거래가 · 지역 값은 한국부동산원",
    );
    expect(screen.getByTestId("consumer-rents")).toHaveTextContent("1억 4,300만갱신");
    expect(screen.getByTestId("consumer-jeonse-deposit").textContent).toBe("전용 59㎡ · 최근 6개월 신규 전세 0건");
    expect(box()).not.toHaveTextContent("비교");
  });

  it("신규는 있는데 같은 면적 매매가 없으면 보증금 + 지역 값 + 까닭", () => {
    const noSale = makeRent({ rate_min: null, rate_max: null, sale_low: null, sale_count: 0 });
    view({ area_rents: [noSale], area_prices: [] });
    expect(screen.getByTestId("consumer-jeonse-deposit")).toHaveTextContent("1억 5,500만 ~ 1억 6,800만");
    expect(box().textContent).toBe(
      "다라구 아파트 전세가율 (2026.11)72.4%최근 6개월 같은 면적 매매 거래가 없어 이 단지 전세가율은 계산하지 않았어요",
    );
    expect(screen.queryByTestId("consumer-jeonse-over")).toBeNull();
  });

  it("같은 면적 매매가 직거래뿐이면 「거래가 없어」라고 하지 않는다", () => {
    const noSale = makeRent({ rate_min: null, rate_max: null, sale_low: null, sale_count: 0 });
    view({
      area_rents: [noSale],
      area_prices: [{ area_m2: 59, trade_count: 1, price_min: null, price_max: null,
        trades: [{ price: 9000, date: "2026-11-02", floor: 3, direct: true }] }],
    });
    expect(box()).toHaveTextContent("최근 6개월 같은 면적 매매 거래가 직거래뿐이라 이 단지 전세가율은 계산하지 않았어요");
  });

  it("지역 값이 없으면 그 줄과 출처만 빠진다 · 갱신만 있고 지역 값도 없으면 「지역 값만 보여요」라 하지 않는다", () => {
    const { unmount } = view({ area_rents: [makeRent()], region_jeonse_ratio: null });
    expect(box()).not.toHaveTextContent("다라구");
    expect(note()).toMatch(/출처: 국토교통부 전월세 실거래가$/);
    unmount();
    view({ area_rents: [RENEW_ONLY], region_jeonse_ratio: null });
    expect(screen.queryByTestId("consumer-jeonse-box")).toBeNull();
    expect(note()).toBe("이 단지로 확인된 최근 6개월 신규 전세 신고가 없어요. 출처: 국토교통부 전월세 실거래가");
  });

  it.each<[string, Partial<Complex>]>([
    ["옛 서버 응답(칸 없음)", { area_rents: undefined }],
    ["오피스텔", { area_rents: [makeRent()], real_estate_type_code: "OPST" }],
    ["보여 줄 것이 하나도 없음", { area_rents: [], region_jeonse_ratio: null }],
  ])("카드를 그리지 않는다 — %s", (_name, overrides) => {
    expect(view(overrides).container).toBeEmptyDOMElement();
  });

  it("면적을 못 고른 단지(매매 자료 없음)는 전세 신고가 있는 첫 면적", () => {
    view({ area_rents: [makeRent({ area_m2: 84 })], area_prices: [], rep_area_m2: null }, null);
    expect(screen.getByTestId("consumer-jeonse-deposit")).toHaveTextContent("전용 84㎡");
  });
});

/** 매매 거래가 없는 면적(위 카드 칩을 못 누름)의 신규 전세 — 매매 범위 = 59·84, 없음 = 42·72·99 (보완 14~16) */
describe("JeonseSection — 매매 거래가 없는 면적", () => {
  const noSale = (area_m2: number, new_count: number, extra: Partial<AreaRent> = {}) =>
    makeRent({ area_m2, new_count, rate_min: null, rate_max: null, sale_low: null, sale_count: 0, ...extra });
  // BE 순서(대표 먼저 → 신규 많은 순)와 일부러 다르게 — 신규 많은 순은 화면이 스스로 맞춘다
  const RENTS = [makeRent(), makeRent({ area_m2: 84, new_count: 9 }), noSale(42, 1), noSale(72, 3), { ...RENEW_ONLY, area_m2: 99 }];
  const PRICES = makeComplex().area_prices ?? [];
  const NO_RANGE = PRICES.map((a) => ({ ...a, price_min: null, price_max: null }));
  const noGroup = () => screen.queryByRole("group", { name: "전세 면적 고르기" }) === null;
  const group = () => screen.getByRole("group", { name: "전세 면적 고르기" });
  const chips = () => within(group()).getAllByRole("button").map((b) => b.textContent);
  const pressed = () => within(group()).getAllByRole("button", { pressed: true }).map((b) => b.textContent);
  const pick = (name: string) => fireEvent.click(within(group()).getByRole("button", { name }));
  const HINT = "최근 6개월 중개 매매가 없는 면적의 전세도 볼 수 있어요";

  it("단추 = 위에서 고른 면적 + 매매 범위 없는 면적(신규 있는 것만 · 신규 많은 순) · 누르면 그 면적으로", () => {
    view({ area_rents: RENTS });
    expect(chips()).toEqual(["59㎡ · 신규 7건", "72㎡ · 신규 3건", "42㎡ · 신규 1건"]);
    expect(pressed()).toEqual(["59㎡ · 신규 7건"]);
    expect(screen.getByText(HINT)).toBeInTheDocument();
    pick("72㎡ · 신규 3건");
    expect(pressed()).toEqual(["72㎡ · 신규 3건"]);
    expect(screen.getByTestId("consumer-jeonse-deposit")).toHaveTextContent("전용 72㎡ · 최근 6개월 신규 전세 3건");
    expect(box()).toHaveTextContent("최근 6개월 같은 면적 매매 거래가 없어 이 단지 전세가율은 계산하지 않았어요");
  });

  it("직거래뿐인 면적도 단추로 고를 수 있고, 작은 글자와 상자 글이 서로 어긋나지 않는다", () => {
    const direct72 = { area_m2: 72, trade_count: 1, price_min: null, price_max: null,
      trades: [{ price: 9000, date: "2026-11-02", floor: 3, direct: true }] };
    view({ area_prices: [...PRICES, direct72], area_rents: RENTS });
    expect(screen.getByText(HINT)).toBeInTheDocument();
    pick("72㎡ · 신규 3건");
    expect(box()).toHaveTextContent("최근 6개월 같은 면적 매매 거래가 직거래뿐이라 이 단지 전세가율은 계산하지 않았어요");
  });

  it("단추 크기·색은 위 카드 면적 칩과 같다", () => {
    view({ area_rents: RENTS });
    const mine = within(group()).getAllByRole("button").slice(0, 2).map((b) => b.className);
    render(<AreaChips areaPrices={PRICES} selected={59} onSelect={() => {}} label="위 칩" />);
    const upper = within(screen.getByRole("group", { name: "위 칩" })).getAllByRole("button").slice(0, 2).map((b) => b.className);
    expect(mine).toEqual(upper);
  });

  it("고를 면적이 하나뿐이면 단추 줄도 작은 글자도 없다", () => {
    view({ area_rents: [makeRent(), makeRent({ area_m2: 84 })] });
    expect(noGroup()).toBe(true);
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("위에서 면적을 바꾸면 카드도 돌아온다 — 59 → 안에서 72 → 위 84 → 다시 위 59", () => {
    const complex = makeComplex({ ...REGION, area_rents: RENTS });
    const { rerender } = render(<JeonseSection complex={complex} selected={59} />);
    pick("72㎡ · 신규 3건");
    rerender(<JeonseSection complex={complex} selected={84} />);
    expect(pressed()).toEqual(["84㎡ · 신규 9건"]);
    rerender(<JeonseSection complex={complex} selected={59} />);
    expect(pressed()).toEqual(["59㎡ · 신규 7건"]);
  });

  it("매매 범위가 하나도 없으면 신규가 가장 많은 면적부터(대표 면적이 아니다) · 작은 글자 없음", () => {
    view({ area_prices: NO_RANGE, area_rents: [noSale(59, 2), noSale(42, 1), noSale(72, 3)] });
    expect(chips()).toEqual(["72㎡ · 신규 3건", "59㎡ · 신규 2건", "42㎡ · 신규 1건"]);
    expect(pressed()).toEqual(["72㎡ · 신규 3건"]);
    expect(screen.queryByText(HINT)).toBeNull();
  });

  describe("위에서 눌러 고른 면적(사장님 결정 N24) — 6개월 매매가 없어도 전세 신고가 있으면 따른다", () => {
    const top = (selected: number | null, chosen: boolean, over: Partial<Complex> = {}) =>
      render(<JeonseSection complex={makeComplex({ ...REGION, area_rents: RENTS, ...over })} selected={selected} chosen={chosen} />);
    const shown = () => screen.getByTestId("consumer-jeonse-deposit").textContent;

    it("신규가 더 많은 면적(72)이 있어도 고른 면적(42)을 먼저 — 단추는 겹치지 않는다", () => {
      top(42, true);
      expect(shown()).toContain("전용 42㎡ · 최근 6개월 신규 전세 1건");
      expect(chips()).toEqual(["42㎡ · 신규 1건", "72㎡ · 신규 3건"]);
      expect(pressed()).toEqual(["42㎡ · 신규 1건"]);
      expect(screen.queryByText(HINT)).toBeNull();
      pick("72㎡ · 신규 3건");
      expect(shown()).toContain("전용 72㎡");
    });

    // 화면이 저절로 고른 59 를 손님이 위에서 누르면 면적은 그대로이고 chosen 만 true 가 된다 — 카드 안에서 고른 72 를 지워야 한다
    it("저절로 골라진 면적(59)을 위에서 누르면 카드 안에서 고른 72 를 지우고 59 로 돌아온다", () => {
      const complex = makeComplex({ ...REGION, area_prices: NO_RANGE, area_rents: [noSale(59, 2), noSale(42, 1), noSale(72, 3), noSale(84, 5)] });
      const { rerender } = render(<JeonseSection complex={complex} selected={59} chosen={false} />);
      expect(pressed()).toEqual(["84㎡ · 신규 5건"]);
      pick("72㎡ · 신규 3건");
      expect(shown()).toContain("전용 72㎡");
      rerender(<JeonseSection complex={complex} selected={59} chosen />);
      expect(shown()).toContain("전용 59㎡ · 최근 6개월 신규 전세 2건");
      expect(pressed()).toEqual(["59㎡ · 신규 2건"]);
    });

    it("갱신만 있는 면적(99)도 자료가 있으니 따른다", () => {
      top(99, true);
      expect(shown()).toContain("전용 99㎡ · 최근 6개월 신규 전세 0건");
      expect(chips()).toEqual(["99㎡ · 신규 0건", "72㎡ · 신규 3건", "42㎡ · 신규 1건"]);
    });

    it("고른 면적에 전세 신고가 없으면 신규가 가장 많은 면적", () => {
      top(120, true);
      expect(shown()).toContain("전용 72㎡");
      expect(chips()).toEqual(["72㎡ · 신규 3건", "42㎡ · 신규 1건"]);
    });

    it("아무것도 안 골랐으면 지금과 같다 — 고른 면적 없음 · 저절로 고른 대표 면적", () => {
      const first = top(null, false);
      expect(shown()).toContain("전용 72㎡");
      first.unmount();
      top(42, false, { area_prices: NO_RANGE });
      expect(pressed()).toEqual(["84㎡ · 신규 9건"]);
    });

    it("카드를 그릴지도 같은 판정 — 지역 값이 없어도 고른 면적에 갱신이 있으면 그린다", () => {
      const complex = makeComplex({ area_rents: [makeRent({ ...NO_NEW, deals: [] }), { ...RENEW_ONLY, area_m2: 99 }], region_jeonse_ratio: null });
      expect(hasJeonseCard(complex, 99, true)).toBe(true);
      expect(hasJeonseCard(complex, 59, true)).toBe(false);
    });
  });

  it("매매 범위도 신규도 없으면 신고가 있는 첫 면적", () => {
    view({ area_prices: NO_RANGE, area_rents: [{ ...RENEW_ONLY, area_m2: 99 }] });
    expect(noGroup()).toBe(true);
    expect(screen.getByTestId("consumer-jeonse-deposit")).toHaveTextContent("전용 99㎡ · 최근 6개월 신규 전세 0건");
  });

  it("위에서 고른 면적에 신고가 없어도 다른 면적 전세가 있으면 카드를 그린다 · 출처가 비지 않는다", () => {
    const complex = makeComplex({ area_rents: [noSale(72, 3)], region_jeonse_ratio: null });
    expect(hasJeonseCard(complex, 59)).toBe(true);
    render(<JeonseSection complex={complex} selected={59} />);
    expect(chips()).toEqual(["59㎡ · 신규 0건", "72㎡ · 신규 3건"]);
    expect(note()).toBe("전용 59㎡로 확인된 최근 6개월 신규 전세 신고가 없어요. 출처: 국토교통부 전월세 실거래가");
    pick("72㎡ · 신규 3건");
    expect(screen.getByTestId("consumer-rents")).toBeInTheDocument();
  });

  it("구분이 비어 있는 신고가 그 면적에 있으면 「신규로 적힌」 — 다른 면적에만 있으면 그대로", () => {
    const unknown59 = makeRent({ ...NO_NEW, renew_count: 0, unknown_count: 1, deals: [{ deposit: 15900, date: "2026-11-22", floor: 11, kind: null }] });
    const { unmount } = view({ area_rents: [unknown59, noSale(72, 3)] });
    expect(note()).toMatch(/^전용 59㎡로 확인된 최근 6개월 신규로 적힌 전세 신고가 없어 지역 값만 보여요\./);
    unmount();
    const again = view({ area_rents: [RENEW_ONLY, noSale(72, 3, { unknown_count: 5 })] });
    expect(note()).toMatch(/^전용 59㎡로 확인된 최근 6개월 신규 전세 신고가 없어/);
    again.unmount();
    // 단지 전체를 말할 때는 어느 면적에든 있으면
    view({ area_rents: [RENEW_ONLY, { ...unknown59, area_m2: 84 }] });
    expect(note()).toMatch(/^이 단지로 확인된 최근 6개월 신규로 적힌 전세 신고가 없어/);
  });
});
