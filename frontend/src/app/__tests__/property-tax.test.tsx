/**
 * /tools/property-tax 페이지 통합 테스트 — 초기화 버튼 회귀 가드 (세션 268)
 * PR-C: 공시가격 자동입력 picker 가 useQuery 를 쓰므로 TestQueryProvider 래퍼 필수
 * (실앱은 Providers.tsx 의 QueryClientProvider 아래에서 렌더된다).
 * 실행: npx vitest run src/app/__tests__/property-tax.test.tsx
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { ComponentProps, ReactElement } from "react";
import PropertyTaxToolPage from "../tools/property-tax/page";
import PropertyTaxAdvancedFields from "../tools/property-tax/PropertyTaxAdvancedFields";
import PropertyTaxNotices from "../tools/property-tax/PropertyTaxNotices";
import { calculatePropertyTax } from "@/lib/property-tax";
import { TestQueryProvider } from "@/test-setup";

// CopyButton 이 쓰는 sonner 토스트 모킹 (Toaster 미마운트)
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// 계산은 진짜 그대로 두고, 화면이 엔진에 무엇을 넘겼는지만 본다 (세션 568 작년 특례 칸)
vi.mock("@/lib/property-tax", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/property-tax")>();
  return { ...actual, calculatePropertyTax: vi.fn(actual.calculatePropertyTax) };
});

const renderPage = () =>
  render(
    <TestQueryProvider>
      <PropertyTaxToolPage />
    </TestQueryProvider>,
  );

describe("/tools/property-tax 페이지", () => {
  it("Hero 제목과 공시가격 입력이 렌더된다", () => {
    renderPage();
    expect(screen.getByRole("heading", { name: "보유세 계산기 (재산세 + 종부세)", level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText("공시가격 (만원)")).toBeInTheDocument();
  });

  /** 초기화 버튼 — 입력값을 마운트 초기값으로 복원 ('전부 0' 금지, 객체는 {}, union 은 ''/'none') */
  it("초기화 버튼 — 공시가격이 빈값으로 복귀하고 결과 placeholder 재노출", () => {
    renderPage();
    const published = screen.getByLabelText("공시가격 (만원)") as HTMLInputElement;
    fireEvent.change(published, { target: { value: "120000" } });
    expect(published.value).toBe("120000");
    // 입력 시 placeholder 안내 사라짐
    expect(screen.queryByText("공시가격을 입력하세요")).not.toBeInTheDocument();
    // 초기화
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    // 마운트 초기값 복귀: 공시가격 빈값(0) → placeholder 안내 재노출
    expect((screen.getByLabelText("공시가격 (만원)") as HTMLInputElement).value).toBe("");
    expect(screen.getByText("공시가격을 입력하세요")).toBeInTheDocument();
  });

  // 세션 535: 「함께 가진 사람」을 누르면 숫자가 바뀐다(입력 조립 useMemo 의존 목록 가드)
  // 30억 · 1세대1주택 · 지분 50% → 같은 세대 3,793,070원 / 다른 세대 3,017,035원 (엔진 기대값 표와 같은 값)
  it("함께 가진 사람 — 처음 같은 세대 3,793,070원 → 다른 세대 누르면 3,017,035원", () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "300000" } });
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    fireEvent.change(screen.getByLabelText(/공동명의 본인 지분/), { target: { value: "50" } });
    expect((screen.getByLabelText("같은 세대(배우자 등)") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("3,793,070원")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("다른 세대 사람"));
    expect(screen.getByText("3,017,035원")).toBeInTheDocument();
    expect(screen.queryByText("3,793,070원")).not.toBeInTheDocument();
  });

  // 적대검증 🟠1(세션 535): 부부 특례 체크 뒤 「2주택」을 누르면 엔진은 2주택 일반 계산 → 「부부 합계」가 남으면 안 된다
  it("부부 특례 체크 → 「부부 합계」 → 「2주택」 누르면 「부부 합계」 없음 · 「총 부담」", () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "300000" } });
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    fireEvent.click(screen.getByLabelText(/부부 공동명의 1주택자 특례 신청/));
    expect(screen.getByText("부부 합계 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("2주택"));
    expect(screen.queryByText(/부부 합계/)).not.toBeInTheDocument();
    expect(screen.queryByText("부부 공동명의 1주택자 특례 적용 (1인 합산 12억 공제)")).not.toBeInTheDocument();
    expect(screen.getByText("총 부담 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
  });

  // 세션 549 B53(사장님 결정 12-08): 1주택 체크를 풀면 부부 특례 체크도 꺼지고 계산도 특례 없는 값.
  // 다시 1주택을 체크해도 특례는 저절로 켜지지 않는다. 옛 결함 = 체크가 남은 채 「부부 합계」 13,539,600 이 계속 나왔다.
  it("30억 · 1주택 체크 → 부부 특례 체크 → 1주택 체크 풂 → 특례 체크 꺼짐 · 「총 부담」 · 다시 1주택 체크해도 특례 꺼진 채", () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "300000" } });
    const single = screen.getByLabelText(/^1세대1주택자 \(공제 12억/) as HTMLInputElement;
    const spouse = () => screen.getByLabelText(/부부 공동명의 1주택자 특례 신청/) as HTMLInputElement;
    fireEvent.click(single);
    fireEvent.click(spouse());
    expect(spouse().checked).toBe(true);
    expect(screen.getByText("부부 합계 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
    fireEvent.click(single); // 1주택 체크 풂
    expect(spouse().checked).toBe(false);
    expect(screen.queryByText(/부부 합계/)).not.toBeInTheDocument();
    expect(screen.getByText("총 부담 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
    expect(screen.queryByText("13,539,600원")).not.toBeInTheDocument();
    expect(screen.getByText("15,397,200원")).toBeInTheDocument(); // 특례 없는 30억 · 1주택 체크 없음 값(엔진 같은 입력 합계)
    fireEvent.click(single); // 다시 1주택 체크
    expect(single.checked).toBe(true);
    expect(spouse().checked).toBe(false);
    expect(screen.queryByText(/부부 합계/)).not.toBeInTheDocument();
  });

  // 적대검증 🟡3(세션 535): 1주택 체크를 안 하면 「함께 가진 사람」 칸이 없으니 결과 요약 줄에도 안 적는다
  it("1주택 체크 안 함 + 지분 50 → 요약 줄은 「공동명의 본인 지분: 50%」뿐", () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "300000" } });
    fireEvent.change(screen.getByLabelText(/공동명의 본인 지분/), { target: { value: "50" } });
    expect(screen.getByText("공동명의 본인 지분: 50%")).toBeInTheDocument();
    expect(screen.queryByText(/함께 가진 사람/)).not.toBeInTheDocument();
  });

  // 세션 549 검사관 M8: 만원 칸 → 원 환산이 엔진까지 맞게 가는지 (기대값 = 엔진 시험 property-tax-cap 표와 같은 값)
  it("작년 공시가격 140000(만원) → 15억 1주택 재산세 2,070,000원 → 2,025,000원 (과세표준상한)", () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "150000" } });
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    expect(screen.getAllByText("2,070,000원").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("작년 공시가격 (만원, 선택)"), { target: { value: "140000" } });
    expect(screen.getAllByText("2,025,000원").length).toBeGreaterThan(0);
    expect(screen.queryByText("2,070,000원")).not.toBeInTheDocument();
  });

  // 세션 568: 「작년 공시가격」 한 칸으로 재산세+종부세 1.5배 상한까지 — 옛 「전년도 종부세+농특세 합계」 칸은 없앴다
  it("작년 공시가격 140000(만원) → 18억 1주택 합계 3,682,800원 · 1.5배 문구 · 옛 종부세 칸 없음 · 초기화하면 사라짐", () => {
    renderPage();
    const fill = () => {
      fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "180000" } });
      fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    };
    const capLine = () => screen.queryByText(/재산세와 종부세를 더한 세금이 작년의 1\.5배를 넘어/);
    fill();
    expect(screen.queryByLabelText(/전년도 종부세/)).not.toBeInTheDocument();
    expect(capLine()).not.toBeInTheDocument();
    expect(screen.getByText("⚠ 재산세 + 종부세 세부담 상한 150% 미반영 (작년 공시가격 미입력)")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("작년 공시가격 (만원, 선택)"), { target: { value: "140000" } });
    expect(capLine()).toBeInTheDocument();
    expect(screen.getByText("3,682,800원")).toBeInTheDocument();
    expect(screen.getByText("✓ 재산세 + 종부세 세부담 상한 150% 자동 반영")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    fill();
    expect(capLine()).not.toBeInTheDocument();
  });

  // 세션 549 B50-2: 작년 재산세액 20(만원) = 200,000원 → 5억 1주택 260,000원이 옛 상한 110% 인 220,000원으로 (2028년까지)
  it("작년 재산세액 20(만원) → 5억 1주택 재산세 260,000원 → 220,000원 (옛 세부담상한 · 과세연도 2026)", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T00:00:00+09:00"));
    try {
      renderPage();
      fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "50000" } });
      fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
      expect(screen.getAllByText("260,000원").length).toBeGreaterThan(0);
      expect(screen.getByText("⚠ 옛 재산세 세부담상한 미반영 (작년 재산세액 미입력)")).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("작년 재산세액 (만원, 선택)"), { target: { value: "20" } });
      expect(screen.getAllByText("220,000원").length).toBeGreaterThan(0);
      expect(screen.queryByText("260,000원")).not.toBeInTheDocument();
      expect(screen.getByText("✓ 옛 재산세 세부담상한 자동 반영")).toBeInTheDocument();
      // 재산세 상한만 걸렸으니 종부세 150% 줄은 없다 (검사관 🟠1)
      expect(screen.queryByText(/작년의 1\.5배를 넘어/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  // 세션 549 검사관 🔴1: 부부 공동명의 특례면 엔진이 집 전체(지분 1)로 계산 → 작년 재산세액도 두 분 합계로 받는다
  it("부부 특례 켜면 작년 재산세액 도움말이 「두 분 합계(집 전체)」 · 5억 · 작년 합계 20(만원) → 220,000원", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T00:00:00+09:00"));
    try {
      renderPage();
      fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "50000" } });
      fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
      expect(screen.getByText(/공동명의면 내 몫을 넣으세요/)).toBeInTheDocument();
      fireEvent.click(screen.getByLabelText(/부부 공동명의 1주택자 특례 신청/));
      expect(screen.getByText("두 분 작년 재산세 합계(집 전체)")).toBeInTheDocument();
      expect(screen.queryByText(/공동명의면 내 몫을 넣으세요/)).not.toBeInTheDocument();
      const field = screen.getByLabelText("작년 재산세액 (만원, 선택)") as HTMLInputElement;
      expect(field.placeholder).toContain("두 분 작년 7월·9월 고지서");
      fireEvent.change(field, { target: { value: "20" } });
      expect(screen.getAllByText("220,000원").length).toBeGreaterThan(0);
      expect(screen.queryByText("260,000원")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  // 세션 549 4차(적대 변이 A·B): 특례 체크가 남아 있어도 2주택·법인이면 엔진은 특례를 안 쓴다 → 칸 글도 「내 몫」으로
  // 5억 · 작년 20(만원): 법인 = 570,000 → 본문 150% 300,000원
  // 2주택은 세션 569 부터 이 칸 대신 집마다 한 줄(글이 다름) → PropertyTaxHomeRows.test.tsx 「부부 특례 체크한 채 2주택」
  it.each([
    ["법인 보유 체크", () => fireEvent.click(screen.getByLabelText(/법인이 가진 집/)), "300,000원"],
  ] as const)("부부 특례 체크한 채 %s → 칸 글이 「내 몫」으로 돌아옴", (_name, act, total) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T00:00:00+09:00"));
    try {
      renderPage();
      fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "50000" } });
      fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
      fireEvent.click(screen.getByLabelText(/부부 공동명의 1주택자 특례 신청/));
      expect(screen.getByText("두 분 작년 재산세 합계(집 전체)")).toBeInTheDocument();
      act();
      expect(screen.getByText(/공동명의면 내 몫을 넣으세요/)).toBeInTheDocument();
      expect(screen.queryByText("두 분 작년 재산세 합계(집 전체)")).not.toBeInTheDocument();
      const field = screen.getByLabelText("작년 재산세액 (만원, 선택)") as HTMLInputElement;
      expect(field.placeholder).toContain("공동명의면 내 몫");
      fireEvent.change(field, { target: { value: "20" } });
      expect(screen.getAllByText(total).length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  // 세션 549 4차(적대 변이 F): 7월 한 번에 낸 경우(지방세법 §115① 3호 단서 — 20만원 이하) 안내가 빠지지 않게
  it("작년 재산세액 도움말에 「20만원 이하라 7월에 한 번에 냈으면 그 금액」", () => {
    renderPage();
    expect(screen.getByText(/20만원 이하라 7월에 한 번에 냈으면 그 금액/)).toBeInTheDocument();
  });

  // 검사관 M3a: 화면이 과세연도(오늘 연도)를 엔진에 넘기는지 — 2029년이면 옛 상한이 꺼진다
  it("가짜 시계 2029년 → 작년 재산세액을 넣어도 260,000원 그대로 · 옛 상한 안내 없음", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2029-06-01T00:00:00+09:00"));
    try {
      renderPage();
      fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "50000" } });
      fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
      fireEvent.change(screen.getByLabelText("작년 재산세액 (만원, 선택)"), { target: { value: "20" } });
      expect(screen.getAllByText("260,000원").length).toBeGreaterThan(0);
      expect(screen.queryByText("220,000원")).not.toBeInTheDocument();
      expect(screen.queryByText(/옛 재산세 세부담상한/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  // 세션 568: 「작년엔 1주택 특례세율로 냈어요」 칸 — 사례 1(5.5억 · 작년 30만원): 330,000원 → 체크 462,000원 (시행령 §118 3호)
  describe("작년 1주택 특례 칸", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-06-01T00:00:00+09:00"));
    });
    afterEach(() => { vi.useRealTimers(); });
    const BOX_LABEL = /^작년엔 1주택 특례세율로 냈어요/;
    const box = () => screen.queryByLabelText(BOX_LABEL) as HTMLInputElement | null;
    const clickBox = () => fireEvent.click(screen.getByLabelText(BOX_LABEL));
    const setPrice = (v: string) => fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: v } });
    const fillCase1 = () => {
      renderPage();
      setPrice("55000");
      fireEvent.change(screen.getByLabelText("작년 재산세액 (만원, 선택)"), { target: { value: "30" } });
    };
    const has = (won: string) => expect(screen.getAllByText(won).length).toBeGreaterThan(0);
    const RECALC_TITLE = "✓ 작년 재산세를 일반세율로 다시 계산해 세부담상한에 반영";

    it("체크하면 330,000원 → 462,000원 · 안내에 300,000원 → 420,000원 · 풀면 되돌아온다", () => {
      fillCase1();
      expect(box()?.checked).toBe(false);
      has("330,000원");
      expect(screen.queryByText(RECALC_TITLE)).not.toBeInTheDocument();
      clickBox();
      has("462,000원");
      expect(screen.getByText(RECALC_TITLE)).toBeInTheDocument();
      expect(screen.getByText(/^작년 세금 300,000원을 일반세율로 다시 계산하면 420,000원입니다\. 지방세법 시행령 §118 3호/)).toBeInTheDocument();
      clickBox();
      has("330,000원");
    });

    it("작년 재산세액을 비우면 칸이 없다 · 공시 9억까지 보이고 9억 초과면 없다", () => {
      renderPage();
      setPrice("55000");
      expect(box()).toBeNull();
      fireEvent.change(screen.getByLabelText("작년 재산세액 (만원, 선택)"), { target: { value: "30" } });
      expect(box()).not.toBeNull();
      setPrice("90000");
      expect(box()).not.toBeNull();
      setPrice("90001");
      expect(box()).toBeNull();
    });

    // 체크한 뒤 칸이 사라지면 옛 체크가 계산에 남지 않는다 — 엔진도 같은 경우를 막으므로 숫자만으로는 안 갈린다 → 넘긴 값을 본다
    // 9.5억: 일반 1,650,000 · 상한 30만 × 130% = 390,000 (4호 — 고지서 세액 그대로)
    // 1주택 체크: 5.5억 특례 304,000(올해도 특례 · 상한 330,000 아래) · 법인: 30만 × 150% = 450,000
    it.each([
      ["1주택 체크", () => fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/)), "304,000원"],
      ["법인 보유 체크", () => fireEvent.click(screen.getByLabelText(/법인이 가진 집/)), "450,000원"],
      ["공시가격 9.5억", () => setPrice("95000"), "390,000원"],
    ] as const)("체크한 뒤 %s → 칸이 사라지고 다시 계산 안내도 없다", (_name, act, total) => {
      fillCase1();
      clickBox();
      const sent = () => vi.mocked(calculatePropertyTax).mock.lastCall?.[0].prevYearSingleRate;
      expect(sent()).toBe(true);
      act();
      expect(sent()).toBe(false);
      expect(box()).toBeNull();
      has(total);
      expect(screen.queryByText(RECALC_TITLE)).not.toBeInTheDocument();
    });

    it("1주택 체크가 남은 채 2주택으로 바꾸면(올해 특례 아님) 칸이 보인다", () => {
      fillCase1();
      fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
      expect(box()).toBeNull();
      fireEvent.click(screen.getByLabelText("2주택"));
      expect(box()).not.toBeNull();
    });

    it("초기화하면 체크도 풀린다", () => {
      fillCase1();
      clickBox();
      fireEvent.click(screen.getByRole("button", { name: "초기화" }));
      setPrice("55000");
      fireEvent.change(screen.getByLabelText("작년 재산세액 (만원, 선택)"), { target: { value: "30" } });
      expect(box()?.checked).toBe(false);
      has("330,000원");
    });
  });

  // 세션 549 검사관 M9: 초기화가 작년 칸 둘(공시가격·재산세액)을 비우는지
  it("초기화 버튼 — 작년 공시가격·작년 재산세액 칸도 빈값으로", () => {
    renderPage();
    const labels = ["작년 공시가격 (만원, 선택)", "작년 재산세액 (만원, 선택)"];
    fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "50000" } });
    for (const l of labels) fireEvent.change(screen.getByLabelText(l), { target: { value: "30" } });
    for (const l of labels) expect((screen.getByLabelText(l) as HTMLInputElement).value).toBe("30");
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    for (const l of labels) expect((screen.getByLabelText(l) as HTMLInputElement).value).toBe("");
  });
});

