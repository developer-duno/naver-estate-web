/**
 * 미분양 수 비공개 표시 시험 (세션 500 — 대구시 명단이 단지별 수를 공개하지 않는 단지)
 * - 글자 함수(지자체 이름·안내 줄) · 표(데스크톱·휴대폰 카드) · 지도 선택 카드 · 상세 정보 칸
 * - 낼 수가 없는 단지(추정이라 null · 비공개 아님)는 빈칸이나 숨김 — 줄표·0 을 그리지 않는다 (세션 596)
 * 실행: npx vitest run src/components/mb/__tests__/MbUnsoldHidden.test.tsx
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { MbApartment } from "@/types";
import { isUnsoldHidden, unsoldHiddenNotice, unsoldListAuthority } from "@/lib/mb-unsold-hidden";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/mibunyang",
  useSearchParams: () => new URLSearchParams(),
}));

import MbApartmentTable from "../MbApartmentTable";
import MbSelectedCard from "../MbSelectedCard";
import { PresaleSection } from "../MbDetailSections";

function makeApt(overrides: Partial<MbApartment> = {}): MbApartment {
  return { id: "ah-1", name: "푸르지오", region: "대구", gu: "북구", units: 499, ...overrides };
}
const HIDDEN = { unsold: undefined, unsold_hidden: true, unsold_listed_as_of: "2026-09-30" };
const NO_NUMBER = { unsold: null, unsold_rate: null, unsold_hidden: false }; // 추정이라 서버가 수를 비운 단지

// ── 글자 함수 ───────────────────────────────────────────────

describe("unsoldListAuthority — region 으로 지자체 이름", () => {
  it.each([
    ["대구", "대구시"],
    ["충남", "충청남도"],
    ["경기", "경기도"],
    ["서울", "지자체"],
    [undefined, "지자체"],
  ])("%s → %s", (region, expected) => {
    expect(unsoldListAuthority(region)).toBe(expected);
  });
});

describe("isUnsoldHidden — 응답 칸만 본다", () => {
  it("true 일 때만 비공개", () => {
    expect(isUnsoldHidden({ unsold_hidden: true })).toBe(true);
    expect(isUnsoldHidden({ unsold_hidden: false })).toBe(false);
    expect(isUnsoldHidden({})).toBe(false);
  });
});

describe("unsoldHiddenNotice — 그래프 대신 그리는 안내 줄 (세션 502: 추정치 문장 없음)", () => {
  it("기준일 달이 있으면 '대구시 9월 말 명단은'", () => {
    expect(unsoldHiddenNotice("대구", "2026-09-30")).toBe(
      "대구시 9월 말 명단은 이 단지의 미분양 수를 공개하지 않습니다.",
    );
  });

  it("기준일이 없으면 '대구시 명단은'", () => {
    expect(unsoldHiddenNotice("대구", null)).toBe(
      "대구시 명단은 이 단지의 미분양 수를 공개하지 않습니다.",
    );
  });
});

// ── 표 (데스크톱 셀 + 휴대폰 카드) ──────────────────────────

describe("MbApartmentTable — 미분양 칸", () => {
  it("비공개면 두 자리 모두 '비공개'(회색), 미분양률은 '-' 그대로", () => {
    render(<MbApartmentTable apartments={[makeApt(HIDDEN)]} />);
    const labels = screen.getAllByText("비공개");
    expect(labels).toHaveLength(2); // 휴대폰 카드 + 데스크톱 셀
    labels.forEach((el) => expect(el.className).toContain("text-gray-400"));
    const cell = labels.find((el) => el.tagName === "TD")!;
    expect(cell.nextElementSibling?.textContent).toBe("-"); // 미분양률 칸
  });

  /** 데스크톱 표에서 머리글이 label 인 열의 칸 글자 */
  function cellUnder(label: string) {
    const index = screen.getAllByRole("columnheader").findIndex((th) => th.textContent?.replace(/[^가-힣]/g, "") === label);
    expect(index).toBeGreaterThan(0);
    return screen.getAllByRole("row")[1].children[index].textContent;
  }

  it("낼 수가 없으면 데스크톱 두 칸은 빈칸, 휴대폰 카드는 이름표째 없다", () => {
    render(<MbApartmentTable apartments={[makeApt(NO_NUMBER)]} />);
    expect(cellUnder("미분양")).toBe("");
    expect(cellUnder("미분양률")).toBe("");
    expect(within(screen.getByTestId("mb-apt-card-ah-1")).queryByText("미분양")).not.toBeInTheDocument();
    expect(screen.queryByText("비공개")).not.toBeInTheDocument();
  });

  it.each([[25, "25"], [0, "0"]])("숫자 %s 는 숫자 그대로 — 0 도 값이다", (unsold, text) => {
    render(<MbApartmentTable apartments={[makeApt({ unsold, unsold_rate: 5.04, unsold_hidden: false })]} />);
    expect(cellUnder("미분양")).toBe(text);
    expect(cellUnder("미분양률")).toBe("5.0%");
    const card = within(screen.getByTestId("mb-apt-card-ah-1"));
    expect(card.getByText("미분양")).toBeInTheDocument();
    expect(card.getByText(`${text}세대`)).toBeInTheDocument();
    expect(card.getByText("5.0%")).toBeInTheDocument();
    expect(screen.queryByText("비공개")).not.toBeInTheDocument();
  });
});

// ── 지도 선택 카드 ──────────────────────────────────────────

describe("MbSelectedCard — 미분양", () => {
  it("비공개면 '미분양 비공개'", () => {
    render(<MbSelectedCard apt={makeApt(HIDDEN)} />);
    expect(screen.getByText("미분양 비공개")).toBeInTheDocument();
  });

  it("낼 수가 없으면 미분양 글자가 없다", () => {
    render(<MbSelectedCard apt={makeApt(NO_NUMBER)} />);
    expect(screen.queryByText(/미분양/)).not.toBeInTheDocument();
  });

  it("숫자면 '미분양 25'", () => {
    render(<MbSelectedCard apt={makeApt({ unsold: 25, unsold_hidden: false })} />);
    expect(screen.getByText("미분양 25")).toBeInTheDocument();
  });
});

// ── 상세 정보 칸 ────────────────────────────────────────────

describe("PresaleSection — '미분양 세대수'·'미분양률' 줄", () => {
  const valueOf = (label = "미분양 세대수") => screen.getByText(label).nextElementSibling?.textContent;

  it("비공개면 '비공개(대구시)'", () => {
    render(<PresaleSection apartment={makeApt(HIDDEN)} />);
    expect(valueOf()).toBe("비공개(대구시)");
    expect(valueOf("미분양률")).toBe("-"); // 비공개 단지의 표시는 지금 그대로
  });

  it("낼 수가 없으면 두 줄과 근거 글이 없고, 다른 빈 항목의 '-' 는 그대로", () => {
    render(<PresaleSection apartment={makeApt(NO_NUMBER)} />);
    expect(screen.queryByText(/미분양/)).not.toBeInTheDocument();
    expect(valueOf("할인율")).toBe("-");
  });

  it.each([[1234, "1,234세대"], [0, "0세대"]])("숫자 %s 면 숫자와 미분양률", (unsold, text) => {
    render(<PresaleSection apartment={makeApt({ unsold, unsold_rate: 0, unsold_hidden: false })} />);
    expect(valueOf()).toBe(text);
    expect(valueOf("미분양률")).toBe("0.0%");
  });
});
