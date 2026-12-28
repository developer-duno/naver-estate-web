/**
 * 방문 통계 동의 띠·설정 창·보내기의 흐름(세션 584)
 * 구글 코드는 부르지 않는다 — 구글 코드에 넘기는 줄(window.dataLayer)과 우리 서버로 가는 요청만 본다.
 * 진짜 gtag.js 로 잰 결과는 PR 글에 있다.
 * 실행: npx vitest run src/components/visit-stats/__tests__/VisitStats.test.tsx
 */
import { StrictMode, type ReactNode } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/", search: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));
// 시험 준비 파일은 next/dynamic 을 빈 부품으로 바꿔 둔다 — 여기서는 설정 창을 진짜로 그린다
vi.mock("next/dynamic", async () => {
  const { lazy, Suspense } = await import("react");
  return {
    default: (load: Parameters<typeof lazy>[0]) => {
      const Loaded = lazy(load);
      return function DynamicDialog(props: object) {
        return (
          <Suspense fallback={null}>
            <Loaded {...props} />
          </Suspense>
        );
      };
    },
  };
});

const ID = "G-TEST000000";
const VISITOR = "987221654.1798396710";
const CONSENT = "visit_stats_consent";
const FORGET = "visit_stats_forget";
const DISABLED = `ga-disable-${ID}`;
const SCRIPT = 'script[src*="googletagmanager"]';
const win = window as unknown as { dataLayer?: ArrayLike<unknown>[] } & Record<string, unknown>;

let forget: ReturnType<typeof vi.fn>;
let track: typeof import("@/lib/visit-stats/track");
let goals: typeof import("@/lib/visit-stats/goals");

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_GA_ID", ID);
  localStorage.clear();
  Object.assign(nav, { pathname: "/", search: "" });
  document.title = "그집얼마 홈 | 그집얼마";
  forget = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", forget);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete win.dataLayer;
  delete win[DISABLED];
  document.querySelectorAll(SCRIPT).forEach((el) => el.remove());
  for (const name of ["_ga", "_ga_TEST000000"]) document.cookie = `${name}=; path=/; max-age=0`;
});

const agreed = (over: object = {}) =>
  JSON.stringify({ version: 1, at: "2027-01-04T03:00:00.000Z", collect: true, transfer: true, answer: "agree", ...over });

async function open(Wrapper: (p: { children: ReactNode }) => ReactNode = ({ children }) => children) {
  const { default: VisitStats } = await import("../VisitStats");
  const { default: Settings } = await import("../VisitStatsSettings");
  track = await import("@/lib/visit-stats/track");
  goals = await import("@/lib/visit-stats/goals");
  const ui = () => (
    <Wrapper>
      <VisitStats />
      <main id="main-content">
        <input aria-label="집값" />
      </main>
      <Settings />
    </Wrapper>
  );
  const view = render(ui());
  return (pathname: string, search = "", title?: string) => {
    Object.assign(nav, { pathname, search });
    if (title !== undefined) document.title = title;
    view.rerender(ui());
  };
}

/** 구글 코드에 넘긴 신호 — [이름, 그때의 화면 주소·제목·바로 전 화면, 덧붙인 값] */
function events() {
  let view: Record<string, string> = {};
  const out: { name: string; view: Record<string, string>; params: unknown }[] = [];
  for (const line of win.dataLayer ?? []) {
    const [command, first, params] = Array.from(line);
    if (command === "set") view = first as Record<string, string>;
    if (command === "event") out.push({ name: String(first), view, params });
  }
  return out;
}
/** 구글 코드가 모아 둔 첫 화면의 신호를 지금 내보내면 진짜로 나가는지 */
async function heldSignalGoesOut(): Promise<boolean> {
  const view = events()[0]?.view ?? {};
  const query = new URLSearchParams({
    en: "page_view",
    dl: view.page_location ?? "",
    dt: view.page_title ?? "",
    dr: view.page_referrer ?? "",
  });
  const before = forget.mock.calls.length;
  await window.fetch(`https://www.google-analytics.com/g/collect?${query}`, { method: "POST" });
  return forget.mock.calls.length > before;
}
const names = () => events().map((e) => e.name);
const strip = () => screen.queryByRole("region", { name: "방문 통계에 넣어도 될까요?" });
const box = (name: string) => screen.getByRole("checkbox", { name });
const button = (name: string) => screen.getByRole("button", { name });
const saved = () => JSON.parse(localStorage.getItem(CONSENT) ?? "null");

