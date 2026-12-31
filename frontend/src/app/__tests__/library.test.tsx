/**
 * 자료실 두 장(/library · /library/visit)과 거기로 가는 길(홈 · 체크 목록 · 사이트맵) — 세션 600
 * 닫힘(지금 값 그대로)과 열림(스위치를 1 로 바꿔 끼움) 두 상태를 같은 시험으로 본다.
 * 실행: npx vitest run src/app/__tests__/library.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { TestQueryProvider } from "@/test-setup";

/** null = 레포에 적힌 진짜 값(닫힘) · 숫자 = 바꿔 끼운 값 */
const sw = vi.hoisted(() => ({ count: null as number | null }));
vi.mock("@/lib/library/registry", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/library/registry")>();
  const n = () => sw.count ?? real.LIBRARY_OPEN_COUNT;
  return {
    ...real,
    // 부르는 쪽이 넘긴 값은 그대로 흘려보낸다 — 버리면 「닫혔는데 (1) 을 넣어 여는」 실수를 못 잡는다.
    openLibrary: (c?: number) => real.openLibrary(c ?? n()),
    isLibraryOpen: (id: string, c?: number) => real.isLibraryOpen(id, c ?? n()),
    homeLibraryCard: (c?: number) => real.homeLibraryCard(c ?? n()),
  };
});
const nav = vi.hoisted(() => ({
  waiting: false,
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next/navigation", () => ({
  notFound: nav.notFound,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => {
    if (nav.waiting) throw new Promise(() => {});
    return new URLSearchParams();
  },
  usePathname: () => "/",
}));
vi.mock("@/lib/api", () => ({
  getRegions: vi.fn().mockResolvedValue({}),
  searchComplexes: vi.fn().mockResolvedValue({ complexes: [], total: 0 }),
  getComplexesByRegion: vi.fn().mockResolvedValue({ complexes: [], total: 0 }),
  getRegionHubTrend: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/supabase", () => ({
  createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: null } }) } }),
}));

import ChecklistHubPage from "../checklist/page";
import LibraryPage, { generateMetadata as hubMetadata } from "../library/page";
import VisitPage, { generateMetadata as visitMetadata } from "../library/visit/page";
import HomePage from "../page";
import sitemap from "../sitemap";

