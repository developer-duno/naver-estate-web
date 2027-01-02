/**
 * 보유세 화면의 글이 손님 말로 쓰였는지 지킨다 (세션 604).
 * 화면에 그려진 글자만 본다 — 코드 주석에 같은 낱말이 있어도 걸리지 않는다.
 * 실행: npx vitest run src/app/tools/property-tax/__tests__/plain-words.test.tsx
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import PropertyTaxToolPage from "../page";
import PropertyTaxNotices, { NOTICE_MESSAGES } from "../PropertyTaxNotices";
import type { PropertyTaxNoticeKey } from "@/lib/property-tax-types";
import { TestQueryProvider } from "@/test-setup";

const INSIDE_WORDS = /PDF #|박제|세션 ?\d+|토글|BRACKETS|자동 차단|자동 비활성화|본인 책임/;
const ALL_KEYS = Object.keys(NOTICE_MESSAGES) as PropertyTaxNoticeKey[];

const renderPage = () => render(<TestQueryProvider><PropertyTaxToolPage /></TestQueryProvider>).container;
const noticeOf = (key: PropertyTaxNoticeKey) => {
  render(<PropertyTaxNotices notes={[key]} />);
  return screen.getByRole("note");
};
/** 글자와 함께 손님이 듣는 이름(aria-label)도 본다 */
const wordsOf = (root: HTMLElement) =>
  [root.textContent, ...[...root.querySelectorAll("[aria-label]")].map((el) => el.getAttribute("aria-label"))].join("\n");

describe("만드는 쪽 말이 화면에 없다", () => {
  it("결과 안내 전부", () => {
    expect(ALL_KEYS.length).toBeGreaterThan(20);
    render(<PropertyTaxNotices notes={ALL_KEYS} />);
    expect(screen.getAllByRole("note")).toHaveLength(ALL_KEYS.length);
    expect(screen.getAllByRole("note").map((el) => el.textContent).join("\n")).not.toMatch(INSIDE_WORDS);
  });

  it("머리글과 입력 칸 — 처음 화면 · 1세대 1주택자 · 부부 특례 · 보유기간 특례 · 법인", () => {
    const root = renderPage();
    const check = () => expect(wordsOf(root)).not.toMatch(INSIDE_WORDS);
    check();
    fireEvent.change(screen.getByLabelText(/^공시가격 \(만원\)/), { target: { value: "150000" } });
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    fireEvent.change(screen.getByLabelText("① 일시적2주택 (신규주택) 채수"), { target: { value: "1" } });
    expect(root).toHaveTextContent("해당하는 집만 넣고, 모르면 비워 두세요.");
    check();
    fireEvent.click(screen.getByRole("radio", { name: "이미 신청 완료" }));
    expect(screen.getByLabelText("원래 집을 산 해")).toBeInTheDocument();
    check();
    fireEvent.click(screen.getByLabelText(/부부 공동명의 1주택자 특례/));
    expect(root).toHaveTextContent("한 사람이 모두 가진 것으로 보고 계산하므로 지분을 넣지 않습니다.");
    check();
    fireEvent.click(screen.getByLabelText(/법인이 가진 집/));
    expect(root).toHaveTextContent("단일세율 대신 일반 누진세율로 계산하고");
    check();
  });
});

describe("긴 안내 둘은 조건이 접혀 있다", () => {
  it.each<[PropertyTaxNoticeKey, [string, number][]]>([
    ["special-houses-applied", [["조건 보기 (5종)", 6]]],
    ["rate-apply-exclusion-applied", [["조건 보기 (4종)", 4], ["이 계산기에 칸이 없는 집", 0]]],
  ])("%s", (key, folds) => {
    const note = noticeOf(key);
    const found = [...note.querySelectorAll("details")];
    expect(found.map((d) => [d.querySelector("summary span")!.textContent, d.querySelectorAll("li").length])).toEqual(folds);
    for (const d of found) expect(d.open).toBe(false);
    // 조건 글은 접힌 것 안에만 있다
    const outside = [...note.children].filter((el) => el.tagName !== "DETAILS").map((el) => el.textContent).join("\n");
    expect(outside).not.toMatch(/기준시가|시·군·구/);
    expect(note).toHaveTextContent("기준시가");
  });
});

// 조세특례제한법 시행령 §98조의8 · 종합부동산세법 §17⑤ 2호
it("돈이 걸린 조건 — 미분양 집 산 값 · 안 팔면 다시 내는 세금은 접지 않아도 보인다", () => {
  const note = noticeOf("special-houses-applied");
  const unsold = [...note.querySelectorAll("li")].find((li) => li.textContent?.includes("미분양"))!;
  expect(unsold).toHaveTextContent(/산 값[^.]*7억원/);
  const outside = [...note.children].filter((el) => el.tagName !== "DETAILS").map((el) => el.textContent).join("\n");
  expect(outside).toContain("팔지 않으면 줄여 준 세금에 이자를 붙여 다시 냅니다.");
});

