/**
 * 회원가입 페이지 회귀 가드 (PR 7b-1 신규)
 * - 폼 렌더링
 * - 약관 미동의 시 가입 버튼 disabled
 * - 가입 성공 시 EmptyState ("가입 신청이 접수되었습니다") 표시
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockSignUp = vi.fn();

vi.mock("@/lib/supabase", () => ({
  createClient: () => ({
    auth: {
      signUp: mockSignUp,
    },
  }),
}));

const { markSignup } = vi.hoisted(() => ({ markSignup: vi.fn() }));
vi.mock("@/lib/visit-stats/goals", () => ({ markSignup }));

import SignupPage from "../(auth)/signup/page";

describe("SignupPage", () => {
  beforeEach(() => {
    mockSignUp.mockReset();
  });

  it("이메일·비밀번호·확인 input 과 약관 체크박스 + 가입 버튼이 렌더", () => {
    render(<SignupPage />);
    expect(screen.getByLabelText("이메일")).toBeInTheDocument();
    expect(screen.getByLabelText("비밀번호")).toBeInTheDocument();
    expect(screen.getByLabelText("비밀번호 확인")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "가입 신청" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/중개사 인증|매물|엑셀/);
  });

  it("약관 미동의 시 가입 버튼 disabled (data validation)", () => {
    render(<SignupPage />);
    const btn = screen.getByRole("button", { name: "가입 신청" });
    expect(btn).toBeDisabled();
  });

  it("가입 성공 시 EmptyState '가입 신청이 접수되었습니다' 표시", async () => {
    mockSignUp.mockResolvedValueOnce({ error: null });
    render(<SignupPage />);
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "test@example.com" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "Strong1!@#" } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: "Strong1!@#" } });
    // 약관 체크박스 (Radix Checkbox = role="checkbox" 첫 번째)
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]); // agreeTerms
    const btn = screen.getByRole("button", { name: "가입 신청" });
    expect(btn).not.toBeDisabled();
    fireEvent.click(btn);
    await waitFor(() => {
      expect(screen.getByText("가입 신청이 접수되었습니다")).toBeInTheDocument();
    });
    // 가입하면 실제로 되는 것만 — 없어진 중개사 인증·매물·엑셀을 약속하지 않는다(세션 583)
    expect(screen.getByText(/로그인한 채로 의견을 보내면 답장을 가입한 이메일로 받습니다/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/중개사 인증|매물|엑셀/);
  });

  it("가입이 받아들여졌을 때만 방문 통계의 가입 표시를 남긴다", async () => {
    render(<SignupPage />);
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "test@example.com" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "Strong1!@#" } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: "Strong1!@#" } });
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    markSignup.mockClear();
    mockSignUp.mockResolvedValueOnce({ error: { message: "User already registered" } });
    fireEvent.click(screen.getByRole("button", { name: "가입 신청" }));
    expect(await screen.findByText("이미 등록된 이메일입니다.")).toBeInTheDocument();
    expect(markSignup).not.toHaveBeenCalled();
    mockSignUp.mockResolvedValueOnce({ error: null });
    fireEvent.click(screen.getByRole("button", { name: "가입 신청" }));
    expect(await screen.findByText("가입 신청이 접수되었습니다")).toBeInTheDocument();
    expect(markSignup.mock.calls).toEqual([[]]);
  });

  it("마케팅 동의 체크 시 signUp options.data.agree_marketing=true 전달", async () => {
    mockSignUp.mockResolvedValueOnce({ error: null });
    render(<SignupPage />);
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "mk@example.com" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "Strong1!@#" } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: "Strong1!@#" } });
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]); // agreeTerms (필수)
    fireEvent.click(checkboxes[1]); // agreeMarketing (선택)
    fireEvent.click(screen.getByRole("button", { name: "가입 신청" }));
    await waitFor(() => {
      expect(mockSignUp).toHaveBeenCalledWith(
        expect.objectContaining({
          options: { data: { agree_marketing: true } },
        }),
      );
    });
  });

  it("마케팅 미동의 시 signUp options.data.agree_marketing=false 전달", async () => {
    mockSignUp.mockResolvedValueOnce({ error: null });
    render(<SignupPage />);
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "nomk@example.com" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "Strong1!@#" } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: "Strong1!@#" } });
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]); // agreeTerms 만 (마케팅 미체크)
    fireEvent.click(screen.getByRole("button", { name: "가입 신청" }));
    await waitFor(() => {
      expect(mockSignUp).toHaveBeenCalledWith(
        expect.objectContaining({
          options: { data: { agree_marketing: false } },
        }),
      );
    });
  });

  // 규칙을 공용 함수로 뺐다(세션 569) — 화면 글자와 막는 차례가 그대로인지
  it.each([
    ["Strong1!@#", "Strong1!@", "비밀번호가 일치하지 않습니다."],
    ["St1!", "St1!", "비밀번호는 8자 이상이어야 합니다."],
    ["strongpw!@#", "strongpw!@#", "비밀번호는 영문, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
  ])("규칙에 어긋난 비밀번호(%s)는 가입을 보내지 않고 알린다", (password, confirm, text) => {
    render(<SignupPage />);
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "test@example.com" } });
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: password } });
    fireEvent.change(screen.getByLabelText("비밀번호 확인"), { target: { value: confirm } });
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: "가입 신청" }));
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("비밀번호를 적으면 강도 글자가 보인다", () => {
    render(<SignupPage />);
    expect(screen.queryByText(/비밀번호 강도/)).toBeNull();
    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "Strong1!@#" } });
    expect(screen.getByText("비밀번호 강도: 매우 강함")).toBeInTheDocument();
  });
});
