/**
 * SearchExperience — 비로그인·로그인·승인 중개사가 같은 검색 결과를 본다 (세션 583 · 사장님 결정 2026-12-27)
 * - 매물 수·「매물 많은순」·매물 거르기·즐겨찾기 매물 링크가 누구에게도 없다
 * - 옛 주소에 남은 정렬(complex_sort=article_desc)·매물 거르기 값은 무시하고 기본순 — 화면이 깨지지 않는다
 * - 매물 주소를 부르지 않는다
 *
 * 실행: npx vitest run src/components/search/__tests__/SearchExperience.same-for-all.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestQueryProvider } from "@/test-setup";
import SearchExperience from "../SearchExperience";

const { params, who } = vi.hoisted(() => ({
  params: { qs: "q=래미안" },
  // "pending" 이면 getSession 이 끝나지 않는다(세션 확인 전)
  who: { mode: "public" as "public" | "user" | "expert" | "pending" },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(params.qs),
  useParams: () => ({}),
}));

// 로그인 응답처럼 매물 수가 들어 있다 — 받은 차례 = 101(5건) · 102(30건) · 103(0건)
vi.mock("@/lib/api", () => ({
  searchComplexes: vi.fn().mockResolvedValue({
    complexes: [
      { complex_no: "101", complex_name: "래미안가", article_count: 5, trade_type_counts: { 매매: 5, 전세: 0, 월세: 0, 단기임대: 0 }, real_estate_type_code: "APT" },
      { complex_no: "102", complex_name: "래미안나", article_count: 30, trade_type_counts: { 매매: 20, 전세: 10, 월세: 0, 단기임대: 0 }, real_estate_type_code: "APT" },
      { complex_no: "103", complex_name: "래미안다", article_count: 0, real_estate_type_code: "APT" },
    ],
    total: 3,
  }),
  getComplexesByRegion: vi.fn().mockResolvedValue({ complexes: [], total: 0 }),
}));

vi.mock("@/lib/supabase", () => ({
  createClient: () => ({
    auth: {
      getSession: () => {
        if (who.mode === "pending") return new Promise(() => {});
        return Promise.resolve({
          data: { session: who.mode === "public" ? null : { user: { id: "u1" }, access_token: "tok" } },
        });
      },
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  }),
}));

const fetchSpy = vi.fn();

async function renderAs(mode: typeof who.mode) {
  who.mode = mode;
  // 신분을 묻는 GET /api/users/me 가 다시 생겨도 진짜처럼 답한다
  fetchSpy.mockImplementation(() =>
    Promise.resolve({ ok: true, status: 200, json: async () => ({ role: mode, verified: mode === "expert", status: "active" }) }),
  );
  const view = render(
    <TestQueryProvider>
      <SearchExperience />
    </TestQueryProvider>,
  );
  await waitFor(() => expect(screen.getAllByText("래미안가").length).toBeGreaterThan(0));
  await new Promise((r) => setTimeout(r, 30)); // 신분 응답이 화면에 반영될 틈
  return view;
}

const names = (c: HTMLElement) => Array.from(c.querySelectorAll("tbody tr a")).map((a) => a.textContent);

beforeEach(() => {
  params.qs = "q=래미안";
  localStorage.clear();
  sessionStorage.clear();
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => vi.unstubAllGlobals());

describe("SearchExperience — 누구에게나 같은 결과 화면", () => {
  it.each(["public", "user", "expert", "pending"] as const)("%s: 매물 글자·매물 거르기·즐겨찾기 매물 링크 없음 · 매물 주소 호출 0", async (mode) => {
    const { container } = await renderAs(mode);
    expect(container.textContent).not.toMatch(/매물|호가|\d건|매매 \d/);
    expect(screen.queryByRole("button", { name: /조건 수정|필터 창 열기/ })).toBeNull();
    expect(container.querySelectorAll('a[href="/search/favorites"], a[href^="/verify"]')).toHaveLength(0);
    expect(fetchSpy.mock.calls.filter((c) => /article/.test(String(c[0])))).toEqual([]);
  });

  it("네 경우의 화면이 한 글자도 다르지 않다", async () => {
    const seen: string[] = [];
    for (const mode of ["public", "user", "expert", "pending"] as const) {
      const { container, unmount } = await renderAs(mode);
      seen.push(container.textContent ?? "");
      unmount();
    }
    expect(seen[0]).toContain("래미안나");
    expect(new Set(seen).size).toBe(1);
  });

  it.each(["public", "expert"] as const)("%s: 옛 주소의 「매물 많은순」·매물 거르기 값 → 기본순 · 받은 차례 그대로 · 고를 것 6개", async (mode) => {
    params.qs = "q=래미안&complex_sort=article_desc&min_price=10000&trade_types=A1";
    const { container } = await renderAs(mode);
    expect(screen.getByLabelText("단지 정렬").textContent).toContain("기본순");
    expect(names(container)).toEqual(["래미안가", "래미안나", "래미안다"]);
    // 결과 줄 주소에도 옛 매물 거르기 값을 달고 가지 않는다
    expect(container.querySelector("tbody tr a")).toHaveAttribute("href", "/complex/101");
    await userEvent.setup().click(screen.getByLabelText("단지 정렬"));
    expect(screen.getAllByRole("option")).toHaveLength(6);
    expect(screen.queryByRole("option", { name: /매물/ })).toBeNull();
  });
});
