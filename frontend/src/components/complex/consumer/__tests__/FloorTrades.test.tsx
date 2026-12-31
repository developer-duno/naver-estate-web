/**
 * 「최근 거래」 카드의 층 부분(세션 600) — 설계서 4-7 상태표 하나씩 · 층 바꾸기 세 길 · 면적 바꾸기 · 표 펼침.
 * 실행: npx vitest run src/components/complex/consumer/__tests__/FloorTrades.test.tsx
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { AreaTrade } from "@/types";
import PriceRangeSection from "../PriceRangeSection";
import { FLOOR_LABEL } from "../floor-building";
import { FLOOR_TRADES, makeComplex } from "./fixtures";

const AREAS = makeComplex().area_prices!;
const RECENT: AreaTrade[] = [{ price: 17200, date: "2026-07-20", floor: 12, direct: false }];
/** 84㎡ — 가장 최근 층 6 */
const OTHER: AreaTrade[] = [
  { price: 23000, date: "2026-07-01", floor: 6, direct: false },
  { price: 22000, date: "2026-05-01", floor: 3, direct: false },
];
type Props = React.ComponentProps<typeof PriceRangeSection>;
const base: Props = {
  name: "자연", areaPrices: AREAS, tradeAreas: [59, 84], selected: 59, onSelect: () => {}, twoYear: { min: 14700, max: 20000 },
  trades: FLOOR_TRADES, highFloor: 25,
};
const card = (over: Partial<Props> = {}) => <PriceRangeSection {...base} {...over} />;
const rows = () => [...screen.getByTestId("consumer-trades").querySelectorAll("tbody tr")];
const picker = () => screen.getByTestId("consumer-floor-picker");
const field = () => screen.getByRole("textbox", { name: "층 번호" });
const near = () => screen.getByTestId("consumer-near-floors").textContent;
const typeFloor = (n: string) => { fireEvent.change(field(), { target: { value: n } }); fireEvent.blur(field()); };
/** 거래 한 건 — [층, 날짜, 직거래] */
const deal = (floor: number, date: string, direct = false): AreaTrade => ({ price: 17000, date, floor, direct });

describe("처음 열었을 때", () => {
  it("요약 한 줄은 건수까지만 · 가장 최근에 거래된 층이 골라져 있고 가까운 층 상자·짧은 표 5줄", () => {
    const { container } = render(card());
    expect(screen.getByTestId("consumer-trade-count").textContent).toBe("전용 59㎡ · 최근 2년 중개 거래 11건");
    expect(field()).toHaveValue("12");
    expect(picker().textContent).toContain(FLOOR_LABEL.latest);
    expect(near()).toBe("가까운 층(9~15층) 중개 거래 8건1억 4,700만~1억 8,000만가장 최근: 2026.07.20 · 12층");
    expect(rows()).toHaveLength(5);
    expect(rows().every((r) => r.textContent!.includes("가까운 층"))).toBe(true);
    expect(screen.getByTestId("consumer-floor-here").textContent).toBe("12층 거래 3건2026.07.20 · 1억 7,200만2026.05.30 · 1억 8,000만2025.12.08 · 1억 4,700만");
    expect(container.textContent).not.toMatch(/고른 층|내 층/);
    expect(container.textContent).toContain("그림의 층을 누르거나 층 번호를 바꾸면 그 층과 가까운 층 거래를 보여 드려요.");
    expect(container.textContent).toContain("지하층 거래 1건은 그림에 없어요. 「모두 보기」를 누르면 표에 나와요.");
  });

  it("직거래가 더 최근이면 중개 층 + 「가장 최근에 중개로 거래된 층」", () => {
    render(card({ trades: [{ price: 14000, date: "2026-08-01", floor: 7, direct: true }, ...FLOOR_TRADES] }));
    expect(field()).toHaveValue("12");
    expect(screen.getAllByText(FLOOR_LABEL.latestBrokered)).toHaveLength(2); // 층 고르기 · 그림 속
    expect(screen.queryByText(FLOOR_LABEL.latest)).toBeNull();
  });
});

