/**
 * 새 비밀번호 정하기(/reset-password) — 진짜 Supabase 클라이언트(@supabase/ssr)에 서버 응답만 가짜로 물려 본다.
 * 교환을 클라이언트가 언제·몇 번 하는지가 이 화면의 핵심이라 클라이언트를 가짜로 바꾸면 시험이 아무것도 못 본다.
 * 실행: npx vitest run src/app/__tests__/reset-password.test.tsx
 */
import { StrictMode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createBrowserClient } from "@supabase/ssr";

const holder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase", () => ({ createClient: () => holder.client }));

const SUPABASE_URL = "https://example.supabase.co";
const GOOD = "Abcdefg1!";
// 진짜 토큰처럼 + / 대신 - _ 를 쓴다(base64url)
const jwtPart = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const USER = { id: "u1", aud: "authenticated", email: "test@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01" };

/** 메일 링크의 주인(USER)과 다른, 이미 로그인해 둔 계정 */
const ACCOUNT_A = { ...USER, id: "a9", email: "already@example.com" };

/** method = 세션이 어떻게 생겼나. 로그인 서버가 토큰의 amr 에 적는다(supabase/auth sessions.go CalculateAALAndAMR) */
function session(user = USER, method = "recovery", claim: object = {}) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const claims = { sub: user.id, exp, amr: [{ method, timestamp: exp - 3600 }], ...claim };
  return {
    access_token: `${jwtPart({ alg: "HS256", typ: "JWT" })}.${jwtPart(claims)}.c2ln`,
    refresh_token: `r-${user.id}`, token_type: "bearer", expires_in: 3600, expires_at: exp, user,
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "X-Supabase-Api-Version": "2024-01-01" } });
const authError = (status: number, code: string) => json(status, { code, message: `server text for ${code}` });

/** 경로 조각 → 응답. 시험마다 바꿔 끼운다 */
let replies: Record<string, () => Response>;
const calls = (part: string) => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes(part));
const newClient = () => createBrowserClient(SUPABASE_URL, "anon-test-key", { isSingleton: false });

/** 같은 브라우저에서 메일을 요청해 둔다 — 짝(code verifier)이 쿠키에 남는다 */
async function requestMail() {
  await newClient().auth.resetPasswordForEmail("test@example.com", { redirectTo: "http://localhost/reset-password" });
}

/** 같은 브라우저(쿠키)에 다른 계정으로 로그인해 둔다 — 다른 탭에서 로그인한 것과 같다 */
async function logIn(user = ACCOUNT_A, method = "password") {
  const before = replies["/user"];
  replies["/user"] = () => json(200, user);
  const { access_token, refresh_token } = session(user, method);
  const { error } = await newClient().auth.setSession({ access_token, refresh_token });
  expect(error).toBeNull();
  replies["/user"] = before;
}

const whoIsLoggedIn = async () => (await newClient().auth.getSession()).data.session?.user.id;

async function openPage(address: string, strict = false) {
  window.history.replaceState(null, "", address);
  // 서버가 받은 주소 — 클라이언트(머리말이 먼저 만든다)는 화면이 뜨기 전에 교환을 끝내고 주소에서 code 를 지울 수 있다
  const query = Object.fromEntries(new URLSearchParams(window.location.search));
  holder.client = newClient();
  const { default: Page } = await import("../(auth)/reset-password/page");
  const page = await Page({ searchParams: Promise.resolve(query) });
  return render(strict ? <StrictMode>{page}</StrictMode> : page);
}

function fillAndSubmit(password = GOOD, confirm = password) {
  fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: confirm } });
  fireEvent.click(screen.getByRole("button", { name: "비밀번호 바꾸기" }));
}

// 화면 파일을 처음 읽는 시간은 시험 시간(5초)에서 뺀다 — 전체 시험과 함께 돌면 그것만으로 첫 시험이 넘긴다
beforeAll(async () => { await import("../(auth)/reset-password/page"); }, 60_000);

