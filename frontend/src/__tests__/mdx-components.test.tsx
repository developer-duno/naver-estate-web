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

// 표의 첫 칸이 휴대폰(390px)에서 「재/산/세」처럼 한 글자씩 세로로 서던 문제 — 머리와 첫 칸은 낱말 안에서 끊지 않는다 (세션 606)
describe("mdx 표", () => {
  const { th: Th, td: Td } = useMDXComponents() as Record<"th" | "td", ComponentType<{ children: ReactNode }>>;
  it("머리와 첫 칸만 낱말 안에서 끊지 않는다", () => {
    render(<table><thead><tr><Th>세금</Th></tr></thead><tbody><tr><Td>농어촌특별세</Td></tr></tbody></table>);
    expect(screen.getByText("세금")).toHaveClass("break-keep");
    expect(screen.getByText("농어촌특별세")).toHaveClass("first:break-keep");
    // 모든 칸에 걸면 webkit 이 금액을 「1,/530,000」으로 끊는다
    expect(screen.getByText("농어촌특별세")).not.toHaveClass("break-keep");
  });
});