async function agree() {
  await userEvent.click(box("(선택) 방문 기록 모으기"));
  await userEvent.click(box("(선택) 미국 구글로 보내기"));
  await userEvent.click(button("동의"));
}

describe("스위치", () => {
  it.each(["", "UA-12345-1", "G-", "G-abc!"])("측정 번호가 「%s」이면 띠·바닥글 단추·구글 코드가 모두 없다", async (id) => {
    vi.stubEnv("NEXT_PUBLIC_GA_ID", id);
    localStorage.setItem(CONSENT, agreed());
    localStorage.setItem(FORGET, JSON.stringify([VISITOR]));
    await open();
    expect(strip()).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    goals.markSignup();
    track.trackGoal("share");
    expect(win.dataLayer).toBeUndefined();
    expect(document.querySelector(SCRIPT)).toBeNull();
    expect(forget).not.toHaveBeenCalled();
    expect(localStorage.getItem("visit_stats_signup")).toBeNull();
  });
});

describe("동의 띠", () => {
  it("미리 고른 칸이 없고, 두 칸을 모두 골라야 「동의」가 눌린다", async () => {
    await open();
    expect(strip()).toBeInTheDocument();
    expect(box("(선택) 방문 기록 모으기")).not.toBeChecked();
    expect(box("(선택) 미국 구글로 보내기")).not.toBeChecked();
    expect(button("동의")).toBeDisabled();
    expect(button("괜찮아요")).toBeEnabled();
    await userEvent.click(box("(선택) 방문 기록 모으기"));
    expect(button("동의")).toBeDisabled();
    await userEvent.click(box("(선택) 방문 기록 모으기"));
    await userEvent.click(box("(선택) 미국 구글로 보내기"));
    expect(button("동의")).toBeDisabled();
    await userEvent.click(box("(선택) 방문 기록 모으기"));
    expect(button("동의")).toBeEnabled();
    expect(button("동의").className).toBe(button("괜찮아요").className);
    expect(win.dataLayer).toBeUndefined();
  });

  it("「무엇을 어떻게 보내나요」는 띠 안에서 펼치고 접는다", async () => {
    await open();
    const toggle = button("무엇을 어떻게 보내나요");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("받는 곳")).not.toBeVisible();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("받는 곳")).toBeVisible();
    expect(strip()).toContainElement(screen.getByText("받는 곳"));
    // 개인정보처리방침과 같은 말이어야 하는 두 줄
    expect(strip()).toHaveTextContent("언어 · 기기 종류와 기종, 운영체제와 브라우저(판 번호 포함), 화면 크기 · 접속 IP");
    expect(strip()).toHaveTextContent("동의한 뒤 화면을 보거나 기능을 쓸 때마다 암호화된 통신으로");
  });

  it("낮은 화면(눕힌 휴대폰)의 띠 높이는 글자 크기를 따라 커지되 화면의 80%를 넘지 않는다", async () => {
    await open();
    // jsdom 은 높이를 셈하지 않아 클래스 글자만 본다(보이는 높이는 브라우저로 잼)
    expect(strip()).toHaveClass("max-h-[80dvh]", "[@media(max-height:500px)]:max-h-[clamp(55dvh,8.5rem,80dvh)]");
  });

  it("동의하면 고른 것을 남기고 띠가 사라지며, 그때부터 센다", async () => {
    await open();
    expect(document.querySelector(SCRIPT)).toBeNull();
    await agree();
    expect(strip()).toBeNull();
    expect(saved()).toEqual({ version: 1, at: expect.any(String), collect: true, transfer: true, answer: "agree" });
    expect(Date.now() - Date.parse(saved().at)).toBeLessThan(60_000);
    expect(document.querySelectorAll(SCRIPT)).toHaveLength(1);
    expect(names()).toEqual(["page_view"]);
    const lines = Array.from(win.dataLayer ?? []).map((l) => Array.from(l));
    // 광고에는 쓰지 않는다 — 구글 코드가 무엇보다 먼저 받는 줄이다
    expect(lines[0]).toEqual([
      "consent",
      "default",
      { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted" },
    ]);
    const config = lines.find((l) => l[0] === "config");
    expect(config).toEqual([
      "config",
      ID,
      { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false },
    ]);
  });

  it("「괜찮아요」는 바로 눌리고, 아무것도 보내지 않는다", async () => {
    const go = await open();
    await userEvent.click(button("괜찮아요"));
    expect(strip()).toBeNull();
    expect(saved()).toMatchObject({ version: 1, collect: false, transfer: false, answer: "decline" });
    go("/tools");
    track.trackGoal("share");
    expect(win.dataLayer).toBeUndefined();
    expect(document.querySelector(SCRIPT)).toBeNull();
    expect(forget).not.toHaveBeenCalled();
  });

  it.each(["agree", "decline"])("다시 방문하면 묻지 않는다 — %s", async (answer) => {
    localStorage.setItem(CONSENT, agreed({ answer }));
    await open();
    expect(strip()).toBeNull();
    expect(names()).toEqual(answer === "agree" ? ["page_view"] : []);
  });

  it.each([
    ["글 판 번호가 다르면", { version: 0 }],
    ["칸 하나가 비어 있으면", { transfer: false }],
  ])("%s 동의로 치지 않고 다시 묻는다", async (_, over) => {
    localStorage.setItem(CONSENT, agreed(over));
    await open();
    expect(strip()).toBeInTheDocument();
    expect(win.dataLayer).toBeUndefined();
  });

  it("StrictMode 에서도 한 화면을 한 번만 센다", async () => {
    localStorage.setItem(CONSENT, agreed());
    await open(StrictMode as never);
    expect(names()).toEqual(["page_view"]);
    expect(document.querySelectorAll(SCRIPT)).toHaveLength(1);
  });
});

