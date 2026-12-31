/**
 * 「최근 거래」 건물 그림의 셈(세션 600) — 처음 층 · 꼭대기 · 가까운 층 글 · 층별 가격과 이름표 · 색 눈금.
 * 실행: npx vitest run src/components/complex/consumer/__tests__/floor-building.test.ts
 */
import { describe, expect, it } from "vitest";
import type { AreaTrade } from "@/types";
import {
  bandsOf, buildingTop, FLOOR_LABEL, highestTraded, nearText, paintedTrades, pricesByFloor, ratioOf, startFloor, tagText,
} from "../floor-building";
import { rampColor } from "../block-drawing";
import { FLOOR_TRADES } from "./fixtures";

/** 거래 한 건 — [날짜, 층, 값(만원), 직거래] */
const deal = (date: string | null, floor: number | null, price: number, direct = false): AreaTrade => ({ date, floor, price, direct });

describe("처음 층 — 가장 최근에 중개로 거래된 층", () => {
  it.each([
    { name: "최신 하나", trades: [deal("2026-07-02", 3, 100), deal("2026-06-30", 9, 900)], floor: 3, label: FLOOR_LABEL.latest },
    { name: "같은 날 두 층이면 비싼 쪽", trades: [deal("2026-07-02", 9, 100), deal("2026-07-02", 3, 200)], floor: 3, label: FLOOR_LABEL.latest },
    { name: "값도 같으면 높은 층", trades: [deal("2026-07-02", 3, 100), deal("2026-07-02", 9, 100)], floor: 9, label: FLOOR_LABEL.latest },
    { name: "직거래가 더 최근이면 중개 층 + 「중개로」", trades: [deal("2026-07-09", 8, 100, true), deal("2026-07-02", 3, 100)], floor: 3, label: FLOOR_LABEL.latestBrokered },
    { name: "같은 날 직거래와 중개면 보통 이름표", trades: [deal("2026-07-02", 8, 500, true), deal("2026-07-02", 3, 100)], floor: 3, label: FLOOR_LABEL.latest },
    { name: "최신이 지하층이면 그다음", trades: [deal("2026-07-09", -1, 100), deal("2026-07-02", 3, 100)], floor: 3, label: FLOOR_LABEL.latest },
  ])("$name", ({ trades, floor, label }) => {
    expect(startFloor(trades)).toEqual({ floor, label });
  });

  it("직거래만 · 지하층만 · 빈 목록이면 null(그림 숨김)", () => {
    expect(startFloor([deal("2026-07-02", 3, 100, true)])).toBeNull();
    expect(startFloor([deal("2026-07-02", -1, 100), deal("2026-07-01", null, 100)])).toBeNull();
    expect(startFloor([])).toBeNull();
  });
});

describe("건물 꼭대기", () => {
  it.each([
    { name: "우리 자료", high: 25, kapt: null, traded: 20, want: { top: 25, known: true } },
    { name: "비면 관리사무소 자료로 채움", high: null, kapt: 15, traded: 12, want: { top: 15, known: true } },
    { name: "두 자료가 2층 차이까지는 우리 자료", high: 25, kapt: 23, traded: 20, want: { top: 25, known: true } },
    { name: "3층 이상 다르면 모름", high: 25, kapt: 22, traded: 20, want: { top: 20, known: false } },
    { name: "거래 층이 더 높으면 모름", high: 15, kapt: null, traded: 18, want: { top: 18, known: false } },
    { name: "둘 다 없으면 모름", high: null, kapt: null, traded: 18, want: { top: 18, known: false } },
  ])("$name", ({ high, kapt, traded, want }) => {
    expect(buildingTop(high, kapt, traded)).toEqual(want);
  });

  it("거래된 가장 높은 층은 직거래도 본다 · 층이 빈 거래와 지하층은 0", () => {
    expect(highestTraded([deal("2026-07-02", 3, 100), deal("2026-07-01", 11, 100, true)])).toBe(11);
    expect(highestTraded([deal("2026-07-02", null, 100), deal("2026-07-01", -2, 100)])).toBe(0);
  });
});

describe("층별 가격", () => {
  it("그림에는 중개 · 1층 이상만 — 12건 가운데 10건, 층은 8곳", () => {
    const painted = paintedTrades(FLOOR_TRADES);
    expect(FLOOR_TRADES).toHaveLength(12);
    expect(painted).toHaveLength(10);
    const prices = pricesByFloor(painted);
    expect(prices.size).toBe(8);
    expect(prices.get(12)).toEqual([14700, 17200, 18000]); // 싼 것부터
    expect(prices.has(2)).toBe(false); // 직거래만 있던 층
    expect(prices.has(-1)).toBe(false);
  });

  it("한 층에 칠할 값 — 1건 하나 · 2건 둘 · 3건 이상은 최저와 최고", () => {
    expect(bandsOf([100])).toEqual([100]);
    expect(bandsOf([100, 200])).toEqual([100, 200]);
    expect(bandsOf([100, 150, 180, 200])).toEqual([100, 200]);
  });

  it("색 눈금 — 최저 옅게 · 최고 진하게 · 최저=최고면 가운데 색", () => {
    expect([ratioOf(100, 100, 300), ratioOf(200, 100, 300), ratioOf(300, 100, 300), ratioOf(100, 100, 100)]).toEqual([0, 0.5, 1, 0.5]);
    expect(rampColor(0)).toEqual([255, 220, 188]);
    expect(rampColor(0.5)).toEqual([242, 154, 85]);
    expect(rampColor(1)).toEqual([168, 71, 10]);
  });

  it.each([
    [[49800], "12층 4.98억"],
    [[49800, 50800], "12층 4.98억·5.08억"],
    [[48000, 49000, 50000, 51000, 52000], "12층 5건 4.8~5.2억"],
    [[50000, 50000, 50000], "12층 3건 5억"],
    [[6000], "12층 6,000만"],
    [[9800, 9900, 10500], "12층 3건 9,800만~1.05억"],
    [[49875], "12층 4.99억"],
  ])("이름표 %j → %s", (prices, text) => {
    expect(tagText(12, prices)).toBe(text);
  });

  it("거래 없는 층 이름표는 층만", () => {
    expect(tagText(5, undefined)).toBe("5층");
  });
});

describe("가까운 층 글", () => {
  const painted = paintedTrades(FLOOR_TRADES);

  it("위아래 3개 층의 중개 거래 건수 · 범위 · 가장 최근", () => {
    expect(nearText(painted, 12, 25)).toEqual({
      head: "가까운 층(9~15층) 중개 거래 8건", main: "1억 4,700만~1억 8,000만", tail: "가장 최근: 2026.07.20 · 12층",
    });
  });

  it("1층과 꼭대기에서 잘린다 · 한 층짜리 건물", () => {
    expect(nearText(painted, 2, 25).head).toBe("가까운 층(1~5층) 중개 거래 1건");
    expect(nearText(painted, 20, 21).head).toBe("가까운 층(17~21층) 중개 거래 1건");
    expect(nearText(paintedTrades([deal("2026-07-02", 1, 100)]), 1, 1).head).toBe("가까운 층(1층) 중개 거래 1건");
  });

  it("없으면 「최근 2년 동안 중개 거래 없음」 + 중개 거래가 있는 가장 가까운 층(직거래 층은 세지 않는다)", () => {
    expect(nearText(painted, 1, 25)).toEqual({
      head: "가까운 층(1~4층) 중개 거래", main: "최근 2년 동안 중개 거래 없음", tail: "중개 거래가 있는 가장 가까운 층은 5층이에요.",
    });
  });
});
