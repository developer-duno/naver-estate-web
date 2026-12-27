/**
 * /news 목록 · /news/<id> 소식 하나(세션 582) — 서버 부품을 함수로 불러 나온 JSX 를 그린다. 백엔드는 global fetch 가짜.
 * 실행: npx vitest run src/app/news/__tests__/page.test.tsx
 */
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { makeNews, stubHangingServer } from "@/lib/news/__tests__/news-fixture";
import type { NewsItem } from "@/types/news";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", async () => ({
  ...(await vi.importActual<typeof import("next/navigation")>("next/navigation")),
  useRouter: () => ({ refresh }),
}));

import NewsPage, { metadata } from "../page";
import NewsDetailPage, { dynamicParams, generateMetadata, generateStaticParams } from "../[id]/page";

const fetchMock = vi.fn();
/** 창구 가짜 — 종류로 거르고 offset·limit 로 자른다(약속 그대로) */
function serve(all: NewsItem[]) {
  fetchMock.mockImplementation(async (url: string) => {
    const q = new URL(url).searchParams;
    const hit = all.filter((n) => !q.get("kind") || n.kind === q.get("kind"));
    const from = Number(q.get("offset"));
    return new Response(JSON.stringify({ items: hit.slice(from, from + Number(q.get("limit"))), total: hit.length }), { status: 200 });
  });
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  refresh.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = async (query: { kind?: string | string[]; page?: string } = {}) =>
  render(<StrictMode>{await NewsPage({ searchParams: Promise.resolve(query) })}</StrictMode>);
const rows = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.closest("li")!);
const pills = () => within(screen.getByRole("navigation", { name: "소식 종류" })).getAllByRole("link");