describe("보내는 화면", () => {
  beforeEach(() => localStorage.setItem(CONSENT, agreed()));
  const SITE = window.location.origin;

  it("검색어는 주소에도 제목에도 바로 전 화면에도 없다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const go = await open();
    go("/search", "q=홍길동&utm_source=blog", '"홍길동" 검색 결과 - 아파트·오피스텔');
    go("/complex/13543", "", '"홍길동" 검색 결과 - 아파트·오피스텔');
    act(() => vi.advanceTimersByTime(300));
    expect(events()).toHaveLength(2); // 새 제목이 아직 안 왔다
    document.title = "은마 실거래가 | 그집얼마";
    act(() => vi.advanceTimersByTime(300));
    expect(events().map((e) => e.view)).toEqual([
      { page_location: `${SITE}/`, page_title: "그집얼마 홈 | 그집얼마", page_referrer: "" },
      { page_location: `${SITE}/search?utm_source=blog`, page_title: "검색", page_referrer: `${SITE}/` },
      { page_location: `${SITE}/complex/13543`, page_title: "은마 실거래가 | 그집얼마", page_referrer: `${SITE}/search` },
    ]);
    expect(JSON.stringify(win.dataLayer)).not.toContain("홍길동");
  });

  it("새 제목이 끝내 우리 꼴이 아니면 정해 둔 이름으로 보낸다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const go = await open();
    go("/tools", "", "손님이 친 글자");
    act(() => vi.advanceTimersByTime(3_000));
    expect(events()[1]?.view.page_title).toBe("그집얼마");
  });

  it("같은 화면에서 거르기만 바꾸면 다시 세지 않는다", async () => {
    const go = await open();
    go("/", "tab=price");
    expect(names()).toEqual(["page_view"]);
  });

  it.each(["/login", "/signup", "/forgot-password", "/reset-password", "/verify", "/admin/users"])(
    "%s 에서 시작하면 띠도 구글 코드도 없다",
    async (path) => {
      Object.assign(nav, { pathname: path, search: "" });
      await open();
      expect(win.dataLayer).toBeUndefined();
      expect(document.querySelector(SCRIPT)).toBeNull();
      cleanup();
      localStorage.clear();
      vi.resetModules();
      await open();
      expect(strip()).toBeNull();
    },
  );

  it("로그인 화면으로 옮겨 가면 구글 코드를 재우고, 나오면 푼다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const go = await open();
    expect(win[DISABLED]).toBe(false);
    expect(await heldSignalGoesOut()).toBe(true);
    go("/login", "", "로그인 | 그집얼마");
    expect(win[DISABLED]).toBe(true);
    expect(await heldSignalGoesOut()).toBe(false);
    track.trackGoal("share");
    act(() => vi.advanceTimersByTime(5_000));
    expect(names()).toEqual(["page_view"]);
    go("/tools", "", "로그인 | 그집얼마");
    act(() => vi.advanceTimersByTime(300));
    expect(events()).toHaveLength(1); // 로그인 화면의 제목을 다음 화면에 붙이지 않는다
    document.title = "부동산 계산기 6종 | 그집얼마";
    act(() => vi.advanceTimersByTime(300));
    expect(win[DISABLED]).toBe(false);
    expect(events()[1]?.view).toEqual({
      page_location: `${SITE}/tools`,
      page_title: "부동산 계산기 6종 | 그집얼마",
      page_referrer: "",
    });
  });
});

