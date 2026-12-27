/**
 * proxy(미들웨어) 잠긴 페이지 리다이렉트 테스트 — 세션 400 무료 전환.
 *
 * `isLockedPath` 단위 테스트(lib/__tests__/locked-paths.test.ts)는 "판정"만 보고,
 * 이 테스트는 그 판정이 실제로 **리다이렉트 응답으로 이어지는지**를 본다
 * (import 는 됐지만 분기 위치가 틀려 무동작하는 경우를 잡는다).
 *
 * ⚠ 이 테스트 환경엔 NEXT_PUBLIC_SUPABASE_URL/ANON_KEY 가 없어 proxy 가 세션 조회
 * 앞에서 조기 return 한다. 그래서 잠금 분기는 그 env 가드보다 **앞**에 있어야 하고,
 * 이 테스트가 바로 그 순서를 고정한다 — 분기를 env 가드 뒤로 옮기면 실패한다
 * (뮤테이션 검증 완료: 뒤로 옮기면 200 이 나와 FAIL).
 *
 * 관리자 분기(세션 417)는 아래 별도 describe 에서 `@supabase/ssr` 를 목으로 바꿔 다룬다.
 * 목은 파일 전체에 걸리지만, 위 잠금 테스트는 Supabase env 가 없어 목에 닿기 전에 return 하므로 영향 0.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

// getUser() 가 돌려줄 사용자 — 테스트마다 바꿔 끼운다
const supa = vi.hoisted(() => ({
  user: null as null | { id: string; email?: string },
  calls: 0,
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getUser: async () => { supa.calls += 1; return { data: { user: supa.user } }; } },
  }),
}));

describe("proxy — 잠긴 페이지(/pricing) 차단", () => {
  it("/pricing 요청은 홈으로 리다이렉트한다", async () => {
    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/pricing"));

    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toBe("https://xn--2i0b17tjtjo6d.com/");
  });

  it("하위 경로(/pricing/foo)도 홈으로 리다이렉트한다", async () => {
    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/pricing/foo"));

    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toBe("https://xn--2i0b17tjtjo6d.com/");
  });

  it("로그인 후 잠긴 화면에 도달하지 않게 redirect 파라미터를 남기지 않는다", async () => {
    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/pricing"));

    const location = res.headers.get("location") ?? "";
    expect(location).not.toContain("redirect");
    expect(location).not.toContain("/login");
  });

  it("이름이 겹치는 다른 경로(/pricing-x)는 리다이렉트하지 않는다", async () => {
    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/pricing-x"));

    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("무관한 공개 경로(/blog)는 리다이렉트하지 않는다", async () => {
    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/blog"));

    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });
});

describe("proxy — 새 주소·옛 주소 어느 쪽으로 들어와도 그 주소 안에서 보낸다 (세션 569)", () => {
  // 옛 주소를 넘기기 전후로 두 주소가 함께 살아 있는 동안 주소가 섞이면 로그인 쿠키가 끊긴다.
  it.each(["https://xn--2i0b17tjtjo6d.com", "https://2u.pe.kr"])("%s", async (origin) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key");
    supa.user = null;
    const locked = await proxy(new NextRequest(`${origin}/pricing`));
    const admin = await proxy(new NextRequest(`${origin}/admin`));
    vi.unstubAllEnvs();

    expect(locked.headers.get("location")).toBe(`${origin}/`);
    expect(admin.headers.get("location")).toBe(`${origin}/login?redirect=%2Fadmin`);
  });
});

describe("proxy — 관리자 경로(/admin)는 user_id 로만 판정 (세션 417)", () => {
  const OWNER_ID = "b0da4fd4-487d-46a9-8b3b-cff07227429c";

  function stubSupabaseEnv() {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key");
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    supa.user = null;
  });

  it("user.id 가 ADMIN_USER_IDS 에 있으면 통과한다", async () => {
    stubSupabaseEnv();
    vi.stubEnv("ADMIN_USER_IDS", `other-id, ${OWNER_ID}`);
    supa.user = { id: OWNER_ID, email: "owner@test.com" };

    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/admin"));

    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("옛 ADMIN_EMAIL 과 같은 이메일이어도 user.id 가 목록에 없으면 홈으로 보낸다", async () => {
    stubSupabaseEnv();
    vi.stubEnv("ADMIN_USER_IDS", OWNER_ID);
    vi.stubEnv("ADMIN_EMAIL", "boss@test.com");
    supa.user = { id: "impostor-id", email: "boss@test.com" };

    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/admin/users"));

    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toBe("https://xn--2i0b17tjtjo6d.com/");
  });

  it("ADMIN_USER_IDS 미설정이면 전원 차단하고 서버 로그에 경고를 남긴다", async () => {
    stubSupabaseEnv();
    vi.stubEnv("ADMIN_USER_IDS", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    supa.user = { id: OWNER_ID, email: "owner@test.com" };

    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/admin"));

    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toBe("https://xn--2i0b17tjtjo6d.com/");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("ADMIN_USER_IDS 미설정"));
  });

  it("로그인 안 했으면 로그인 화면으로 보낸다(기존 동작 유지)", async () => {
    stubSupabaseEnv();
    vi.stubEnv("ADMIN_USER_IDS", OWNER_ID);
    supa.user = null;

    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/admin"));

    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toBe("https://xn--2i0b17tjtjo6d.com/login?redirect=%2Fadmin");
  });
});

describe("proxy — 단지 화면은 비로그인도 연다 (세션 481 공개 전환)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    supa.user = null;
  });

  it("비로그인 /complex/6139 는 로그인 화면으로 보내지 않는다", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key");
    supa.user = null;

    const res = await proxy(new NextRequest("https://xn--2i0b17tjtjo6d.com/complex/6139"));

    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  // 세션 583 — 인증 신청·매물 즐겨찾기 화면은 잠긴 길: 누가 와도 로그인 화면이 아니라 홈으로(옛 즐겨찾기 주소도 404 아님)
  it.each([
    ["비로그인", "/verify", null],
    ["로그인", "/verify", { id: "u1", email: "user@test.com" }],
    ["비로그인", "/search/favorites", null],
    ["로그인", "/search/favorites", { id: "u1", email: "user@test.com" }],
  ])("%s %s → 홈", async (_who, path, user) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key");
    supa.user = user;

    const res = await proxy(new NextRequest(`https://xn--2i0b17tjtjo6d.com${path}`));

    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toBe("https://xn--2i0b17tjtjo6d.com/");
  });
});

describe("proxy — 단지 번호 모양이 아니면 그리기 전에 404 (세션 483 PR 3b · 적대🟡2)", () => {
  beforeEach(() => {
    supa.calls = 0;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    supa.calls = 0;
  });
  const rewriteOf = (res: Response) => res.headers.get("x-middleware-rewrite") ?? "";

  it.each(["abc", "12a", "123456789", "%20"])("/complex/%s → 찾을 수 없음 경로로 바꿔 보냄 · 세션 조회 0", async (no) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test");
    const res = await proxy(new NextRequest(`https://xn--2i0b17tjtjo6d.com/complex/${no}`));
    expect(rewriteOf(res)).toBe("https://xn--2i0b17tjtjo6d.com/__complex-not-found");
    expect(supa.calls).toBe(0);
  });

  it.each(["6139", "12345678"])("/complex/%s(숫자 1~8자리)는 그대로 통과", async (no) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test");
    const res = await proxy(new NextRequest(`https://xn--2i0b17tjtjo6d.com/complex/${no}`));
    expect(rewriteOf(res)).toBe("");
    expect(res.status).toBe(200);
    expect(supa.calls).toBe(1);
  });

  // 지역 장도 같은 방식(세션 484 PR 3c-1b · v2 Y5) — 시군구 5자리·동 10자리가 아니면 그리기 전에 404
  it.each(["/region/abc", "/region/3020", "/region/302000", "/region/30200/abc", "/region/30200/302001180", "/region/abc/3020011800"])(
    "%s → 찾을 수 없음 경로로 바꿔 보냄 · 세션 조회 0",
    async (p) => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test");
      const res = await proxy(new NextRequest(`https://xn--2i0b17tjtjo6d.com${p}`));
      expect(rewriteOf(res)).toBe("https://xn--2i0b17tjtjo6d.com/__complex-not-found");
      expect(supa.calls).toBe(0);
    },
  );

  it.each(["/region", "/region/30200", "/region/30200/", "/region/30200/3020011800"])("%s(모양 맞음)는 그대로 통과", async (p) => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test");
    const res = await proxy(new NextRequest(`https://xn--2i0b17tjtjo6d.com${p}`));
    expect(rewriteOf(res)).toBe("");
    expect(res.status).toBe(200);
  });
});

describe("proxy — 로그인한 사람도 비밀번호 화면 둘은 연다 (세션 569)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key");
    supa.user = { id: "user-1" };
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    supa.user = null;
  });

  // 메일 링크는 로그인된 채로 도착한다 — 첫 화면으로 밀면 새 비밀번호를 정할 수 없다
  it.each(["/reset-password?code=abc", "/forgot-password"])("%s 는 첫 화면으로 밀지 않는다", async (path) => {
    const res = await proxy(new NextRequest(`https://2u.pe.kr${path}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it.each(["/login", "/signup"])("%s 는 지금처럼 첫 화면으로 보낸다", async (path) => {
    const res = await proxy(new NextRequest(`https://2u.pe.kr${path}`));
    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toBe("https://2u.pe.kr/");
  });
});
