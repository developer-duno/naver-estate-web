/**
 * HomeToolCards 컴포넌트 테스트 — 홈 「계산기 모음」 7칸(세션 508: 옛 4칸 미분양·계산기·블로그·도움말에서 바뀜 ·
 * 세션 514: 끝에 「계약 체크 목록」 /checklist · 세션 516: 그 카드 설명 「전세 · 매매 — 당사자별」 · 세션 517: 「전세 · 월세 · 매매」 — PC 6칸 폭에서 「당사자별」이 낱말 중간에서 꺾여 뺌)
 * 실행: npx vitest run src/components/__tests__/HomeToolCards.test.tsx
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import HomeToolCards from "../HomeToolCards";

describe("HomeToolCards — 계산기 모음 7칸", () => {
  it("카드 7개를 정확한 href 로, 후순위 대출 한도가 맨 앞 · 계약 체크 목록이 맨 끝", () => {
    render(<HomeToolCards />);
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "/tools/second-mortgage",
      "/tools/acquisition-tax",
      "/tools/transfer-tax",
      "/tools/property-tax",
      "/tools/brokerage-fee",
      "/tools/area-converter",
      "/checklist",
    ]);
    expect(screen.getByRole("link", { name: "계약 체크 목록 — 전세 · 월세 · 매매" })).toHaveAttribute("href", "/checklist");
  });

  // 세션 600 — 자료실 수첩이 열리면 서버 장이 넘기는 칸(닫혀 있으면 안 넘겨 위처럼 7칸)
  it("자료실 칸을 받으면 맨 끝에 8번째로 그린다", () => {
    render(<HomeToolCards libraryCard={{ href: "/library/visit", title: "수첩", desc: "견주기" }} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(8);
    expect(links[7]).toHaveAttribute("href", "/library/visit");
    expect(links[7]).toHaveAccessibleName("수첩 — 견주기");
    expect(links[7].className).not.toContain("bg-brand-orange");
  });

  it("후순위 대출 한도 칸만 주황 강조", () => {
    render(<HomeToolCards />);
    expect(screen.getByRole("link", { name: /후순위 대출 한도/ }).className).toContain("bg-brand-orange");
    expect(screen.getByRole("link", { name: /취득세/ }).className).not.toContain("bg-brand-orange");
    expect(screen.getByRole("heading", { level: 2, name: "계산기 모음" })).toBeInTheDocument();
  });
});