// 세션 535: 「함께 가진 사람」 칸 — 보이는 조건 · 처음 값 · 누르면 콜백 · 같은 세대면 5종 특례 칸 꺼짐
describe("PropertyTaxAdvancedFields — 함께 가진 사람", () => {
  const noop = () => {};
  const baseProps: ComponentProps<typeof PropertyTaxAdvancedFields> = {
    houses: 1, ownershipPercent: 50, coOwnerType: "same-household",
    isCorporation: false, isSingleHouseEligible: true, isSpouseJointSingleHouse: false,
    corporationGeneralRateCategory: "", specialHouses: {}, specialHousesRateApply: {}, isReligiousSpecial: false,
    holdPeriodSpecialMode: "none", originalAcquisitionYear: 0,
    onOwnershipPercentChange: noop, onCoOwnerTypeChange: noop, onIsCorporationChange: noop,
    onIsSpouseJointSingleHouseChange: noop, onCorporationGeneralRateCategoryChange: noop, onSpecialHouseEntryChange: noop,
    onInheritedWithin5YearsChange: noop,
    onRateApplyEntryChange: noop, onIsReligiousSpecialChange: noop, onHoldPeriodSpecialModeChange: noop,
    onOriginalAcquisitionYearChange: noop,
  };
  const legend = () => screen.queryByText("함께 가진 사람", { selector: "legend" });

  it("지분 50 · 1주택 · 1세대1주택 체크 → 칸이 보이고 처음 값은 같은 세대 · 설명 글", () => {
    render(<PropertyTaxAdvancedFields {...baseProps} />);
    expect(legend()).toBeInTheDocument();
    expect((screen.getByLabelText("같은 세대(배우자 등)") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("다른 세대 사람") as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(/배우자는 따로 살아도 같은 세대로 봅니다\./)).toBeInTheDocument();
  });

  it("조건 하나라도 어긋나면 칸이 없다 (지분 0·100 · 1주택 체크 안 함 · 2주택 · 법인 · 부부 특례)", () => {
    const off: Partial<ComponentProps<typeof PropertyTaxAdvancedFields>>[] = [
      { ownershipPercent: 0 }, { ownershipPercent: 100 }, { isSingleHouseEligible: false },
      { houses: 2 }, { isCorporation: true }, { isSpouseJointSingleHouse: true },
    ];
    for (const o of off) {
      const { unmount } = render(<PropertyTaxAdvancedFields {...baseProps} {...o} />);
      expect(legend()).not.toBeInTheDocument();
      unmount();
    }
  });

  it("「다른 세대 사람」 글자를 누르면 콜백에 other-household", () => {
    const onCoOwnerTypeChange = vi.fn();
    render(<PropertyTaxAdvancedFields {...baseProps} onCoOwnerTypeChange={onCoOwnerTypeChange} />);
    fireEvent.click(screen.getByText("다른 세대 사람"));
    expect(onCoOwnerTypeChange).toHaveBeenCalledWith("other-household");
  });

  it("같은 세대 공유면 5종 특례주택 칸이 꺼지고, 다른 세대면 켜진다", () => {
    const { unmount } = render(<PropertyTaxAdvancedFields {...baseProps} />);
    expect(screen.getByLabelText("① 일시적2주택 (신규주택) 채수")).toBeDisabled();
    unmount();
    render(<PropertyTaxAdvancedFields {...baseProps} coOwnerType="other-household" />);
    expect(screen.getByLabelText("① 일시적2주택 (신규주택) 채수")).toBeEnabled();
  });

  // 적대검증 🟡4(세션 535): 5종 칸이 꺼진 까닭이 같은 세대 공유면 그 까닭을, 그 밖(법인·1주택 체크 안 함)이면 켜는 조건을 적는다
  it("5종 칸 설명 — 같은 세대로 꺼지면 그 까닭 · 법인·1주택 체크 안 함이면 켜는 조건", () => {
    const sameText = "같은 세대가 함께 가진 집은 이 특례 대상이 아닙니다";
    const oldText = "1주택이고 1세대 1주택자일 때 넣을 수 있습니다(법인 제외).";
    const { unmount } = render(<PropertyTaxAdvancedFields {...baseProps} />);
    expect(screen.getByText(sameText)).toBeInTheDocument();
    expect(screen.queryByText(oldText)).not.toBeInTheDocument();
    unmount();
    for (const o of [{ isCorporation: true }, { isSingleHouseEligible: false }]) {
      const r = render(<PropertyTaxAdvancedFields {...baseProps} {...o} />);
      expect(screen.getByText(oldText)).toBeInTheDocument();
      expect(screen.queryByText(sameText)).not.toBeInTheDocument();
      r.unmount();
    }
  });

  it("5종 칸이 켜졌을 때 설명 — 「12억원 공제와 세액공제(최대 80%)」", () => {
    render(<PropertyTaxAdvancedFields {...baseProps} coOwnerType="other-household" />);
    expect(screen.getByText(/12억원 공제와 세액공제\(최대 80%\)를 적용합니다/)).toBeInTheDocument();
  });

  it("부부 특례 체크 글 — 「세액공제 최대 80%」", () => {
    render(<PropertyTaxAdvancedFields {...baseProps} />);
    expect(screen.getByText(/1인 합산 12억 공제 \+ 세액공제 최대 80%/)).toBeInTheDocument();
  });
});

// 세션 603: 특례주택 취득 기한(조세특례제한법 2027-01-01 시행 판) — ④ 제71조의2 = 2029.12.31 · ⑤ 제98조의9 = 2027.12.31
// 입력 칸 설명과 결과 안내는 shared-texts.ts 한 글(세션 604 에 쉬운 말로 바꿈), 블로그 표는 따로 적혀 있어 기대하는 꼴이 다르다
describe("5종 특례주택 취득 기한 글", () => {
  const textOf = (ui: ReactElement) => render(ui).container.textContent ?? "";
  it.each<[string, () => string]>([
    ["입력 칸 설명", () => textOf(<TestQueryProvider><PropertyTaxToolPage /></TestQueryProvider>)],
    ["결과 안내", () => textOf(<PropertyTaxNotices notes={["special-houses-applied"]} />)],
  ])("%s — ④ 2029년 12월 31일 · ⑤ 2027년 12월 31일 · 옛 기한 없음", (_name, read) => {
    const text = read();
    const four = text.split("④ 인구감소지역 집: ")[1].split("④ 인구감소관심지역 집: ")[0];
    const five = text.split("⑤ 준공 후 미분양 집: ")[1].split("시·군·구청장 확인")[0];
    expect(four).toContain("2024년 1월 4일~2029년 12월 31일에 산 집.");
    expect(five).toContain("2024년 1월 10일~2027년 12월 31일에 산 ");
    expect(four + five).not.toMatch(/2026년 12월 31일|2024~2026/);
  });

  it("블로그 표 — ④ 2029.12.31 · ⑤ 2027.12.31 · 옛 기한 없음", () => {
    const text = readFileSync(resolve(process.cwd(), "src/content/blog/property-tax-guide.mdx"), "utf-8").replaceAll("**", "");
    const four = text.split("④ 인구감소지역주택")[1].split("⑤ 준공후미분양주택")[0];
    const five = text.split("⑤ 준공후미분양주택")[1].split("시·군·구청장 확인")[0];
    expect(four).toContain("2024.1.4~2029.12.31 취득(2027.1.1 시행 개정으로 3년 연장)");
    expect(five).toContain("2024.1.10~2027.12.31 취득(2027.1.1 시행 개정으로 1년 연장)");
    expect(four + five).not.toMatch(/2026\.12\.31|2024~2026/);
  });
});
