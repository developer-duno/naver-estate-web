/**
 * useFavoritePriceChanges 훅 테스트 — 즐겨찾기 단지 가격 변동 배지(최소버전)
 * 실행: npx vitest run src/hooks/__tests__/useFavoritePriceChanges.test.ts
 *
 * 검증 항목 (B2 게이트 답습 — compare/page.tsx enabled:tokenReady 패턴과 동일 결):
 *  1. 이전 스냅샷과 대표가가 다르면 changedIds 에 포함된다.
 *  2. 이전 스냅샷과 대표가가 같으면 changedIds 에 안 들어간다.
 *  3. tokenReady=false(비승인/비로그인)면 getPriceStats 자체를 호출하지 않는다 — 401 방지.
 *  4. 조회 후 localStorage 스냅샷이 최신 대표가로 갱신된다.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { TestQueryProvider } from "@/test-setup";
import { getFavoritePriceSnapshot, type FavoritePrice } from "@/lib/storage";

const mockGetPriceStats = vi.fn();

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    getPriceStats: (...args: unknown[]) => mockGetPriceStats(...args),
  };
});

import { useFavoritePriceChanges } from "../useFavoritePriceChanges";

/** 저장된 대표가 한 칸 — 기본은 84A 매매 3건 평균 */
const saved = (price: number, over: Partial<FavoritePrice> = {}): FavoritePrice => ({ area: "84A", trade: "maemae", price, count: 3, ...over });
const store = (snapshot: Record<string, unknown>) => localStorage.setItem("favorite_price_snapshot", JSON.stringify(snapshot));