describe("/news 목록", () => {
  it("정리한 소식 = 우리 제목 + 우리 장 + 「내용 정리」 · 아니면 정부 제목 + 원문 새 창", async () => {
    serve([
      makeNews({ id: "molit-notice-270963", title: "토지거래허가구역 재지정 공고", kind: "규제", url: "https://www.molit.go.kr/x" }),
      makeNews(),
    ]);
    await show();
    const [ours, theirs] = rows();
    const a = within(ours).getByRole("link");
    expect(a).toHaveTextContent("서울 25개 구·경기 12곳 토지거래허가구역, 2027년 6월 30일까지 연장");
    expect(a).toHaveAttribute("href", "/news/molit-notice-270963");
    expect(a).not.toHaveAttribute("target");
    expect(within(ours).getByText("내용 정리")).toBeInTheDocument();

    const b = within(theirs).getByRole("link");
    expect(b).toHaveTextContent("공실 공적임대주택, 입주기준 완화해 무주택자에게 신속히 공급 추진 ↗");
    expect(b).toHaveAttribute("href", "https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=1");
    expect(b).toHaveAttribute("target", "_blank");
    expect(b.getAttribute("rel")).toContain("noopener");
    expect(within(theirs).queryByText("내용 정리")).not.toBeInTheDocument();
    expect(within(theirs).getByText("2026. 12. 23.")).toBeInTheDocument();
  });

  it("제목이 같은 공고 둘은 공고 번호와 지역으로 구별된다", async () => {
    const same = { title: "토지거래허가구역 지정 공고", kind: "규제" as const };
    serve([
      makeNews({ ...same, id: "molit-notice-1", notice_no: "국토교통부공고 제2026-1700호", area: "경기도 광명시" }),
      makeNews({ ...same, id: "molit-notice-2", notice_no: "국토교통부공고 제2026-1701호", area: null }),
    ]);
    await show();
    const [a, b] = rows();
    expect(a).toHaveTextContent("국토교통부공고 제2026-1700호 · 경기도 광명시");
    expect(b).toHaveTextContent("국토교통부공고 제2026-1701호");
    expect(b.textContent).not.toMatch(/null|1701호 ·/);
  });

  it("못 받음 ≠ 0건 — 못 받으면 알림 + 다시 시도(누르면 서버에서 다시 그린다)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const status of [404, 500]) {
      fetchMock.mockImplementation(async () => new Response("{}", { status }));
      const { unmount } = await show();
      expect(screen.getByRole("alert")).toHaveTextContent("소식을 불러오지 못했습니다");
      expect(screen.queryByText("아직 실린 소식이 없습니다")).not.toBeInTheDocument();
      refresh.mockReset();
      fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
      expect(refresh).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it("서버가 대답 없이 멈춰도 못 받음 화면이 나온다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubHangingServer(fetchMock);
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent("소식을 불러오지 못했습니다");
  });

  it("진짜 0건 = 「아직 실린 소식이 없습니다」 · 알림 없음 · 종류는 「전체」만", async () => {
    serve([]);
    await show();
    expect(screen.getByText("아직 실린 소식이 없습니다")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(pills().map((p) => p.textContent)).toEqual(["전체"]);
  });

  it("종류 단추 — 자료가 0 인 종류는 숨기고, 고른 종류만 보이며, 주소에 남는다", async () => {
    serve([makeNews({ id: "a", kind: "규제", title: "규제 소식" }), makeNews({ id: "b", kind: "거래", title: "거래 소식" })]);
    await show({ kind: "거래" });
    expect(pills().map((p) => p.textContent)).toEqual(["전체", "규제", "거래"]);
    expect(pills().map((p) => decodeURIComponent(p.getAttribute("href")!))).toEqual(["/news", "/news?kind=규제", "/news?kind=거래"]);
    expect(pills().map((p) => p.getAttribute("aria-current"))).toEqual([null, null, "page"]);
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent("거래 소식");
  });

  it("종류 개수를 못 물어보면 그 단추를 숨기지 않는다 · 모르는 종류는 전체로", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      new URL(url).searchParams.get("kind")
        ? new Response("{}", { status: 429 })
        : new Response(JSON.stringify({ items: [makeNews()], total: 1 }), { status: 200 }),
    );
    await show({ kind: "엉뚱한값" });
    expect(pills().map((p) => p.textContent)).toEqual(["전체", "규제", "대출", "세금", "임대", "공급", "거래", "정책"]);
    expect(rows()).toHaveLength(1);
  });

  it("한 번에 50건 — 더 있으면 「더 보기」, 둘째 쪽은 나머지와 「앞 소식」", async () => {
    serve(Array.from({ length: 53 }, (_, i) => makeNews({ id: `x-${i}`, title: `소식 ${i}` })));
    const { unmount } = await show({ kind: "임대" });
    expect(rows()).toHaveLength(50);
    expect(decodeURIComponent(screen.getByRole("link", { name: "더 보기 →" }).getAttribute("href")!)).toBe("/news?kind=임대&page=2");
    expect(screen.queryByRole("link", { name: "← 앞 소식" })).not.toBeInTheDocument();
    unmount();

    const second = await show({ kind: "임대", page: "2" });
    expect(rows().map((r) => within(r).getByRole("link").textContent)).toEqual(
      ["소식 50", "소식 51", "소식 52"].map((t) => `${t} ↗ (정부 원문 · 새 창)`),
    );
    expect(screen.queryByRole("link", { name: "더 보기 →" })).not.toBeInTheDocument();
    expect(decodeURIComponent(screen.getByRole("link", { name: "← 앞 소식" }).getAttribute("href")!)).toBe("/news?kind=임대");
    second.unmount();

    // 끝을 넘은 쪽은 「실린 소식이 없다」고 말하지 않는다
    await show({ page: "9" });
    expect(screen.getByText("더 볼 소식이 없습니다")).toBeInTheDocument();
  });

  it("마지막 쪽이 딱 50건으로 차도 「더 보기」가 없다", async () => {
    const list = Array.from({ length: 100 }, (_, i) => makeNews({ id: `x-${i}`, title: `소식 ${i}` }));
    serve(list.slice(0, 50));
    const { unmount } = await show();
    expect(rows()).toHaveLength(50);
    expect(screen.queryByRole("navigation", { name: "쪽 넘기기" })).not.toBeInTheDocument();
    unmount();

    serve(list);
    await show({ page: "2" });
    expect(rows()).toHaveLength(50);
    const nav = screen.getByRole("navigation", { name: "쪽 넘기기" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["← 앞 소식"]);
  });

  it("쪽 값이 이상하면 1쪽", async () => {
    serve([makeNews()]);
    for (const page of ["0", "-1", "abc", "99999999", "1.5"]) {
      const { unmount } = await show({ page });
      expect(rows()).toHaveLength(1);
      unmount();
    }
  });

  it("메타 — 대표 주소 /news · og 그림", () => {
    expect(metadata.alternates?.canonical).toBe("/news");
    expect(metadata.openGraph).toMatchObject({ url: "/news", images: [{ url: "/opengraph-image" }] });
  });
});

