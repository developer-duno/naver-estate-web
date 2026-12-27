/**
 * LockedDataCard + isAuthGateError 테스트 (B2 게이트 단계3, 세션 313)
 * 실행: npx vitest run src/components/ui/__tests__/locked-data-card.test.tsx
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import LockedDataCard, { isAuthGateError, lockReasonOf } from "@/components/ui/locked-data-card";
import { ApiError } from "@/lib/api/core";

// 로그인 링크에 돌아올 주소를 붙인다(세션 481 보완 F9) — 지금 화면 주소를 고정
const nav = vi.hoisted(() => ({ pathname: "/complex/6139" as string | null }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

describe("isAuthGateError", () => {
  it("ApiError 403 → true", () => {
    expect(isAuthGateError(new ApiError("forbidden", 403))).toBe(true);
  });
  it("ApiError 401 → true", () => {
    expect(isAuthGateError(new ApiError("unauthorized", 401))).toBe(true);
  });
  it("ApiError 500 → false (5xx 는 잠금 아님)", () => {
    expect(isAuthGateError(new ApiError("server", 500))).toBe(false);
  });
  it("ApiError 404 → false", () => {
    expect(isAuthGateError(new ApiError("notfound", 404))).toBe(false);
  });
  it("일반 Error → false", () => {
    expect(isAuthGateError(new Error("network"))).toBe(false);
  });
  it("null/undefined → false", () => {
    expect(isAuthGateError(null)).toBe(false);
    expect(isAuthGateError(undefined)).toBe(false);
  });
});

describe("LockedDataCard", () => {
  it("라벨 + 로그인 링크 · 매물·인증·엑셀 약속 없음 (세션 583)", () => {
    const { container } = render(<LockedDataCard label="단지 정보" />);
    expect(screen.getByText("단지 정보은(는) 로그인하면 볼 수 있어요")).toBeInTheDocument();
    expect(screen.getByText("로그인한 뒤 이 화면으로 돌아옵니다")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/매물|호가|인증|엑셀|공인중개사/);
    expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute("href", "/login?redirect=%2Fcomplex%2F6139");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("label 기본값 = '이 정보'", () => {
    render(<LockedDataCard />);
    expect(screen.getByText("이 정보은(는) 로그인하면 볼 수 있어요")).toBeInTheDocument();
  });
});

describe("LockedDataCard — 사유·돌아올 주소 (세션 481 보완 F9·F10)", () => {
  it("로그인 링크 = /login?redirect=<지금 주소> · 주소를 모르면 /login", () => {
    nav.pathname = null;
    render(<LockedDataCard label="매물 목록" />);
    expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute("href", "/login");
    nav.pathname = "/complex/6139";
  });

  it("reason=forbidden(403) — '이 계정으로는 볼 수 없어요' · 누를 단추 없음", () => {
    const { container } = render(<LockedDataCard label="단지 정보" reason="forbidden" />);
    expect(screen.getByText("이 계정으로는 볼 수 없어요")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/인증|승인/);
    expect(screen.queryByText(/로그인하면 볼 수 있어요/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("lockReasonOf — 403 은 forbidden, 401·그 밖은 login", () => {
    expect(lockReasonOf(new ApiError("x", 403))).toBe("forbidden");
    expect(lockReasonOf(new ApiError("x", 401))).toBe("login");
    expect(lockReasonOf(new Error("x"))).toBe("login");
  });
});

describe("LockedDataCard — 문구 바꾸기 (세션 482 PR 1b 소비자 화면 맨 아래)", () => {
  it("title·description 을 주면 그 글자, 로그인 버튼은 그대로", () => {
    render(<LockedDataCard title="내가 보낸 의견은 로그인하면 볼 수 있어요" description="로그인한 뒤 이 화면으로 돌아옵니다." />);
    expect(screen.getByText("내가 보낸 의견은 로그인하면 볼 수 있어요")).toBeInTheDocument();
    expect(screen.getByText("로그인한 뒤 이 화면으로 돌아옵니다.")).toBeInTheDocument();
    expect(screen.queryByText(/은\(는\) 로그인하면/)).toBeNull();
    expect(screen.getByRole("link", { name: "로그인" })).toBeInTheDocument();
  });
});
