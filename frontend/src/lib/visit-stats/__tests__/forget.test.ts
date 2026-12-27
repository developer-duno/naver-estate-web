// @vitest-environment-options { "url": "https://www.xn--2i0b17tjtjo6d.com/" }
/**
 * 방문 통계 끄기 — 쿠키·가입 표시·남은 번호, 그리고 삭제 요청 함수(세션 584)
 * 구글 코드는 쿠키를 우리 도메인 전체(domain=.그집얼마.com)로 심는다.
 * www 를 붙인 주소에서 잰다 — 도메인과 주소가 같으면 jsdom 은 도메인을 안 적고 지워도 지워진 것으로 친다.
 * 실행: npx vitest run src/lib/visit-stats/__tests__/forget.test.ts
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { requestVisitorDeletion } from "@/lib/api/visit-stats";
import { answerStats, FORGET_KEY, sendPendingForgets } from "../forget";
import { SIGNUP_KEY } from "../goals";

const OFF = { collect: false, transfer: false };
const VISITOR = "987221654.1798396710";
let api: ReturnType<typeof vi.fn>;
const sent = () => api.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)).client_id);

beforeEach(() => {
  localStorage.clear();
  api = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", api);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("도메인 전체에 심은 구글 쿠키도 지운다", () => {
  document.cookie = `_ga=GA1.1.${VISITOR}; path=/; domain=.xn--2i0b17tjtjo6d.com`;
  document.cookie = "_ga_TEST000000=GS2.1.s1; path=/; domain=.xn--2i0b17tjtjo6d.com";
  document.cookie = "keep=1; path=/";
  expect(document.cookie).toContain(VISITOR);
  answerStats("G-TEST000000", "decline", OFF);
  expect(document.cookie).toBe("keep=1");
});

it("끄면 아직 세지 않은 가입 표시도 지운다", () => {
  localStorage.setItem(SIGNUP_KEY, "1");
  answerStats("G-TEST000000", "decline", OFF);
  expect(localStorage.getItem(SIGNUP_KEY)).toBeNull();
});

it("전에 실패해 남은 번호를 잃지 않고 이번 번호와 함께 보낸다", async () => {
  api.mockResolvedValue(new Response("{}", { status: 503 }));
  localStorage.setItem(FORGET_KEY, JSON.stringify(["1.2"]));
  document.cookie = `_ga=GA1.1.${VISITOR}; path=/`;
  answerStats("G-TEST000000", "decline", OFF);
  await vi.waitFor(() => expect(sent()).toEqual(["1.2", VISITOR]));
  expect(JSON.parse(localStorage.getItem(FORGET_KEY) ?? "[]")).toEqual(["1.2", VISITOR]);
});

it("하나가 실패해도 다음 번호를 보내고, 실패한 것만 남긴다", async () => {
  api.mockResolvedValueOnce(new Response("{}", { status: 503 }));
  localStorage.setItem(FORGET_KEY, JSON.stringify(["1.2", "3.4"]));
  await sendPendingForgets();
  expect(sent()).toEqual(["1.2", "3.4"]);
  expect(JSON.parse(localStorage.getItem(FORGET_KEY) ?? "[]")).toEqual(["1.2"]);
});

it("AbortSignal.timeout 이 없는 브라우저(사파리 15 이하)에서도 보내고, 끝나면 타이머를 남기지 않는다", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("AbortSignal", Object.assign(class {}, { timeout: undefined }));
  await requestVisitorDeletion("1.2");
  expect(sent()).toEqual(["1.2"]);
  expect(vi.getTimerCount()).toBe(0);
});

it("서버가 답하지 않으면 끊고 실패로 알린다", async () => {
  vi.useFakeTimers();
  api.mockImplementation(
    (_url: string, init: RequestInit) =>
      new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("끊음")))),
  );
  const result = expect(requestVisitorDeletion("1.2")).rejects.toThrow("끊음");
  await vi.advanceTimersByTimeAsync(60_000);
  await result;
});