describe("성과", () => {
  it("계산기는 이름만, 한 화면에 한 번", async () => {
    localStorage.setItem(CONSENT, agreed());
    nav.pathname = "/tools/property-tax";
    await open();
    await userEvent.type(screen.getByLabelText("집값"), "900000000");
    expect(events().slice(1)).toEqual([
      expect.objectContaining({ name: "calculator_use", params: { calculator: "property-tax" } }),
    ]);
    expect(JSON.stringify(win.dataLayer)).not.toContain("900000000");
  });

  it("계산기 화면이 아니면 글자를 쳐도 세지 않는다", async () => {
    localStorage.setItem(CONSENT, agreed());
    await open();
    await userEvent.type(screen.getByLabelText("집값"), "1");
    expect(names()).toEqual(["page_view"]);
  });

  it("공유를 센다", async () => {
    localStorage.setItem(CONSENT, agreed());
    await open();
    track.trackGoal("share");
    expect(names()).toEqual(["page_view", "share"]);
  });

  it("가입은 가입 화면에서 세지 않고, 그 뒤 처음 세는 화면에서 한 번만 센다", async () => {
    localStorage.setItem(CONSENT, agreed());
    nav.pathname = "/signup";
    const go = await open();
    goals.markSignup();
    go("/login");
    expect(win.dataLayer).toBeUndefined();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    go("/search");
    expect(names()).toEqual(["page_view", "sign_up"]);
    go("/mibunyang");
    expect(names()).toEqual(["page_view", "sign_up", "page_view"]);
  });

  it("동의하지 않았으면 가입 표시도 남기지 않는다", async () => {
    localStorage.setItem(CONSENT, agreed({ answer: "decline" }));
    nav.pathname = "/tools/property-tax";
    await open();
    goals.markSignup();
    await userEvent.type(screen.getByLabelText("집값"), "1");
    track.trackGoal("share");
    expect(localStorage.getItem("visit_stats_signup")).toBeNull();
    expect(win.dataLayer).toBeUndefined();
  });
});

