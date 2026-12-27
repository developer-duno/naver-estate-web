/**
 * 보유세 「2027년부터 종합부동산세가 바뀝니다」 상자 — 숫자는 종합부동산세법(법률 제22153호) 원문 값으로 단언(세션 582)
 * 실행: npx vitest run src/app/tools/property-tax/__tests__/PropertyTax2027Note.test.tsx
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import PropertyTax2027Note from "../PropertyTax2027Note";
import PropertyTaxToolPage from "../page";
import { TestQueryProvider } from "@/test-setup";

const TITLE = "2027년부터 종합부동산세가 바뀝니다";

/** 상자 안에서 그 이름표로 시작하는 줄의 글 */
function line(label: string): string {
  render(<PropertyTax2027Note />);
  const li = within(screen.getByRole("note", { name: TITLE }))
    .getAllByRole("listitem")
    .find((el) => el.textContent?.startsWith(`${label}:`));
  return li?.textContent ?? "";
}

describe("보유세 2027년 안내 상자", () => {
  it("늘 보이는 글 — 제목과 두 문장은 접는 칸 밖에 있다(부칙 제2조 · 2027년 금액은 계산하지 않음)", () => {
    const { container } = render(<PropertyTax2027Note />);
    const lead = screen.getByText(
      "이 계산기는 2026년 기준입니다. 과세기준일이 2027년 6월 1일인 세금부터 공제와 세율이 바뀌는데, 아직 정해지지 않은 것이 있어 2027년 금액은 계산해 드리지 않습니다.",
    );
    for (const el of [screen.getByText(TITLE), lead]) {
      expect(el.closest("details")).toBeNull();
      expect(el).toBeVisible();
    }
    expect(container.querySelectorAll("details")).toHaveLength(1);
  });

  it("처음엔 닫혀 있고, 열 줄·시행령 문단·근거는 접는 칸 안에 있다 — 펼치면 보인다", () => {
    const { container } = render(<PropertyTax2027Note />);
    const fold = container.querySelector("details") as HTMLDetailsElement;
    const inside = [...container.querySelectorAll("li"), screen.getByText(/70~100%라는 범위만/), screen.getByText(/^근거:/)];
    expect(inside).toHaveLength(12);
    expect(fold.open).toBe(false);
    expect(screen.getByText("무엇이 바뀌나 보기")).toBeVisible();
    for (const el of inside) {
      expect(fold.contains(el)).toBe(true);
      expect(el).not.toBeVisible();
    }
    fold.open = true;
    for (const el of inside) expect(el).toBeVisible();
  });

  it("세금을 내는 기준 — 첫 줄 · 1세대 1주택 14억원 · 그 밖의 개인 9억원 초과(제7조제1항)", () => {
    const text = line("세금을 내는 기준");
    expect(screen.getAllByRole("listitem")[0].textContent).toBe(text);
    expect(text).toContain("1세대 1주택은 12억원에서 오른 14억원, 그 밖의 개인은 부부가 각자 낼 때도 한 사람당 9억원을 넘을 때만 냅니다.");
  });

  it("1세대 1주택 공제 — 거주 14억원 · 비거주 12억원(제8조제1항제1호)", () => {
    expect(line("1세대 1주택 공제")).toContain(
      "그 집에 살면 12억원에서 14억원으로 늘어납니다. 살지 않으면 12억원 그대로입니다.",
    );
  });

  it("부부 공동명의 — 거주 9억원 · 비거주 6억원(제8조제1항제2호)", () => {
    expect(line("부부가 함께 가진 1주택")).toContain("그 집에 살면 9억원 그대로이고, 살지 않으면 6억원으로");
  });

  it("그 밖의 개인 — 4억원 + 5억원 × 거주주택 가액 ÷ 주택가액 합계액(제8조제1항제4호) · 예시 6억 5천만원", () => {
    const text = line("그 밖의 개인 공제");
    expect(text).toContain("「4억원 + 5억원 × 사는 집 가액 ÷ 가진 집 가액 합계」");
    // 4억 + 5억 × 10억 ÷ 20억 = 6억 5천만
    expect(text).toContain("10억원씩이면 6억 5천만원, 가진 집에 살지 않으면 4억원");
  });

  it("부부 신청 — 한 사람 방식과 견주어 적은 쪽(제10조의2제1·2항)", () => {
    expect(line("부부가 함께 가진 1주택")).toContain(
      "신청하면 한 사람이 1세대 1주택자로 내는 방법과 견주어 세무서가 적은 쪽으로 매길 수 있습니다.",
    );
  });

  it("사는 것으로 보는 경우 — 1년 이상 이어서 거주 · 총 4회까지(제8조제2항)", () => {
    const text = line("사는 것으로 보는 경우");
    expect(text).toContain("1년 이상 이어서 산 적이 있고 취학, 요양, 근무 같은 사유");
    expect(text).toContain("모두 4번까지입니다.");
  });

  it("장기보유 세액공제 — 거주 5·10·15년 20·40·50%(제9조제8항), 2027년만 보유 10·20·25% 와 큰 쪽(제9항)", () => {
    const text = line("1세대 1주택 장기보유 세액공제");
    expect(text).toContain("그 집에 산 기간이 5년 이상이면 20%, 10년 이상이면 40%, 15년 이상이면 50% 공제");
    expect(text).toContain("2027년에는 가진 기간으로 셈한 비율(5년 이상 10%, 10년 이상 20%, 15년 이상 25%)과 견주어 큰 쪽");
    expect(text).toContain("2028년부터는 산 기간만");
  });

  it("세액공제 한도 — 80% · 2027년 800만원 · 2028년부터 600만원(제9조제5항)", () => {
    const text = line("1세대 1주택 세액공제 한도");
    expect(text).toContain("80%까지");
    expect(text).toContain("2027년에는 800만원, 2028년부터는 600만원까지만");
  });

  it("신청 기간 — 9월 16일~30일(제8조제6항 · 제9조제12항 · 제10조의2제3항)", () => {
    expect(line("신청 기간")).toContain("그해 9월 16일부터 9월 30일까지 세무서에 신청합니다.");
  });

  it("개인 세율 — 2027년 6억원 초과 1.3~3.5% · 1.3~5.0%, 2028년부터 0.5~5.0% 한 표(제9조제1항)", () => {
    const text = line("개인 세율");
    expect(text).toContain("과세표준 6억원 이하는 2026년과 같고");
    expect(text).toContain("2주택 이하가 1.0~2.7%에서 1.3~3.5%로, 3주택 이상이 1.0~5.0%에서 1.3~5.0%로");
    expect(text).toContain("2028년부터는 집 수와 상관없이 0.5~5.0% 한 표");
  });

  it("법인 세율 — 일반 법인 2주택 이하 2027년 3.5% · 2028년부터 5.0%, 3주택 이상 5.0%(제9조제2항제3호)", () => {
    expect(line("법인 세율")).toContain(
      "2주택 이하가 2027년에 2.7%에서 3.5%로, 2028년부터 5.0%로 오릅니다. 3주택 이상은 5.0% 그대로입니다.",
    );
  });

  it("근거 줄 — 조문과 법률 번호", () => {
    render(<PropertyTax2027Note />);
    expect(screen.getByText(/^근거:/).textContent).toBe(
      "근거: 종합부동산세법 제3조·제7조·제8조·제9조·제10조의2, 부칙 제2조(법률 제22153호, 2026년 12월 22일 공포, 2027년 1월 1일 시행)",
    );
  });

  it("시행령 문단 — 비율은 범위만 정해졌고 시행령이 안 나왔다 · 해가 바뀌면 틀리는 낱말이 없다", () => {
    render(<PropertyTax2027Note />);
    const box = screen.getByRole("note", { name: TITLE });
    expect(box).toHaveTextContent("공정시장가액비율은 2026년에 60%이고, 새 법에는 70~100%라는 범위만 있습니다.");
    expect(box).toHaveTextContent("2026년 12월 27일 현재 그 시행령은 나오지 않았습니다.");
    expect(box.textContent).not.toMatch(/내년|올해|작년|지금/);
  });

  it("보유세 장 — 입력 칸보다 위에 상자가 하나 있다", () => {
    render(
      <TestQueryProvider>
        <PropertyTaxToolPage />
      </TestQueryProvider>,
    );
    const box = screen.getByRole("note", { name: TITLE });
    const input = screen.getByLabelText("공시가격 (만원)");
    expect(box.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