describe("/news/<id>", () => {
  const params = (id: string) => ({ params: Promise.resolve({ id }) });

  it("공고 내용·원문 단추·이어지는 화면이 백엔드 없이 그려진다", async () => {
    render(await NewsDetailPage(params("molit-notice-270963")));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("서울 25개 구·경기 12곳 토지거래허가구역, 2027년 6월 30일까지 연장");
    expect(screen.getByText(/국토교통부공고 제2026-1691호/)).toHaveTextContent("국토교통부공고 제2026-1691호 · 2026. 12. 24. · 원문 확인 2026. 12. 27.");
    expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["지정기간", "지역", "허가 대상 주택", "허가 대상 토지면적"]);
    expect(screen.getByText("2027년 1월 1일 ~ 2027년 6월 30일(6개월 연장)")).toBeInTheDocument();
    const source = screen.getByRole("link", { name: "국토교통부 공고문 보기 ↗" });
    expect(source).toHaveAttribute("href", "https://www.molit.go.kr/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx=270963");
    expect(source.getAttribute("rel")).toContain("noopener");
    const related = screen.getByRole("region", { name: "이 소식과 이어지는 화면" });
    expect(within(related).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["매매 계약 전 체크 목록 →", "/checklist/sale-buyer"],
      ["추가 대출 한도 계산 →", "/tools/second-mortgage"],
      ["다가오는 날짜 모아 보기 →", "/broker"],
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("보도자료 = 공고 번호 대신 「기관 보도자료」 · 이어지는 화면이 없으면 그 상자가 없다", async () => {
    render(await NewsDetailPage(params("molit-press-95092786")));
    expect(screen.getByText(/원문 확인/)).toHaveTextContent("국토교통부 보도자료 · 2026. 12. 23. · 원문 확인 2026. 12. 27.");
    expect(screen.getByRole("region", { name: "발표 내용" })).toBeInTheDocument();
    expect(screen.getAllByRole("term")[0]).toHaveTextContent("확인한 때의 단계");
    expect(screen.getByRole("link", { name: "국토교통부 보도자료 보기 ↗" })).toHaveAttribute("href", "https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95092786");
    expect(screen.queryByRole("region", { name: "이 소식과 이어지는 화면" })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/undefined|공고문/);
    expect((await generateMetadata(params("mois-131825"))).description).toBe(
      "행정안전부 보도자료(2026. 12. 17.) 원문을 읽고 정리했습니다 — 시행일, 달라지는 점, 전입세대정보. 행정안전부 보도자료로 바로 이어집니다.",
    );
  });

  it("없는 id = 404 · 정리한 것만 장을 만든다", async () => {
    await expect(NewsDetailPage(params("molit-press-1"))).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect(dynamicParams).toBe(false);
    expect(generateStaticParams()).toHaveLength(10);
    expect(generateStaticParams()).toContainEqual({ id: "mois-131825" });
  });

  it("메타 — 자기 주소 · 정부 공고문을 정리한 글임을 밝힌다", async () => {
    const m = await generateMetadata(params("molit-notice-270859"));
    expect(m.title).toBe("용산정비창 일대 토지거래허가구역, 2027년 12월 31일까지 연장");
    expect(m.description).toBe(
      "국토교통부공고 제2026-1670호(2026. 12. 24.) 원문을 읽고 정리했습니다 — 지정기간, 지역, 허가 대상 토지면적. 국토교통부 공고문으로 바로 이어집니다.",
    );
    expect(m.alternates?.canonical).toBe("/news/molit-notice-270859");
    expect(m.openGraph).toMatchObject({ url: "/news/molit-notice-270859", images: [{ url: "/opengraph-image" }] });
  });
});