describe("층 바꾸기", () => {
  it.each([
    ["한 층 위", () => fireEvent.click(screen.getByRole("button", { name: "한 층 위" })), "13"],
    ["한 층 아래", () => fireEvent.click(screen.getByRole("button", { name: "한 층 아래" })), "11"],
    ["숫자 넣기", () => typeFloor("9"), "9"],
    ["그림 누르기", () => fireEvent.click(screen.getByTestId("consumer-building").querySelector('[data-floor="20"]')!), "20"],
    ["처음 층과 같은 층 누르기", () => fireEvent.click(screen.getByTestId("consumer-building").querySelector('[data-floor="12"]')!), "12"],
  ])("%s — 이름표가 「고른 층」으로 바뀌고 처음 이름표와 안내 글이 사라진다", (_name, act, want) => {
    const { container } = render(card());
    act();
    expect(field()).toHaveValue(want);
    expect(screen.getAllByText(FLOOR_LABEL.picked)).toHaveLength(2);
    expect(container.textContent).not.toContain(FLOOR_LABEL.latest);
    expect(container.textContent).not.toContain("층 번호를 바꾸면");
  });

  it("적는 도중에는 건물이 바뀌지 않는다 · Enter 로도 고른다 · 빈칸이면 그대로 · 넘치면 꼭대기로", () => {
    render(card());
    fireEvent.change(field(), { target: { value: "2" } });
    expect(near()).toContain("9~15층");
    fireEvent.change(field(), { target: { value: "20" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(near()).toContain("17~23층");
    typeFloor("");
    expect(field()).toHaveValue("20");
    typeFloor("99");
    expect(field()).toHaveValue("25");
    expect(screen.getByRole("button", { name: "한 층 위" })).toBeDisabled();
  });

  it("단추만으로 1층부터 꼭대기까지 간다", () => {
    render(card({ highFloor: 21 }));
    const down = screen.getByRole("button", { name: "한 층 아래" });
    for (let i = 0; i < 30; i++) fireEvent.click(down);
    expect(field()).toHaveValue("1");
    const up = screen.getByRole("button", { name: "한 층 위" });
    for (let i = 0; i < 30; i++) fireEvent.click(up);
    expect(field()).toHaveValue("21");
  });

  it("가까운 층에 거래가 없으면 상자에 「없음」 · 누른 층 글 · 표는 접힌 채 「모두 보기」만", () => {
    const { container } = render(card());
    typeFloor("1");
    expect(near()).toBe("가까운 층(1~4층) 중개 거래최근 2년 동안 중개 거래 없음중개 거래가 있는 가장 가까운 층은 5층이에요.");
    expect(screen.getByTestId("consumer-floor-here").textContent).toBe("1층 거래 없음최근 2년 동안 이 층의 전용 59㎡ 거래가 없어요.");
    expect(container.textContent).toContain("1층 거래 없음");
    expect(screen.queryByTestId("consumer-trades")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "직거래 포함 12건 모두 보기 ▾" }));
    expect(rows()).toHaveLength(12);
  });

  it("직거래만 있던 층 — 누른 층 글에 「직거래(색·가격 범위 제외)」, 「거래 없음」이라 하지 않는다", () => {
    render(card());
    typeFloor("2");
    expect(screen.getByTestId("consumer-floor-here").textContent).toBe("2층 거래 1건2026.06.11 · 1억 4,000만 · 직거래(색·가격 범위 제외)");
    expect(screen.queryByText("2층 거래 없음")).toBeNull();
  });

  it("한 층 거래가 많으면 최신 3건만 적고 나머지 수를 알린다", () => {
    const many = Array.from({ length: 8 }, (_, i): AreaTrade => ({ price: 15000 + i, date: `2026-07-${20 - i}`, floor: 4, direct: false }));
    render(card({ trades: many }));
    expect(screen.getByTestId("consumer-floor-here").textContent).toMatch(/^4층 거래 8건.*외 5건은 아래 표에 있어요\.$/);
    expect(screen.getByTestId("consumer-floor-here").querySelectorAll("p")).toHaveLength(4);
  });

  it("「외 N건은 아래 표에」 — 가까운 층에 더 새로운 거래가 많아도 고른 층 줄은 접힌 표에 모두 있다", () => {
    const at = (floor: number, date: string): AreaTrade => ({ price: 17000, date, floor, direct: false });
    render(card({ trades: [
      at(12, "2026-08-01"), at(13, "2026-07-25"), at(13, "2026-07-24"), at(13, "2026-07-23"), at(13, "2026-07-22"), at(13, "2026-07-21"),
      at(12, "2026-06-03"), at(12, "2026-06-02"), at(12, "2026-06-01"),
    ] }));
    expect(screen.getByTestId("consumer-floor-here").textContent).toContain("외 1건은 아래 표에 있어요.");
    // 고른 층 4줄 + 남는 한 자리에 가까운 층 최신 1줄 · 차례는 최신순
    expect(rows().map((r) => r.textContent!.replace(" 가까운 층", ""))).toEqual([
      "2026.08.0112층1억 7,000만중개", "2026.07.2513층1억 7,000만중개", "2026.06.0312층1억 7,000만중개",
      "2026.06.0212층1억 7,000만중개", "2026.06.0112층1억 7,000만중개",
    ]);
    expect(screen.getByTestId("consumer-trades-toggle").textContent).toBe("9건 모두 보기 ▾");
  });

  it("「외 N건은 아래 표에」 — 남은 한 건이 직거래여도 접힌 표에 「직거래」로 있고, 전부 보이면 단추가 없다", () => {
    const at = (date: string, direct: boolean): AreaTrade => ({ price: 17000, date, floor: 12, direct });
    render(card({ trades: [at("2026-08-01", false), at("2026-07-01", false), at("2026-06-01", false), at("2026-05-01", true)] }));
    expect(screen.getByTestId("consumer-floor-here").textContent).toContain("외 1건은 아래 표에 있어요.");
    expect(rows()).toHaveLength(4);
    expect(rows()[3].textContent).toBe("2026.05.0112층1억 7,000만직거래"); // 직거래는 「가까운 층」 표시도 하지 않는다
    expect(screen.queryByTestId("consumer-trades-toggle")).toBeNull();
  });
});

describe("표 펼침", () => {
  it("모두 보기 → 전부(직거래·지하층 포함) · 가까운 층 줄만 표시 → 접기", () => {
    render(card());
    fireEvent.click(screen.getByRole("button", { name: "직거래 포함 12건 모두 보기 ▾" }));
    expect(rows()).toHaveLength(12);
    expect(rows().filter((r) => r.textContent!.includes("가까운 층"))).toHaveLength(8);
    expect(screen.getByText("-1층")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "접기 ▴" }));
    expect(rows()).toHaveLength(5);
  });

  it("접힌 줄이 전체와 같으면 단추가 없다", () => {
    render(card({ selected: 84, trades: OTHER }));
    expect(rows()).toHaveLength(2);
    expect(screen.queryByTestId("consumer-trades-toggle")).toBeNull();
  });
});

