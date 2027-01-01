/**
 * 계산기 6장에 「이렇게 계산해요」 글이 계산기 바로 아래 펼쳐져 있는지(세션 570 · 사장님 2026-12-20 결정 · 그림 「가」).
 * - 장마다 h1 은 그대로 1개, 새 글은 h2 1개
 * - 그 장 자료(how-it-works.ts)의 글이 화면에 다 있다
 * - 계산기 입력 칸 뒤, 바닥 링크(계산기 모음) 앞에 온다
 * 실행: npx vitest run src/app/tools/__tests__/how-it-works-pages.test.tsx
 */
import type { ComponentType } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestQueryProvider } from "@/test-setup";
import type { HowItWorksContent } from "@/components/tools/HowItWorks";
import SecondMortgagePage from "../second-mortgage/page";
import AcquisitionPage from "../acquisition-tax/page";
import TransferPage from "../transfer-tax/page";
import PropertyPage from "../property-tax/page";
import BrokeragePage from "../brokerage-fee/page";
import AreaPage from "../area-converter/page";
import { howItWorks as loan } from "../second-mortgage/how-it-works";
import { howItWorks as acquisition } from "../acquisition-tax/how-it-works";
import { howItWorks as transfer } from "../transfer-tax/how-it-works";
import { howItWorks as property } from "../property-tax/how-it-works";
import { howItWorks as brokerage } from "../brokerage-fee/how-it-works";
import { howItWorks as area } from "../area-converter/how-it-works";

// CopyButton 이 쓰는 sonner 토스트 모킹 (Toaster 미마운트)
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// 법이 바뀐 것을 알리는 부분이 오늘(한국 날짜)에 따라 달라진다 — 시각을 고정한다
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-15T03:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

const PAGES: [string, ComponentType, HowItWorksContent][] = [
  ["second-mortgage", SecondMortgagePage, loan],
  ["acquisition-tax", AcquisitionPage, acquisition],
  ["transfer-tax", TransferPage, transfer],
  ["property-tax", PropertyPage, property],
  ["brokerage-fee", BrokeragePage, brokerage],
  ["area-converter", AreaPage, area],
];

const allText = (c: HowItWorksContent) => [
  ...c.basis, ...c.example, ...c.faq.flatMap((f) => [f.q, f.a]), ...(c.table ? [c.table.title, ...c.table.rows.flat()] : []),
  ...(c.changes ?? []).flatMap((change) => [change.kind, change.text]),
];

describe.each(PAGES)("/tools/%s 「이렇게 계산해요」", (_slug, Page, content) => {
  const draw = () => render(<TestQueryProvider><Page /></TestQueryProvider>);

  it("h1 은 1개 그대로, 새 글 h2 는 1개", () => {
    draw();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole("heading", { level: 2, name: "이렇게 계산해요" })).toHaveLength(1);
  });

  it("그 장 자료의 글이 펼친 채로 다 있다", () => {
    draw();
    const section = screen.getByTestId("how-it-works");
    expect(section.closest("details")).toBeNull();
    for (const s of allText(content)) expect(section.textContent).toContain(s);
  });

  it("계산기 입력 칸 뒤, 바닥 「계산기 모음」 링크 앞에 온다", () => {
    const { container } = draw();
    const section = screen.getByTestId("how-it-works");
    const firstInput = container.querySelector("input, select");
    const toolsLink = screen.getByRole("link", { name: "계산기 모음" });
    expect(firstInput).not.toBeNull();
    expect(firstInput?.compareDocumentPosition(section)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(section.compareDocumentPosition(toolsLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
