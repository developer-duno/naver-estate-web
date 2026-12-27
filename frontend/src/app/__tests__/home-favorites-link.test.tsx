/**
 * 홈 '★ 즐겨찾기 매물 →' 링크 — 누구에게도 없다 (세션 583, 매물을 화면에서 내렸다).
 * 손님이 이 브라우저에 저장해 둔 매물 즐겨찾기(favorite_articles)는 지우지 않는다.
 * 실행: npx vitest run src/app/__tests__/home-favorites-link.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestQueryProvider } from "@/test-setup";

const { mockRouter, mockSearchParams, sessionState } = vi.hoisted(() => ({
  mockRouter: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() },
  mockSearchParams: new URLSearchParams(),
  sessionState: { sessionToken: undefined as string | undefined, tokenReady: true },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => mockSearchParams,
  usePathname: () => "/",
}));

vi.mock("@/lib/api", () => ({
  getRegions: vi.fn().mockResolvedValue({}),
  searchComplexes: vi.fn().mockResolvedValue({ complexes: [] }),
  getComplexesByRegion: vi.fn().mockResolvedValue({ complexes: [] }),
  getRegionHubTrend: vi.fn().mockResolvedValue(null), // 홈 「지역 시세 흐름」(세션 508)
}));

vi.mock("@/hooks/useSessionToken", () => ({
  useSessionToken: () => ({
    sessionToken: sessionState.sessionToken,
    tokenReady: sessionState.tokenReady,
    tokenError: false,
    dismissTokenError: vi.fn(),
  }),
}));

import HomePage from "@/components/home/HomeView";

function favoritesLinks() {
  return document.querySelectorAll('a[href="/search/favorites"]');
}

describe("홈 — 즐겨찾기 매물 링크", () => {
  beforeEach(() => {
    sessionState.sessionToken = undefined;
    sessionState.tokenReady = true;
  });

  it("비로그인이면 링크가 없다", () => {
    render(<HomePage />, { wrapper: TestQueryProvider });
    expect(favoritesLinks()).toHaveLength(0);
    expect(screen.queryByText(/즐겨찾기 매물/)).not.toBeInTheDocument();
  });

  it("세션 확인 전(토큰 없음·tokenReady=false)에도 링크가 없다", () => {
    sessionState.tokenReady = false;
    render(<HomePage />, { wrapper: TestQueryProvider });
    expect(favoritesLinks()).toHaveLength(0);
  });

  it("로그인 상태 + 저장해 둔 매물이 있어도 링크가 없고, 저장된 자료는 그대로다", async () => {
    const saved = JSON.stringify([{ article_no: "2400000001", complex_no: "F1", article_name: "예시", saved_price: 50000, added_at: 1000 }]);
    localStorage.setItem("favorite_articles", saved);
    localStorage.setItem("favorite_complexes", JSON.stringify([{ complex_no: "F1", complex_name: "예시 단지 A", added_at: 1000 }]));
    const fetchSpy = vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    vi.stubGlobal("fetch", fetchSpy);
    sessionState.sessionToken = "token-abc";
    render(<HomePage />, { wrapper: TestQueryProvider });
    await screen.findByRole("link", { name: /예시 단지 A/ });
    await new Promise((r) => setTimeout(r, 30));
    expect(favoritesLinks()).toHaveLength(0);
    expect(screen.queryByText(/즐겨찾기 매물|가격 변동/)).not.toBeInTheDocument();
    // 가격 변동 점을 셈하던 매물 주소도 부르지 않는다
    expect(fetchSpy.mock.calls.filter((c) => String(c[0]).includes("article"))).toEqual([]);
    expect(localStorage.getItem("favorite_articles")).toBe(saved);
    vi.unstubAllGlobals();
    localStorage.clear();
  });
});
