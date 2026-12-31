/**
 * 소비자 화면 묶음(세션 482 PR 1b) — 카드 순서 · 공개 자료만 부름 · 면적을 바꾸면 S1·S4(대출 판 큰 줄)·B1 이 같이 바뀐다.
 * 세션 524 B40 PR 1: 머리 한 줄 요약은 없어지고 그 뜻(한도·면적·2년 단계·구역 모름)은 대출 판 큰 줄·기준 줄로 옮겼다.
 * 실행: npx vitest run src/components/complex/consumer/__tests__/ConsumerComplexView.test.tsx
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TestQueryProvider } from "@/test-setup";
import ConsumerComplexView, { CONSUMER_SOURCE_LINE, defaultArea } from "../ConsumerComplexView";
import { ABOUT, END_YM, FLOOR_TRADES, HOOD, KAPT, OFFICIAL, SUBWAY, REGION, makeComplex, makeHistory, makeRent, makeTrend } from "./fixtures";

vi.mock("next/navigation", () => ({ usePathname: () => "/complex/6139" }));

const api = vi.hoisted(() => ({
  getOfficialPrices: vi.fn(),
  getComplexKapt: vi.fn(),
  getComplexSubway: vi.fn(),
  getComplexNeighborhood: vi.fn(),
  getPublicPriceHistory: vi.fn(),
  getRegionTrend: vi.fn(),
}));
vi.mock("@/lib/api/complex", () => api);

/** 서버 공개 요약 중 화면 재료(세션 483 PR 3b) — 6139 */
const SEED = {
  complex_no: "6139",
  basis_ym: "2026-08", // 오늘 달과 다른 값 — 서버 기준월을 쓰는지 가르려고
  breadcrumb: null,
  official_price: { year: OFFICIAL.year, items: OFFICIAL.items },
  subway: SUBWAY.stations,
  trade_area: null as number | null,
  trade_areas: [59, 84],
};

const header = {
  starred: false, onBack: () => {}, onToggleFavorite: () => {}, isCompared: false, compareFull: false, onToggleCompare: () => {},
};

beforeEach(() => {
  vi.clearAllMocks();
  api.getOfficialPrices.mockResolvedValue(OFFICIAL);
  api.getComplexKapt.mockResolvedValue(KAPT);
  api.getComplexSubway.mockResolvedValue(SUBWAY);
  api.getComplexNeighborhood.mockResolvedValue(HOOD);
  api.getPublicPriceHistory.mockImplementation((_no: string, area: number) => Promise.resolve(makeHistory(area)));
  api.getRegionTrend.mockResolvedValue(makeTrend());
});

function renderView(complex = makeComplex()) {
  return render(
    <TestQueryProvider>
      <ConsumerComplexView
        complex={complex}
        endYm={END_YM}
        {...header}
      />
    </TestQueryProvider>,
  );
}

