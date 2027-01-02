/**
 * 「바탕화면에 두기」 띠(세션 604)
 * 기기 글자(UA)는 실제 브라우저가 보내는 꼴 · 설치 신호는 layout 이 그리는 스크립트를 그대로 돌려 받는다.
 * 실행: npx vitest run src/components/install/__tests__/InstallBar.test.tsx
 */
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/tools" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));
// 공용 준비 파일은 지연 불러오기를 빈 부품으로 바꾼다 — 여기서는 진짜 안내 창을 불러온다
vi.mock("next/dynamic", async () => {
  const { lazy, Suspense } = await import("react");
  return {
    default: (load: Parameters<typeof lazy>[0]) => {
      const Loaded = lazy(load);
      return function DynamicSheet(props: object) {
        return (
          <Suspense fallback={null}>
            <Loaded {...props} />
          </Suspense>
        );
      };
    },
  };
});

import InstallBar from "../InstallBar";
import manifest from "@/app/manifest";
import { INSTALL_CAPTURE_SCRIPT } from "../install-path";
import { canPlaceIcon, subscribeInstall } from "../install-signal";

const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const WEBVIEW =
  "Mozilla/5.0 (Linux; Android 14; SM-S918N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1";
const IPHONE_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

const TABLET = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const CHROMEBOOK =
  "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

const ALREADY = "이미 두셨다면 바탕화면의 「그집얼마」 아이콘을 눌러 주세요.";
const bar = () => screen.queryByRole("region", { name: "바탕화면에 두기" });
const pressPlace = () => fireEvent.click(screen.getByRole("button", { name: "두기" }));

function device(ua: string, touch = 5) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
  Object.defineProperty(navigator, "maxTouchPoints", { value: touch, configurable: true });
}
/** 크롬이 보내는 설치 신호 */
function signal(prompt = vi.fn().mockResolvedValue({ outcome: "accepted" })) {
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt });
  act(() => void window.dispatchEvent(event));
  return { event, prompt };
}
const installed = () => act(() => void window.dispatchEvent(new Event("appinstalled")));

beforeAll(async () => {
  new Function(INSTALL_CAPTURE_SCRIPT)();
  await import("../InstallGuideSheet"); // 첫 불러오기가 부하 때 1초를 넘겨 창 기다리기가 진다
});
beforeEach(() => {
  nav.pathname = "/tools";
  window.history.replaceState(null, "", "/tools");
  window.__installPrompt = null;
  localStorage.clear();
  sessionStorage.clear();
  device(ANDROID);
});
afterEach(() => {
  cleanup();
  // 둔 표시는 모듈 메모리에 남는다 → 신호를 한 번 보내 다음 시험 앞에서 지운다
  const stop = subscribeInstall(() => {});
  window.dispatchEvent(new Event("beforeinstallprompt"));
  stop();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "standalone");
});

describe("보이는 곳", () => {
  it.each(["/tools", "/tools/acquisition-tax", "/library", "/library/visit"])("%s 에서는 보인다", (path) => {
    nav.pathname = path;
    render(<InstallBar />);
    expect(bar()).toHaveTextContent("바탕화면에 두고 바로 열기");
    expect(bar()).toHaveClass("no-print", "z-40");
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["두기"]); // 닫기 단추 없음
  });

  it.each(["/", "/complex/13543", "/admin", "/broker", "/toolshed"])("%s 에서는 안 보인다", (path) => {
    nav.pathname = path;
    render(<InstallBar />);
    expect(bar()).toBeNull();
  });

  it.each([
    ["안드로이드", ANDROID, 5, true],
    ["아이폰", IPHONE, 5, true],
    ["아이패드(맥이라 적음)", MAC, 5, true],
    ["큰 안드로이드 태블릿(리눅스 PC 라 적음)", TABLET, 5, true],
    ["리눅스 PC", TABLET, 0, false],
    ["크롬북(손가락 화면이어도)", CHROMEBOOK, 10, false],
    ["맥", MAC, 0, false],
    ["윈도우(손가락 화면이어도)", WINDOWS, 10, false],
  ])("%s", (_, ua, touch, shown) => {
    device(ua, touch);
    render(<InstallBar />);
    expect(bar() !== null).toBe(shown);
  });

  it("바탕화면 아이콘으로 연 화면에서는 안 보인다 — 안드로이드(display-mode)", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(display-mode: standalone)" }));
    render(<InstallBar />);
    expect(bar()).toBeNull();
  });

  it("바탕화면 아이콘으로 연 화면에서는 안 보인다 — 아이폰(navigator.standalone)", () => {
    device(IPHONE);
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
    render(<InstallBar />);
    expect(bar()).toBeNull();
  });

  it("서버 그림에는 없다", () => {
    expect(renderToString(<InstallBar />)).toBe("");
  });
});

