/**
 * /tools/property-tax 페이지 통합 테스트 — 초기화 버튼 회귀 가드 (세션 268)
 * PR-C: 공시가격 자동입력 picker 가 useQuery 를 쓰므로 TestQueryProvider 래퍼 필수
 * (실앱은 Providers.tsx 의 QueryClientProvider 아래에서 렌더된다).
 * 실행: npx vitest run src/app/__tests__/property-tax.test.tsx
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { ComponentProps } from "react";
import PropertyTaxToolPage from "../tools/property-tax/page";
import PropertyTaxAdvancedFields from "../tools/property-tax/PropertyTaxAdvancedFields";
import { TestQueryProvider } from "@/test-setup";

// CopyButton 이 쓰는 sonner 토스트 모킹 (Toaster 미마운트)
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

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

  // 적대검증 🟡3(세션 535): 1주택 체크를 안 하면 「함께 가진 사람」 칸이 없으니 결과 요약 줄에도 안 적는다
  it("1주택 체크 안 함 + 지분 50 → 요약 줄은 「공동명의 본인 지분: 50%」뿐", () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("공시가격 (만원)"), { target: { value: "300000" } });
    fireEvent.change(screen.getByLabelText(/공동명의 본인 지분/), { target: { value: "50" } });
    expect(screen.getByText("공동명의 본인 지분: 50%")).toBeInTheDocument();
    expect(screen.queryByText(/함께 가진 사람/)).not.toBeInTheDocument();
  });
});

// 세션 535: 「함께 가진 사람」 칸 — 보이는 조건 · 처음 값 · 누르면 콜백 · 같은 세대면 5종 특례 칸 꺼짐
describe("PropertyTaxAdvancedFields — 함께 가진 사람", () => {
  const noop = () => {};
  const baseProps: ComponentProps<typeof PropertyTaxAdvancedFields> = {
    houses: 1, excludedHouses: 0, ownershipPercent: 50, coOwnerType: "same-household",
    isCorporation: false, isSingleHouseEligible: true, isSpouseJointSingleHouse: false,
    corporationGeneralRateCategory: "", specialHouses: {}, specialHousesRateApply: {}, isReligiousSpecial: false,
    holdPeriodSpecialMode: "none", originalAcquisitionYear: 0,
    onExcludedHousesChange: noop, onOwnershipPercentChange: noop, onCoOwnerTypeChange: noop, onIsCorporationChange: noop,
    onIsSpouseJointSingleHouseChange: noop, onCorporationGeneralRateCategoryChange: noop, onSpecialHouseEntryChange: noop,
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

  // 적대검증 🟡4(세션 535): 5종 칸이 꺼진 까닭이 같은 세대 공유면 그 까닭을, 그 밖(법인·1주택 체크 안 함)이면 옛 글 그대로
  it("5종 칸 설명 — 같은 세대로 꺼지면 새 글 · 법인·1주택 체크 안 함이면 옛 글", () => {
    const sameText = "같은 세대가 함께 가진 집은 이 특례 대상이 아닙니다";
    const oldText = "1주택 + 1세대1주택자 자격 충족 + 비법인 시만 활성화 (PDF #12 거주자 1주택 전제)";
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

  it("5종 칸이 켜졌을 때 설명 — 「세액공제 최대 80% (안분)」", () => {
    render(<PropertyTaxAdvancedFields {...baseProps} coOwnerType="other-household" />);
    expect(screen.getByText(/신청 시 12억 공제 \+ 세액공제 최대 80% \(안분\)/)).toBeInTheDocument();
  });

  it("부부 특례 체크 글 — 「세액공제 최대 80%」", () => {
    render(<PropertyTaxAdvancedFields {...baseProps} />);
    expect(screen.getByText(/1인 합산 12억 공제 \+ 세액공제 최대 80%/)).toBeInTheDocument();
  });
});
