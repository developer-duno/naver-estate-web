/**
 * 단지 화면 머리 회귀 가드 — 뒤로·유형 배지 줄 + 즐겨찾기·비교 단추
 * 실행: npx vitest run src/components/complex/__tests__/ComplexHeader.test.tsx
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import ComplexHeader, { FavoriteCompareButtons } from "../ComplexHeader";
import type { Complex } from "@/types";

const baseComplex: Complex = {
  complex_no: "C001",
  complex_name: "래미안테스트",
  real_estate_type_name: "아파트",
};

describe("ComplexHeader", () => {
  it("뒤로 단추 + 매물유형 Badge — 이름·★·비교는 이 줄에 없다(이름은 서버 h1, ★·비교는 그 옆 자리)", () => {
    render(<ComplexHeader complex={baseComplex} onBack={() => {}} />);
    expect(screen.getByText("아파트")).toBeInTheDocument();
    expect(screen.queryByText("래미안테스트")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: "이전 페이지" })]);
  });

  it("뒤로가기 클릭 → onBack 호출 · 종이에는 안 찍힌다(no-print)", async () => {
    const onBack = vi.fn();
    render(<ComplexHeader complex={baseComplex} onBack={onBack} />);
    const back = screen.getByRole("button", { name: /이전 페이지/ });
    expect(back.className).toContain("no-print");
    await userEvent.click(back);
    expect(onBack).toHaveBeenCalled();
  });

  it("real_estate_type_name 없으면 Badge 미렌더", () => {
    render(<ComplexHeader complex={{ complex_no: "C002", complex_name: "이름만" }} onBack={() => {}} />);
    expect(screen.queryByText("아파트")).not.toBeInTheDocument();
  });

  it("매물을 받은 시각이 와도 「매물 업데이트」를 그리지 않는다(세션 583 — 단지 화면에 매물이 없다)", () => {
    const at = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
    render(<ComplexHeader complex={{ ...baseComplex, articles_crawled_at: at, last_crawled_at: at }} onBack={() => {}} />);
    expect(document.body.textContent).toBe("←아파트");
  });
});

describe("FavoriteCompareButtons — 즐겨찾기·비교 담기 (세션 296)", () => {
  const props = { name: "래미안테스트", starred: false, onToggleFavorite: () => {} };

  it("즐겨찾기 별 클릭 → onToggleFavorite 호출 · onToggleCompare 를 안 주면 비교 버튼 없음", async () => {
    const onToggle = vi.fn();
    render(<FavoriteCompareButtons {...props} onToggleFavorite={onToggle} />);
    expect(screen.queryByText("+ 비교")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /즐겨찾기 추가/ }));
    expect(onToggle).toHaveBeenCalled();
  });

  it("비교 버튼 클릭 → onToggleCompare 호출", async () => {
    const onCompare = vi.fn();
    render(<FavoriteCompareButtons {...props} isCompared={false} compareFull={false} onToggleCompare={onCompare} />);
    await userEvent.click(screen.getByRole("button", { name: /래미안테스트 비교 추가/ }));
    expect(onCompare).toHaveBeenCalled();
  });

  it("isCompared=true → '✓ 비교중' 표시 + 해제 라벨", () => {
    render(<FavoriteCompareButtons {...props} isCompared compareFull={false} onToggleCompare={() => {}} />);
    expect(screen.getByText("✓ 비교중")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /래미안테스트 비교 해제/ })).toBeEnabled();
  });

  it("가득 참(compareFull) + 미포함 → disabled (silent no-op 차단)", () => {
    render(<FavoriteCompareButtons {...props} isCompared={false} compareFull onToggleCompare={() => {}} />);
    expect(screen.getByRole("button", { name: /비교 목록 가득 참/ })).toBeDisabled();
  });
});

/**
 * 남색 띠 안 단추(세션 524 B40 PR 1 · 설계 D4) — tone 기본값은 띠 자리가 없을 때의 모양,
 * navy 는 글자 붙은 테두리 단추(높이 44px = min-h-11) · 누르면 글자·라벨이 바뀐다.
 */
describe("FavoriteCompareButtons tone", () => {
  it("기본 = 지금 모양(별 글자만 · 작은 비교 단추)", () => {
    render(<FavoriteCompareButtons name="래미안테스트" starred={false} onToggleFavorite={() => {}} isCompared={false} compareFull={false} onToggleCompare={() => {}} />);
    const star = screen.getByRole("button", { name: "즐겨찾기 추가" });
    expect(star.textContent).toBe("☆");
    expect(star.className).toContain("text-xl");
    expect(star.className).not.toContain("min-h-11");
    expect(screen.getByRole("button", { name: /비교 추가/ }).className).toContain("text-xs px-2.5 py-1");
  });

  it("navy = 「☆ 즐겨찾기」「+ 비교」 테두리 단추 · 높이 44px · 누르면 「★ 즐겨찾기」「✓ 비교중」", async () => {
    function Harness() {
      const [s, setS] = useState(false);
      const [c, setC] = useState(false);
      return (
        <FavoriteCompareButtons name="래미안테스트" tone="navy" starred={s} onToggleFavorite={() => setS((v) => !v)} isCompared={c} compareFull={false} onToggleCompare={() => setC((v) => !v)} />
      );
    }
    render(<Harness />);
    const star = screen.getByRole("button", { name: "즐겨찾기 추가" });
    const cmp = screen.getByRole("button", { name: "래미안테스트 비교 추가" });
    expect(star.textContent).toBe("☆즐겨찾기");
    expect(cmp.textContent).toBe("+ 비교");
    for (const b of [star, cmp]) expect(b.className).toContain("min-h-11");
    await userEvent.click(star);
    await userEvent.click(cmp);
    expect(screen.getByRole("button", { name: "즐겨찾기 해제" }).textContent).toBe("★즐겨찾기");
    const on = screen.getByRole("button", { name: "래미안테스트 비교 해제" });
    expect(on.textContent).toBe("✓ 비교중");
    expect(on.className).toContain("bg-white text-brand-navy");
  });

  it("navy · 가득 참 = 누를 수 없음", () => {
    render(<FavoriteCompareButtons name="래미안테스트" tone="navy" starred={false} onToggleFavorite={() => {}} isCompared={false} compareFull onToggleCompare={() => {}} />);
    expect(screen.getByRole("button", { name: /비교 목록 가득 참/ })).toBeDisabled();
  });
});
