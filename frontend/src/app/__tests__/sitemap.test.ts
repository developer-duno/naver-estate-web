/**
 * sitemap — /updates("고쳤습니다") 의 lastModified (세션 437 PR C)
 * 가장 최근 공개 항목의 published_at 을 쓰고, 실패·빈 목록·주소 없음이면 고정 날짜(빌드 시각 금지).
 * 실행: npx vitest run src/app/__tests__/sitemap.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { stubHangingServer } from "@/lib/news/__tests__/news-fixture";
import { changeLog } from "../tools/acquisition-tax/law-changes";
import sitemap from "../sitemap";

const API = "http://test-api:8000";
const STATIC = new Date("2026-06-29").getTime();
const fetchMock = vi.fn();

async function updatesLastmod() {
  const entries = await sitemap();
  const e = entries.find((x) => x.url.endsWith("/updates"));
  expect(e).toBeDefined();
  return new Date(e!.lastModified as Date).getTime();
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", API);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("sitemap /updates lastModified", () => {
  it("첫 항목(가장 최근 공개)의 published_at 을 쓴다", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            { id: 2, public_title: "t", public_answer: "a", status: "fixed", published_at: "2026-10-05T01:02:03+00:00" },
            { id: 1, public_title: "t", public_answer: "a", status: "fixed", published_at: "2026-09-01T00:00:00+00:00" },
          ],
          total: 2,
          page: 1,
        }),
        { status: 200 },
      ),
    );
    expect(await updatesLastmod()).toBe(Date.parse("2026-10-05T01:02:03+00:00"));
  });

  it("실패하면 고정 날짜", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));
    expect(await updatesLastmod()).toBe(STATIC);
  });

  it("빈 목록이면 고정 날짜", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ items: [], total: 0, page: 1 }), { status: 200 }));
    expect(await updatesLastmod()).toBe(STATIC);
  });

  it("백엔드 주소가 없으면 부르지 않고 고정 날짜", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    expect(await updatesLastmod()).toBe(STATIC);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("sitemap — 정적 장 lastModified 는 장마다 실제로 바뀐 날 (세션 507)", () => {
  // 옛 코드는 정적 장 전부가 한 날짜(2026-06-29)를 썼다 — 홈 제목이 바뀌어도 lastmod 가 그대로였다.
  it("정적 장들이 서로 다른 날짜를 갖고, 홈은 체크 목록보다 나중에 바뀌었다", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    // "지금"을 먼 미래로 고정한다 — 실제 오늘 날짜에 기대면 오늘 고친 장(날짜 = 오늘)이 "빌드 시각"으로 오판된다(세션 508).
    const FROZEN_NOW = new Date("2030-01-01T00:00:00Z").getTime();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FROZEN_NOW);
    try {
      // 날짜 표가 모듈을 불러올 때 계산되면 고정 전에 이미 읽힌다 — 고정 뒤 새로 불러온다(적대검증 🟠3)
      vi.resetModules();
      const { default: freshSitemap } = await import("../sitemap");
      const entries = await freshSitemap();
      const byPath = new Map(entries.map((e) => [new URL(e.url).pathname, new Date(e.lastModified as Date).getTime()]));
      const statics = ["/", "/broker", "/tools", "/tools/second-mortgage", "/tools/brokerage-fee", "/tools/acquisition-tax",
        "/tools/transfer-tax", "/tools/property-tax", "/tools/area-converter", "/help", "/terms", "/privacy",
        // 세션 513 — 체크 목록 장(lastmod = checklists.ts checkedAt)
        "/broker/jeonse", "/broker/sale",
        // 세션 514 — 계약 체크 목록 모음 장 + 세입자·집주인 장
        "/checklist", "/checklist/jeonse-tenant", "/checklist/jeonse-landlord",
        // 세션 516 — 매매 세 장
        "/checklist/sale-buyer", "/checklist/sale-seller",
        // 세션 517 — 월세 세 장
        "/broker/wolse", "/checklist/wolse-tenant", "/checklist/wolse-landlord",
        // 세션 520 — 전세보증 한도 계산 장
        "/broker/jeonse-guarantee"];
      const times = statics.map((p) => byPath.get(p));
      expect(times.every((t) => typeof t === "number" && !Number.isNaN(t))).toBe(true);
      expect(new Set(times).size).toBeGreaterThan(1);
      // 세션 583: /help·/terms 를 2026-12-27 에 고쳐 홈보다 뒤가 됐다 → 비교 상대를 안 바뀐 /checklist 로
      expect(byPath.get("/")!).toBeGreaterThan(byPath.get("/checklist")!);
      expect(byPath.get("/help")!).toBe(new Date("2027-01-01").getTime()); // 세션 600: 「최근 거래」 상자에 층을 쌓은 건물
      expect(byPath.get("/privacy")!).toBe(new Date("2027-01-04").getTime()); // 세션 607: 시행일이 되어 개정 예고 문단 삭제
      expect(byPath.get("/terms")!).toBe(new Date("2026-12-27").getTime()); // 세션 583: 제2·4조 매물 자료
      expect(byPath.get("/broker/jeonse")!).toBe(new Date("2026-11-16").getTime());
      // 세션 517 — /checklist(월세 카드)는 2026-11-17 · 세션 582 — /broker(허가구역 연장 날짜) 2026-12-27
      expect(byPath.get("/checklist")!).toBe(new Date("2026-11-17").getTime());
      expect(byPath.get("/broker")!).toBe(new Date("2026-12-27").getTime());
      expect(byPath.get("/broker/jeonse-guarantee")!).toBe(new Date("2027-01-01").getTime());
      // 세션 604 — 계산기 모음(계산기 · 자료실 · 집값 찾기를 한 화면으로) 2027-01-02
      expect(byPath.get("/tools")!).toBe(new Date("2027-01-02").getTime());
      // 세션 570 — 계산기 6장 아래 「이렇게 계산해요」 글을 더한 날 2026-12-22(양도세·보유세는 세션 582 에, 평 변환은 583 에 다시 바뀜)(옛 날짜: 후순위·취득 11-20 · 양도 12-19 · 중개·평 06-09)
      for (const p of ["/tools/second-mortgage", "/tools/brokerage-fee"]) {
        expect(byPath.get(p)).toBe(new Date("2026-12-22").getTime());
      }
      // 세션 603 — 취득세 장은 「바뀐 기록」의 가장 새 날짜보다 이르면 안 된다(법을 반영하고 날짜를 안 올리는 것을 막는다)
      const newestChange = changeLog.map((c) => c.date).sort().at(-1)!;
      expect(byPath.get("/tools/acquisition-tax")!).toBeGreaterThanOrEqual(new Date(newestChange).getTime());
      expect(byPath.get("/tools/acquisition-tax")).toBe(new Date("2027-01-02").getTime()); // 세션 604: 나이를 재는 날 안내 글
      // 세션 583 — 평 변환 장(평을 같은 값으로 세는 화면 이름) 2026-12-27
      expect(byPath.get("/tools/area-converter")).toBe(new Date("2026-12-27").getTime());
      // 세션 582 — 양도세 장(2027년 시행 소득세법 반영) 2026-12-27
      expect(byPath.get("/tools/transfer-tax")).toBe(new Date("2026-12-27").getTime());
      // 세션 606 — 보유세 장(인구감소지역 집의 산 날 안내 · 검색 설명) 2027-01-03
      expect(byPath.get("/tools/property-tax")).toBe(new Date("2027-01-03").getTime());
      expect(byPath.get("/checklist/jeonse-tenant")!).toBe(new Date("2026-11-16").getTime());
      expect(byPath.get("/checklist/jeonse-landlord")!).toBe(new Date("2026-11-16").getTime());
      for (const p of [
        "/broker/sale",
        "/checklist/sale-buyer",
        "/checklist/sale-seller",
        "/broker/wolse",
        "/checklist/wolse-tenant",
        "/checklist/wolse-landlord",
      ]) {
        expect(byPath.get(p)!).toBe(new Date("2026-11-16").getTime());
      }
      // 빌드 시각을 쓰지 않는다 — 어느 정적 장도 고정한 "지금"(2030-01-01)이 아니다
      expect(times.every((t) => FROZEN_NOW - (t as number) > 24 * 3600 * 1000)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("/blog 는 공개 글 중 가장 최근 발행일", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    const entries = await sitemap();
    const blog = entries.find((e) => new URL(e.url).pathname === "/blog");
    const posts = entries.filter((e) => new URL(e.url).pathname.startsWith("/blog/"));
    const latest = Math.max(...posts.map((e) => new Date(e.lastModified as Date).getTime()));
    expect(new Date(blog!.lastModified as Date).getTime()).toBe(latest);
  });
});

describe("sitemap — 새 소식 (세션 582)", () => {
  const news = async () =>
    (await sitemap())
      .map((e) => [new URL(e.url).pathname, (e.lastModified as Date).toISOString().slice(0, 10)] as const)
      .filter(([p]) => p === "/news" || p.startsWith("/news/"));
  const NEWS_IDS = [
    "molit-notice-270963",
    "molit-notice-270859",
    "molit-notice-270858",
    "molit-press-95092786",
    "molit-press-95092772",
    "molit-press-95092753",
    "molit-press-95092739",
    "molit-notice-270717",
    "molit-notice-270718",
    "mois-131825",
  ];
  const DETAILS = NEWS_IDS.map((id) => [`/news/${id}`, "2026-12-27"]);

  it("목록 = 가장 최근 게시일 · 정리한 소식만 장으로(종류 주소는 없음)", async () => {
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify({ items: [{ id: "fsc-1", published_on: "2026-12-30" }], total: 1 }), { status: 200 }),
    );
    expect(await news()).toEqual([["/news", "2026-12-30"], ...DETAILS]);
  });

  it("서버가 대답 없이 멈춰도 못 받은 때와 같다", async () => {
    stubHangingServer(fetchMock);
    expect(await news()).toEqual([["/news", "2026-12-27"], ...DETAILS]);
  });

  it("못 받거나 소식이 더 오래됐으면 정리한 날", async () => {
    fetchMock.mockImplementation(async () => new Response("{}", { status: 404 }));
    expect(await news()).toEqual([["/news", "2026-12-27"], ...DETAILS]);
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify({ items: [{ id: "fsc-1", published_on: "2026-12-01" }], total: 1 }), { status: 200 }),
    );
    expect(await news()).toEqual([["/news", "2026-12-27"], ...DETAILS]);
  });
});

describe("sitemap — 공개 대표 URL 만 (세션 458 SEO)", () => {
  // 단지·지역 주소는 이 파일이 아니라 /sitemaps/complexes.xml·/sitemaps/regions.xml 에 있다(세션 485 PR 3c-2)
  it("계산기 허브 /tools 가 들어 있고, 잠긴·비공개 경로(/pricing·/search·/complex·/mibunyang·/admin)는 없다", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ items: [] }) });
    const urls = (await sitemap()).map((x) => x.url);
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/tools");
    // 세션 511 — 「중개 실무」 공개 장
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/broker");
    // 세션 513 — 체크 목록 장은 checklists.ts 한 목록에서 나온다
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/broker/jeonse");
    // 세션 514 — 당사자용 목록은 /checklist/<type> 에만, /broker/<type> 은 중개사용만
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/checklist");
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/checklist/jeonse-tenant");
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/checklist/jeonse-landlord");
    expect(urls).not.toContain("https://xn--2i0b17tjtjo6d.com/broker/jeonse-tenant");
    expect(urls).not.toContain("https://xn--2i0b17tjtjo6d.com/checklist/jeonse");
    // 세션 516 — 매매: 중개사용 /broker/sale · 매수인·매도인 /checklist/sale-buyer·sale-seller
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/broker/sale");
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/checklist/sale-buyer");
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/checklist/sale-seller");
    expect(urls).not.toContain("https://xn--2i0b17tjtjo6d.com/broker/sale-buyer");
    expect(urls).not.toContain("https://xn--2i0b17tjtjo6d.com/checklist/sale");
    // 세션 517 — 월세: 중개사용 /broker/wolse · 세입자·집주인 /checklist/wolse-tenant·wolse-landlord
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/broker/wolse");
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/checklist/wolse-tenant");
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/checklist/wolse-landlord");
    expect(urls).not.toContain("https://xn--2i0b17tjtjo6d.com/broker/wolse-tenant");
    expect(urls).not.toContain("https://xn--2i0b17tjtjo6d.com/checklist/wolse");
    // 세션 520 — 전세보증 한도 계산(정적 폴더 · /broker/[type] 목록 밖)
    expect(urls).toContain("https://xn--2i0b17tjtjo6d.com/broker/jeonse-guarantee");
    // 경로 머리글자로 판정 — 블로그 글 주소(/blog/mibunyang-…)는 비공개 경로가 아니다
    const paths = urls.map((u) => new URL(u).pathname);
    for (const bad of ["/pricing", "/search", "/complex", "/mibunyang", "/admin", "/login"]) {
      expect(paths.some((p) => p === bad || p.startsWith(`${bad}/`))).toBe(false);
    }
  });
});