describe("글이 화면과 맞는지(세션 603)", () => {
  // 접힌 표에는 지하층 줄이 없으므로 「표에 있다」가 아니라 어디를 눌러야 나오는지 알린다
  it("지하층 안내 — 접혀 있으면 「모두 보기」를 누르라고, 펼치면 표에만 있다고, 다시 접으면 처음 글로", () => {
    const { container } = render(card());
    const folded = "지하층 거래 1건은 그림에 없어요. 「모두 보기」를 누르면 표에 나와요.";
    const opened = "지하층 거래 1건은 그림에 없고 표에만 있어요.";
    expect(screen.queryByText("-1층")).toBeNull();
    expect(container.textContent).toContain(folded);
    expect(container.textContent).not.toContain(opened);
    fireEvent.click(screen.getByTestId("consumer-trades-toggle"));
    expect(screen.getByText("-1층")).toBeInTheDocument();
    expect(container.textContent).toContain(opened);
    expect(container.textContent).not.toContain(folded);
    fireEvent.click(screen.getByTestId("consumer-trades-toggle"));
    expect(container.textContent).toContain(folded);
  });

  // 위의 「중개 거래 N건」보다 단추의 수가 큰 까닭을 단추가 말한다
  it.each([
    { name: "직거래가 섞이면 「직거래 포함」", trades: FLOOR_TRADES, want: "직거래 포함 12건 모두 보기 ▾" },
    { name: "중개만이면 건수만", trades: FLOOR_TRADES.filter((t) => !t.direct), want: "11건 모두 보기 ▾" },
  ])("단추 글 — $name", ({ trades, want }) => {
    render(card({ trades }));
    expect(screen.getByTestId("consumer-trades-toggle").textContent).toBe(want);
  });

  // 가까운 층 4건 가운데 직거래 1건 · 고른 층 2건 — 세 수가 모두 달라 기준이 뒤바뀌면 드러난다
  it("가까운 층 상자는 「중개 거래 N건」이고 직거래를 세지 않는다 · 고른 층 글은 직거래까지 센다", () => {
    render(card({ trades: [deal(12, "2026-08-01"), deal(12, "2026-07-01", true), deal(13, "2026-06-01"), deal(10, "2026-05-01")] }));
    expect(near()).toMatch(/^가까운 층\(9~15층\) 중개 거래 3건/);
    expect(screen.getByTestId("consumer-floor-here").textContent).toMatch(/^12층 거래 2건/);
  });

  // 더 가까운 5층에는 직거래만 있다 — 「중개 거래가 있는」 층은 9층
  it("가까운 층이 비면 「중개 거래가 있는 가장 가까운 층」 — 직거래만 있는 층은 건너뛴다", () => {
    render(card({ trades: [deal(9, "2026-08-01"), deal(5, "2026-07-01", true)] }));
    typeFloor("1");
    expect(near()).toBe("가까운 층(1~4층) 중개 거래최근 2년 동안 중개 거래 없음중개 거래가 있는 가장 가까운 층은 9층이에요.");
  });
});

