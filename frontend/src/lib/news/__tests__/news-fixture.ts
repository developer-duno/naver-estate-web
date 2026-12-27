import { vi } from "vitest";
import type { NewsItem } from "@/types/news";

/** 창구 답 한 건 — 값은 약속(plan)의 예시 꼴. 글번호 1 = 우리가 정리하지 않은 글(details.ts 에 없다) */
export const makeNews = (over: Partial<NewsItem> = {}): NewsItem => ({
  id: "molit-press-1",
  agency: "국토교통부",
  title: "공실 공적임대주택, 입주기준 완화해 무주택자에게 신속히 공급 추진",
  published_on: "2026-12-23",
  url: "https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=1",
  kind: "임대",
  is_big: false,
  notice_no: null,
  area: null,
  ...over,
});

/**
 * 새 소식 창구가 대답 없이 붙잡고 있는 서버(다른 창구는 503) — 시간 한도(signal)가 끊어야만 끝난다. 한도가 없으면 시험이 시간 초과로 빨강.
 * 진짜 5초를 기다리지 않게 AbortSignal.timeout 을 10ms 로 줄이고, 코드가 건 한도(ms)는 돌려준 spy 로 확인한다.
 */
export function stubHangingServer(fetchMock: ReturnType<typeof vi.fn>) {
  const real = AbortSignal.timeout.bind(AbortSignal);
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => real(10));
  fetchMock.mockImplementation((url: string, init?: RequestInit) =>
    new URL(url).pathname === "/api/news"
      ? new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))
      : Promise.resolve(new Response("{}", { status: 503 })),
  );
  return timeout;
}
