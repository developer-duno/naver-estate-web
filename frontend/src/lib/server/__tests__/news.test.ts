/**
 * 새 소식 받기(서버 전용, 세션 582) — 실패는 전부 throw(빈 목록으로 바꾸지 않는다) · 홈 재료만 실패를 빈 배열로(칸 숨김) ·
 * 홈 고르기 = 최근 30일 안의 큰 규제 먼저, 그다음 최신.
 * 실행: npx vitest run src/lib/server/__tests__/news.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeNews, stubHangingServer } from "@/lib/news/__tests__/news-fixture";
import { fetchNews, loadHomeNews, pickHomeNews } from "../news";

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  vi.stubEnv("SSR_SHARED_KEY", "test-ssr-key-not-real");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("fetchNews", () => {
  it("주소·열쇠 머리·10분 주기 — 종류는 고른 때만 붙는다", async () => {
    fetchMock.mockImplementation(async () => json(200, { items: [makeNews()], total: 1 }));
    expect((await fetchNews({ limit: 50 })).items).toHaveLength(1);
    await fetchNews({ kind: "대출", limit: 50, offset: 100 });
    const urls = fetchMock.mock.calls.map((c) => new URL(c[0] as string));
    expect(urls.map((u) => u.origin + u.pathname)).toEqual(["http://api.test/api/news", "http://api.test/api/news"]);
    expect(Object.fromEntries(urls[0].searchParams)).toEqual({ limit: "50", offset: "0" });
    expect(Object.fromEntries(urls[1].searchParams)).toEqual({ kind: "대출", limit: "50", offset: "100" });
    for (const [, init] of fetchMock.mock.calls) {
      expect(init).toEqual({ headers: { "X-SSR-Key": "test-ssr-key-not-real" }, next: { revalidate: 600 }, signal: expect.any(AbortSignal) });
    }
  });

  it.each([404, 429, 500, 503])("HTTP %d = throw(빈 목록 아님)", async (status) => {
    fetchMock.mockImplementation(async () => json(status, { detail: "x" }));
    await expect(fetchNews({ limit: 50 })).rejects.toThrow(`HTTP ${status}`);
  });

  it("네트워크 오류·답 꼴이 다름·백엔드 주소 없음도 throw", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(fetchNews({ limit: 50 })).rejects.toThrow("fetch failed");
    fetchMock.mockImplementation(async () => json(200, { items: null }));
    await expect(fetchNews({ limit: 50 })).rejects.toThrow("꼴");
    fetchMock.mockImplementation(async () => json(200, { items: [], total: "3" }));
    await expect(fetchNews({ limit: 50 })).rejects.toThrow("꼴");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    fetchMock.mockClear();
    await expect(fetchNews({ limit: 50 })).rejects.toThrow("백엔드 주소");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("멈춘 서버", () => {
  it("5초 한도로 끊고 throw", async () => {
    const timeout = stubHangingServer(fetchMock);
    await expect(fetchNews({ limit: 50 })).rejects.toMatchObject({ name: "TimeoutError" });
    expect(timeout.mock.calls).toEqual([[5000]]);
  });
});

describe("홈 재료", () => {
  // 2026-12-27 05:00 한국 시각 — 30일 전 = 11-27 05:00. 새벽이라 게시일을 한국 0시가 아니라 UTC 0시로 읽으면 결과가 달라진다
  const NOW = Date.parse("2026-12-27T05:00:00+09:00");

  it("최근 30일 안의 큰 규제 먼저, 그다음 최신 — 30일이 넘은 큰 규제는 먼저 오지 않는다", () => {
    const items = [
      makeNews({ id: "a", published_on: "2026-12-26" }),
      makeNews({ id: "b", published_on: "2026-12-25" }),
      makeNews({ id: "big", published_on: "2026-11-28", is_big: true }),
      makeNews({ id: "old-big", published_on: "2026-11-27", is_big: true }),
    ];
    expect(pickHomeNews(items, NOW).map((c) => c.id)).toEqual(["big", "a", "b"]);
    // 큰 규제가 셋보다 많아도 최신부터 셋
    const bigs = ["1", "2", "3", "4"].map((id) => makeNews({ id, is_big: true, published_on: "2026-12-20" }));
    expect(pickHomeNews(bigs, NOW).map((c) => c.id)).toEqual(["1", "2", "3"]);
  });

  it("정리된 소식은 우리 제목·우리 장, 아니면 정부 제목·원문 주소", () => {
    const [ours, theirs] = pickHomeNews(
      [makeNews({ id: "molit-notice-270963", title: "토지거래허가구역 재지정 공고" }), makeNews({ id: "fsc-1", title: "가계대출 동향", url: "https://www.fsc.go.kr/1" })],
      NOW,
    );
    expect(ours).toMatchObject({
      title: "서울 25개 구·경기 12곳 토지거래허가구역, 2027년 6월 30일까지 연장",
      href: "/news/molit-notice-270963",
    });
    expect(theirs).toMatchObject({ title: "가계대출 동향", href: "https://www.fsc.go.kr/1" });
  });

  it("못 받으면 빈 배열 + 로그(홈이 500 이 되지 않는다)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(async () => json(503, {}));
    expect(await loadHomeNews(NOW)).toEqual([]);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
