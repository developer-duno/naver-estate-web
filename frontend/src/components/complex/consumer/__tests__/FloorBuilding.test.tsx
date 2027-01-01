/**
 * 건물 그림(세션 600) — 층 수 · 칠한 칸 · 이름표가 겹치지 않음 · 단지 이름 · 글 대체 · 최고층을 모를 때.
 * 실행: npx vitest run src/components/complex/consumer/__tests__/FloorBuilding.test.tsx
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import FloorBuilding from "../FloorBuilding";
import { TAG_GAP } from "../floor-tags";
import { FLOOR_LABEL, paintedTrades, type FloorTrade } from "../floor-building";
import { FLOOR_TRADES } from "./fixtures";

const LONG_NAME = "새샘9단지세종중흥S클래스리버뷰(3-3생활권 M1블럭)";

function draw(over: Partial<React.ComponentProps<typeof FloorBuilding>> = {}) {
  const props = {
    name: "자연", painted: paintedTrades(FLOOR_TRADES), top: 25, known: true, floor: 12, empty: false, label: FLOOR_LABEL.latest, onPick: () => {},
  };
  return render(<FloorBuilding {...props} {...over} />);
}
const picture = () => screen.getByTestId("consumer-building");
const tagOf = (n: number) => picture().querySelector(`[data-tag="${n}"]`)?.textContent;

describe("FloorBuilding", () => {
  it("층을 꼭대기까지 쌓고 거래 있는 층만 칠한다 — 1건 한 칸 · 3건은 위아래 두 칸", () => {
    draw();
    expect(picture().querySelectorAll("[data-floor]")).toHaveLength(25);
    expect(picture().querySelectorAll('[data-floor]:not([data-bands="0"])')).toHaveLength(8);
    expect(picture().querySelector('[data-floor="12"]')).toHaveAttribute("data-bands", "2");
    expect(picture().querySelector('[data-floor="9"]')).toHaveAttribute("data-bands", "1");
    expect(picture().querySelector('[data-floor="2"]')).toHaveAttribute("data-bands", "0"); // 직거래만 있던 층
    expect(tagOf(12)).toBe("12층 3건 1.47~1.8억");
    expect(tagOf(9)).toBe("9층 1.57억");
    expect(screen.getByText(FLOOR_LABEL.latest)).toBeInTheDocument();
  });

  it.each([[3, 166], [15, 370], [25, 540], [26, 540], [84, 540]])("%i층 건물 그림 높이 %i", (top, height) => {
    draw({ top, floor: 1, painted: [{ price: 100, date: "2026-07-02", floor: 1, direct: false }] });
    expect(picture()).toHaveAttribute("viewBox", `0 0 358 ${height}`);
  });

  // 건물을 50번 그려 무겁다 — 한 시험에 몰면 부하 때 시간 한도를 넘어 층수마다 나눈다
  const FULL = [true, false].flatMap((known) => [3, 25, 26, 35, 84].map((top) => [known, top] as const));
  it.each(FULL)("층마다 거래가 있어도 이름표가 겹치지 않고 그림 안에 있다 — 고른 층과 가까운 층은 모두 달린다(최고층 앎 %s · %i층)", (known, top) => {
    const painted: FloorTrade[] = Array.from({ length: top }, (_, i) => ({ price: 30000 + i * 10, date: "2026-07-02", floor: i + 1, direct: false }));
    for (const floor of [1, 2, Math.ceil(top / 2), top - 1, top]) {
      const { unmount } = draw({ top, known, floor, painted });
      const tags = [...picture().querySelectorAll("[data-tag]")];
      const ys = tags.map((t) => Number(t.getAttribute("data-y"))).sort((a, b) => a - b);
      const gaps = ys.slice(1).map((y, i) => y - ys[i]);
      const height = Number(picture().getAttribute("viewBox")!.split(" ")[3]);
      const at = `${known} ${top}층 건물 ${floor}층`;
      expect(Math.min(...gaps), at).toBeGreaterThanOrEqual(TAG_GAP - 0.001);
      expect(ys[0], at).toBeGreaterThanOrEqual(8);
      expect(ys[ys.length - 1], at).toBeLessThanOrEqual(height - 8);
      const shown = new Set(tags.map((t) => Number(t.getAttribute("data-tag"))));
      for (let n = Math.max(1, floor - 3); n <= Math.min(top, floor + 3); n++) expect(shown.has(n), `${at} · ${n}층`).toBe(true);
      unmount();
    }
  });

  it("층을 누르면 그 층을 알린다", () => {
    const onPick = vi.fn();
    draw({ onPick });
    fireEvent.click(picture().querySelector('[data-floor="7"]')!);
    expect(onPick).toHaveBeenCalledWith(7);
  });

  it("거래 없는 층을 고르면 이름표에 「거래 없음」 — 직거래만 있던 층은 그렇게 적지 않는다", () => {
    const { unmount } = draw({ floor: 3, empty: true, label: FLOOR_LABEL.picked });
    expect(tagOf(3)).toBe("3층 거래 없음");
    unmount();
    draw({ floor: 2, empty: false, label: FLOOR_LABEL.picked });
    expect(tagOf(2)).toBe("2층");
  });

  it("단지 이름은 자르지 않고 글자 그대로 · 화면 읽기에는 빠지고 그림 글 대체에도 없다", () => {
    draw({ name: LONG_NAME });
    const name = screen.getByTestId("consumer-building-name");
    expect(name.textContent).toBe(LONG_NAME);
    expect(name).toHaveAttribute("aria-hidden", "true");
    expect(name.className).not.toMatch(/truncate|line-clamp|text-ellipsis/);
    expect(name.tagName).toBe("P");
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "최고 25층까지 쌓은 건물 그림. 최근 2년 중개 거래가 있는 층 8개. 층과 가격은 아래 표에 있어요.",
    );
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("최고층을 모르면 지붕을 그리지 않고 위를 열어 둔다 · 그림 아래에도 적는다", () => {
    const { container, unmount } = draw({ top: 20, known: false });
    expect(picture().querySelector('[data-roof="20"]')).toBeNull();
    expect(picture().textContent).toContain("이 위로 층이더 있을 수 있어요");
    expect(container.textContent).toContain("이 단지의 최고층을 알 수 없어, 거래된 가장 높은 층(20층)까지만 그렸어요. 이 위로 층이 더 있을 수 있어요.");
    expect(screen.getByRole("img")).toHaveAccessibleName(/^20층까지 그린 건물 그림. 최고층은 알 수 없어요\. /);
    unmount();
    const known = draw({ top: 20 });
    expect(picture().querySelector('[data-roof="20"]')).not.toBeNull();
    expect(known.container.textContent).not.toContain("이 위로 층이");
  });

  it("값이 하나뿐이면 색 눈금 설명을 숨긴다 · 도식 안내는 늘 있다", () => {
    const one = draw({ painted: paintedTrades(FLOOR_TRADES).slice(0, 1) });
    expect(one.container.textContent).not.toMatch(/쌀수록|거래한 날짜가/);
    expect(one.container.textContent).toContain("중개 거래 있음중개 거래 없음"); // 주황이 무엇인지
    expect(one.container.textContent).toContain("건물 모양은 실제가 아니에요. 단지의 모든 동을 한 채로 모아 층만 쌓아 그렸어요.");
    one.unmount();
    const many = draw();
    expect(many.container.textContent).toContain("쌀수록 옅게, 비쌀수록 진하게");
    expect(many.container.textContent).not.toContain("거래 있음");
    expect(many.container.textContent).toContain("진하게중개 거래 없음");
    expect(many.container.textContent).toContain("거래한 날짜가 달라, 값 차이는 층보다 날짜 때문일 수 있어요.");
  });
});
