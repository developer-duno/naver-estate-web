/**
 * useComplexPrefetch 훅 테스트 — hover 200ms 후 단지 정보만 프리페치
 * 실행: npx vitest run src/hooks/__tests__/useComplexPrefetch.test.ts
 *
 * 검증 항목:
 *  1. onMouseEnter 후 200ms → getPublicComplex 1회
 *  2. 취소: 200ms 전 onMouseLeave → 프리페치 0회
 *  3. 매물은 로그인해도 부르지 않는다(세션 583 — 화면에 매물 칸이 없다)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { TestQueryProvider } from "@/test-setup";

// API mock — 매물 함수는 「부르지 않는다」를 보려고 같이 둔다
const mockGetPublicComplex = vi.fn().mockResolvedValue({ complex_no: "1" });
const mockGetArticles = vi.fn().mockResolvedValue({ articles: [] });

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getPublicComplex: (...args: unknown[]) => mockGetPublicComplex(...args),
    getArticles: (...args: unknown[]) => mockGetArticles(...args),
  };
});

// supabase mock — 로그인한 손님으로 둔다(토큰이 있어도 매물을 부르지 않는지 보려고)
const getSessionMock = vi.fn();
vi.mock("@/lib/supabase", () => ({
  createClient: () => ({ auth: { getSession: getSessionMock } }),
}));

import { useComplexPrefetch } from "../useComplexPrefetch";

describe("useComplexPrefetch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockGetPublicComplex.mockClear();
    mockGetArticles.mockClear();
    getSessionMock.mockReset();
    getSessionMock.mockResolvedValue({ data: { session: { access_token: "tok-1" } } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("로그인한 손님이어도 단지 정보만 미리 받고 매물은 부르지 않는다", async () => {
    const { result } = renderHook(() => useComplexPrefetch("12345"), {
      wrapper: TestQueryProvider,
    });

    await act(async () => {
      result.current.onMouseEnter();
      await vi.advanceTimersByTimeAsync(1_000);
    });

    expect(mockGetPublicComplex).toHaveBeenCalledTimes(1);
    expect(mockGetPublicComplex).toHaveBeenCalledWith("12345");
    expect(mockGetArticles).not.toHaveBeenCalled();
  });

  /** 단지 화면·비교가 쓰는 칸에 담는다 — 토큰을 실은 답의 complex 칸(네이버 칸 있음)에는 넣지 않는다(세션 583) */
  it("미리 받은 단지 정보는 publicComplex 칸에만 들어간다", async () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useComplexPrefetch("12345"), {
      wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children),
    });
    await act(async () => {
      result.current.onMouseEnter();
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(client.getQueryData(queryKeys.publicComplex("12345"))).toEqual({ complex_no: "1" });
    expect(client.getQueryData(queryKeys.complex("12345"))).toBeUndefined();
  });

  /** 취소 케이스: 200ms 전에 떠나면 프리페치하지 않는다 (빠른 스크롤 방지) */
  it("200ms 경과 전 onMouseLeave 하면 프리페치하지 않는다", async () => {
    const { result } = renderHook(() => useComplexPrefetch("12345"), {
      wrapper: TestQueryProvider,
    });

    await act(async () => {
      result.current.onMouseEnter();
      await vi.advanceTimersByTimeAsync(100);
      result.current.onMouseLeave();
      await vi.advanceTimersByTimeAsync(200);
    });

    expect(mockGetPublicComplex).not.toHaveBeenCalled();
    expect(mockGetArticles).not.toHaveBeenCalled();
  });
});