describe("띠 높이(--install-bar-h) — globals.css 가 이 값만큼 바닥글·의견 단추를 올린다", () => {
  const height = () => document.documentElement.style.getPropertyValue("--install-bar-h");

  it("뜰 때와 크기가 바뀔 때 재고, 사라지면 지운다", () => {
    let px = 63;
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => px);
    let resized = () => {};
    const observe = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe = observe;
        disconnect() {}
      },
    );
    const { rerender } = render(<InstallBar />);
    expect(height()).toBe("63px");
    expect(observe).toHaveBeenCalledWith(bar());
    px = 0; // 방문 통계 띠가 떠서 비킬 때
    resized();
    expect(height()).toBe("0px");
    nav.pathname = "/";
    rerender(<InstallBar />);
    expect(height()).toBe("");
  });
});

describe("설치 신호가 있을 때", () => {
  it.each(["먼저", "나중에"])("신호가 띠보다 %s 와도 휴대폰 창을 띄우고 안내 창은 안 연다", async (when) => {
    let prompt: ReturnType<typeof vi.fn>;
    if (when === "먼저") ({ prompt } = signal());
    render(<InstallBar />);
    if (when === "나중에") ({ prompt } = signal());
    await act(async () => pressPlace());
    expect(prompt!).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("홈에서 온 신호를 계산기 화면에서 쓴다 · 브라우저 권유는 띠가 있는 화면에서만 막는다", async () => {
    nav.pathname = "/";
    window.history.replaceState(null, "", "/");
    const { rerender } = render(<InstallBar />);
    const { event, prompt } = signal();
    expect(event.defaultPrevented).toBe(false);
    nav.pathname = "/tools";
    window.history.replaceState(null, "", "/tools");
    rerender(<InstallBar />);
    await act(async () => pressPlace());
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(signal().event.defaultPrevented).toBe(true);
  });

  it.each([
    ["바로 온 취소 — 창이 안 뜬 것이라 방법을 알려 준다", "dismissed", 499, true],
    ["늦게 온 취소 — 사람이 창을 보고 취소한 것이라 그대로 둔다", "dismissed", 500, false],
    ["바로 온 승낙", "accepted", 0, false],
  ])("%s", async (_, outcome, took, guided) => {
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const { prompt } = signal(
      vi.fn().mockImplementation(async () => {
        now += took;
        return { outcome };
      }),
    );
    render(<InstallBar />);
    await act(async () => pressPlace());
    await act(async () => {}); // 안내 창은 늦게 불러오는 부품이라 한 번 더 기다린다
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog") !== null).toBe(guided);
  });

  it("설치 창에 답하기 전에 또 눌러도 안내 창이 뒤에 열리지 않는다 · 창을 못 띄웠으면 그때 연다(세션 607)", async () => {
    let answer!: (v: { outcome: string }) => void;
    const ask = () => vi.fn().mockImplementation(() => new Promise((ok) => (answer = ok)));
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    render(<InstallBar />);
    const twice = async (took: number) => {
      const { prompt } = signal(ask());
      await act(async () => pressPlace());
      await act(async () => pressPlace());
      await act(async () => {}); // 안내 창은 늦게 불러오는 부품이라 한 번 더 기다린다
      expect(screen.queryByRole("dialog")).toBeNull();
      now += took;
      await act(async () => answer({ outcome: "dismissed" }));
      await act(async () => {});
      expect(prompt).toHaveBeenCalledTimes(1);
    };
    await twice(3000); // 사람이 창을 보고 취소
    expect(screen.queryByRole("dialog")).toBeNull();
    await twice(100); // 창이 안 뜨고 바로 온 취소
    expect(await screen.findByRole("dialog", { name: "바탕화면에 두는 방법" })).toBeInTheDocument();
  });

  it("한 번 쓴 신호는 다시 쓰지 않고, 창을 못 띄우면 방법을 알려 준다", async () => {
    const { prompt } = signal(vi.fn().mockRejectedValue(new DOMException("", "InvalidStateError")));
    render(<InstallBar />);
    await act(async () => pressPlace());
    expect(await screen.findByRole("dialog", { name: "바탕화면에 두는 방법" })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "알겠습니다" })));
    await act(async () => pressPlace());
    expect(prompt).toHaveBeenCalledTimes(1);
  });
});

