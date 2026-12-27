/**
 * 홈 「부동산 새 소식」 칸(세션 582) — 대출 판 바로 아래 카드 세 장. 먼저 그리는 판(HomeFallback)·움직이는 판 둘 다 같은 자리.
 * 못 받거나 0건이면 칸 전체가 없고 홈은 그대로 그려진다.
 * 실행: npx vitest run src/app/__tests__/home-news.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { TestQueryProvider } from "@/test-setup";
import { makeNews, stubHangingServer } from "@/lib/news/__tests__/news-fixture";

/** 참이면 useSearchParams 가 기다리게 한다 — Suspense 대기 화면(첫 HTML)이 그려진다 */
const nav = vi.hoisted(() => ({ waiting: false }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => {
    if (nav.waiting) throw new Promise(() => {});
    return new URLSearchParams();
  },
  usePathname: () => "/",
}));
vi.mock("@/lib/api", () => ({
  getRegions: vi.fn().mockResolvedValue({}),
  searchComplexes: vi.fn().mockResolvedValue({ complexes: [], total: 0 }),
  getComplexesByRegion: vi.fn().mockResolvedValue({ complexes: [], total: 0 }),
  getRegionHubTrend: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/supabase", () => ({
  createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: null } }) } }),
}));

import HomePage, { revalidate } from "../page";
import { HOME_FALLBACK_ID } from "@/components/home/HomeFallback";
import { NEWS_REVALIDATE_SEC } from "@/lib/server/news";

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-27T12:00:00+09:00") });
});
afterEach(() => {
  nav.waiting = false;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 화면에 놓인 순서대로 h2 글자 */
const h2s = (root: Element) => Array.from(root.querySelectorAll("h2")).map((h) => h.textContent);
const LOAN = "집을 담보로 더 받을 수 있는 한도부터 확인하세요";

describe("홈 새 소식", () => {
  it("대출 판 바로 아래 카드 세 장 — 큰 규제 먼저 · 정리한 것은 우리 장, 아니면 원문 새 창", async () => {
    const items = [
      makeNews({ id: "a", title: "소식 가", published_on: "2026-12-26" }),
      makeNews({ id: "b", title: "소식 나", published_on: "2026-12-25" }),
      makeNews({ id: "molit-notice-270963", kind: "규제", is_big: true, published_on: "2026-12-24" }),
      makeNews({ id: "c", title: "소식 다", published_on: "2026-12-23" }),
    ];
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ items, total: 4 }), { status: 200 }));
    const { container } = render(await HomePage(), { wrapper: TestQueryProvider });
    const section = screen.getByRole("region", { name: "부동산 새 소식" });
    const links = within(section).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/news",
      "/news/molit-notice-270963",
      makeNews().url,
      makeNews().url,
    ]);
    expect(within(section).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "서울 25개 구·경기 12곳 토지거래허가구역, 2027년 6월 30일까지 연장",
      "소식 가 ↗ (정부 원문 · 새 창)",
      "소식 나 ↗ (정부 원문 · 새 창)",
    ]);
    expect(links[2]).toHaveAttribute("target", "_blank");
    expect(links[1]).not.toHaveAttribute("target");
    const order = h2s(container);
    expect(order.indexOf("부동산 새 소식")).toBe(order.indexOf(LOAN) + 1);
  });

  it.each([
    ["서버 실패", () => new Response("{}", { status: 503 })],
    ["창구가 아직 없음", () => new Response("{}", { status: 404 })],
    ["0건", () => new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 })],
  ])("%s 면 칸 전체가 없고 다른 칸은 그대로", async (_name, answer) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(async () => answer());
    const { container } = render(await HomePage(), { wrapper: TestQueryProvider });
    expect(h2s(container)).not.toContain("부동산 새 소식");
    expect(container.querySelector('a[href="/news"]')).toBeNull();
    expect(h2s(container).slice(0, 2)).toEqual([LOAN, "지역별 실거래가"]);
  });

  it("서버가 대답 없이 멈춰도 칸만 없다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubHangingServer(fetchMock);
    const { container } = render(await HomePage(), { wrapper: TestQueryProvider });
    expect(h2s(container).slice(0, 2)).toEqual([LOAN, "지역별 실거래가"]);
  });

  it("먼저 그리는 판(첫 HTML)도 같은 자리에 같은 칸 — 홈 장이 대기 화면에도 넘긴다", async () => {
    nav.waiting = true;
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ items: [makeNews()], total: 1 }), { status: 200 }));
    const { container } = render(await HomePage(), { wrapper: TestQueryProvider });
    // 움직이는 판이 아니라 대기 화면을 보고 있다는 확인
    expect(container.querySelector(`#${HOME_FALLBACK_ID}`)).not.toBeNull();
    const order = h2s(container);
    expect(order.indexOf("부동산 새 소식")).toBe(order.indexOf(LOAN) + 1);
    expect(screen.getByText("2026. 12. 23.")).toBeInTheDocument();
  });

  it("홈을 다시 그리는 주기 = 소식을 새로 받는 주기", () => {
    expect(revalidate).toBe(NEWS_REVALIDATE_SEC);
  });
});
