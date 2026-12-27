/**
 * 정지(403)·만료(401)된 로그인 손님도 검색·비교에서 비로그인과 같은 화면을 본다 (세션 583)
 *
 * 통신은 맨 아래(fetch)에서만 가짜로 바꾼다 — 토큰을 실어 보내면 서버(deps.get_viewer)처럼 거절한다.
 * 실행: npx vitest run src/app/__tests__/blocked-member.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestQueryProvider } from "@/test-setup";

const h = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_API_URL = "http://test-api:8000"; // core.ts 가 모듈을 읽을 때 한 번 보는 값
  return { token: null as string | null, qs: "" };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams(h.qs),
}));
vi.mock("@/lib/supabase", () => ({
  createClient: () => ({
    auth: {
      getSession: () => Promise.resolve({ data: { session: h.token ? { access_token: h.token, user: { id: "u1" } } : null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signOut: vi.fn(),
    },
  }),
}));
// 서버가 안 될 때의 직접 조회 길 — 운영에서는 막혀 있다(42501)
vi.mock("@/lib/api-direct", () => ({
  getComplexDirect: () => Promise.reject(new Error("단지를 찾을 수 없습니다")),
  searchComplexesDirect: () => Promise.reject(new Error("단지 검색 실패")),
  getComplexesByRegionDirect: () => Promise.reject(new Error("지역별 단지 조회 실패")),
}));

import ComparePage from "../compare/page";
import SearchExperience from "@/components/search/SearchExperience";

const VISITORS: Record<string, { token: string | null; refused?: { status: number; detail: string } }> = {
  비로그인: { token: null },
  "정지된 회원": { token: "tok-suspended", refused: { status: 403, detail: "계정이 정지되었습니다" } },
  "로그인이 만료된 손님": { token: "tok-expired", refused: { status: 401, detail: "유효하지 않은 토큰입니다" } },
};

const cpx = (no: string) => ({
  complex_no: no, complex_name: `가짜단지${no}`, real_estate_type_code: "APT", real_estate_type_name: "아파트",
  cortar_address: "서울시 강남구 역삼동", total_household_count: 520, total_dong_count: 6, use_approve_ymd: "20100315",
  rep_area_m2: 84, price_basis: "rep_area", rep_jeonse_new_count: 2, jeonse_rate_min: 60, jeonse_rate_max: 65,
  area_prices: [{ area_m2: 84, trade_count: 1, price_min: 80000, price_max: 80000, trades: [{ price: 80000, date: "2026-07-01", floor: 3, direct: false }] }],
});

let calls: { path: string; auth: string | null }[] = [];

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    const auth = new Headers(init?.headers).get("Authorization");
    calls.push({ path: pathname, auth });
    const refused = auth && Object.values(VISITORS).find((v) => auth === `Bearer ${v.token}`)?.refused;
    if (refused) return new Response(JSON.stringify({ detail: refused.detail }), { status: refused.status });
    const one = /^\/api\/complexes\/(\d+)$/.exec(pathname);
    const body = one ? cpx(one[1])
      : /^\/api\/live\/(search|region)$/.test(pathname) ? { complexes: [cpx("101"), cpx("102")], total: 2 }
      : pathname.endsWith("/public-price-history") ? { area_m2: null, months: [], two_year: null, basis: null }
      : null;
    return new Response(JSON.stringify(body ?? { detail: `가짜에 없는 주소 ${pathname}` }), { status: body ? 200 : 404 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

/** useId 는 그릴 때마다 번호가 달라 지우고 견준다 */
const htmlOf = (el: HTMLElement) => el.innerHTML.replace(/_r_[0-9a-z]+_|«[^»]+»|:r[0-9a-z]+:/g, "ID");

const SCREENS = [
  { screenName: "비교", qs: "ids=101,102", Page: ComparePage, paths: ["/api/complexes/101", "/api/complexes/102"] },
  { screenName: "단지 이름 검색", qs: "q=가짜단지", Page: SearchExperience, paths: ["/api/live/search"] },
  { screenName: "지역으로 찾기", qs: "sido=서울시&sigungu=강남구&dong=역삼동", Page: SearchExperience, paths: ["/api/live/region"] },
];

describe.each(SCREENS)("$screenName — 막힌 로그인 손님도 같은 화면", ({ qs, Page, paths }) => {
  async function show(who: string) {
    h.token = VISITORS[who].token;
    h.qs = qs;
    calls = [];
    const view = render(<TestQueryProvider><Page /></TestQueryProvider>);
    await screen.findAllByText("가짜단지102");
    await new Promise((r) => setTimeout(r, 30)); // 늦게 오는 답이 화면에 반영될 틈
    const html = htmlOf(view.container);
    view.unmount();
    return html;
  }

  it.each(["정지된 회원", "로그인이 만료된 손님"])("%s — 비로그인과 화면이 똑같고 토큰을 실은 요청 0", async (who) => {
    const guest = await show("비로그인");
    expect(await show(who)).toBe(guest);
    expect(calls.map((c) => c.path)).toEqual(expect.arrayContaining(paths));
    expect(calls.filter((c) => c.auth)).toEqual([]);
  });
});