it("60% 안내와 재산세를 빼는 안내는 쉬운 말이고, 화면에 없는 안내를 가리키지 않는다", () => {
  for (const key of ["fair-market-ratio-60", "comprehensive-property-tax-credit"] as const) {
    const { title, body } = NOTICE_MESSAGES[key];
    expect(title + body).not.toMatch(/안내 참조|본 계산기|산출세액|분자|분모|공정시장가액비율|§/);
  }
});

it("같은 세대 안내가 가리키는 칸이 실제로 있다", () => {
  renderPage();
  fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
  expect(screen.getByLabelText(/부부 공동명의 1주택자 특례 신청/)).toBeInTheDocument();
  expect(NOTICE_MESSAGES["co-owner-same-household-9e"].body).toContain("위 입력 칸의 「부부 공동명의 1주택자 특례 신청」");
});

describe("사용법 글이 화면의 칸 이름을 그대로 부른다", () => {
  it("취득세 사용법 — 나이를 재는 날", () => {
    const guide = readFileSync(resolve(process.cwd(), "src/content/blog/acquisition-tax-tool-guide.mdx"), "utf-8");
    expect(guide).toContain("잔금일(먼저 등기하면 등기일)의 만 나이로 셈합니다");
    expect(guide).toContain("법에는 나이를 재는 날이 따로 적혀 있지 않습니다");
  });

  it("원래 집을 산 해 · 법인이 가진 집", () => {
    const guide = readFileSync(resolve(process.cwd(), "src/content/blog/property-tax-tool-guide.mdx"), "utf-8");
    renderPage();
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    fireEvent.click(screen.getByRole("radio", { name: "이미 신청 완료" }));
    for (const name of ["원래 집을 산 해", "법인이 가진 집"]) {
      expect(guide).toContain(`"${name}"`);
      expect(screen.getByLabelText(new RegExp(`^${name}`))).toBeInTheDocument();
    }
  });
});

describe("해마다 다시 신청하라고 하지 않는다", () => {
  // 종합부동산세법 시행령 §4의3④ · §5의2⑤ — 바뀐 것이 없으면 다음 해부터 안 해도 된다
  it.each<PropertyTaxNoticeKey>(["special-houses-applied", "rate-apply-exclusion-applied", "spouse-joint-single-house-applied"])("%s", (key) => {
    const text = noticeOf(key).textContent ?? "";
    expect(text).toContain("바뀐 것이 없으면 다음 해부터는 안 해도 됩니다.");
    expect(text).not.toContain("매년");
  });

  it("보유기간 특례 신청 예정 — 신청서는 다음 해부터 안 내도 된다", () => {
    const text = noticeOf("hold-period-special-planned").textContent ?? "";
    expect(text).toContain("처음에 9월 16~30일에");
    expect(text).toContain("바뀐 것이 없으면 다음 해부터는 안 내도 됩니다.");
    expect(text).not.toMatch(/매년|해마다/);
  });

  it("같은 세대가 함께 가진 집 — 부부 특례 신청", () => {
    const text = noticeOf("co-owner-same-household-9e").textContent ?? "";
    expect(text).toContain("신청(처음에 9월 16~30일 · 바뀐 것이 없으면 다음 해부터는 안 해도 됨)");
    expect(text).not.toMatch(/매년|해마다/);
  });

  // 종합부동산세법 시행령 §3⑨ 단서
  it("집마다 줄 아래 설명 — 합산배제 신고", () => {
    renderPage();
    fireEvent.click(screen.getByLabelText("2주택"));
    const line = screen.getByText("합산배제", { selector: "strong" }).closest("p")!;
    expect(line).toHaveTextContent("신고는 처음에 9월 16~30일에 하고, 바뀐 것이 없으면 다음 해부터는 안 해도 됩니다.");
    expect(line.textContent).not.toMatch(/매년|해마다/);
  });

  it("입력 칸 도움말 — 부부 특례 · 세율용 4종", () => {
    renderPage();
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    for (const name of [/부부 공동명의 1주택자 특례 신청/, /세율을 정할 때 집 수에서 빼는 집 4종/]) {
      const box = screen.getByText(name).closest("fieldset, div")!;
      expect(within(box as HTMLElement).getAllByText(/처음에 9월 16~30일에 신청합니다.*바뀐 것이 없으면 다음 해부터는 안 해도 됩니다/).length).toBeGreaterThan(0);
    }
  });
});

// 조세특례제한법 시행령 §104조의13② — 소유관계가 그대로면 증명 서류만 빠지고 신고서는 해마다 낸다
it("향교·종교단체 신고서는 해마다 낸다", () => {
  const text = noticeOf("religious-filing-deadline").textContent ?? "";
  expect(text).toContain("해마다 9월 16~30일에");
  expect(text).toContain("신고서는 해마다 냅니다");
  expect(text).not.toMatch(/다음 해부터는 안 (해|내)도/);
});
