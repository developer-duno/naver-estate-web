/**
 * 그래프 거래 점 기술 확인(세션 479 B29 설계 §2-5 ① · 세션 489 PR b2 D0) — 진짜 Recharts(가짜로 바꾸지 않음)로
 * 범주 축(달) ComposedChart 안 <Scatter data> 가 같은 달에 여러 점을 찍는지 본다.
 * 실측: XAxis 의 allowDuplicatedCategory 기본값(true)이면 Scatter 의 점마다 범주(눈금)가 새로 생긴다
 * → PriceHistoryChart 는 allowDuplicatedCategory={false} 로 같은 달 점을 한 x 에 모은다.
 * recharts 3.11.0(#8150 「draw each row on the tick of its own category」)부터는 기본값에서도 점이 자기 달 눈금을
 * 찾아가 일부는 겹치지만, 같은 달 점이 여전히 두 x 로 갈리고 축에 같은 달 글자가 여러 번 찍힌다 — 그래서 false 가 계속 필요하다.
 * 실행: npx vitest run src/components/__tests__/PriceHistoryChart.scatter.test.tsx
 */
import { cloneElement, type ReactElement } from "react";
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { ComposedChart, Line, Scatter, XAxis, YAxis } from "recharts";
import PriceHistoryChart from "../PriceHistoryChart";
import type { PriceHistoryItem } from "@/types";

// jsdom 은 크기가 0 이라 ResponsiveContainer 가 아무것도 안 그린다 — 그것만 고정 크기로 바꾸고 나머지는 진짜 Recharts
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width?: number; height?: number }> }) =>
      cloneElement(children, { width: 600, height: 320 }),
  };
});

const rows = [
  { month: "26.05", 상한: 18000 },
  { month: "26.06", 상한: 17200 },
];
const points = [
  { month: "26.05", 거래: 18000 },
  { month: "26.06", 거래: 15700 },
  { month: "26.06", 거래: 17200 },
  { month: "26.06", 거래: 16000 },
];

function dotXs(allowDuplicatedCategory: boolean): number[] & { monthTicks: string[] } {
  const { container, unmount } = render(
    <ComposedChart width={600} height={300} data={rows}>
      <XAxis dataKey="month" allowDuplicatedCategory={allowDuplicatedCategory} />
      <YAxis />
      <Line dataKey="상한" isAnimationActive={false} />
      <Scatter data={points} dataKey="거래" isAnimationActive={false} />
    </ComposedChart>,
  );
  const xs = Array.from(container.querySelectorAll(".recharts-scatter-symbol path")).map((d) => Number(d.getAttribute("cx")));
  // x 축 눈금 글자(달 꼴 「26.05」만 — y 축 숫자 눈금은 뺀다)
  const monthTicks = Array.from(container.querySelectorAll("text.recharts-cartesian-axis-tick-value"))
    .map((t) => t.textContent ?? "")
    .filter((s) => /^\d\d\.\d\d$/.test(s));
  unmount();
  return Object.assign(xs, { monthTicks });
}

describe("Recharts 범주 축 + Scatter (D0)", () => {
  it("allowDuplicatedCategory={false} — 한 달 3건이 같은 x 에 점 3개, 다른 달과는 x 가 다르다", () => {
    const xs = dotXs(false);
    expect(xs).toHaveLength(4);
    expect(new Set(xs.slice(1)).size).toBe(1);
    expect(xs[0]).not.toBe(xs[1]);
    expect(xs.monthTicks).toEqual(["26.05", "26.06"]);
  });

  it("기본값(true)이면 같은 달 3건이 한 x 에 모이지 않고 축에 같은 달이 겹쳐 찍힌다 — 위 설정이 필요한 이유", () => {
    const xs = dotXs(true);
    expect(xs).toHaveLength(4);
    // 26.06 세 건이 두 개 이상의 x 로 갈린다(3.10 까지는 4점이 전부 다른 x, 3.11 부터는 일부만 겹침)
    expect(new Set(xs.slice(1)).size).toBeGreaterThan(1);
    // 점마다 범주가 새로 생겨 x 축에 같은 달 글자가 두 번 넘게 찍힌다
    expect(xs.monthTicks.length).toBeGreaterThan(new Set(xs.monthTicks).size);
  });
});

describe("PriceHistoryChart 진짜 Recharts 렌더 (D0 — 실제 컴포넌트)", () => {
  const item = (o: Partial<PriceHistoryItem>): PriceHistoryItem => ({
    trade_type: "A1", trade_type_label: "매매", price_upper: null, price_lower: null, price_avg: null,
    base_month: "202606", series: "정부 실거래", ...o,
  });

  // 6월을 3건으로 둔다 — 2건이면 recharts 3.11 기본값(true)에서도 우연히 한 x 에 모여 설정을 빼도 통과한다(검사관 변이)
  it("202606 세 건은 같은 x · 202605 한 건은 다른 x · 굵은 중위 선(빨강 2px) 없음", () => {
    const { container } = render(
      <PriceHistoryChart
        items={[
          item({ base_month: "202605", price_avg: 18000, range_lower: 18000, range_upper: 18000,
            trades: [{ price: 18000, date: "2026-05-05", floor: 7, direct: false }] }),
          item({ base_month: "202606", price_avg: 16300, range_lower: 15700, range_upper: 17200,
            trades: [{ price: 15700, date: "2026-06-26", floor: 4, direct: false }, { price: 17200, date: "2026-06-05", floor: 8, direct: false },
              { price: 16000, date: "2026-06-15", floor: 11, direct: false }] }),
        ]}
      />,
    );
    const xs = Array.from(container.querySelectorAll(".recharts-scatter-symbol path")).map((d) => Number(d.getAttribute("cx")));
    expect(xs).toHaveLength(4);
    expect(new Set(xs.slice(1)).size).toBe(1);
    expect(xs[0]).not.toBe(xs[1]);
    const thickRed = Array.from(container.querySelectorAll("path.recharts-line-curve"))
      .filter((el) => el.getAttribute("stroke") === "#ef4444" && el.getAttribute("stroke-width") === "2");
    expect(thickRed).toHaveLength(0);
  });
});
