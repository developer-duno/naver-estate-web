/**
 * 미분양 메인 페이지 통합 테스트 — 탭 전환, API 호출, 로딩/에러/빈 상태
 * 실행: npx vitest run src/app/__tests__/mibunyang.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MibunyangPage from "../mibunyang/page";
import { TestQueryProvider } from "@/test-setup";

const { mockRouter, mockSearchParams } = vi.hoisted(() => ({
  mockRouter: { replace: vi.fn(), push: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() },
  mockSearchParams: vi.fn(() => new URLSearchParams()),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  usePathname: () => "/mibunyang",
  useSearchParams: () => mockSearchParams(),
}));

vi.mock("@/lib/api", () => ({
  getMbApartments: vi.fn().mockResolvedValue({
    apartments: [{ id: "A1", name: "테스트단지", region: "서울", gu: "강남", units: 100, unsold: 5, builder: "테스트건설" }],
    total: 1, page: 1, page_size: 50,
  }),
  getMbUnsold: vi.fn().mockResolvedValue({
    unsold: [{ id: "A1", name: "테스트단지", region: "서울", unsold: 5 }],
    total: 1,
  }),
  getMbRegions: vi.fn().mockResolvedValue({
    regions: [{ id: 1, region: "서울", gu: "강남" }],
    total: 1,
  }),
  getMbTrades: vi.fn().mockResolvedValue({
    trades: [{ id: 1, apt_name: "테스트아파트", deal_month: "202603", price: 50000, trade_type: "매매" }],
    total: 1, page: 1, page_size: 50,
  }),
  getMbPresale: vi.fn().mockResolvedValue({
    presale: [{ id: "P1", name: "분양단지", region: "서울", presale_type: "민간분양", presale_stage: "청약중", competition_rate: 12.3 }],
    total: 1, page: 1, page_size: 50,
  }),
  getMbCompetition: vi.fn().mockResolvedValue({
    competition: [{ id: "C1", name: "경쟁단지", region: "서울", competition_rate: 20, competition_applicants: 2000, competition_supply: 100 }],
    total: 1, page: 1, page_size: 50,
  }),
}));

function renderPage(params = "") {
  mockSearchParams.mockReturnValue(new URLSearchParams(params));
  return render(
    <TestQueryProvider>
      <MibunyangPage />
    </TestQueryProvider>,
  );
}

describe("미분양 메인 — 초기 상태", () => {
  beforeEach(() => { mockRouter.replace.mockClear(); mockRouter.push.mockClear(); });

  it("페이지 제목이 표시된다", () => {
    renderPage();
    expect(screen.getByText("미분양 현황")).toBeInTheDocument();
  });

  it("지역 미선택 + 미분양 단지 탭이면 안내 메시지가 표시된다", () => {
    // 기본 탭은 분양(전국 조회)이라, 지역 게이트 안내는 apartments 탭에서 확인
    renderPage("tab=apartments");
    expect(screen.getByText("지역을 선택해주세요")).toBeInTheDocument();
  });

  it("기본 탭(분양)은 지역 미선택이어도 안내 없이 조회된다 (전국 조회)", async () => {
    renderPage();
    // 분양 탭은 favorites 처럼 지역 게이트 예외 — 안내 미표시
    expect(screen.queryByText("지역을 선택해주세요")).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText("분양단지").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("지역 셀렉터가 표시된다", () => {
    renderPage();
    expect(screen.getByLabelText("시/도")).toBeInTheDocument();
  });
});

describe("미분양 메인 — 데이터 표시", () => {
  beforeEach(() => { mockRouter.replace.mockClear(); mockRouter.push.mockClear(); });

  it("지역 선택 후 탭이 표시된다 (6개 — 분양 추가)", async () => {
    renderPage("region=서울특별시&tab=apartments&page=1");
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "분양" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /미분양 단지/ })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /미분양만/ })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /지역 통계/ })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /실거래/ })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /즐겨찾기/ })).toBeInTheDocument();
    });
  });

  it("탭 가로 스크롤 페이드 힌트는 클릭/접근성을 막지 않는다 (세션294)", async () => {
    // 모바일 360px 탭 잘림 인지용 우측 페이드. pointer-events-none + aria-hidden 이라
    // 탭 클릭·스크린리더에 영향 0 (탭은 여전히 5개 정상 노출 + 전환 동작).
    const user = userEvent.setup();
    renderPage("region=서울특별시&tab=apartments&page=1");
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /미분양만/ })).toBeInTheDocument();
    });
    // 페이드 오버레이는 aria-hidden(접근성 트리 제외) + pointer-events-none(클릭 통과)
    const fade = document.querySelector('[aria-hidden="true"].pointer-events-none.absolute');
    expect(fade).not.toBeNull();
    // 오버레이 존재에도 탭 전환 정상 동작
    await user.click(screen.getByRole("tab", { name: "미분양만" }));
    expect(mockRouter.replace).toHaveBeenCalled();
  });

  it("아파트 탭에서 데이터가 표시된다", async () => {
    renderPage("region=서울특별시&tab=apartments&page=1");
    // 카드뷰 + 테이블 양쪽 DOM 렌더 (hidden md:block / md:hidden)
    await waitFor(() => {
      expect(screen.getAllByText("테스트단지").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("미분양만 탭으로 전환 시 URL이 업데이트된다", async () => {
    const user = userEvent.setup();
    renderPage("region=서울특별시&tab=apartments&page=1");
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "미분양만" })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("tab", { name: "미분양만" }));
    expect(mockRouter.replace).toHaveBeenCalled();
  });

  it("실거래 탭에서 거래 데이터가 표시된다", async () => {
    renderPage("region=서울특별시&tab=trades&page=1");
    // 카드뷰 + 테이블 양쪽 DOM 렌더 (hidden md:block / md:hidden)
    await waitFor(() => {
      expect(screen.getAllByText("테스트아파트").length).toBeGreaterThanOrEqual(1);
    });
  });
});

describe("미분양 메인 — Radix Tabs 키보드 내비", () => {
  beforeEach(() => { mockRouter.replace.mockClear(); mockRouter.push.mockClear(); });

  it("ArrowRight 키로 다음 탭으로 포커스가 이동한다 (Radix Tabs roving focus)", async () => {
    const user = userEvent.setup();
    renderPage("region=서울특별시&tab=apartments&page=1");
    const firstTab = screen.getByRole("tab", { name: /미분양 단지/ });
    firstTab.focus();
    expect(firstTab).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    // Radix Tabs 의 자동 활성화 = ArrowRight 시 다음 탭 (미분양만) 포커스 + onValueChange 트리거 → URL 갱신
    expect(mockRouter.replace).toHaveBeenCalled();
  });
});

describe("미분양 메인 — 즐겨찾기 탭", () => {
  beforeEach(() => { mockRouter.replace.mockClear(); mockRouter.push.mockClear(); });

  it("지역 미선택 시에도 탭바가 표시된다", () => {
    renderPage();
    expect(screen.getByRole("tab", { name: /즐겨찾기/ })).toBeInTheDocument();
  });

  it("즐겨찾기 탭에서 빈 상태 안내가 표시된다", () => {
    renderPage("tab=favorites");
    expect(screen.getByText("즐겨찾기한 단지가 없습니다")).toBeInTheDocument();
  });

  it("지역 미선택 + 즐겨찾기 탭이면 '지역을 선택해주세요'가 표시되지 않는다", () => {
    renderPage("tab=favorites");
    expect(screen.queryByText("지역을 선택해주세요")).not.toBeInTheDocument();
  });
});

describe("미분양 메인 — 즐겨찾기 일괄 비교", () => {
  const favs = [
    { id: "F1", name: "단지A", region: "서울", added_at: 1000 },
    { id: "F2", name: "단지B", region: "경기", added_at: 2000 },
    { id: "F3", name: "단지C", region: "인천", added_at: 3000 },
    { id: "F4", name: "단지D", region: "부산", added_at: 4000 },
    { id: "F5", name: "단지E", region: "대구", added_at: 5000 },
  ];

  beforeEach(() => {
    mockRouter.replace.mockClear();
    mockRouter.push.mockClear();
    localStorage.setItem("mb_favorites", JSON.stringify(favs));
  });

  afterEach(() => { localStorage.removeItem("mb_favorites"); });

  it("즐겨찾기 목록에 체크박스가 표시된다", () => {
    renderPage("tab=favorites");
    // 전체 선택 + 개별 5개 = 6개 체크박스
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBe(6);
  });

  it("선택 비교 버튼이 비활성화 상태로 표시된다 (0개 선택)", () => {
    renderPage("tab=favorites");
    const btn = screen.getByRole("button", { name: "선택 비교" });
    expect(btn).toBeDisabled();
  });

  it("체크박스 2개 선택 시 선택 비교 버튼이 활성화된다", () => {
    renderPage("tab=favorites");
    const checkboxes = screen.getAllByRole("checkbox");
    // checkboxes[0] = 전체 선택, [1]~[5] = 개별 (added_at 내림차순 정렬)
    fireEvent.click(checkboxes[1]);
    fireEvent.click(checkboxes[2]);
    expect(screen.getByRole("button", { name: "선택 비교" })).not.toBeDisabled();
    expect(screen.getByText("2/4개 선택")).toBeInTheDocument();
  });

  it("최대 4개까지만 선택 가능하다", () => {
    renderPage("tab=favorites");
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]);
    fireEvent.click(checkboxes[2]);
    fireEvent.click(checkboxes[3]);
    fireEvent.click(checkboxes[4]);
    // 5번째 체크박스는 disabled
    expect(checkboxes[5]).toBeDisabled();
    expect(screen.getByText("4/4개 선택")).toBeInTheDocument();
  });

  it("전체 선택 시 최대 4개까지 선택된다", () => {
    renderPage("tab=favorites");
    const allCheckbox = screen.getByLabelText("전체 선택");
    fireEvent.click(allCheckbox);
    expect(screen.getByText("4/4개 선택")).toBeInTheDocument();
  });

  it("선택 비교 클릭 시 compare 페이지로 이동한다", async () => {
    renderPage("tab=favorites");
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[1]); // 정렬 후 첫 번째 (added_at 내림차순: F5)
    fireEvent.click(checkboxes[2]); // 정렬 후 두 번째 (F4)
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "선택 비교" })).not.toBeDisabled();
    });
    mockRouter.push.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "선택 비교" }));
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    const url = mockRouter.push.mock.calls[0][0] as string;
    expect(url).toContain("/mibunyang/compare?ids=");
    expect(url).toContain("F5");
    expect(url).toContain("F4");
  });
});

describe("미분양 메인 — 즐겨찾기 정렬", () => {
  // 정렬 테스트 전용 데이터 (기존 beforeEach와 분리)
  const sortFavs = [
    { id: "S1", name: "다단지", region: "인천", added_at: 3000 },
    { id: "S2", name: "가단지", region: "서울", added_at: 1000 },
    { id: "S3", name: "나단지", region: "경기", added_at: 2000 },
  ];

  beforeEach(() => {
    mockRouter.push.mockClear();
    localStorage.setItem("mb_favorites", JSON.stringify(sortFavs));
  });

  afterEach(() => { localStorage.removeItem("mb_favorites"); });

  // 단지명순 선택 시 가나다순으로 정렬된다
  it("단지명순 선택 시 가나다순 정렬", () => {
    renderPage("tab=favorites");
    const select = screen.getByLabelText("정렬 기준");
    fireEvent.change(select, { target: { value: "name" } });

    const rows = screen.getAllByRole("row");
    // rows[0] = thead, rows[1~3] = tbody
    expect(rows[1].textContent).toContain("가단지");
    expect(rows[2].textContent).toContain("나단지");
    expect(rows[3].textContent).toContain("다단지");
  });

  // region 없는 항목도 지역순 정렬 에러 없이 동작한다
  it("region 없는 항목도 지역순 정렬 에러 없음", () => {
    const mixedFavs = [
      { id: "M1", name: "단지X", added_at: 1000 },
      { id: "M2", name: "단지Y", region: "서울", added_at: 2000 },
      { id: "M3", name: "단지Z", region: "경기", added_at: 3000 },
    ];
    localStorage.setItem("mb_favorites", JSON.stringify(mixedFavs));
    renderPage("tab=favorites");

    const select = screen.getByLabelText("정렬 기준");
    fireEvent.change(select, { target: { value: "region" } });

    // 에러 없이 렌더링되고 3개 행이 표시된다
    const rows = screen.getAllByRole("row");
    expect(rows.length).toBe(4); // thead 1 + tbody 3
  });
});

describe("미분양 메인 — 분양 탭 (세션 314)", () => {
  beforeEach(() => { mockRouter.replace.mockClear(); mockRouter.push.mockClear(); });

  it("분양 탭 진입 시 민간분양 세그먼트 데이터가 표시된다", async () => {
    renderPage("tab=presale&seg=private");
    await waitFor(() => {
      expect(screen.getAllByText("분양단지").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("분양결과 세그먼트는 경쟁률 데이터가 표시된다", async () => {
    renderPage("tab=presale&seg=competition");
    await waitFor(() => {
      expect(screen.getAllByText("경쟁단지").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("세그먼트 전환 시 정렬 리셋 + seg 갱신 (presale↔competition 422 방지)", async () => {
    const user = userEvent.setup();
    renderPage("tab=presale&seg=private&sort_by=units_desc");
    await waitFor(() => {
      // 세그먼트 버튼도 role=tab 이라 exact name 으로 페이지 상위탭 "분양"만 특정
      expect(screen.getByRole("tab", { name: "분양" })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("tab", { name: "분양결과" }));
    const calls = mockRouter.replace.mock.calls;
    const url = calls[calls.length - 1][0] as string;
    expect(url).toContain("seg=competition");
    expect(url).not.toContain("sort_by");
  });
});

describe("미분양 메인 — 에러 처리", () => {
  it("API 에러 시 에러 메시지와 재시도 버튼이 표시된다", async () => {
    const { getMbApartments } = await import("@/lib/api");
    vi.mocked(getMbApartments).mockRejectedValueOnce(new Error("서버 오류"));

    renderPage("region=서울특별시&tab=apartments&page=1");
    await waitFor(() => {
      expect(screen.getByText("데이터를 불러오지 못했습니다.")).toBeInTheDocument();
      expect(screen.getByText("다시 시도")).toBeInTheDocument();
    });
  });
});

describe("미분양 메인 — 탭 전환 시 비호환 sort_by 리셋 (backend mb.py Literal 422 방지)", () => {
  beforeEach(() => { mockRouter.replace.mockClear(); mockRouter.push.mockClear(); });

  async function switchTab(initialParams: string, tabName: string) {
    const user = userEvent.setup();
    renderPage(initialParams);
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: tabName })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("tab", { name: tabName }));
    const calls = mockRouter.replace.mock.calls;
    return calls[calls.length - 1][0] as string;
  }

  it("unsold_desc(단지 전용) 정렬 상태에서 실거래 탭 전환 → sort_by 제거", async () => {
    const url = await switchTab("region=서울특별시&tab=apartments&page=1&sort_by=unsold_desc", "실거래");
    expect(url).toContain("tab=trades");
    expect(url).not.toContain("sort_by");
  });

  it("deal_month_desc(실거래 전용) 정렬 상태에서 미분양 단지 탭 전환 → sort_by 제거", async () => {
    const url = await switchTab("region=서울특별시&tab=trades&page=1&sort_by=deal_month_desc", "미분양 단지");
    expect(url).toContain("tab=apartments");
    expect(url).not.toContain("sort_by");
  });

  it("고르기에 없는 옛 값(unsold_rate_desc)은 실거래 탭으로 따라가지 않는다", async () => {
    const url = await switchTab("region=서울특별시&tab=unsold&page=1&sort_by=unsold_rate_desc", "실거래");
    expect(url).toContain("tab=trades");
    expect(url).not.toContain("sort_by");
  });

  it.each([
    ["unsold_rate_desc", undefined], // 옛 주소 — 고르기 글자가 '기본'이니 실제로도 기본 차례로 부른다
    ["unsold_asc", "unsold_asc"],
  ])("단지 목록 두 탭에 sort_by=%s 로 들어오면 서버에는 %s", async (param, sent) => {
    const { getMbApartments, getMbUnsold } = await import("@/lib/api");
    for (const [tab, api] of [["apartments", getMbApartments], ["unsold", getMbUnsold]] as const) {
      vi.mocked(api).mockClear();
      const { unmount } = renderPage(`region=서울특별시&tab=${tab}&page=1&sort_by=${param}`);
      await waitFor(() => expect(api).toHaveBeenCalled());
      expect(vi.mocked(api).mock.calls.map((c) => c[4])).toEqual([sent]);
      unmount();
    }
  });

  it("실거래 탭의 정렬 값은 단지 목록 고르기에 없어도 거르지 않는다", async () => {
    const { getMbTrades } = await import("@/lib/api");
    vi.mocked(getMbTrades).mockClear();
    renderPage("region=서울특별시&tab=trades&page=1&sort_by=deal_month_asc");
    await waitFor(() => expect(getMbTrades).toHaveBeenCalled());
    expect(vi.mocked(getMbTrades).mock.calls.map((c) => c[5])).toEqual(["deal_month_asc"]);
  });

  it("price_asc(양쪽 공용)는 실거래 탭 전환에도 보존", async () => {
    const url = await switchTab("region=서울특별시&tab=apartments&page=1&sort_by=price_asc", "실거래");
    expect(url).toContain("sort_by=price_asc");
  });

  it("정렬 미사용 탭(즐겨찾기) 전환은 sort_by 보존 — 둘러보고 돌아와도 정렬 유지", async () => {
    const url = await switchTab("region=서울특별시&tab=apartments&page=1&sort_by=unsold_desc", "즐겨찾기");
    expect(url).toContain("tab=favorites");
    expect(url).toContain("sort_by=unsold_desc");
  });
});
