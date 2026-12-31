/**
 * 단지 화면은 하나(세션 583 사장님 결정) — 비로그인·회원·승인 중개사·관리자, 정지·만료된 로그인 손님까지 모두 같은 화면을 본다.
 *
 * 통신은 맨 아래(fetch)에서만 가짜로 바꾸고 나머지는 진짜 코드를 태운다 — 누가 어떤 래퍼·훅으로 부르든
 * 매물 주소(/articles)·실시간 주소(/api/live/)로 나간 요청이 하나라도 있으면 잡힌다.
 * 옛 page-public-s481 · page-hierarchy · page-pyeong-ready 시험을 대신한다(소비자/중개사 화면이 갈리던 때의 시험).
 * 실행: npx vitest run src/app/complex/[no]/__tests__/page-one-screen.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { TestQueryProvider } from "@/test-setup";
import {
  ABOUT, HOOD, KAPT, OFFICIAL, REGION, SUBWAY, makeComplex, makeHistory, makeRent, makeTrend,
} from "@/components/complex/consumer/__tests__/fixtures";

const h = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_API_URL = "http://test-api:8000"; // core.ts 가 모듈을 읽을 때 한 번 보는 값
  return {
    token: null as string | null,
    sessionFails: false,
    printTarget: null as null | { current: HTMLElement | null },
    printTitle: undefined as string | undefined,
  };
});

vi.mock("@/lib/supabase", () => ({
  createClient: () => ({
    auth: {
      getSession: () => h.sessionFails
        ? Promise.reject(new Error("세션 저장소를 못 읽음"))
        : Promise.resolve({ data: { session: h.token ? { access_token: h.token } : null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signOut: vi.fn(),
    },
  }),
}));
vi.mock("react-to-print", () => ({
  useReactToPrint: (o: { contentRef: { current: HTMLElement | null }; documentTitle?: string }) => {
    h.printTarget = o.contentRef;
    h.printTitle = o.documentTitle;
    return () => {};
  },
}));

import ComplexClientView from "../ComplexClientView";

/** 로그인 응답에만 있는 네이버 칸까지 채운 단지 — 화면에 새어 나오면 잡으려고 눈에 띄는 값 */
const COMPLEX = {
  ...makeComplex({ ...REGION, area_rents: [makeRent()] }),
  articles_crawled_at: "2026-12-23T08:00:00Z",
  last_crawled_at: "2026-12-23T08:00:00Z",
  article_count: 777,
};
const KAPT_FULL = {
  ...KAPT, ...ABOUT, household_count: 200, total_cost: 38_000_000, common_cost: 15_000_000, individual_cost: 23_000_000,
};

const VISITORS = [
  { who: "비로그인", token: null, me: null },
  { who: "로그인 회원", token: "tok-member", me: { role: "user", is_approved_broker: false } },
  { who: "승인 중개사", token: "tok-broker", me: { role: "expert", is_approved_broker: true } },
  { who: "관리자", token: "tok-admin", me: { role: "admin", is_approved_broker: true } },
  // 토큰을 실어 보내면 서버(deps.get_viewer)가 이 답을 준다
  { who: "정지된 회원", token: "tok-suspended", me: null, refused: { status: 403, body: { detail: "계정이 정지되었습니다" } } },
  { who: "로그인이 만료된 손님", token: "tok-expired", me: null, refused: { status: 401, body: { detail: "유효하지 않은 토큰입니다" } } },
];

let calls: { path: string; auth: string | null }[] = [];
let complexAnswer: { status: number; body: unknown };

function answer(path: string, auth: string | null): { status: number; body: unknown } {
  const refused = VISITORS.find((v) => auth === `Bearer ${v.token}`)?.refused;
  if (refused) return refused;
  const base = "/api/complexes/6139";
  const me = VISITORS.find((v) => v.token === h.token)?.me ?? null;
  const table: Record<string, unknown> = {
    [`${base}/official-prices`]: OFFICIAL,
    [`${base}/kapt`]: KAPT_FULL,
    [`${base}/subway`]: SUBWAY,
    [`${base}/neighborhood`]: HOOD,
    [`${base}/public-price-history`]: makeHistory(59),
    [`${base}/region-trend`]: makeTrend(),
    "/api/users/me": me,
  };
  if (path === base) return complexAnswer;
  return path in table ? { status: 200, body: table[path] } : { status: 404, body: { detail: `가짜에 없는 주소 ${path}` } };
}

