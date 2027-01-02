import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

// 보유세 글은 휴대폰(390px)에서 표 첫 칸이 「재/산/세」처럼 한 글자씩 세로로 서서 낱말 안에서 끊지 않게 했다 (세션 606).
// 공통 틀에 걸면 다른 글의 표는 옆 칸이 더 잘게 부서지거나 webkit 이 금액을 끊으므로 그 글 안에서만 건다
describe("표 칸의 줄바꿈", () => {
  const { th: Th, td: Td } = useMDXComponents() as Record<"th" | "td", ComponentType<{ children: ReactNode }>>;
  it("공통 틀에는 걸지 않는다", () => {
    render(<table><thead><tr><Th>세금</Th></tr></thead><tbody><tr><Td>농어촌특별세</Td></tr></tbody></table>);
    for (const t of ["세금", "농어촌특별세"]) expect(screen.getByText(t).className).not.toContain("break-keep");
  });
  it("보유세 글은 머리와 첫 칸에만 걸고, 글 전체를 감싼다", () => {
    const guide = readFileSync(resolve(process.cwd(), "src/content/blog/property-tax-guide.mdx"), "utf-8").replaceAll("\r\n", "\n");
    const [head, body] = guide.split('\n<div className="[&_th]:break-keep [&_td:first-child]:break-keep">\n\n');
    expect(head).not.toContain("|");
    expect(body.match(/^\|(?:-+\|)+$/gm)).toHaveLength(8);
    expect(body.endsWith("\n\n</div>\n")).toBe(true);
    expect(body.match(/<\/?div/g)).toHaveLength(1);
  });
});
