/**
 * 비밀번호 재설정 페이지 회귀 가드 (PR 7b-1 신규)
 * - 폼 렌더링
 * - 발송 성공 시 EmptyState ("재설정 링크 발송 요청 완료") + footnote 표시
 * - 돌아올 주소 = /reset-password
 * - 요청 실패는 오류 code 로 알아보고 우리말로만
 */
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const mockReset = vi.fn();
let session: { access_token: string } | null = null;

vi.mock("@/lib/supabase", () => ({
  createClient: () => ({
    auth: {
      resetPasswordForEmail: mockReset,
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  }),
}));

import ForgotPasswordPage from "../(auth)/forgot-password/page";

/** 이메일을 적고 보내기를 누른다 */
async function request() {
  render(<ForgotPasswordPage />);
  fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "test@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "재설정 링크 보내기" }));
  await waitFor(() => expect(mockReset).toHaveBeenCalledTimes(1));
}

describe("ForgotPasswordPage", () => {
  beforeEach(() => {
    mockReset.mockReset();
    session = null;
  });

  it("이메일 input 과 재설정 링크 버튼이 렌더", () => {
    render(<ForgotPasswordPage />);
    expect(screen.getByLabelText("이메일")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "재설정 링크 보내기" })).toBeInTheDocument();
  });

  it("발송 성공 시 EmptyState 와 보안 footnote 표시", async () => {
    mockReset.mockResolvedValueOnce({ error: null });
    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "test@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "재설정 링크 보내기" }));
    await waitFor(() => {
      expect(screen.getByText("재설정 링크를 보냈어요")).toBeInTheDocument();
    });
    // 보안 footnote (정직성 카피)
    expect(
      screen.getByText(/등록된 이메일이면 메일이 도착합니다/),
    ).toBeInTheDocument();
  });

  it("메일 링크가 돌아올 주소는 새 비밀번호 화면이고, 같은 브라우저에서 열라고 알린다", async () => {
    mockReset.mockResolvedValueOnce({ error: null });
    await request();
    expect(mockReset).toHaveBeenCalledWith("test@example.com", {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    expect(await screen.findByText(/이 기기, 이 브라우저에서 열어 주세요/)).toBeInTheDocument();
  });

  // 로그인한 사람이 /login 을 누르면 proxy 가 첫 화면으로 보낸다 — 단추 글이 실제 가는 곳과 같아야 한다
  it.each([
    ["로그인 안 한 사람", null, "로그인으로 돌아가기", "/login"],
    ["로그인한 사람", { access_token: "t" }, "첫 화면으로 돌아가기", "/"],
  ])("%s의 돌아가기 단추는 보내기 전·뒤 모두 가는 곳과 글이 맞다", async (_who, who, name, href) => {
    session = who;
    mockReset.mockResolvedValueOnce({ error: null });
    render(<ForgotPasswordPage />);
    expect(await screen.findByRole("link", { name })).toHaveAttribute("href", href);
    fireEvent.change(screen.getByLabelText("이메일"), { target: { value: "test@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "재설정 링크 보내기" }));
    await screen.findByText("재설정 링크를 보냈어요");
    expect(await screen.findByRole("link", { name })).toHaveAttribute("href", href);
  });

  // 느린 휴대폰에서는 화면이 준비되기 전에 이메일을 먼저 적는다(아이폰 엔진 실측: 로그인 확인이 끝날 때 10번 다 지워졌다)
  it("화면이 준비되기 전에 적은 이메일이 지워지지 않고 그대로 보내진다", async () => {
    session = { access_token: "t" };
    mockReset.mockResolvedValueOnce({ error: null });
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(<ForgotPasswordPage />);
    container.querySelector("input")!.value = "early@example.com";

    render(<ForgotPasswordPage />, { container, hydrate: true });
    await screen.findByRole("link", { name: "첫 화면으로 돌아가기" });
    expect(screen.getByLabelText("이메일")).toHaveValue("early@example.com");
    fireEvent.click(screen.getByRole("button", { name: "재설정 링크 보내기" }));
    expect(await screen.findByText(/early@example\.com로 메일을 보냈을/)).toBeInTheDocument();
    expect(mockReset).toHaveBeenCalledWith("early@example.com", expect.anything());
  });

  // 서버는 남은 초를 그때그때 적어 보낸다(「after 37 seconds」) — 글자가 아니라 code 로 알아봐야 한다
  it.each([
    ["over_email_send_rate_limit", "For security purposes, you can only request this after 37 seconds.", /1분쯤 뒤에 다시 시도해 주세요\. 계속 안 되면 한 시간쯤 뒤에 해 주세요\./],
    ["over_request_rate_limit", "Request rate limit reached", /몇 분 뒤에 다시/],
    ["email_address_invalid", "Email address \"a@b\" is invalid", /이메일 주소를 다시 확인/],
    ["unexpected_failure", "Error sending recovery email", /발송에 실패했습니다/],
  ])("요청 실패(%s)를 우리말로만 보여 준다", async (code, message, expected) => {
    mockReset.mockResolvedValueOnce({ error: { code, message } });
    await request();
    expect(await screen.findByText(expected)).toBeInTheDocument();
    expect(screen.queryByText(message)).toBeNull();
  });
});