describe("useFavoritePriceChanges", () => {
  beforeEach(() => {
    mockGetPriceStats.mockReset();
    localStorage.clear();
  });

  it("이전 스냅샷과 대표가가 다르면 changedIds 에 포함된다", async () => {
    localStorage.setItem(
      "favorite_price_snapshot",
      JSON.stringify({ C1: saved(50000) }),
    );
    mockGetPriceStats.mockResolvedValue({
      complex_no: "C1",
      by_area: [{ label: "84A", maemae: 55000, maemae_count: 3 }],
    });

    const { result } = renderHook(
      () => useFavoritePriceChanges(["C1"], "tok-1", true),
      { wrapper: TestQueryProvider },
    );

    await waitFor(() => expect(result.current.changedIds.has("C1")).toBe(true));
  });

  it("이전 스냅샷과 대표가가 같으면 changedIds 에 안 들어간다", async () => {
    localStorage.setItem(
      "favorite_price_snapshot",
      JSON.stringify({ C1: saved(50000) }),
    );
    mockGetPriceStats.mockResolvedValue({
      complex_no: "C1",
      by_area: [{ label: "84A", maemae: 50000, maemae_count: 3 }],
    });

    const { result } = renderHook(
      () => useFavoritePriceChanges(["C1"], "tok-1", true),
      { wrapper: TestQueryProvider },
    );

    await waitFor(() => expect(mockGetPriceStats).toHaveBeenCalled());
    expect(result.current.changedIds.has("C1")).toBe(false);
  });

  it("tokenReady=false 면 getPriceStats 를 호출하지 않는다 (비승인/비로그인 401 방지)", async () => {
    const { result } = renderHook(
      () => useFavoritePriceChanges(["C1"], undefined, false),
      { wrapper: TestQueryProvider },
    );

    await new Promise((r) => setTimeout(r, 50));
    expect(mockGetPriceStats).not.toHaveBeenCalled();
    expect(result.current.changedIds.size).toBe(0);
  });

  it("비로그인(tokenReady=true · 토큰 없음)이면 getPriceStats 를 호출하지 않는다 (401 헛호출 방지)", async () => {
    // useSessionToken 은 비로그인이어도 해석이 끝나면 tokenReady=true 를 준다(홈 화면의 실제 조합).
    const { result } = renderHook(
      () => useFavoritePriceChanges(["C1", "C2"], undefined, true),
      { wrapper: TestQueryProvider },
    );

    await new Promise((r) => setTimeout(r, 50));
    expect(mockGetPriceStats).not.toHaveBeenCalled();
    expect(result.current.changedIds.size).toBe(0);
  });

  // B19: currentPrices 를 키 문자열("a,b")을 쪼개 만들게 바꿨다 — 빈 목록이면 "".split(",") 이 [""] 라
  // 빈 이름("") 단지가 가격 0 으로 생길 수 있다. 그 칸이 스냅샷(=currentPrices 를 그대로 합쳐 저장)에 안 들어가야 한다.
  it("빈 목록으로 부르면 빈 이름('') 단지가 생기지 않는다 (B19)", async () => {
    localStorage.setItem(
      "favorite_price_snapshot",
      JSON.stringify({ C1: saved(50000) }),
    );

    const { result } = renderHook(
      () => useFavoritePriceChanges([], "tok-1", true),
      { wrapper: TestQueryProvider },
    );

    await new Promise((r) => setTimeout(r, 50));
    expect(mockGetPriceStats).not.toHaveBeenCalled();
    expect(result.current.changedIds.size).toBe(0);
    expect(getFavoritePriceSnapshot()).toEqual({ C1: saved(50000) });
  });

  it("조회 후 localStorage 스냅샷이 최신 대표가로 갱신된다", async () => {
    mockGetPriceStats.mockResolvedValue({
      complex_no: "C1",
      by_area: [{ label: "84A", maemae: 62000, maemae_count: 3 }],
    });

    renderHook(() => useFavoritePriceChanges(["C1"], "tok-1", true), {
      wrapper: TestQueryProvider,
    });

    await waitFor(() => {
      expect(getFavoritePriceSnapshot()).toEqual({ C1: saved(62000) });
    });
  });

  // 세션 576: 30일 넘게 확인 못 한 매물이 빠지면 대표가가 사라지거나(by_area 빈 배열) 다른 면적·전세로 바뀐다
  type Area = { label: string; maemae?: number; maemae_count?: number; jeonse?: number; jeonse_count?: number };
  const maemae = (price: number, label = "84A", count = 3): Area[] => [{ label, maemae: price, maemae_count: count }];

  /** 한 번 방문: 이번에 받은 C1 의 면적별 값 → 변동 표시와 저장된 값 */
  async function visit(area: Area[]) {
    // C2 는 「조회가 끝나 저장까지 됐다」를 알리는 짝 — 이번 값을 방문마다 다르게 준다
    const before = getFavoritePriceSnapshot().C2 as FavoritePrice | undefined;
    const marker = saved((before?.price ?? 0) + 1, { area: "59" });
    mockGetPriceStats.mockImplementation(async (no: string) => ({
      complex_no: no,
      by_area: no === "C2" ? maemae(marker.price, "59") : area,
    }));
    const { result, unmount } = renderHook(
      () => useFavoritePriceChanges(["C1", "C2"], "tok-1", true),
      { wrapper: TestQueryProvider },
    );
    await waitFor(() => {
      expect(getFavoritePriceSnapshot().C2).toEqual(marker);
      expect("C1" in getFavoritePriceSnapshot()).toBe(true);
    });
    const changed = result.current.changedIds.has("C1");
    unmount();
    return { changed, saved: getFavoritePriceSnapshot().C1 };
  }

  describe("매물이 빠져 이번 값이 없을 때", () => {
    it("변동으로 치지 않고 옛 값을 남긴다 — 다시 보일 때 그 값과 견준다", async () => {
      store({ C1: saved(50000) });
      expect(await visit([])).toEqual({ changed: false, saved: saved(50000) });
      expect(await visit(maemae(50000))).toEqual({ changed: false, saved: saved(50000) });
      expect(await visit([])).toEqual({ changed: false, saved: saved(50000) });
      expect(await visit(maemae(48000))).toEqual({ changed: true, saved: saved(48000) });
    });

    it("지난 값도 없던 단지는 지금까지처럼 — 빈 값을 적어 두고, 값이 생기면 변동", async () => {
      expect(await visit([])).toEqual({ changed: false, saved: null });
      expect(await visit([])).toEqual({ changed: false, saved: null });
      expect(await visit(maemae(30000))).toEqual({ changed: true, saved: saved(30000) });
    });
  });

  describe("같은 면적·같은 거래 종류끼리만 견준다", () => {
    it("매매가 빠지고 전세만 남으면 변동이 아니고, 전세 값이 다음 기준이 된다", async () => {
      store({ C1: saved(50000) });
      const jeonse = saved(30000, { trade: "jeonse" });
      expect(await visit([{ label: "84A", jeonse: 30000, jeonse_count: 3 }])).toEqual({ changed: false, saved: jeonse });
      expect(await visit([{ label: "84A", jeonse: 31000, jeonse_count: 3 }])).toEqual({ changed: true, saved: { ...jeonse, price: 31000 } });
    });

    it("첫 면적이 바뀌면 변동이 아니고, 새 면적 값이 다음 기준이 된다", async () => {
      store({ C1: saved(50000) });
      expect(await visit(maemae(70000, "114"))).toEqual({ changed: false, saved: saved(70000, { area: "114" }) });
      expect(await visit(maemae(71000, "114"))).toEqual({ changed: true, saved: saved(71000, { area: "114" }) });
    });

    it("숫자만 저장된 옛 꼴은 첫 방문에 변동으로 치지 않고 새 꼴로 바꿔 저장한다", async () => {
      store({ C1: 50000 });
      expect(await visit([])).toEqual({ changed: false, saved: 50000 });
      expect(await visit(maemae(55000))).toEqual({ changed: false, saved: saved(55000) });
      expect(await visit(maemae(56000))).toEqual({ changed: true, saved: saved(56000) });
    });
  });

  describe("매물 수까지 같을 때만 견준다 — 대표가는 평균이라 매물이 숨기만 해도 바뀐다", () => {
    it("매매 수가 줄거나 늘면 변동이 아니고, 새 값과 수가 다음 기준이 된다", async () => {
      store({ C1: saved(55000, { count: 2 }) });
      expect(await visit(maemae(50000, "84A", 1))).toEqual({ changed: false, saved: saved(50000, { count: 1 }) });
      expect(await visit(maemae(52000, "84A", 2))).toEqual({ changed: false, saved: saved(52000, { count: 2 }) });
      expect(await visit(maemae(51000, "84A", 2))).toEqual({ changed: true, saved: saved(51000, { count: 2 }) });
    });

    it("전세는 전세 수로 견준다", async () => {
      const jeonse = (price: number, count: number) => saved(price, { trade: "jeonse", count });
      store({ C1: jeonse(30000, 2) });
      expect(await visit([{ label: "84A", jeonse: 28000, jeonse_count: 1 }])).toEqual({ changed: false, saved: jeonse(28000, 1) });
      expect(await visit([{ label: "84A", jeonse: 27000, jeonse_count: 1 }])).toEqual({ changed: true, saved: jeonse(27000, 1) });
    });

    it("수 없이 저장된 앞 꼴은 첫 방문에 변동으로 치지 않고 수를 넣어 저장한다", async () => {
      store({ C1: { area: "84A", trade: "maemae", price: 50000 } });
      expect(await visit(maemae(55000))).toEqual({ changed: false, saved: saved(55000) });
      expect(await visit(maemae(56000))).toEqual({ changed: true, saved: saved(56000) });
    });
  });

  it("로그아웃하면 점이 사라지고, 다시 로그인하면 새 방문 — 마지막으로 본 값과 견준다", async () => {
    store({ C1: saved(50000), C2: saved(10000) });
    const price: Record<string, number> = { C1: 55000, C2: 10000 };
    mockGetPriceStats.mockImplementation(async (no: string) => ({ complex_no: no, by_area: maemae(price[no]) }));
    const { result, rerender } = renderHook(
      ({ token }: { token?: string }) => ({ ...useFavoritePriceChanges(["C1", "C2"], token, true), client: useQueryClient() }),
      { wrapper: TestQueryProvider, initialProps: { token: "tok-1" } as { token?: string } },
    );
    const ids = () => [...result.current.changedIds];
    const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    await waitFor(() => expect(ids()).toEqual(["C1"]));

    rerender({ token: "tok-2" }); // 토큰만 새로 받은 것은 같은 방문
    await settle();
    expect(ids()).toEqual(["C1"]);

    rerender({ token: undefined });
    await settle();
    expect(ids()).toEqual([]);

    // 받아 둔 자료가 그대로 남아 있어도(값 그대로) 새 방문이라 점이 없다
    rerender({ token: "tok-3" });
    await settle();
    expect(ids()).toEqual([]);
    expect(getFavoritePriceSnapshot()).toEqual({ C1: saved(55000), C2: saved(10000) });

    price.C2 = 12000;
    await act(async () => { await result.current.client.refetchQueries(); });
    await waitFor(() => expect(ids()).toEqual(["C2"]));
  });

  it("응답을 기다리는 중에 로그아웃하면 늦게 온 값으로 점을 붙이지도 저장하지도 않는다", async () => {
    store({ C1: saved(50000) });
    let finish: (v: unknown) => void = () => {};
    mockGetPriceStats.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const { result, rerender } = renderHook(
      ({ token }: { token?: string }) => ({ ...useFavoritePriceChanges(["C1"], token, true), client: useQueryClient() }),
      { wrapper: TestQueryProvider, initialProps: { token: "tok-1" } as { token?: string } },
    );
    await waitFor(() => expect(mockGetPriceStats).toHaveBeenCalled());
    rerender({ token: undefined });
    await act(async () => { finish({ complex_no: "C1", by_area: maemae(55000) }); await new Promise((r) => setTimeout(r, 20)); });
    expect(result.current.client.getQueryCache().getAll()[0].state.data).toBeDefined(); // 값은 정말 도착했다
    expect(result.current.changedIds.size).toBe(0);
    expect(getFavoritePriceSnapshot()).toEqual({ C1: saved(50000) });
  });

  describe("한 번 붙은 점은 그 방문 동안 남는다", () => {
    it("다른 단지 응답이 늦게 와도 앞 단지의 점이 남고, 늦게 온 단지도 옛 값과 견준다", async () => {
      store({ C1: saved(50000), C2: saved(10000), C3: saved(20000) });
      const finish: Record<string, (v: unknown) => void> = {};
      mockGetPriceStats.mockImplementation((no: string) => new Promise((resolve) => { finish[no] = resolve; }));
      const { result } = renderHook(
        () => useFavoritePriceChanges(["C1", "C2", "C3"], "tok-1", true),
        { wrapper: TestQueryProvider },
      );
      const arrive = async (no: string, price: number) => {
        await waitFor(() => expect(finish[no]).toBeDefined());
        finish[no]({ complex_no: no, by_area: maemae(price) });
        await waitFor(() => expect(getFavoritePriceSnapshot()[no]).toEqual(saved(price)));
      };
      await arrive("C1", 55000);
      expect([...result.current.changedIds]).toEqual(["C1"]);
      await arrive("C2", 11000);
      expect([...result.current.changedIds]).toEqual(["C1", "C2"]);
      // C3 는 값이 그대로라 저장된 값으로는 도착을 알 수 없다 → 늦은 응답의 처리까지 기다린 뒤 본다
      await waitFor(() => expect(finish.C3).toBeDefined());
      await act(async () => { finish.C3({ complex_no: "C3", by_area: maemae(20000) }); await new Promise((r) => setTimeout(r, 20)); });
      expect([...result.current.changedIds]).toEqual(["C1", "C2"]);
    });

    it("같은 방문에서 다시 받은 값이 옛 값으로 돌아가거나 사라져도 점은 남고, 저장은 마지막으로 본 값", async () => {
      store({ C1: saved(50000) });
      let area = maemae(55000);
      mockGetPriceStats.mockImplementation(async (no: string) => ({ complex_no: no, by_area: area }));
      const { result } = renderHook(
        () => ({ ...useFavoritePriceChanges(["C1"], "tok-1", true), client: useQueryClient() }),
        { wrapper: TestQueryProvider },
      );
      await waitFor(() => expect(result.current.changedIds.has("C1")).toBe(true));
      // 받은 값이 화면에 닿는 것은 다음 틱이라 그때까지 기다린다
      const refetch = () => act(async () => { await result.current.client.refetchQueries(); await new Promise((r) => setTimeout(r, 20)); });
      area = maemae(50000);
      await refetch();
      await waitFor(() => expect(getFavoritePriceSnapshot().C1).toEqual(saved(50000)));
      expect(result.current.changedIds.has("C1")).toBe(true);
      area = maemae(52000);
      await refetch();
      await waitFor(() => expect(getFavoritePriceSnapshot().C1).toEqual(saved(52000)));
      area = [];
      await refetch();
      expect(getFavoritePriceSnapshot().C1).toEqual(saved(52000)); // 방문 시작 때 값(50000)으로 되돌아가지 않는다
      expect(result.current.changedIds.has("C1")).toBe(true);
    });
  });
});
