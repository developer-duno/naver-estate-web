/**
 * useExport 훅 테스트 — 엑셀 내보내기 (useMutation 래핑)
 * 실행: npx vitest run src/hooks/__tests__/useExport.test.ts
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { TestQueryProvider } from "@/test-setup";

/* api 모킹 */
vi.mock("@/lib/api", () => ({
  exportArticles: vi.fn().mockResolvedValue(undefined),
}));

/* supabase 모킹 */
vi.mock("@/lib/supabase", () => ({
  createClient: () => ({
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: "test-token" } },
      }),
    },
  }),
}));

describe("useExport 훅", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** 초기 상태 */
  it("초기 상태에서 exporting=false, exportError=빈문자열이다", async () => {
    const { useExport } = await import("../useExport");
    const { result } = renderHook(() => useExport(), {
      wrapper: TestQueryProvider,
    });

    expect(result.current.exporting).toBe(false);
    expect(result.current.exportError).toBe("");
  });

  /** clearExportError 동작 */
  it("clearExportError로 에러를 초기화할 수 있다", async () => {
    const { useExport } = await import("../useExport");
    const { result } = renderHook(() => useExport(), {
      wrapper: TestQueryProvider,
    });

    act(() => {
      result.current.clearExportError();
    });

    expect(result.current.exportError).toBe("");
  });

  /** 목록에 건 필터가 엑셀에도 그대로 간다(세션 576 — 수익률 필터가 빠지던 결함) */
  it("고른 매물이 없으면 지금 필터를 전부 넘기고, 고르면 그 번호만 넘긴다", async () => {
    const { useExport } = await import("../useExport");
    const { exportArticles } = await import("@/lib/api");
    const { result } = renderHook(() => useExport(), { wrapper: TestQueryProvider });
    const filters = { trade_types: "월세", min_yield: 3.5, max_yield: 7 };

    await act(() => result.current.handleExport("C1", new Set(), filters));
    await waitFor(() => expect(exportArticles).toHaveBeenLastCalledWith("C1", filters, "test-token"));
    await waitFor(() => expect(result.current.exporting).toBe(false));

    await act(() => result.current.handleExport("C1", new Set(["A1", "A2"]), filters));
    await waitFor(() => expect(exportArticles).toHaveBeenLastCalledWith("C1", { selected_articles: "A1,A2" }, "test-token"));
  });
});