beforeEach(() => {
  h.token = null;
  h.sessionFails = false;
  calls = [];
  complexAnswer = { status: 200, body: COMPLEX };
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    const auth = new Headers(init?.headers).get("Authorization");
    calls.push({ path: pathname, auth });
    const { status, body } = answer(pathname, auth);
    return new Response(JSON.stringify(body), { status });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const GLANCE = <section data-testid="glance-slot">한눈에 보기</section>;
const show = () => render(<ComplexClientView complexNo="6139" glance={GLANCE} />, { wrapper: TestQueryProvider });

/** 늦게 오는 카드(지역 흐름·전세·K-apt·동네)까지 다 뜬 상태 */
async function settled() {
  await screen.findByTestId("consumer-region-sentence");
  await screen.findByTestId("consumer-neighborhood");
  await screen.findByTestId("consumer-cost-details");
  await screen.findByTestId("consumer-range-bar");
}

/** useId 는 그릴 때마다 번호가 달라 지우고 견준다 */
const htmlOf = (el: HTMLElement) => el.innerHTML.replace(/_r_[0-9a-z]+_|«[^»]+»|:r[0-9a-z]+:/g, "ID");

const CARDS = ["최근 거래", "전세는 얼마인가", "2년 동안 어떻게 변했나", "이 집을 담보로", "이 단지는", "주변은 어떤가"];

describe("누가 봐도 같은 화면", () => {
  it.each(VISITORS)("$who — 카드 여섯 장 · 인쇄 단추 · 매물·잠금 카드 없음 · 매물·실시간 주소를 안 부른다", async ({ token }) => {
    h.token = token;
    const { container } = show();
    await settled();

    expect(screen.getAllByRole("heading", { level: 2 }).map((x) => x.textContent)).toEqual(CARDS);
    expect(container.querySelectorAll("h1")).toHaveLength(0); // h1 은 서버 껍데기 하나
    // 인쇄 단추는 뒤로 단추와 같은 머리 줄의 오른쪽 끝
    const row = screen.getByRole("button", { name: "인쇄" }).parentElement!;
    expect(row.className).toContain("justify-between");
    expect(within(row).getByRole("button", { name: "이전 페이지" })).toBeInTheDocument();
    expect(row.lastElementChild).toBe(screen.getByRole("button", { name: "인쇄" }));
    // 네이버 재료
    expect(container.textContent).not.toMatch(/매물|호가|데이터 갱신|엑셀|필터|평형|로그인하면|777/);

    // 어느 주소에도 토큰을 싣지 않는다 — 실으면 정지(403)·만료(401) 손님이 막힌다
    expect(calls.filter((c) => c.auth !== null)).toEqual([]);
    const paths = [...new Set(calls.map((c) => c.path))].sort();
    expect(paths.filter((p) => /\/articles|\/api\/live\/|pyeong/.test(p))).toEqual([]);
    expect(paths).toEqual([
      "/api/complexes/6139",
      "/api/complexes/6139/kapt",
      "/api/complexes/6139/neighborhood",
      "/api/complexes/6139/official-prices",
      "/api/complexes/6139/public-price-history",
      "/api/complexes/6139/region-trend",
      "/api/complexes/6139/subway",
    ]);
  });

  it("여섯 손님의 화면이 글자 하나까지 같다", async () => {
    const seen: string[] = [];
    for (const v of VISITORS) {
      h.token = v.token;
      const { container, unmount } = show();
      await settled();
      await waitFor(() => expect(calls.filter((c) => c.path.endsWith("/kapt")).length).toBeGreaterThan(seen.length));
      seen.push(htmlOf(container));
      unmount();
    }
    expect(seen[0].length).toBeGreaterThan(3000);
    for (const html of seen.slice(1)) expect(html).toBe(seen[0]);
  });

  it("승인 여부를 묻지 않는다 — 단지 정보만 오면 바로 화면이 뜬다", async () => {
    h.token = "tok-broker";
    show();
    expect(await screen.findByText("최근 거래")).toBeInTheDocument();
    expect(calls.some((c) => c.path.startsWith("/api/users"))).toBe(false);
  });
});

describe("그대로 남는 것", () => {
  it("즐겨찾기·비교를 누르면 바뀐다", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "즐겨찾기 추가" }));
    expect(screen.getByRole("button", { name: "즐겨찾기 해제" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "자연 비교 추가" }));
    expect(screen.getByRole("button", { name: "자연 비교 해제" })).toBeInTheDocument();
  });

  it("로그인 확인이 실패해도 알림 없이 같은 화면 — 이 화면에는 로그인이 필요한 기능이 없다", async () => {
    h.sessionFails = true;
    const { container } = show();
    await settled();
    expect(screen.getAllByRole("heading", { level: 2 }).map((x) => x.textContent)).toEqual(CARDS);
    expect(container.textContent).not.toMatch(/로그인|제한/);
  });

  it("받는 중에도 '한눈에 보기'는 보인다", async () => {
    show();
    expect(screen.getByTestId("glance-slot")).toBeVisible();
    expect(screen.getByText("단지 정보를 불러오는 중...")).toBeInTheDocument();
    await settled();
  });

  it("단지 정보를 못 받으면 오류 화면 · '한눈에 보기'는 그대로", async () => {
    complexAnswer = { status: 500, body: { detail: "장애" } };
    show();
    expect(await screen.findByText("오류가 발생했습니다")).toBeInTheDocument();
    expect(screen.getByTestId("glance-slot")).toBeVisible();
  });

  it("번호가 숫자가 아니면 아무것도 부르지 않는다", () => {
    render(<ComplexClientView complexNo="abc" />, { wrapper: TestQueryProvider });
    expect(screen.getByText("유효하지 않은 단지 번호입니다.")).toBeInTheDocument();
    expect(calls).toEqual([]);
  });
});