describe("둔 뒤", () => {
  it("두면 그 방문 동안 숨어 있다가, 신호가 다시 오면(지웠다는 뜻) 보인다", () => {
    signal();
    const first = render(<InstallBar />);
    installed();
    expect(bar()).toBeNull();
    first.unmount();
    render(<InstallBar />);
    expect(bar()).toBeNull();
    signal();
    expect(bar()).not.toBeNull();
  });

  it("새로 열면 다시 보인다 — 둔 표시는 이번 방문의 메모리에만 있다", async () => {
    render(<InstallBar />);
    installed();
    expect(canPlaceIcon()).toBe(false);
    vi.resetModules(); // 새로 연 것과 같다
    expect((await import("../install-signal")).canPlaceIcon()).toBe(true);
  });

  it("브라우저에 아무것도 저장하지 않는다(localStorage · sessionStorage · 쿠키)", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const setCookie = vi.spyOn(document, "cookie", "set");
    render(<InstallBar />);
    await act(async () => pressPlace()); // 안내 창
    await act(async () => fireEvent.click(await screen.findByRole("button", { name: "알겠습니다" })));
    signal();
    await act(async () => pressPlace()); // 휴대폰 창
    installed();
    signal();
    expect(setItem).not.toHaveBeenCalled();
    expect(setCookie).not.toHaveBeenCalled();
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  });

  it("StrictMode(두 번 붙음)에서도 신호를 받고, 둔 뒤 숨는다", () => {
    render(
      <StrictMode>
        <InstallBar />
      </StrictMode>,
    );
    signal();
    expect(bar()).not.toBeNull();
    installed();
    expect(bar()).toBeNull();
  });
});

