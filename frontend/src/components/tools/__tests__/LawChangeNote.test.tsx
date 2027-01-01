/**
 * 「이번에 바뀌었습니다」 띠와 단계(세션 603) — 단계 경계 · 한국 날짜 · 세 단계 모습 · 서버 HTML · 링크 · 꼬리표
 * 실행: npx vitest run src/components/tools/__tests__/LawChangeNote.test.tsx
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { todayKST } from "@/lib/broker/deadlines";
import { formatKoreanDate, lawChangePhase, type LawChange } from "@/lib/law-change";
import LawChangeNote, { LawChangeTag } from "../LawChangeNote";

const makeChange = (over: Partial<LawChange> = {}): LawChange => ({
  id: "sample",
  effectiveDate: "2027-01-01",
  appliedDate: "2027-01-09",
  title: "큰 띠 제목",
  smallTitle: "한 줄 제목",
  points: ["바뀐 것 하나.", "바뀐 것 둘."],
  basis: "어느 법 제1조",
  bigUntil: "2027-03-31",
  smallUntil: "2027-12-31",
  tagLabel: "2027년 개정",
  ...over,
});

describe("lawChangePhase — 경계 날짜는 그날까지 포함", () => {
  it.each([
    ["2027-01-01", "big"], ["2027-03-31", "big"], ["2027-04-01", "small"],
    ["2027-12-31", "small"], ["2028-01-01", "off"],
  ])("%s → %s", (today, phase) => {
    expect(lawChangePhase(makeChange(), today)).toBe(phase);
  });

  it("한국 날짜로 견준다 — UTC 3월 31일 15시는 한국 4월 1일이라 한 줄", () => {
    const at = (iso: string) => lawChangePhase(makeChange(), todayKST(new Date(iso)));
    expect(at("2027-03-31T14:59:59Z")).toBe("big");
    expect(at("2027-03-31T15:00:00Z")).toBe("small");
    expect(at("2027-12-31T14:59:59Z")).toBe("small");
    expect(at("2027-12-31T15:00:00Z")).toBe("off");
  });
});

describe("formatKoreanDate", () => {
  it("앞의 0 을 뺀 「년 월 일」", () => {
    expect(formatKoreanDate("2027-01-09")).toBe("2027년 1월 9일");
    expect(formatKoreanDate("2026-12-31")).toBe("2026년 12월 31일");
  });
});

describe("LawChangeNote", () => {
  it("big — 접지 않은 상자에 제목·바뀐 것·고친 날·근거", () => {
    const { container } = render(<LawChangeNote change={makeChange()} phase="big" />);
    const note = screen.getByRole("note");
    expect(within(note).getByText("큰 띠 제목")).toBeInTheDocument();
    expect(within(note).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["바뀐 것 하나.", "바뀐 것 둘."]);
    expect(note).toHaveTextContent("계산기 고친 날 2027년 1월 9일 · 근거 어느 법 제1조");
    expect(note).not.toHaveTextContent("한 줄 제목");
    expect(container.querySelector("details")).toBeNull();
  });

  it("small — 닫힌 접는 줄, 안의 글은 그대로", () => {
    const { container } = render(<LawChangeNote change={makeChange()} phase="small" />);
    const details = container.querySelector("details");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
    expect(container.querySelector("summary")).toHaveTextContent("한 줄 제목");
    expect(container).not.toHaveTextContent("큰 띠 제목");
    expect(details).toHaveTextContent("바뀐 것 둘.");
    expect(details).toHaveTextContent("계산기 고친 날 2027년 1월 9일");
  });

  it("off — 아무것도 그리지 않는다", () => {
    const { container } = render(<LawChangeNote change={makeChange()} phase="off" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("서버가 보내는 첫 HTML 에 제목과 바뀐 것이 있다(큰 띠·한 줄 모두)", () => {
    const big = renderToString(<LawChangeNote change={makeChange()} phase="big" />);
    for (const s of ["큰 띠 제목", "바뀐 것 하나.", "바뀐 것 둘."]) expect(big).toContain(s);
    const small = renderToString(<LawChangeNote change={makeChange()} phase="small" />);
    for (const s of ["한 줄 제목", "바뀐 것 하나.", "바뀐 것 둘."]) expect(small).toContain(s);
  });

  it("주소가 없으면 링크가 없고, 있으면 그 주소로 간다", () => {
    const { unmount } = render(<LawChangeNote change={makeChange()} phase="big" />);
    expect(screen.queryByRole("link")).toBeNull();
    unmount();
    render(<LawChangeNote change={makeChange({ href: { label: "자세히 보기", path: "/blog/sample" } })} phase="big" />);
    expect(screen.getByRole("link", { name: "자세히 보기" })).toHaveAttribute("href", "/blog/sample");
  });
});

describe("LawChangeTag", () => {
  it("받은 글자를 그대로 그린다", () => {
    const { container } = render(<LawChangeTag label="2027년 변경" />);
    expect(container.textContent).toBe("2027년 변경");
  });
});