describe("방문 통계 설정", () => {
  function visited() {
    localStorage.setItem(CONSENT, agreed());
    document.cookie = `_ga=GA1.1.${VISITOR}; path=/`;
    document.cookie = "_ga_TEST000000=GS2.1.s1798396710$o1; path=/";
    document.cookie = "keep=1; path=/";
  }
  async function turnOff() {
    await userEvent.click(button("방문 통계 설정"));
    await userEvent.click(await screen.findByRole("button", { name: "끄기" }));
  }

  it("켜져 있으면 동의한 날짜를 보여 준다", async () => {
    visited();
    await open();
    await userEvent.click(button("방문 통계 설정"));
    expect(await screen.findByText("지금: 켜져 있음 (2027년 1월 4일에 동의)")).toBeInTheDocument();
    await userEvent.click(button("닫기"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saved().answer).toBe("agree");
  });

  it("끄면 멈추고, 쿠키를 지우고, 방문자 번호로 삭제를 요청한다", async () => {
    visited();
    const go = await open();
    await turnOff();
    expect(await screen.findByText("지금: 꺼져 있음")).toBeInTheDocument();
    expect(win[DISABLED]).toBe(true);
    expect(saved()).toMatchObject({ answer: "decline", collect: false, transfer: false });
    expect(document.cookie).toBe("keep=1");
    await waitFor(() => expect(localStorage.getItem(FORGET)).toBeNull());
    expect(forget).toHaveBeenCalledTimes(1);
    const [url, init] = forget.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/visit-stats\/forget$/);
    expect(init.method).toBe("POST");
    expect(init.keepalive).toBe(true); // 끄자마자 화면을 닫아도 끝까지 간다
    expect(JSON.parse(String(init.body))).toEqual({ client_id: VISITOR });
    expect(await heldSignalGoesOut()).toBe(false);
    go("/tools", "", "부동산 계산기 6종 | 그집얼마");
    track.trackGoal("share");
    expect(names()).toEqual(["page_view"]);
  });

  it("쿠키를 지우기 전에 먼저 멈춘다 — 화면이 다시 그려지기를 기다리지 않는다", async () => {
    visited();
    await open();
    const { answerStats } = await import("@/lib/visit-stats/forget");
    await act(async () => {
      answerStats(ID, "decline", { collect: false, transfer: false });
      expect(win[DISABLED]).toBe(true);
    });
  });

  it.each([
    ["서버가 503 이면", () => Promise.resolve(new Response("{}", { status: 503 }))],
    ["연결이 끊기면", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["엉뚱한 200 이 오면", () => Promise.resolve(new Response("<html>", { status: 200 }))],
  ])("%s 번호를 남겨 다음 방문에 다시 보내고, 성공하면 지운다", async (_, fail) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    visited();
    forget.mockImplementation(fail);
    await open();
    await turnOff();
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(JSON.parse(localStorage.getItem(FORGET) ?? "[]")).toEqual([VISITOR]);
    expect(saved().answer).toBe("decline");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(VISITOR);

    cleanup();
    vi.resetModules();
    forget.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
    await open();
    await waitFor(() => expect(localStorage.getItem(FORGET)).toBeNull());
    expect(forget).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String((forget.mock.calls[0] as [string, RequestInit])[1].body))).toEqual({ client_id: VISITOR });
    warn.mockRestore();
  });

  const WAITING = "삭제 요청을 아직 보내지 못했습니다. 다음에 오시면 다시 보냅니다.";

  it("삭제 요청이 실패했으면 설정 창에 알리고, 보내는 중이거나 성공하면 알리지 않는다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    visited();
    let answer: (res: Response) => void = () => {};
    forget.mockImplementation(() => new Promise<Response>((resolve) => (answer = resolve)));
    await open();
    await turnOff();
    await screen.findByText("지금: 꺼져 있음");
    expect(localStorage.getItem(FORGET)).toContain(VISITOR);
    expect(screen.getByRole("status")).toBeEmptyDOMElement(); // 보내는 중
    await act(async () => answer(new Response("{}", { status: 503 })));
    expect(screen.getByRole("status")).toHaveTextContent(WAITING);

    const { sendPendingForgets } = await import("@/lib/visit-stats/forget");
    await act(async () => void sendPendingForgets());
    expect(screen.getByRole("status")).toBeEmptyDOMElement(); // 다시 보내는 중
    await act(async () => answer(new Response(null, { status: 204 })));
    expect(localStorage.getItem(FORGET)).toBeNull();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    warn.mockRestore();
  });

  it("다른 탭이 삭제 요청에 성공하면 이 탭의 알림도 사라진다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    visited();
    forget.mockResolvedValue(new Response("{}", { status: 503 }));
    await open();
    await turnOff();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(WAITING));
    act(() => {
      localStorage.removeItem(FORGET);
      window.dispatchEvent(new StorageEvent("storage", { key: FORGET }));
    });
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    warn.mockRestore();
  });

  it("켜져 있으면 남은 번호가 있어도 알리지 않는다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    visited();
    localStorage.setItem(FORGET, JSON.stringify(["1.2"]));
    forget.mockResolvedValue(new Response("{}", { status: 503 }));
    await open();
    await waitFor(() => expect(warn).toHaveBeenCalled());
    await userEvent.click(button("방문 통계 설정"));
    await screen.findByText(/지금: 켜져 있음/);
    expect(screen.queryByText(WAITING)).toBeNull();
    warn.mockRestore();
  });

  /** 저장소 전체 글자 수를 지금보다 free 글자만 더 받게 묶는다(브라우저의 5MB 한도와 같은 셈법) */
  function fillStorage(free: number) {
    const set = Storage.prototype.setItem;
    const size = () => Object.entries({ ...localStorage }).reduce((sum, [k, v]) => sum + k.length + String(v).length, 0);
    const limit = size() + free;
    return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      const old = this.getItem(key);
      const next = size() - (old === null ? 0 : key.length + old.length) + key.length + value.length;
      if (next > limit) throw new DOMException("full", "QuotaExceededError");
      set.call(this, key, value);
    });
  }

  it("저장소가 꽉 차 있어도 끄기가 남는다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    visited();
    await open();
    const full = fillStorage(0);
    await turnOff();
    expect(await screen.findByText("지금: 꺼져 있음")).toBeInTheDocument();
    expect(saved().answer).toBe("decline");
    full.mockRestore();
    warn.mockRestore();
  });

  // 날짜 없는 끄기 = 꽉 찬 저장소에서 껐을 때 남는 꼴. 그 자리에는 날짜 있는 「동의」가 안 들어간다
  it.each([
    ["날짜 있는 끄기 위에 다시 동의하면 고른 때까지 적는다", "2027-01-04T03:00:00.000Z", true],
    ["날짜가 안 들어가면 날짜 없는 「동의」를 적지 않는다", undefined, false],
  ])("저장소가 꽉 차 있어도 동의한 날짜를 잃지 않는다 — %s", async (_, at, written) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    localStorage.setItem(CONSENT, agreed({ at, collect: false, transfer: false, answer: "decline" }));
    await open();
    const full = fillStorage(0);
    await userEvent.click(button("방문 통계 설정"));
    await screen.findByText("지금: 꺼져 있음");
    await agree();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    if (written) expect(Date.now() - Date.parse(saved().at)).toBeLessThan(60_000);
    else expect(saved()).toBeNull();
    await userEvent.click(button("방문 통계 설정"));
    expect(await screen.findByText(/^지금: 켜져 있음 \(\d{4}년 \d{1,2}월 \d{1,2}일에 동의\)$/)).toBeInTheDocument();
    full.mockRestore();
    warn.mockRestore();
  });

  it.each([
    ["동의", ["page_view", "page_view"]],
    ["괜찮아요", []],
  ])("답을 못 적는 브라우저에서도 이 화면을 여는 동안은 「%s」를 기억해 다시 묻지 않는다", async (answer, sent) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const go = await open();
    const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    if (answer === "동의") await agree();
    else await userEvent.click(button(answer));
    expect(localStorage.getItem(CONSENT)).toBeNull();
    expect(strip()).toBeNull();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    go("/tools", "", "부동산 계산기 6종 | 그집얼마");
    act(() => vi.advanceTimersByTime(3_000));
    expect(strip()).toBeNull();
    expect(names()).toEqual(sent);
    blocked.mockRestore();
    warn.mockRestore();
  });

  it("끄기를 끝내 못 적어도 옛 「동의」는 남지 않아, 다음 방문에 보내지 않고 다시 묻는다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    visited();
    await open();
    const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await turnOff();
    expect(await screen.findByText("지금: 꺼져 있음")).toBeInTheDocument();
    expect(localStorage.getItem(CONSENT)).toBeNull();

    cleanup();
    vi.resetModules();
    delete win.dataLayer;
    await open();
    expect(win.dataLayer).toBeUndefined();
    expect(strip()).toBeInTheDocument();
    blocked.mockRestore();
    warn.mockRestore();
  });

  it("뒤로 가기로 되살아난 화면은 답을 다시 읽는다 — 그 사이 다른 탭에서 껐으면 보내지 않는다", async () => {
    visited();
    const go = await open();
    localStorage.setItem(CONSENT, agreed({ answer: "decline" })); // 멈춰 있던 화면은 storage 알림을 못 받는다
    expect(win[DISABLED]).toBe(false);
    act(() => void window.dispatchEvent(new Event("pageshow")));
    expect(win[DISABLED]).toBe(true);
    expect(await heldSignalGoesOut()).toBe(false);
    go("/tools", "", "부동산 계산기 6종 | 그집얼마");
    expect(names()).toEqual(["page_view"]);
  });

  it("꺼져 있으면 띠와 같은 글로 다시 고르고, 껐던 번호로는 이어서 세지 않는다", async () => {
    visited();
    await open();
    await turnOff();
    await screen.findByText("지금: 꺼져 있음");
    expect(button("동의")).toBeDisabled();
    await agree();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saved().answer).toBe("agree");
    expect(names()).toEqual(["page_view"]);
    expect(win[DISABLED]).toBe(true);
  });

  it("다른 탭에서 끄면 이 탭도 멈추고, 다시 켜도 옛 번호로 이어 세지 않는다", async () => {
    visited();
    const go = await open();
    const fromOtherTab = (value: string) =>
      act(() => {
        localStorage.setItem(CONSENT, value);
        window.dispatchEvent(new StorageEvent("storage", { key: CONSENT }));
      });
    fromOtherTab(agreed({ answer: "decline" }));
    expect(win[DISABLED]).toBe(true);
    fromOtherTab(agreed());
    go("/search");
    expect(names()).toEqual(["page_view"]);
    expect(win[DISABLED]).toBe(true);
  });
});
