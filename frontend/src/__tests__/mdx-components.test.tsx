import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { useMDXComponents } from "@/mdx-components";

// 글의 긴 계산식 상자가 휴대폰(390px)에서 페이지 전체를 옆으로 204px 밀던 문제 — 상자 안에서만 넘어가야 한다
describe("mdx 코드 상자", () => {
  it("pre 는 상자 안쪽에서만 옆으로 넘어간다", () => {
    const Pre = useMDXComponents().pre as ComponentType<{ children: ReactNode }>;
    render(<Pre>계산식</Pre>);
    expect(screen.getByText("계산식").tagName).toBe("PRE");
    expect(screen.getByText("계산식")).toHaveClass("overflow-x-auto");
  });
});