beforeEach(() => {
  vi.resetModules(); // 확인 결과를 문서마다 한 번 기억하므로, 시험마다 새 문서처럼
  for (const c of document.cookie.split("; ")) document.cookie = `${c.split("=")[0]}=; Max-Age=0; Path=/`;
  replies = {
    "/recover": () => json(200, {}),
    "/token": () => json(200, session()),
    "/verify": () => json(200, session()),
    "/user": () => json(200, USER),
  };
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL) => {
    const key = Object.keys(replies).find((k) => String(url).includes(`/auth/v1${k}`));
    if (!key) throw new Error(`예상 밖 요청 ${String(url)}`);
    return replies[key]();
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("메일을 요청한 브라우저에서 링크를 열었을 때", () => {
  it("입력칸을 열고, 바꾼 뒤 첫 화면 단추를 보여 준다 · 주소에 code 가 남지 않는다", async () => {
    await requestMail();
    await openPage("/reset-password?code=abc");
    expect(screen.getByRole("status")).toHaveTextContent("링크를 확인하고 있습니다");
    expect(await screen.findByLabelText("새 비밀번호")).toBeInTheDocument();
    expect(window.location.href).not.toContain("code");
    expect(screen.getByText("test@example.com 계정의 새 비밀번호를 정해 주세요")).toBeInTheDocument();

    fillAndSubmit();
    expect(await screen.findByText("비밀번호를 바꿨습니다")).toBeInTheDocument();
    expect(JSON.parse(String(calls("/user")[0][1]?.body))).toMatchObject({ password: GOOD });
    expect(screen.getByRole("link", { name: "첫 화면으로 가기" })).toHaveAttribute("href", "/");
  });

  it("StrictMode(두 번 실행)에서도 code 를 한 번만 교환하고 입력칸이 나온다", async () => {
    await requestMail();
    await openPage("/reset-password?code=abc", true);
    expect(await screen.findByLabelText("새 비밀번호")).toBeInTheDocument();
    expect(calls("/token?grant_type=pkce")).toHaveLength(1);
  });

  it.each([
    ["이름에 - _ 로 바뀌는 글자가 든 토큰", { user_metadata: { name: "~~~???>>>~???>>>" } }],
    ["2단계 인증이 섞인 토큰", { amr: [{ method: "totp", timestamp: 2 }, { method: "recovery", timestamp: 1 }] }],
  ])("%s이어도 입력칸이 나온다", async (_name, claim) => {
    const reply = session(USER, "recovery", claim);
    if ("user_metadata" in claim) expect(reply.access_token).toMatch(/-.*_|_.*-/);
    replies["/token"] = () => json(200, reply);
    await requestMail();
    await openPage("/reset-password?code=abc");
    expect(await screen.findByLabelText("새 비밀번호")).toBeInTheDocument();
  });

  it("로그인 서버가 끝내 대답하지 않으면 20초 뒤 확인하지 못했다고 알린다(그 전에는 기다린다)", async () => {
    await requestMail();
    replies["/token"] = () => new Promise<Response>(() => {}) as unknown as Response;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await openPage("/reset-password?code=abc");
      await act(() => vi.advanceTimersByTimeAsync(19_000));
      expect(screen.getByRole("status")).toHaveTextContent("링크를 확인하고 있습니다");
      await act(() => vi.advanceTimersByTimeAsync(1_500));
      expect(screen.getByText("링크를 확인하지 못했습니다")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("바꾼 뒤 뒤로 가기로 돌아오면 입력칸이 다시 나오지 않는다", async () => {
    await requestMail();
    const first = await openPage("/reset-password?code=abc");
    await screen.findByLabelText("새 비밀번호");
    fillAndSubmit();
    await screen.findByText("비밀번호를 바꿨습니다");
    first.unmount();

    const { ResetPasswordClient } = await import("../(auth)/reset-password/ResetPasswordClient");
    render(<ResetPasswordClient hasCode />);
    expect(await screen.findByText("메일 속 링크로 들어와 주세요")).toBeInTheDocument();
  });

  it("보기 단추가 두 칸을 같이 보이게 한다", async () => {
    await requestMail();
    await openPage("/reset-password?code=abc");
    expect(await screen.findByLabelText("새 비밀번호")).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 표시" }));
    expect(screen.getByLabelText("새 비밀번호")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("새 비밀번호 확인")).toHaveAttribute("type", "text");
  });

  it("회원가입과 같은 규칙에 어긋나면 서버에 보내지 않는다", async () => {
    await requestMail();
    await openPage("/reset-password?code=abc");
    await screen.findByLabelText("새 비밀번호");
    fillAndSubmit("abcdefgh!");
    expect(await screen.findByText(/영문, 숫자, 특수문자를 각 1개 이상/)).toBeInTheDocument();
    expect(calls("/user")).toHaveLength(0);
  });

  it.each([
    [422, "same_password", /지금 쓰는 비밀번호와 같습니다\. 방금 바꾸셨다면 이미 바뀐 것입니다\./],
    [422, "weak_password", /밖으로 새어 나간 적이 있는/],
    [403, "session_not_found", /메일을 다시 요청해 주세요/],
    [429, "over_request_rate_limit", /몇 분 뒤에 다시/],
    [500, "unexpected_failure", /서버가 대답하지 않습니다/],
    [400, "some_new_code", /비밀번호를 바꾸지 못했습니다/],
  ])("저장 실패(%i %s)를 우리말로만 보여 주고 다시 해 볼 수 있다", async (status, code, expected) => {
    replies["/user"] = () => authError(status, code);
    await requestMail();
    await openPage("/reset-password?code=abc");
    await screen.findByLabelText("새 비밀번호");
    fillAndSubmit();
    expect(await screen.findByText(expected)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("server text");
    await waitFor(() => expect(screen.getByRole("button", { name: "비밀번호 바꾸기" })).toBeEnabled());
  });
});

describe("입력칸을 보여 주지 않는 경우", () => {
  const expectBlocked = async (title: string, action: string) => {
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: action })).toHaveAttribute("href", "/forgot-password");
    expect(screen.queryByLabelText("새 비밀번호")).toBeNull();
    expect(window.location.search + window.location.hash).toBe("");
  };

  it.each([
    "/reset-password?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid",
    "/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid",
  ])("만료됐거나 이미 쓴 링크 — %s", async (address) => {
    await openPage(address);
    await expectBlocked("시간이 지났거나 이미 쓴 링크입니다", "다시 요청하기");
    expect(document.body.textContent).not.toContain("Email link");
  });

  it("교환할 때 이미 끝난 code 로 나오면 만료로 알린다", async () => {
    replies["/token"] = () => authError(404, "flow_state_not_found");
    await requestMail();
    await openPage("/reset-password?code=abc");
    await expectBlocked("시간이 지났거나 이미 쓴 링크입니다", "다시 요청하기");
  });

  it.each([false, true])("다른 기기(짝이 없음) — StrictMode %s", async (strict) => {
    await openPage("/reset-password?code=abc", strict);
    await expectBlocked("메일을 요청한 곳에서 열어 주세요", "다시 요청하기");
    expect(calls("/token")).toHaveLength(0);
  });

  it("짝이 다르면(다른 곳에서 요청한 메일) 다른 기기로 알린다", async () => {
    replies["/token"] = () => authError(400, "bad_code_verifier");
    await requestMail();
    await openPage("/reset-password?code=abc");
    await expectBlocked("메일을 요청한 곳에서 열어 주세요", "다시 요청하기");
  });

  it("알 수 없는 실패는 확인하지 못했다고 알린다", async () => {
    replies["/token"] = () => authError(400, "unexpected_failure");
    await requestMail();
    await openPage("/reset-password?code=abc");
    await expectBlocked("링크를 확인하지 못했습니다", "다시 요청하기");
  });

  it("링크 없이 주소만", async () => {
    await openPage("/reset-password");
    await expectBlocked("메일 속 링크로 들어와 주세요", "비밀번호 찾기");
  });

  // 실패한 링크는 옛 세션을 지우지 않는다 — 「로그인돼 있으니 열자」가 되면 링크 주인이 아닌 A 의 비밀번호가 바뀐다
  describe("이미 계정 A 로 로그인한 채 열었을 때 — 입력칸이 열리지 않고 A 그대로", () => {
    const EXPIRED = "/reset-password?error=access_denied&error_code=otp_expired";
    it.each([
      ["만료된 링크", EXPIRED, false, "시간이 지났거나 이미 쓴 링크입니다", "다시 요청하기"],
      ["짝이 없는 링크", "/reset-password?code=abc", false, "메일을 요청한 곳에서 열어 주세요", "다시 요청하기"],
      ["교환 오류", "/reset-password?code=abc", true, "링크를 확인하지 못했습니다", "다시 요청하기"],
      ["링크 없음", "/reset-password", false, "메일 속 링크로 들어와 주세요", "비밀번호 찾기"],
    ])("%s", async (_name, address, mailRequestedHere, title, action) => {
      replies["/token"] = () => authError(400, "unexpected_failure");
      await logIn();
      if (mailRequestedHere) await requestMail();
      await openPage(address);
      await expectBlocked(title, action);
      expect(calls("/token")).toHaveLength(mailRequestedHere ? 1 : 0);
      expect(await whoIsLoggedIn()).toBe("a9");
    });

    it("token_hash 꼴 주소는 쓰지 않는다 — 남이 만든 링크로 로그인이 바뀌지 않게", async () => {
      await logIn();
      await openPage("/reset-password?token_hash=h1&type=recovery");
      expect(await screen.findByText("메일 속 링크로 들어와 주세요")).toBeInTheDocument();
      expect(screen.queryByLabelText("새 비밀번호")).toBeNull();
      expect(calls("/verify")).toHaveLength(0);
      expect(await whoIsLoggedIn()).toBe("a9");
    });

    it("code 가 왔다는데 교환한 흔적이 없으면 열지 않는다", async () => {
      await logIn();
      holder.client = newClient();
      window.history.replaceState(null, "", "/reset-password");
      const { ResetPasswordClient } = await import("../(auth)/reset-password/ResetPasswordClient");
      render(<ResetPasswordClient hasCode />);
      await expectBlocked("링크를 확인하지 못했습니다", "다시 요청하기");
    });
  });

  it.each([
    ["재설정 메일이 아닌 로그인(카카오)의 code 면", () => json(200, session(USER, "oauth"))],
    ["교환 응답에 세션이 없으면", () => json(200, {})],
  ])("%s 열지 않는다", async (_name, reply) => {
    replies["/token"] = reply;
    await requestMail();
    await openPage("/reset-password?code=abc");
    await expectBlocked("링크를 확인하지 못했습니다", "다시 요청하기");
  });
});

describe("저장하기 전에 로그인한 계정이 바뀌면", () => {
  it("아무 비밀번호도 바꾸지 않고 알린다 · 뒤로 가기로 돌아와도 입력칸이 없다", async () => {
    await requestMail();
    const first = await openPage("/reset-password?code=abc");
    await screen.findByLabelText("새 비밀번호");
    await logIn();
    vi.mocked(fetch).mockClear();

    fillAndSubmit();
    expect(await screen.findByText("다른 계정으로 로그인되어 있습니다")).toBeInTheDocument();
    expect(screen.getByText(/메일 속 링크를 새로 요청해 주세요/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "다시 요청하기" })).toHaveAttribute("href", "/forgot-password");
    expect(calls("/user")).toHaveLength(0);
    first.unmount();

    const { ResetPasswordClient } = await import("../(auth)/reset-password/ResetPasswordClient");
    render(<ResetPasswordClient hasCode />);
    expect(await screen.findByText("메일 속 링크로 들어와 주세요")).toBeInTheDocument();
  });

  it("로그아웃됐으면 다시 요청하라고 알린다", async () => {
    await requestMail();
    await openPage("/reset-password?code=abc");
    await screen.findByLabelText("새 비밀번호");
    for (const c of document.cookie.split("; ")) document.cookie = `${c.split("=")[0]}=; Max-Age=0; Path=/`;
    fillAndSubmit();
    expect(await screen.findByText(/메일을 다시 요청해 주세요/)).toBeInTheDocument();
    expect(calls("/user")).toHaveLength(0);
  });
});

it("검색에 잡히지 않게 한다(noindex)", async () => {
  const { metadata } = await import("../(auth)/reset-password/page");
  expect(metadata.robots).toEqual({ index: false, follow: false });
});