describe("면적 바꾸기", () => {
  it("안 골랐으면 새 면적의 가장 최근 층으로", () => {
    const { rerender } = render(card());
    rerender(card({ selected: 84, trades: OTHER }));
    expect(field()).toHaveValue("6");
    expect(picker().textContent).toContain(FLOOR_LABEL.latest);
  });

  it("골랐으면 받는 동안을 지나도 그 층 그대로 · 범위 밖이면 꼭대기로 · 펼침은 접힌다", () => {
    const { rerender } = render(card());
    typeFloor("20");
    fireEvent.click(screen.getByTestId("consumer-trades-toggle"));
    rerender(card({ selected: 84, trades: undefined, tradesLoading: true }));
    rerender(card({ selected: 84, trades: OTHER }));
    expect(field()).toHaveValue("20");
    expect(picker().textContent).toContain(FLOOR_LABEL.picked);
    rerender(card({ selected: 84, trades: OTHER, highFloor: 15 }));
    expect(field()).toHaveValue("15");
    rerender(card());
    expect(rows()).toHaveLength(1); // 20층 하나 — 펼친 채(12줄)로 돌아오지 않는다
  });
});

describe("그림이 없는 상태", () => {
  const noPicture = () => {
    for (const id of ["consumer-building", "consumer-building-wait", "consumer-floor-picker", "consumer-near-floors"]) expect(screen.queryByTestId(id)).toBeNull();
  };
  const ranged = AREAS.map((a) => (a.area_m2 === 59 ? { ...a, trades: RECENT } : a));

  it("옛 답(trades 칸 없음)이면 지금의 6개월 표 — 「거래 없음」이라 하지 않는다", () => {
    const { container } = render(card({ areaPrices: ranged, trades: undefined }));
    noPicture();
    expect(rows()).toHaveLength(1);
    expect(screen.queryByTestId("consumer-trade-count")).toBeNull();
    expect(container.textContent).not.toMatch(/동안 (중개 거래 )?없음|층 거래 없음|기록 없음/);
    expect(screen.getByTestId("consumer-floor-body").className).not.toContain("grid"); // 그림이 없으면 한 칸
  });

  it("그림과 거래는 넓은 화면(xl)에서만 두 칸 — 좁은 화면은 한 줄로 쌓는다", () => {
    render(card());
    const body = screen.getByTestId("consumer-floor-body");
    expect(body.className.split(" ").filter((c) => /grid|col|row|gap/.test(c)).every((c) => c.startsWith("xl:"))).toBe(true);
    expect(body.className).toContain("xl:grid ");
    // 읽는 차례 = 가까운 층 → 그림 → 누른 층 → 표 → 모두 보기
    const ids = ["consumer-near-floors", "consumer-building", "consumer-floor-here", "consumer-trades", "consumer-trades-toggle"];
    expect([...body.querySelectorAll("[data-testid]")].map((e) => e.getAttribute("data-testid")).filter((id) => ids.includes(id!))).toEqual(ids);
  });

  it("받는 중이면 같은 높이의 빈 자리만 — 회색 건물도 「거래 없음」도 그리지 않는다", () => {
    render(card({ areaPrices: ranged, trades: undefined, tradesLoading: true }));
    expect(screen.queryByTestId("consumer-building")).toBeNull();
    expect(screen.getByTestId("consumer-building-wait")).toHaveStyle({ aspectRatio: "358 / 540" });
    expect(screen.getByTestId("consumer-building-wait").textContent).toBe("");
  });

  it("거래가 없는 면적은 받는 중에도 빈 자리를 두지 않는다", () => {
    render(card({ selected: 42, trades: undefined, tradesLoading: true, twoYear: null, twoYearReady: false }));
    noPicture();
  });

  it("최고층이 비어 관리사무소 답을 기다리는 동안 빈 자리 → 받으면 그 층까지 · 못 받으면 열린 꼭대기", () => {
    const { rerender } = render(card({ highFloor: null, kaptLoading: true }));
    expect(screen.queryByTestId("consumer-building")).toBeNull();
    expect(screen.getByTestId("consumer-building-wait")).toBeInTheDocument();
    rerender(card({ highFloor: null, kaptTop: 23 }));
    expect(screen.getByRole("img")).toHaveAccessibleName(/^최고 23층까지/);
    rerender(card({ highFloor: null }));
    expect(screen.getByRole("img")).toHaveAccessibleName(/^20층까지 그린 건물 그림/);
  });

  it("직거래만 있으면 그림을 숨기고 「최근 2년 중개 거래 기록 없음」 + 직거래 표", () => {
    render(card({ selected: 42, twoYear: null, trades: [{ price: 14000, date: "2026-06-11", floor: 2, direct: true }] }));
    noPicture();
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("전용 42㎡ · 최근 2년 중개 거래 기록 없음");
    expect(rows()[0].textContent).toBe("2026.06.112층1억 4,000만직거래");
  });

  it("2년 거래가 하나도 없으면 지금 글 그대로 · 표도 없음", () => {
    render(card({ selected: 42, twoYear: null, trades: [] }));
    noPicture();
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("전용 42㎡ · 최근 2년 중개 거래 기록 없음");
    expect(screen.queryByTestId("consumer-trades")).toBeNull();
  });
});
