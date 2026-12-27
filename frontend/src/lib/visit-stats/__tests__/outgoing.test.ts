/**
 * 구글로 나가는 마지막 문 — 정해 둔 화면·신호만 나가고 나머지는 버린다(세션 584)
 * 요청 꼴(주소의 dl·dt·dr·en·_et, 여러 신호는 본문 줄마다 하나)은 2026-12-28 진짜 gtag.js 가 보낸 것을 옮겼다.
 * 실행: npx vitest run src/lib/visit-stats/__tests__/outgoing.test.ts
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const COLLECT = "https://www.google-analytics.com/g/collect";
const HOME = { page_location: "https://a.com/", page_title: "홈 | 그집얼마", page_referrer: "" };
const NEXT = { page_location: "https://a.com/tools", page_title: "계산기 | 그집얼마", page_referrer: "https://a.com/" };

type Gate = typeof import("../outgoing");
let gate: Gate;
let realFetch: ReturnType<typeof vi.fn>;
let realBeacon: ReturnType<typeof vi.fn>;

function query(event: string, view = HOME, extra: Record<string, string> = {}): string {
  return new URLSearchParams({
    v: "2",
    dl: view.page_location,
    dt: view.page_title,
    dr: view.page_referrer,
    en: event,
    ...extra,
  }).toString();
}

beforeEach(async () => {
  vi.resetModules();
  realFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  realBeacon = vi.fn().mockReturnValue(true);
  vi.stubGlobal("fetch", realFetch);
  Object.defineProperty(navigator, "sendBeacon", { value: realBeacon, configurable: true, writable: true });
  gate = await import("../outgoing");
  gate.installGate();
});

describe("구글로 나가는 문", () => {
  it("정해 둔 화면의 신호는 그대로 나간다", async () => {
    gate.openGate(HOME);
    await window.fetch(`${COLLECT}?${query("page_view")}`, { method: "POST" });
    expect(realFetch).toHaveBeenCalledTimes(1);
    expect(realFetch.mock.calls[0]?.[0]).toBe(`${COLLECT}?${query("page_view")}`);
    navigator.sendBeacon(`${COLLECT}?${query("user_engagement", HOME, { _et: "8000" })}`);
    expect(String(realBeacon.mock.calls[0]?.[0])).toContain("_et=8000");
  });

  it.each(["page_view", "user_engagement", "calculator_use", "share", "sign_up"])(
    "동의 글에 적은 신호 「%s」는 통과하고, 문을 닫으면 같은 신호가 막힌다",
    async (event) => {
      gate.openGate(HOME);
      await window.fetch(`${COLLECT}?${query(event)}`);
      expect(realFetch.mock.calls.map((call) => call[0])).toEqual([`${COLLECT}?${query(event)}`]);
      gate.closeGate();
      await window.fetch(`${COLLECT}?${query(event)}`);
      expect(realFetch).toHaveBeenCalledTimes(1);
    },
  );

  it("닫힌 뒤에는 모아 두었던 신호도 나가지 않는다", async () => {
    gate.openGate(HOME);
    gate.closeGate();
    const res = await window.fetch(`${COLLECT}?${query("page_view")}`, { method: "POST" });
    expect(res.status).toBe(204);
    expect(navigator.sendBeacon(`${COLLECT}?${query("user_engagement")}`)).toBe(true);
    expect(realFetch).not.toHaveBeenCalled();
    expect(realBeacon).not.toHaveBeenCalled();
  });

  it("검색어가 실린 주소·제목·바로 전 화면은 나가지 않는다", async () => {
    gate.openGate(HOME);
    for (const view of [
      { ...HOME, page_location: "https://a.com/?q=홍길동" },
      { ...HOME, page_title: '"홍길동" 검색 결과' },
      { ...HOME, page_referrer: "https://a.com/?q=홍길동" },
    ]) {
      await window.fetch(`${COLLECT}?${query("page_view", view)}`);
    }
    expect(realFetch).not.toHaveBeenCalled();
  });

  it("동의 글에 없는 신호는 버린다 — 구글 콘솔의 「향상된 측정」이 켜져 있어도", async () => {
    gate.openGate(HOME);
    for (const event of ["view_search_results", "click", "form_start", "file_download", "scroll"]) {
      await window.fetch(`${COLLECT}?${query(event)}`);
    }
    expect(realFetch).not.toHaveBeenCalled();
  });

  it("한 번에 여러 신호가 오면 허락된 줄만 남긴다", async () => {
    gate.openGate(HOME);
    const shared = new URLSearchParams({ v: "2", dl: HOME.page_location, dt: HOME.page_title, dr: "" });
    await window.fetch(`${COLLECT}?${shared}`, { body: "en=page_view\r\nen=scroll\r\nen=share&_et=3" });
    expect(realFetch.mock.calls[0]?.[1]).toMatchObject({ body: "en=page_view\r\nen=share&_et=3" });
  });

  it("로그인 같은 화면에 다녀온 뒤 첫 신호에서는 머문 시간을 뺀다", async () => {
    gate.openGate(HOME);
    gate.closeGate();
    gate.openGate(NEXT);
    await window.fetch(`${COLLECT}?${query("page_view", NEXT, { _et: "8185" })}`);
    await window.fetch(`${COLLECT}?${query("user_engagement", NEXT, { _et: "2000" })}`);
    expect(String(realFetch.mock.calls[0]?.[0])).not.toContain("_et");
    expect(String(realFetch.mock.calls[1]?.[0])).toContain("_et=2000");
  });

  it("구글의 다른 주소는 열려 있어도 막고, 구글이 아닌 요청은 손대지 않는다", async () => {
    gate.openGate(HOME);
    await window.fetch(`https://www.google.com/ccm/collect?${query("page_view")}`);
    await window.fetch(`https://stats.g.doubleclick.net/g/collect?${query("page_view")}`);
    expect(realFetch).not.toHaveBeenCalled();
    const init = { method: "POST", body: "{}" };
    await window.fetch("https://api.2u.pe.kr/api/opinions", init);
    expect(realFetch).toHaveBeenCalledWith("https://api.2u.pe.kr/api/opinions", init);
    gate.closeGate();
    await window.fetch("/api/app-version");
    expect(realFetch).toHaveBeenLastCalledWith("/api/app-version", undefined);
  });
});