const OG_IMAGE = [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마" }];
const TITLE = "집 보러 가는 날 수첩";
const libraryLinks = (root: ParentNode) => Array.from(root.querySelectorAll('a[href^="/library"]')).map((a) => a.getAttribute("href"));
const toolLinks = () =>
  within(screen.getByRole("region", { name: "계산기 모음" })).getAllByRole("link").map((a) => a.getAttribute("href"));
const libraryUrls = async () =>
  (await sitemap()).map((e) => ({ path: new URL(e.url).pathname, day: (e.lastModified as Date).toISOString().slice(0, 10) }))
    .filter((e) => e.path.startsWith("/library"));

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("NEXT_PUBLIC_API_URL", ""); // 새 소식·고쳤습니다를 부르지 않는다
});
afterEach(() => {
  sw.count = null;
  nav.waiting = false;
  nav.notFound.mockClear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("닫힘(레포에 적힌 값 그대로)", () => {
  it("두 장 모두 notFound 이고 메타가 비어 있다", () => {
    expect(() => LibraryPage()).toThrow("NEXT_NOT_FOUND");
    expect(() => VisitPage()).toThrow("NEXT_NOT_FOUND");
    expect(nav.notFound).toHaveBeenCalledTimes(2);
    expect(hubMetadata()).toEqual({});
    expect(visitMetadata()).toEqual({});
  });

  it("홈 7칸 · 체크 목록에 카드 없음 · 사이트맵 0줄 — 어디에도 자료실로 가는 길과 이름이 없다", async () => {
    const home = render(await HomePage(), { wrapper: TestQueryProvider });
    expect(toolLinks()).toHaveLength(7);
    expect(libraryLinks(home.container)).toEqual([]);
    expect(home.container).not.toHaveTextContent(TITLE);
    home.unmount();
    const { container } = render(<ChecklistHubPage />);
    expect(libraryLinks(container)).toEqual([]);
    expect(container).not.toHaveTextContent(TITLE);
    expect(await libraryUrls()).toEqual([]);
  });
});

describe("열림(1번까지)", () => {
  beforeEach(() => {
    sw.count = 1;
  });

  it("/library — h1 하나 · 번호 칸 하나 · 1번 카드와 붙일 화면 · 「준비 중」 없음", () => {
    const { container } = render(<LibraryPage />);
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["자료실"]);
    expect(within(screen.getByRole("navigation", { name: "자료 번호" })).getAllByRole("link")).toHaveLength(1);
    const card = screen.getByRole("region", { name: `1번 ${TITLE}` });
    expect(card).toHaveTextContent("여섯 가지를 누르며 보고, 세 집까지 나란히 견줍니다.");
    expect(card).toHaveTextContent("26가지 가운데 6가지 먼저");
    expect(within(card).getByRole("link", { name: `${TITLE} 열어 보기` })).toHaveAttribute("href", "/library/visit");
    expect(within(card).getByRole("link", { name: "동네 실거래가 보기" })).toHaveAttribute("href", "/region");
    expect(container).not.toHaveTextContent("준비 중");
  });

  it("두 장의 메타 — canonical · 공유 주소와 그림을 직접 적는다", () => {
    expect(hubMetadata()).toMatchObject({
      title: "자료실",
      alternates: { canonical: "/library" },
      openGraph: { url: "/library", title: "자료실 | 그집얼마", images: OG_IMAGE },
    });
    expect(visitMetadata()).toMatchObject({
      title: TITLE,
      alternates: { canonical: "/library/visit" },
      openGraph: { url: "/library/visit", title: `${TITLE} | 그집얼마`, images: OG_IMAGE },
    });
  });

  it("/library/visit — h1 하나 · 번호 줄 · 단추는 여섯 가지에만 · 맨 끝에 지역 화면으로 가는 길과 출처", () => {
    const { container } = render(<VisitPage />);
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([TITLE]);
    const numbers = within(screen.getByRole("navigation", { name: "자료 번호" })).getAllByRole("link");
    expect(numbers.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["자료실", "/library", null],
      ["1 집 보기", "/library/visit", "page"],
    ]);
    expect(screen.getAllByRole("button", { name: /걸려요$/ })).toHaveLength(6);
    expect(screen.getByRole("link", { name: "동네 실거래가 보기" })).toHaveAttribute("href", "/region");
    expect(container).toHaveTextContent("댓글 1,585개를 견줘 골랐습니다.");
    for (const word of ["말로", "보내기", "준비 중"]) expect(container).not.toHaveTextContent(word);
  });

  it("앞 여섯 가지 글과 뒤 스무 가지 제목이 서버가 그린 첫 HTML 에 있다", () => {
    const html = renderToString(<VisitPage />);
    expect(html).toContain("내린 곳에서 집 앞까지 직접 걸어요.");
    const locked = new DOMParser().parseFromString(html, "text/html").querySelector('[aria-labelledby="visit-locked"]')!;
    expect(locked.querySelectorAll("li")).toHaveLength(20);
    expect(locked.querySelectorAll("button, a, textarea")).toHaveLength(0);
    expect(locked.querySelector("h2 + p")!.textContent).toBe("나머지는 카카오 가입이 열리면 보실 수 있어요");
  });

  it("홈 8칸(끝이 수첩) — 움직이는 판과 첫 HTML 판 둘 다", async () => {
    const live = render(await HomePage(), { wrapper: TestQueryProvider });
    expect(toolLinks()).toHaveLength(8);
    expect(toolLinks().at(-1)).toBe("/library/visit");
    expect(screen.getByRole("link", { name: `${TITLE} — 집마다 눌러 보고 견주기` })).toBeInTheDocument();
    live.unmount();
    nav.waiting = true;
    render(await HomePage(), { wrapper: TestQueryProvider });
    expect(toolLinks()).toHaveLength(8);
  });

  it("체크 목록 — 카드 하나가 목록 위에 있고 목록 줄은 그대로 6개", () => {
    const { container } = render(<ChecklistHubPage />);
    expect(libraryLinks(container)).toEqual(["/library/visit"]);
    const card = screen.getByRole("region", { name: TITLE });
    expect(card).toHaveTextContent("계약하기 전, 집을 볼 때 눌러 쓰는 수첩이에요. 세 집까지 나란히 견줍니다.");
    expect(card.compareDocumentPosition(screen.getByRole("list")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
  });

  it("사이트맵 두 줄 — 날짜는 손으로 적은 날(빌드 시각이 아님)", async () => {
    const { LIBRARY } = await import("@/lib/library/registry");
    expect(await libraryUrls()).toEqual([
      { path: "/library", day: LIBRARY[0].lastmod },
      { path: "/library/visit", day: LIBRARY[0].lastmod },
    ]);
  });
});