describe("받아 둔 자료", () => {
  it("토큰을 실은 답의 저장 칸(complex)을 건드리지 않는다", async () => {
    h.token = "tok-member";
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const full = { ...COMPLEX, article_count: 42 }; // 로그인 토큰으로 받아 둔 답
    client.setQueryData(queryKeys.complex("6139"), full);
    render(<QueryClientProvider client={client}><ComplexClientView complexNo="6139" glance={GLANCE} /></QueryClientProvider>);
    await settled();
    expect(client.getQueryData(queryKeys.complex("6139"))).toBe(full);
    expect(client.getQueryData(queryKeys.publicComplex("6139"))).toEqual(COMPLEX);
  });

  it("단지 화면만 본 뒤에는 complex 칸이 비어 있다 — 토큰 없이 받은 답은 publicComplex 칸에만", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><ComplexClientView complexNo="6139" glance={GLANCE} /></QueryClientProvider>);
    await settled();
    expect(client.getQueryData(queryKeys.complex("6139"))).toBeUndefined();
  });

  it("서버가 준 요약(seed)이 오면 그 값을 쓰고 공시가격·지하철을 다시 부르지 않는다", async () => {
    const seed = {
      complex_no: "6139", basis_ym: "2026-08", breadcrumb: null, trade_area: null, trade_areas: [],
      official_price: { year: OFFICIAL.year, items: OFFICIAL.items },
      subway: [{ ...SUBWAY.stations[0], station_name: "요약역" }],
    };
    render(<ComplexClientView complexNo="6139" glance={GLANCE} seed={seed} />, { wrapper: TestQueryProvider });
    await settled();
    expect(screen.getByText("요약역")).toBeInTheDocument();
    expect(calls.map((c) => c.path).filter((p) => /official-prices|subway/.test(p))).toEqual([]);
  });
});

describe("인쇄", () => {
  it("'한눈에 보기'부터 출처 줄까지 찍고 파일 이름은 단지 이름 · 종이용 이름 줄이 들어 있다", async () => {
    show();
    await settled();
    const paper = h.printTarget!.current!;
    expect(h.printTitle).toBe("자연");
    expect(paper).toContainElement(screen.getByTestId("glance-slot"));
    expect(paper).toContainElement(screen.getByText(/^출처: 국토교통부 실거래가·공시가격/));
    expect(paper.querySelector(".print-title")).toHaveTextContent("자연");
  });

  it("종이에 남는 단추는 고른 값을 보여 주는 칩뿐 — 나머지 단추는 no-print", async () => {
    show();
    await settled();
    fireEvent.click(screen.getByRole("button", { name: "자연 비교 추가" })); // 아래에 붙는 비교 막대도 종이에는 안 나온다
    const bar = h.printTarget!.current!.querySelector("[data-floating-bar]")!;
    expect(bar.closest(".no-print")).not.toBeNull();
    const left = Array.from(h.printTarget!.current!.querySelectorAll("button"))
      .filter((x) => !x.closest(".no-print") && !x.closest("[hidden]"));
    expect(left.length).toBeGreaterThan(0);
    expect(left.filter((x) => !x.closest('[role="group"]')).map((x) => x.textContent)).toEqual([]);
  });
});
