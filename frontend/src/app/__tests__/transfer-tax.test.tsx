/**
 * /tools/transfer-tax 페이지 통합 테스트 — 초기화 버튼 회귀 가드 (세션 268)
 * 실행: npx vitest run src/app/__tests__/transfer-tax.test.tsx
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import TransferTaxToolPage from "../tools/transfer-tax/page";

// CopyButton 이 쓰는 sonner 토스트 모킹 (Toaster 미마운트)
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// 양도일 초기값(todayISO)이 reset 재호출에서도 같은 날짜로 복원되는지 검증하려면 날짜 고정 필요
const todayISO = () => new Date().toISOString().slice(0, 10);

describe("/tools/transfer-tax 페이지", () => {
  it("Hero 제목과 양도가액 입력이 렌더된다", () => {
    render(<TransferTaxToolPage />);
    expect(screen.getByRole("heading", { name: "양도소득세 계산기", level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText("양도가액 (만원)")).toBeInTheDocument();
  });

  /** 초기화 버튼 — 입력값을 마운트 초기값으로 복원 (양도일=todayISO() 재호출, 빈값/고정날짜 금지) */
  it("초기화 버튼 — 양도가액 빈값 복귀 + 양도일은 오늘로 재설정", () => {
    render(<TransferTaxToolPage />);
    const transferAmount = screen.getByLabelText("양도가액 (만원)") as HTMLInputElement;
    const transferDate = screen.getByLabelText("양도일") as HTMLInputElement;
    // 양도일 초기값 = 오늘
    expect(transferDate.value).toBe(todayISO());
    // 값 변경
    fireEvent.change(transferAmount, { target: { value: "150000" } });
    fireEvent.change(transferDate, { target: { value: "2020-01-01" } });
    expect(transferAmount.value).toBe("150000");
    expect(transferDate.value).toBe("2020-01-01");
    // 초기화
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    // 마운트 초기값 복귀: 양도가액 빈값(0) + 양도일은 빈값/고정이 아니라 오늘로 재설정
    expect((screen.getByLabelText("양도가액 (만원)") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("양도일") as HTMLInputElement).value).toBe(todayISO());
    // 입력값 부족 → empty 분기 라벨 재노출
    expect(screen.getByText(/입력값이 부족합니다/)).toBeInTheDocument();
  });
});

// 세션 549 B43·B43-2: 한시배제 모드 옆 글 = 결정 원문 그대로 · 그 뒤 날짜에 강제 적용을 고르면 결과 아래 경고(계산은 그대로).
// 경고는 중과가 실제로 걸리는 다주택·양도시 조정지역에만 · 옆에 「지난 양도분 신고용 — 2026-05-09까지 양도분, 중과 0」 상자가 같이 뜨지 않는다.
describe("/tools/transfer-tax 한시배제 적용 모드 (B43)", () => {
  const WARN_TITLE = "양도일이 한시배제 기간(2026-05-09까지) 뒤입니다";
  const SUSPENDED_TITLE = "한시배제 (지난 양도분 신고용 — 2026-05-09까지 양도분, 중과 0)";

  function fillForcedCase(transferDate: string, multiRegulated = true) {
    render(<TransferTaxToolPage />);
    fireEvent.change(screen.getByLabelText("양도가액 (만원)"), { target: { value: "120000" } });
    fireEvent.change(screen.getByLabelText("취득가액 (만원)"), { target: { value: "50000" } });
    fireEvent.change(screen.getByLabelText("취득일"), { target: { value: "2020-01-01" } });
    fireEvent.change(screen.getByLabelText("양도일"), { target: { value: transferDate } });
    if (multiRegulated) {
      fireEvent.click(screen.getByLabelText("2주택"));
      fireEvent.click(screen.getByLabelText("양도시 조정대상지역 (다주택 중과 적용)"));
    }
    fireEvent.click(screen.getByLabelText("강제 적용 (한시배제 적용, 중과 0)"));
  }

  it("선택지 옆 글(결정 원문) · 옛 D-N 상자 없음", () => {
    render(<TransferTaxToolPage />);
    expect(screen.getByText("(2026-05-09까지 양도분 · 그날까지 계약하고 기한(4~6개월) 안에 판 집 포함)")).toBeInTheDocument();
    expect(screen.getByLabelText("자동 판정 (양도일·보유·조정지역 자동)")).toBeChecked();
    expect(screen.queryByText(/한시배제 D-/)).not.toBeInTheDocument();
  });

  it("다주택·조정 · 양도일 2026-05-10 + 강제 적용 → 경고가 뜨고 「중과 0」 옛 상자는 같이 안 뜬다", () => {
    fillForcedCase("2026-05-10");
    expect(screen.getByText(WARN_TITLE)).toBeInTheDocument();
    expect(screen.queryByText(SUSPENDED_TITLE)).not.toBeInTheDocument();
  });

  it("다주택·조정 · 양도일 2026-05-09(당일) + 강제 적용 → 경고 없음 · 「중과 0」 상자", () => {
    fillForcedCase("2026-05-09");
    expect(screen.getByText(SUSPENDED_TITLE)).toBeInTheDocument();
    expect(screen.queryByText(WARN_TITLE)).not.toBeInTheDocument();
  });

  it("1주택 · 양도일 2026-05-10 + 강제 적용 → 경고 없음(중과가 걸리지 않는 경우)", () => {
    fillForcedCase("2026-05-10", false);
    expect(screen.getByText("산출세액 (지방소득세 별도 약 10%)")).toBeInTheDocument(); // 결과가 그려진 상태
    expect(screen.queryByText(WARN_TITLE)).not.toBeInTheDocument();
  });

  it("양도일 2026-05-10 이라도 자동 판정으로 돌리면 경고가 사라진다", () => {
    fillForcedCase("2026-05-10");
    fireEvent.click(screen.getByLabelText("자동 판정 (양도일·보유·조정지역 자동)"));
    expect(screen.queryByText(WARN_TITLE)).not.toBeInTheDocument();
  });
});