describe("ConsumerComplexView", () => {
  it("카드 순서(휴대폰 한 열 = DOM) 최근 거래 → 2년 → 대출 판 → 주변 · 대출 판 큰 줄 · 출처 줄", async () => {
    renderView();
    await screen.findByTestId("consumer-region-sentence");
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["최근 거래", "2년 동안 어떻게 변했나", "이 집을 담보로", "주변은 어떤가"]);
    expect(screen.queryByTestId("consumer-summary")).toBeNull();
    expect(screen.getByTestId("consumer-loan-headline").textContent).toBe("추가로 가능한 담보대출 약 1억 990만");
    expect(screen.getByText(CONSUMER_SOURCE_LINE)).toBeInTheDocument();
    expect(api.getPublicPriceHistory).toHaveBeenCalledWith("6139", 59);
  });

  it("넓은 화면 2열(3:2) — 대출 판만 오른쪽 열 1행부터 · 나머지(머리·최근 거래·2년·주변)는 왼쪽 · 인쇄하면 카드가 쪽 사이에서 안 잘린다", async () => {
    renderView();
    await screen.findByTestId("consumer-region-sentence");
    const grid = screen.getByTestId("consumer-grid");
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).toContain("lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]");
    // 왼쪽 카드 행은 auto · 마지막 1fr 행이 대출 판 남는 높이를 받는다(계산기를 펼쳐도 왼쪽 간격 그대로)
    expect(grid.className).toContain("lg:grid-rows-[repeat(4,auto)_1fr]");
    expect(grid.className).toContain("*:print:break-inside-avoid");
    const kids = Array.from(grid.children) as HTMLElement[];
    const loanCol = screen.getByTestId("consumer-loan-col");
    expect(loanCol.className).toContain("lg:col-start-2 lg:row-start-1 lg:row-span-5");
    expect(loanCol).toContainElement(screen.getByTestId("consumer-loan"));
    // DOM 순서 = 휴대폰 순서 — 대출 판은 2년 카드 뒤, 주변 카드 앞(order 로 뒤집지 않는다)
    const idx = (el: Element) => kids.findIndex((k) => k === el || k.contains(el));
    expect(idx(screen.getByText("2년 동안 어떻게 변했나"))).toBe(idx(loanCol) - 1);
    expect(idx(screen.getByText("주변은 어떤가"))).toBe(idx(loanCol) + 1);
    expect(idx(screen.getByText("주변은 어떤가"))).toBe(kids.length - 1);
    for (const k of kids) if (k !== loanCol) expect(k.className).not.toContain("col-start-2");
  });

  it("전세 카드가 있으면 최근 거래 바로 아래 · 왼쪽 행과 대출 판 걸침이 하나씩 늘어난다(세션 581)", async () => {
    renderView(makeComplex({ ...REGION, area_rents: [makeRent()] }));
    await screen.findByTestId("consumer-region-sentence");
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["최근 거래", "전세는 얼마인가", "2년 동안 어떻게 변했나", "이 집을 담보로", "주변은 어떤가"]);
    expect(screen.getByTestId("consumer-grid").className).toContain("lg:grid-rows-[repeat(5,auto)_1fr]");
    expect(screen.getByTestId("consumer-loan-col").className).toContain("lg:row-start-1 lg:row-span-6");
  });

  it.each([
    { jeonse: false, about: false, rows: 4, span: 5 },
    { jeonse: true, about: false, rows: 5, span: 6 },
    { jeonse: false, about: true, rows: 5, span: 6 },
    { jeonse: true, about: true, rows: 6, span: 7 },
  ])("왼쪽 행·대출 판 걸침 — 전세 $jeonse · 이 단지는 $about → $rows·$span(세션 583)", async ({ jeonse, about, rows, span }) => {
    api.getComplexKapt.mockResolvedValue(about ? { ...KAPT, ...ABOUT } : KAPT);
    renderView(makeComplex(jeonse ? { ...REGION, area_rents: [makeRent()] } : {}));
    await screen.findByTestId("consumer-region-sentence");
    if (about) await screen.findByText("이 단지는");
    const titles = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(titles).toEqual([
      "최근 거래", ...(jeonse ? ["전세는 얼마인가"] : []), "2년 동안 어떻게 변했나", "이 집을 담보로", ...(about ? ["이 단지는"] : []), "주변은 어떤가",
    ]);
    const grid = screen.getByTestId("consumer-grid");
    expect(grid.children).toHaveLength(rows + 1); // 왼쪽 카드 수 + 대출 판
    expect(grid.className).toContain(`lg:grid-rows-[repeat(${rows},auto)_1fr]`);
    expect(screen.getByTestId("consumer-loan-col").className).toMatch(new RegExp(`lg:row-span-${span}$`));
  });

  it.each([{ high: 5, about: false, rows: 4 }, { high: 50, about: true, rows: 5 }])(
    "K-apt 는 50층뿐, 우리 기록은 $high층 → 이 단지는 $about · 왼쪽 행 $rows(세션 583)",
    async ({ high, about, rows }) => {
      api.getComplexKapt.mockResolvedValue({ ...KAPT, top_floor: 50 });
      renderView(makeComplex({ high_floor: high }));
      await screen.findByTestId("consumer-region-sentence");
      await waitFor(() => expect(api.getComplexKapt).toHaveBeenCalledWith("6139"));
      await act(async () => { await new Promise((done) => setTimeout(done, 50)); }); // 답이 화면에 닿은 뒤 본다 — 받는 중에도 4행이다
      expect(screen.getByTestId("consumer-grid").className).toContain(`lg:grid-rows-[repeat(${rows},auto)_1fr]`);
      expect(screen.queryByText("50층") !== null).toBe(about);
      expect(screen.getByTestId("consumer-grid").children).toHaveLength(rows + 1);
    },
  );

  it("K-apt 자료가 없거나(404 → null) 못 받거나 받는 중이면 「이 단지는」 없이 나머지는 그대로 · 다시 시도 단추도 없다(세션 583)", async () => {
    const never = new Promise<never>(() => {});
    for (const answer of [() => Promise.resolve(null), () => Promise.reject(new Error("서버 오류")), () => never]) {
      api.getComplexKapt.mockReset().mockImplementation(answer);
      const { unmount } = renderView();
      await screen.findByTestId("consumer-region-sentence");
      await waitFor(() => expect(api.getComplexKapt).toHaveBeenCalledWith("6139"));
      expect(screen.queryByText("이 단지는")).toBeNull();
      expect(screen.getByText("주변은 어떤가")).toBeInTheDocument();
      expect(screen.queryByTestId("consumer-load-retry")).toBeNull();
      expect(screen.getByTestId("consumer-loan-col").className).toContain("lg:row-span-5");
      unmount();
    }
  });

  it("전세 카드는 최근 거래 카드에서 고른 면적을 따라 바뀐다(세션 581)", async () => {
    const r84 = makeRent({ area_m2: 84, new_count: 2, deposit_min: 20000, deposit_max: 21000, rate_min: 89.1, rate_max: 93.2, deals: [] });
    renderView(makeComplex({ ...REGION, area_rents: [makeRent(), r84] }));
    await screen.findByTestId("consumer-region-sentence");
    expect(screen.getByTestId("consumer-jeonse-deposit")).toHaveTextContent("전용 59㎡ · 최근 6개월 신규 전세 7건");
    fireEvent.click(screen.getAllByRole("button", { name: /^84㎡/ })[0]);
    expect(screen.getByTestId("consumer-jeonse-deposit")).toHaveTextContent("전용 84㎡ · 최근 6개월 신규 전세 2건2억 ~ 2억 1,000만");
    expect(screen.getByTestId("consumer-jeonse-box")).toHaveTextContent("89.1% ~ 93.2%");
  });

  it("전세 카드 안에서 면적을 바꾸면 전세 카드만 바뀐다 — 최근 거래·대출 판·격자는 그대로(세션 581 보완)", async () => {
    const r72 = makeRent({ area_m2: 72, new_count: 3, rate_min: null, rate_max: null, sale_low: null, sale_count: 0 });
    renderView(makeComplex({ area_rents: [r72], region_jeonse_ratio: null })); // 59㎡ 는 전세 신고 없음
    await screen.findByText("주황 띠 = 전용 59㎡ 최근 6개월 거래 범위");
    const loan = screen.getByTestId("consumer-loan-target").textContent;
    fireEvent.click(screen.getByRole("button", { name: "72㎡ · 신규 3건" }));
    expect(screen.getByTestId("consumer-jeonse-deposit")).toHaveTextContent("전용 72㎡");
    expect(screen.getByText("주황 띠 = 전용 59㎡ 최근 6개월 거래 범위")).toBeInTheDocument();
    expect(screen.getByTestId("consumer-loan-target").textContent).toBe(loan);
    expect(screen.getByTestId("consumer-grid").className).toContain("lg:grid-rows-[repeat(5,auto)_1fr]");
    expect(api.getPublicPriceHistory).not.toHaveBeenCalledWith("6139", 72);
  });

  it("옛 서버 응답(전세 칸 없음)이면 매매 범위가 없는 단지도 전세 카드 없이 그대로(세션 581 보완)", async () => {
    renderView(makeComplex({ ...REGION, area_prices: [], rep_area_m2: null }));
    await screen.findByTestId("consumer-no-range");
    expect(screen.queryByText("전세는 얼마인가")).toBeNull();
    expect(screen.getByTestId("consumer-grid").className).toContain("lg:grid-rows-[repeat(4,auto)_1fr]");
  });

  it("면적을 바꾸면 S1·요약·B1 이 같이 바뀐다", async () => {
    renderView();
    await screen.findByText("2년 최고 2억");
    fireEvent.click(screen.getAllByRole("button", { name: /^84㎡/ })[0]);
    // 범위 숫자는 서버 '한눈에 보기'로 옮겼다(세션 483 PR 3b) — 카드 1 은 그 면적의 막대
    expect(await screen.findByText("주황 띠 = 전용 84㎡ 최근 6개월 거래 범위")).toBeInTheDocument();
    expect(screen.getByTestId("consumer-loan-target").textContent).toBe("전용 84㎡ · 집값 2억 2,000만 기준");
    await waitFor(() => expect(api.getPublicPriceHistory).toHaveBeenCalledWith("6139", 84));
    fireEvent.click(screen.getByRole("button", { name: "내 조건으로 계산하기" }));
    expect(screen.getByRole("button", { name: "보수적 2억 2,000만" })).toBeInTheDocument();
  });

  it("면적 자료가 하나도 없으면 B1 을 부르지 않지만 S4 는 직접 입력 단계로 보인다 · 큰 줄은 한도 숫자 없이(15111 같은 단지)", async () => {
    const c = makeComplex({ area_prices: [], rep_area_m2: null });
    renderView(c);
    expect((await screen.findByTestId("consumer-no-range")).textContent).toBe("최근 2년 중개 거래 기록 없음");
    expect(api.getPublicPriceHistory).not.toHaveBeenCalled();
    expect(screen.getByTestId("consumer-loan-manual")).toBeInTheDocument();
    expect(screen.getByTestId("consumer-loan-headline").textContent).toBe("집값을 넣으면 한도를 계산해요");
  });

  it("2년 기록을 못 받으면 카드도 대출 칸도 「2년 거래 없음」이라 단정하지 않는다", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api/core")>("@/lib/api/core");
    api.getPublicPriceHistory.mockRejectedValue(new ApiError("서버 오류", 503));
    renderView(makeComplex({ area_prices: makeComplex().area_prices!.map((a) => ({ ...a, price_min: null, price_max: null })) }));
    await waitFor(() => expect(api.getPublicPriceHistory).toHaveBeenCalled());
    expect(await screen.findByLabelText("집값 (직접 입력)")).toBeInTheDocument();
    expect(screen.getByTestId("consumer-no-range").textContent).not.toContain("2년 중개 거래 기록 없음");
  });

  it("6개월 범위가 없으면 대표 면적으로 B1 을 불러 2년 범위로 대출 판·S4 를 채운다(보완 F2·F5)", async () => {
    const c = makeComplex({ area_prices: makeComplex().area_prices!.map((a) => ({ ...a, price_min: null, price_max: null })) });
    renderView(c);
    await waitFor(() => expect(screen.getByTestId("consumer-loan-headline").textContent).toBe("추가로 가능한 담보대출 약 1억 290만"));
    expect(api.getPublicPriceHistory).toHaveBeenCalledWith("6139", 59);
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("전용 59㎡ · 최근 6개월 중개 거래 없음 · 2년 범위 1억 4,700만~2억");
    expect(screen.getByTestId("consumer-loan-target").textContent).toBe("전용 59㎡ · 집값 1억 4,700만 기준");
    fireEvent.click(screen.getByRole("button", { name: "내 조건으로 계산하기" }));
    expect(screen.getByRole("button", { name: "보수적 1억 4,700만" })).toBeInTheDocument();
  });

  it("오피스텔은 B1 을 부르지 않고 대출 카드 대신 한 줄 · 큰 줄 없음(보완 F4)", async () => {
    const c = makeComplex({
      real_estate_type_code: "OPST",
      real_estate_type_name: "오피스텔",
      area_prices: makeComplex().area_prices!.map((a) => ({ ...a, price_min: null, price_max: null })),
    });
    renderView(c);
    expect(await screen.findByTestId("consumer-loan-skip")).toHaveTextContent("오피스텔(비주택) 담보대출은 주택 규칙과 달라 계산하지 않아요");
    expect(screen.queryByTestId("consumer-loan")).toBeNull();
    expect(screen.getByTestId("consumer-no-range").textContent).toBe("오피스텔은 정부 실거래 자료를 아직 받지 않아요");
    expect(screen.queryByTestId("consumer-loan-headline")).toBeNull();
    expect(screen.queryByTestId("consumer-bands")).toBeNull();
    expect(api.getPublicPriceHistory).not.toHaveBeenCalled();
  });

  it("구역을 모르면 대출 판 기준 줄 끝에 '규제지역이면 더 낮아요'(보완 A-5 · 옛 요약 줄 꼬리표)", async () => {
    renderView(makeComplex({ cortar_no: undefined }));
    await screen.findByTestId("consumer-region-sentence");
    expect(screen.getByTestId("consumer-loan-target").textContent?.endsWith(" · 규제지역이면 더 낮아요")).toBe(true);
  });

  it("서버 오류(5xx)는 카드를 숨기지 않고 '다시 시도' — 누르면 다시 부른다(보완 A-4)", async () => {
    const { ApiError } = await vi.importActual<typeof import("@/lib/api/core")>("@/lib/api/core");
    api.getRegionTrend.mockRejectedValue(new ApiError("서버 오류", 500));
    api.getPublicPriceHistory.mockRejectedValue(new ApiError("서버 오류", 503));
    api.getComplexSubway.mockRejectedValue(new ApiError("서버 오류", 502));
    api.getComplexNeighborhood.mockRejectedValue(new ApiError("서버 오류", 500));
    renderView();
    await waitFor(() => expect(screen.getAllByTestId("consumer-load-retry").length).toBeGreaterThanOrEqual(3));
    expect(screen.getByText("2년 동안 어떻게 변했나")).toBeInTheDocument(); // 자료가 없어도 카드가 남는다
    expect(screen.getByText("주변은 어떤가")).toBeInTheDocument();
    const before = api.getRegionTrend.mock.calls.length;
    const s2 = screen.getByText("2년 동안 어떻게 변했나").closest("[aria-labelledby]") as HTMLElement;
    fireEvent.click(within(s2).getByRole("button", { name: "다시 시도" }));
    await waitFor(() => expect(api.getRegionTrend.mock.calls.length).toBe(before + 1));
  });

  it("서버 요약(seed)이 있으면 공시가격·지하철은 initialData — 브라우저가 다시 부르지 않는다(세션 483 PR 3b) · K-apt 는 「이 단지는」 상자 몫으로 한 번만(세션 583)", async () => {
    render(
      <TestQueryProvider>
        <ConsumerComplexView complex={makeComplex()} seed={SEED} {...header} />
      </TestQueryProvider>,
    );
    await screen.findByTestId("consumer-region-sentence");
    expect(screen.getByText("갑천역")).toBeInTheDocument(); // 지하철 = seed 값
    expect(api.getOfficialPrices).not.toHaveBeenCalled();
    expect(api.getComplexSubway).not.toHaveBeenCalled();
    expect(api.getComplexKapt.mock.calls).toEqual([["6139"]]);
    // 띠 그래프 마지막 달 = 서버 기준월(basis_ym "2026-08" → 26.08) — currentYm() 이 아니다
    expect(screen.getByTestId("consumer-bands").textContent).toContain("26.08");
    expect(screen.getByTestId("consumer-bands").textContent).not.toContain("26.10");
  });

  it("다른 단지 번호의 seed 는 쓰지 않는다 — 공시가격·지하철을 브라우저가 부른다", async () => {
    render(
      <TestQueryProvider>
        <ConsumerComplexView complex={makeComplex()} seed={{ ...SEED, complex_no: "9999" }} endYm={END_YM} {...header} />
      </TestQueryProvider>,
    );
    await waitFor(() => expect(api.getComplexSubway).toHaveBeenCalledWith("6139"));
    expect(api.getOfficialPrices).toHaveBeenCalledWith("6139");
  });

  it("기본 면적 — 대표 면적에 범위가 없으면 범위 있는 첫 면적 · 범위가 하나도 없으면 대표 면적 → 첫 면적", () => {
    expect(defaultArea(makeComplex())).toBe(59);
    expect(defaultArea(makeComplex({ rep_area_m2: 42 }))).toBe(59);
    expect(defaultArea(makeComplex({ area_prices: [] }))).toBe(59);
    expect(defaultArea(makeComplex({ area_prices: [], rep_area_m2: null }))).toBeNull();
    const none = makeComplex().area_prices!.map((a) => ({ ...a, price_min: null, price_max: null }));
    expect(defaultArea(makeComplex({ area_prices: none, rep_area_m2: null }))).toBe(59);
    // 6개월 범위가 하나도 없을 때만 서버가 준 2년 거래 면적을 쓴다(B91)
    expect(defaultArea(makeComplex({ area_prices: none }), 84)).toBe(84);
    expect(defaultArea(makeComplex(), 84)).toBe(59);
  });

  it("대표 면적엔 거래가 없고 다른 면적에 2년 거래가 있으면 그 면적으로 묻는다 — '한눈에 보기'와 같은 말(B91 · 22908)", async () => {
    const none = makeComplex().area_prices!.map((a) => ({ ...a, price_min: null, price_max: null }));
    render(
      <TestQueryProvider>
        <ConsumerComplexView complex={makeComplex({ area_prices: none })} seed={{ ...SEED, trade_area: 84 }} endYm={END_YM} {...header} />
      </TestQueryProvider>,
    );
    await waitFor(() => expect(api.getPublicPriceHistory).toHaveBeenCalledWith("6139", 84));
    expect(api.getPublicPriceHistory).not.toHaveBeenCalledWith("6139", 59);
    await waitFor(() => expect(screen.getByTestId("consumer-no-range").textContent).toContain("전용 84㎡ · 최근 6개월 중개 거래 없음 · 2년 범위"));
  });

  describe("층을 쌓은 건물(세션 600)", () => {
    const show = (complex = makeComplex(), seed = SEED) => render(
      <TestQueryProvider><ConsumerComplexView complex={complex} seed={seed} endYm={END_YM} {...header} /></TestQueryProvider>,
    );
    const withTrades = () => api.getPublicPriceHistory.mockImplementation((_no: string, area: number) =>
      Promise.resolve({ ...makeHistory(area), trades: area === 59 ? FLOOR_TRADES : FLOOR_TRADES.slice(1, 2) }));

    it("최고층과 단지 이름이 그림까지 간다 — 비면 관리사무소 자료로 채운다", async () => {
      withTrades();
      const first = show(makeComplex({ high_floor: 22 }));
      expect(await screen.findByTestId("consumer-building")).toHaveAccessibleName(/^최고 22층까지/);
      expect(screen.getByTestId("consumer-building-name").textContent).toBe("자연");
      first.unmount();
      api.getComplexKapt.mockResolvedValue({ ...KAPT, top_floor: 24 });
      show(makeComplex()); // 최고층 칸 없음
      expect(await screen.findByTestId("consumer-building")).toHaveAccessibleName(/^최고 24층까지/);
    });

    it("가격 기록을 못 받으면 건물 없이 다시 시도 줄", async () => {
      api.getPublicPriceHistory.mockRejectedValue(new Error("500"));
      show(makeComplex({ high_floor: 22 }));
      await waitFor(() => expect(screen.getAllByTestId("consumer-load-retry").length).toBeGreaterThan(0));
      expect(screen.queryByTestId("consumer-building")).toBeNull();
      expect(screen.queryByTestId("consumer-building-wait")).toBeNull();
    });

    it("옛 서버 답(trades 칸 없음)이면 건물이 없고 「층 거래 없음」도 안 나온다", async () => {
      const { container } = show(makeComplex({ high_floor: 22 }));
      await screen.findByTestId("consumer-region-sentence");
      await screen.findByTestId("consumer-range-bar");
      expect(screen.queryByTestId("consumer-building")).toBeNull();
      expect(container.textContent).not.toContain("층 거래 없음");
    });

    it("대출 판에서도 6개월 거래가 없는 면적을 누를 수 있고 위 카드가 함께 바뀐다", async () => {
      withTrades();
      show(makeComplex({ high_floor: 22 }), { ...SEED, trade_areas: [59, 84, 42] });
      await screen.findByTestId("consumer-building");
      fireEvent.click(within(screen.getByTestId("consumer-loan")).getByRole("button", { name: /내 조건으로 계산하기/ }));
      const loan = screen.getByRole("group", { name: "계산할 면적" });
      fireEvent.click(within(loan).getByRole("button", { name: /42㎡/ }));
      await waitFor(() => expect(screen.getByTestId("consumer-trade-count").textContent).toBe("전용 42㎡ · 최근 2년 중개 거래 1건"));
      expect(screen.getByRole("textbox", { name: "층 번호" })).toHaveValue("5");
    });

    it("위에서 6개월 거래가 없는 면적을 누르면 전세 카드도 그 면적으로 — 처음에는 저절로 고른 면적을 따르지 않는다(N24)", async () => {
      withTrades();
      const none = makeComplex().area_prices!.map((a) => ({ ...a, price_min: null, price_max: null, trade_count: null, trades: [] }));
      show(makeComplex({ ...REGION, area_prices: none, area_rents: [makeRent({ area_m2: 59, new_count: 2 }), makeRent({ area_m2: 84, new_count: 9 })] }));
      const deposit = () => screen.getByTestId("consumer-jeonse-deposit").textContent;
      expect(deposit()).toContain("전용 84㎡");
      const upper = within(screen.getByRole("group", { name: "면적 고르기" }));
      fireEvent.click(upper.getByRole("button", { name: /59㎡/ })); // 이미 골라져 있던 면적을 손님이 눌러도
      expect(deposit()).toContain("전용 59㎡");
    });

    it("오피스텔은 건물도 빈 자리도 없다", async () => {
      withTrades();
      show(makeComplex({ real_estate_type_name: "오피스텔", high_floor: 22 }));
      await screen.findByTestId("consumer-loan-skip");
      expect(screen.queryByTestId("consumer-building")).toBeNull();
      expect(screen.queryByTestId("consumer-building-wait")).toBeNull();
    });
  });
});
