/**
 * 엑셀 주소가 목록 주소와 같은 필터를 싣는지 (세션 576 — 수익률 필터가 엑셀에서 빠지던 결함)
 * 실행: npx vitest run src/lib/__tests__/export-filters.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ArticleFilters } from "@/types";

const API = "http://test-api:8000";
const filters: ArticleFilters = { trade_types: "월세", min_price: 1000, min_yield: 3.5, max_yield: 7, tags: "역세권", verified_only: true };

beforeEach(() => {
  // HAS_BACKEND 가 core.ts 를 읽을 때 정해지는 상수라 env 를 바꾼 뒤 새로 불러온다
  vi.stubEnv("NEXT_PUBLIC_API_URL", API);
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("exportArticles", () => {
  it("목록에 실은 필터를 하나도 빠뜨리지 않고 엑셀 주소에도 싣는다", async () => {
    // 엑셀은 일부러 실패로 답해 내려받기 처리 전에 멈춘다 — 여기서는 보낸 주소만 본다
    const fetchMock = vi.fn(async (url: string | URL | Request) =>
      String(url).includes("/export")
        ? new Response(JSON.stringify({ detail: "여기까지" }), { status: 404 })
        : new Response(JSON.stringify({ articles: [], total: 0 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { getArticles, exportArticles } = await import("@/lib/api/articles");

    await getArticles("C1", filters, "tok");
    await expect(exportArticles("C1", filters, "tok")).rejects.toThrow("여기까지");

    const [list, excel] = fetchMock.mock.calls.map(([url]) => new URL(String(url)));
    expect([list.pathname, excel.pathname]).toEqual(["/api/complexes/C1/articles", "/api/articles/export"]);
    const { complex_no, ...excelFilters } = Object.fromEntries(excel.searchParams);
    expect(complex_no).toBe("C1");
    expect(excelFilters).toEqual(Object.fromEntries(list.searchParams));
    expect(Object.keys(excelFilters).sort()).toEqual(Object.keys(filters).sort());
  });
});