describe("신호가 없을 때 여는 안내", () => {
  const open = async (ua: string) => {
    device(ua);
    render(<InstallBar />);
    await act(async () => pressPlace());
    return screen.findByRole("dialog");
  };

  it("아이폰 — 방법 세 줄 · ESC 로 닫히고 초점이 「두기」로 돌아온다", async () => {
    const dialog = await open(IPHONE);
    expect(dialog).toHaveAccessibleName("바탕화면에 두는 방법");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "공유 단추를 누르세요. 네모에서 화살표가 올라가는 그림입니다. 안 보이면 점 세 개(…)나 줄 세 개 단추를 누른 뒤 「공유」를 누르세요.",
      "「홈 화면에 추가」를 누르세요.",
      "오른쪽 위 「추가」를 누르세요.",
    ]);
    expect(dialog).toHaveTextContent(ALREADY);
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByRole("button", { name: "두기" })).toHaveFocus());
  });

  it("연 채로 다른 화면에 갔다 돌아와도 창이 저절로 열리지 않는다", async () => {
    device(IPHONE);
    const { rerender } = render(<InstallBar />);
    await act(async () => pressPlace());
    await screen.findByRole("dialog");
    nav.pathname = "/";
    rerender(<InstallBar />);
    expect(screen.queryByRole("dialog")).toBeNull();
    nav.pathname = "/tools";
    rerender(<InstallBar />);
    expect(bar()).not.toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("띠가 있는 다른 화면으로 가도 창이 닫힌다", async () => {
    device(IPHONE);
    const { rerender } = render(<InstallBar />);
    await act(async () => pressPlace());
    await screen.findByRole("dialog");
    nav.pathname = "/tools/property-tax";
    rerender(<InstallBar />);
    expect(bar()).not.toBeNull();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("연 채로 띠가 사라졌다 다시 나와도 창이 저절로 열리지 않는다", async () => {
    await open(ANDROID);
    installed();
    expect(screen.queryByRole("dialog")).toBeNull();
    signal();
    expect(bar()).not.toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("큰 안드로이드 태블릿 — 안드로이드 안내를 연다", async () => {
    expect(await open(TABLET)).toHaveTextContent("브라우저 메뉴에서 「홈 화면에 추가」를 눌러 주세요");
  });

  it("그 밖의 안드로이드 — 메뉴를 알려 준다", async () => {
    const dialog = await open(ANDROID);
    expect(dialog).toHaveTextContent("브라우저 메뉴에서 「홈 화면에 추가」를 눌러 주세요");
    expect(dialog).toHaveTextContent(ALREADY);
    expect(dialog).not.toHaveTextContent("안에서는 둘 수 없습니다");
  });

  it("안내에 적은 아이콘 이름은 바탕화면에 적히는 이름(manifest short_name)과 같다", () => {
    expect(ALREADY).toContain(`「${manifest().short_name}」`);
  });

  it.each([
    ["네이버", `${WEBVIEW} NAVER(inapp; search; 2000; 12.15.2)`],
    ["인스타그램", `${WEBVIEW} Instagram 400.0.0.0 Android`],
    ["인스타그램", `${IPHONE_APP} Instagram 400.0.0.0 (iPhone16,1; iOS 18_6; ko_KR)`],
    ["이 앱", WEBVIEW],
    ["이 앱", IPHONE_APP],
  ])("%s 안 — 둘 수 없다고 말하고 주소 복사를 준다", async (app, ua) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const dialog = await open(ua);
    expect(dialog).toHaveAccessibleName(`${app} 안에서는 둘 수 없습니다`);
    expect(screen.queryByRole("link", { name: "다른 브라우저로 열기" })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "주소 복사" })));
    expect(writeText).toHaveBeenCalledWith(window.location.href);
    expect(screen.getByRole("status")).toHaveTextContent("주소를 복사했습니다");
  });

  it.each([`${WEBVIEW};KAKAOTALK 2410640`, `${IPHONE_APP} KAKAOTALK 25.9.0`])(
    "카카오톡 안 — 바깥 브라우저로 열고, 누른 뒤 주소 복사가 나온다(복사도 막히면 주소를 보여 준다)",
    async (ua) => {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
      const dialog = await open(ua);
      expect(dialog).toHaveAccessibleName("카카오톡 안에서는 둘 수 없습니다");
      expect(dialog).toHaveTextContent("크롬이나 사파리로 열면 바탕화면에 둘 수 있습니다.");
      const link = screen.getByRole("link", { name: "다른 브라우저로 열기" });
      expect(link).toHaveAttribute("href", `kakaotalk://web/openExternal?url=${encodeURIComponent(window.location.href)}`);
      expect(screen.queryByRole("button", { name: "주소 복사" })).toBeNull();
      fireEvent.click(link);
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "주소 복사" })));
      expect(screen.getByRole("status")).toHaveTextContent(window.location.href);
    },
  );
});
