/**
 * 「이렇게 계산해요」 부품 시험(세션 570) — 펼친 글 · h2 아래 h3 · 목록·예시·표·문답.
 * 실행: npx vitest run src/components/tools/__tests__/HowItWorks.test.tsx
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import HowItWorks, { type HowItWorksContent } from "../HowItWorks";

const base: HowItWorksContent = {
  basis: ["기준 하나입니다.", "기준 둘입니다."],
  example: ["예시 첫 줄입니다.", "예시 둘째 줄입니다."],
  faq: [
    { q: "질문 하나?", a: "답 하나입니다." },
    { q: "질문 둘?", a: "답 둘입니다." },
  ],
};

describe("HowItWorks", () => {
  it("h2 「이렇게 계산해요」 아래 h3 세 개(계산 기준·예시·자주 묻는 것)를 그린다", () => {
    render(<HowItWorks content={base} />);
    expect(screen.getByRole("heading", { level: 2, name: "이렇게 계산해요" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["계산 기준", "예시", "자주 묻는 것"]);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("기준은 목록 항목, 예시는 문단, 문답은 질문·답 짝으로 그린다", () => {
    render(<HowItWorks content={base} />);
    const section = screen.getByTestId("how-it-works");
    expect(within(section).getAllByRole("listitem").map((li) => li.textContent)).toEqual(base.basis);
    expect(screen.getByText("예시 첫 줄입니다.").tagName).toBe("P");
    expect(screen.getByText("예시 둘째 줄입니다.").tagName).toBe("P");
    expect(screen.getByText("질문 하나?").tagName).toBe("DT");
    expect(screen.getByText("답 하나입니다.").tagName).toBe("DD");
    expect(section.querySelectorAll("dt")).toHaveLength(2);
  });

  it("접지 않는다 — 서버 HTML 에 글이 다 있고 details 가 없다", () => {
    const html = renderToString(<HowItWorks content={base} />);
    expect(html).not.toContain("<details");
    for (const s of [...base.basis, ...base.example, "질문 둘?", "답 둘입니다."]) expect(html).toContain(s);
  });

  it("쉼표 든 숫자는 줄이 안 바뀌게 한 덩어리로 묶는다(webkit 이 쉼표 뒤에서 끊음)", () => {
    render(<HowItWorks content={{ ...base, example: ["한도는 1억 5,000만원, 이자는 1,234,567원입니다."] }} />);
    const spans = [...screen.getByTestId("how-it-works").querySelectorAll("span.whitespace-nowrap")].map((s) => s.textContent);
    expect(spans).toEqual(["5,000", "1,234,567"]);
    expect(screen.getByText(/한도는 1억/).textContent).toBe("한도는 1억 5,000만원, 이자는 1,234,567원입니다.");
  });

  it("소수점·「~」·「%」·닫는 괄호까지 한 덩어리로 묶고, 글자는 그대로다", () => {
    const line = "특례 0.05~0.35%, 공제(5년 20%·15년 50%)으로 더하고 (7억 × 2 − 3)% ≈ 1.67%입니다. 1평은 3.3058㎡, 7월 16~31일, 집 2채입니다.";
    render(<HowItWorks content={{ ...base, basis: [line] }} />);
    const li = screen.getByRole("listitem");
    expect([...li.querySelectorAll("span.whitespace-nowrap")].map((s) => s.textContent)).toEqual([
      "0.05~0.35%", "20%", "50%)", "3)%", "1.67%", "3.3058", "16~31",
    ]);
    expect(li.textContent).toBe(line);
  });

  it("「85㎡」는 단위까지 한 덩어리다(크롬 360px 에서 ㎡ 앞이 갈림)", () => {
    render(<HowItWorks content={{ ...base, basis: ["전용 85㎡ 이하 1주택입니다."] }} />);
    expect([...screen.getByRole("listitem").querySelectorAll("span.whitespace-nowrap")].map((s) => s.textContent)).toEqual(["85㎡"]);
  });

  it("문답의 답도 숫자를 묶는다", () => {
    render(<HowItWorks content={{ ...base, faq: [{ q: "질문?", a: "1%에서 3%까지, 1.67%처럼 나옵니다." }] }} />);
    const dd = screen.getByTestId("how-it-works").querySelector("dd");
    expect([...(dd?.querySelectorAll("span.whitespace-nowrap") ?? [])].map((s) => s.textContent)).toEqual(["1%", "3%", "1.67%"]);
    expect(dd?.textContent).toBe("1%에서 3%까지, 1.67%처럼 나옵니다.");
  });

  it("표는 줄 때만 그리고, 그때 표 제목은 h3 이다", () => {
    const { unmount } = render(<HowItWorks content={base} />);
    expect(screen.queryByRole("table")).toBeNull();
    unmount();
    render(<HowItWorks content={{ ...base, table: { title: "표 제목", head: ["가", "나"], rows: [["1", "2"], ["3", "4"]] } }} />);
    expect(screen.getByRole("heading", { level: 3, name: "표 제목" })).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((c) => c.textContent)).toEqual(["가", "나"]);
    expect(screen.getAllByRole("cell").map((c) => c.textContent)).toEqual(["1", "2", "3", "4"]);
  });

  it("「바뀐 기록」은 기록이 있을 때만 문답 아래에 그린다 — 날짜 · 종류 — 글", () => {
    for (const changes of [undefined, []]) {
      const { unmount } = render(<HowItWorks content={{ ...base, changes }} />);
      expect(screen.queryByRole("heading", { name: "바뀐 기록" })).toBeNull();
      unmount();
    }
    render(<HowItWorks content={{ ...base, changes: [
      { date: "2027-01-09", kind: "법 개정 반영", text: "새 법을 넣었습니다." },
      { date: "2026-12-22", kind: "계산 고침", text: "전용 85㎡ 이하를 고쳤습니다." },
    ] }} />);
    const headings = screen.getAllByRole("heading", { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual(["계산 기준", "예시", "자주 묻는 것", "바뀐 기록"]);
    expect([...(headings[3].nextElementSibling?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
      "2027년 1월 9일 · 법 개정 반영 — 새 법을 넣었습니다.",
      "2026년 12월 22일 · 계산 고침 — 전용 85㎡ 이하를 고쳤습니다.",
    ]);
  });
});
