/**
 * AuthLayout 단일컬럼 wrapper 회귀 가드
 * - title·description (CardTitle·CardDescription sub-component 정확 호출 답습)
 * - children 렌더링
 * - 출처 뱃지는 두지 않는다(세션 583 — 자료 출처는 모든 화면의 바닥글에 있다)
 * - 외곽 max-w-md + min-h-[calc] 보존
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { AuthLayout } from "../AuthLayout";

describe("AuthLayout", () => {
  it("title 을 heading 으로 렌더 (e2e getByRole 와 동일 셀렉터 회귀 가드)", () => {
    render(
      <AuthLayout title="로그인">
        <div>폼</div>
      </AuthLayout>,
    );
    expect(
      screen.getByRole("heading", { name: "로그인", level: 1 }),
    ).toBeInTheDocument();
  });

  it("description 있으면 CardDescription 표시", () => {
    render(
      <AuthLayout title="가입 신청" description="공인중개사 등록 후 7일 무료 체험">
        <div />
      </AuthLayout>,
    );
    expect(
      screen.getByText("공인중개사 등록 후 7일 무료 체험"),
    ).toBeInTheDocument();
  });

  it("description 없으면 CardDescription 미렌더", () => {
    const { container } = render(
      <AuthLayout title="로그인">
        <div />
      </AuthLayout>,
    );
    expect(
      container.querySelector("[data-slot='card-description']"),
    ).toBeNull();
  });

  it("children 렌더", () => {
    render(
      <AuthLayout title="로그인">
        <form data-testid="auth-form">로그인 폼</form>
      </AuthLayout>,
    );
    expect(screen.getByTestId("auth-form")).toBeInTheDocument();
  });

  it("출처 뱃지 묶음이 없다 — 카드 하나만 그린다", () => {
    const { container } = render(
      <AuthLayout title="로그인">
        <div />
      </AuthLayout>,
    );
    expect(container.firstElementChild?.children).toHaveLength(1);
    expect(container.querySelector("[data-slot='badge']")).toBeNull();
    for (const name of ["공식 데이터 출처", "네이버 부동산", "국토교통부", "에어코리아", "NEMC", "CPMS"]) {
      expect(screen.queryByText(name)).toBeNull();
    }
  });

  it("Card 가 max-w-md 폭 유지", () => {
    const { container } = render(
      <AuthLayout title="로그인">
        <div />
      </AuthLayout>,
    );
    const card = container.querySelector("[data-slot='card']");
    expect(card?.className).toContain("max-w-md");
  });

  it("외곽 wrapper 가 min-h-[calc] 적용 (Header·Footer 제외 viewport 중앙)", () => {
    const { container } = render(
      <AuthLayout title="로그인">
        <div />
      </AuthLayout>,
    );
    const outer = container.firstChild as HTMLElement;
    expect(outer.className).toContain("min-h-[calc(100vh-200px)]");
    expect(outer.className).toContain("flex");
    expect(outer.className).toContain("items-center");
  });
});
