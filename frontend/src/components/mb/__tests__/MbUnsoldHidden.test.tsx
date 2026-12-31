/**
 * 미분양 수 비공개 표시 시험 (세션 500 — 대구시 명단이 단지별 수를 공개하지 않는 단지)
 * - 글자 함수(지자체 이름·안내 줄) · 표(데스크톱·휴대폰 카드) · 지도 선택 카드 · 상세 정보 칸
 * - 낼 수가 없는 단지(추정이라 null · 비공개 아님)는 빈칸이나 숨김 — 줄표·0 을 그리지 않는다 (세션 596)
 * - 청약홈 수는 「추가 모집」, 지자체 명단 수는 「미분양」 · 미분양률은 어디에도 없다 (세션 596 · 👤 2026-12-31)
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
const RECRUIT = { region: "광주", unsold: 1187, unsold_kind: "recruit", unsold_as_of: "2026-09-11", unsold_hidden: false } as const;
const LISTED = { unsold: 25, unsold_kind: "listed", unsold_as_of: "2026-10-31", unsold_hidden: false } as const;
const NO_NUMBER = { unsold: null, unsold_kind: null, unsold_as_of: null, unsold_hidden: false }; // 추정이라 서버가 수를 비운 단지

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
  it("비공개면 두 자리 모두 '비공개'(회색)", () => {
    render(<MbApartmentTable apartments={[makeApt(HIDDEN)]} />);
    const labels = screen.getAllByText("비공개");
    expect(labels).toHaveLength(2); // 휴대폰 카드 + 데스크톱 셀
    labels.forEach((el) => expect(el.className).toContain("text-gray-400"));
    expect(cellUnder("미분양")).toBe("비공개");
  });

  /** 데스크톱 표에서 머리글이 label 인 열의 칸 글자 */
  function cellUnder(label: string) {
    const index = screen.getAllByRole("columnheader").findIndex((th) => th.textContent?.replace(/[^가-힣]/g, "") === label);
    expect(index).toBeGreaterThan(0);
    return screen.getAllByRole("row")[1].children[index].textContent;
  }

  it("낼 수가 없으면 데스크톱 칸은 빈칸, 휴대폰 카드는 이름표째 없다", () => {
    render(<MbApartmentTable apartments={[makeApt(NO_NUMBER)]} />);
    expect(cellUnder("미분양")).toBe("");
    expect(within(screen.getByTestId("mb-apt-card-ah-1")).queryByText("미분양")).not.toBeInTheDocument();
    expect(screen.queryByText("비공개")).not.toBeInTheDocument();
  });

  it.each([
    ["지자체 명단 수는 숫자만", LISTED, "25", "25세대"],
    ["청약홈 수는 뒤에 작은 글씨 「추가 모집」", RECRUIT, "1,187추가 모집", "1,187세대추가 모집"],
  ])("%s", (_name, apt, cell, cardText) => {
    render(<MbApartmentTable apartments={[makeApt(apt)]} />);
    expect(cellUnder("미분양")).toBe(cell);
    expect(within(screen.getByTestId("mb-apt-card-ah-1")).getByText("미분양").nextElementSibling?.textContent).toBe(cardText);
    expect(screen.queryByText("비공개")).not.toBeInTheDocument();
  });

  it("미분양률 열이 없고, 머리글 수와 칸 수가 같다", () => {
    render(<MbApartmentTable apartments={[makeApt(LISTED)]} />);
    expect(screen.queryByText(/미분양률/)).not.toBeInTheDocument();
    expect(screen.getAllByRole("row")[1].children).toHaveLength(screen.getAllByRole("columnheader").length);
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

  it("옛 서버가 0 을 보내도 '미분양 0세대' 가 없다", () => {
    render(<MbSelectedCard apt={makeApt({ unsold: 0 })} />);
    expect(screen.queryByText(/미분양/)).not.toBeInTheDocument();
  });

  it.each([
    [RECRUIT, "추가 모집 1,187세대 · 청약홈 2026년 9월 공고"],
    [LISTED, "미분양 25세대 · 대구시 명단 2026년 10월"],
    [{ ...LISTED, unsold: 1 }, "미분양 1세대 · 대구시 명단 2026년 10월"],
  ])("숫자면 이름·출처·달을 한 줄로 (%#)", (apt, text) => {
    render(<MbSelectedCard apt={makeApt(apt)} />);
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

// ── 상세 정보 칸 ────────────────────────────────────────────

describe("PresaleSection — '미분양 세대수' 줄", () => {
  const valueOf = (label = "미분양 세대수") => screen.getByText(label).nextElementSibling?.textContent;

  it("비공개면 '비공개(대구시)'", () => {
    render(<PresaleSection apartment={makeApt(HIDDEN)} />);
    expect(valueOf()).toBe("비공개(대구시)");
    expect(screen.queryByText("미분양률")).not.toBeInTheDocument();
  });

  it("낼 수가 없으면 줄이 없고, 다른 빈 항목의 '-' 는 그대로", () => {
    render(<PresaleSection apartment={makeApt(NO_NUMBER)} />);
    expect(screen.queryByText(/미분양|추가 모집/)).not.toBeInTheDocument();
    expect(valueOf("할인율")).toBe("-");
  });

  it.each([
    [RECRUIT, "추가 모집 세대수", "1,187세대", "청약홈 2026년 9월 공고"],
    [LISTED, "미분양 세대수", "25세대", "대구시 명단 2026년 10월"],
  ])("숫자면 종류에 맞는 이름표·값·출처 줄 (%#)", (apt, label, value, source) => {
    render(<PresaleSection apartment={makeApt(apt)} />);
    const dd = screen.getByText(label).nextElementSibling;
    expect([dd?.textContent, dd?.nextElementSibling?.textContent]).toEqual([value, source]);
    expect(screen.queryByText("미분양률")).not.toBeInTheDocument();
  });
});
