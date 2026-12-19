/**
 * 보유세 계산기 — 집 여러 채를 집마다 한 줄씩 (세션 569).
 * 주택 수 고르기 ↔ 줄 수, 값 이어짐, 숨은 칸 값이 계산에 새지 않음, 합산배제·지분·작년 값·단지 불러오기가 그 집에만 들어가는지 본다.
 * 세금 숫자의 식은 src/lib/__tests__/property-tax-homes.test.ts 에 있다.
 *
 * 실행: npx vitest run src/app/tools/property-tax/__tests__/PropertyTaxHomeRows.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import PropertyTaxCalculator from "../PropertyTaxCalculator";
import { calculatePropertyTax } from "@/lib/property-tax";
import { TestQueryProvider } from "@/test-setup";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// 계산은 진짜 그대로 두고, 화면이 엔진에 무엇을 넘겼는지만 본다
vi.mock("@/lib/property-tax", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/property-tax")>();
  return { ...actual, calculatePropertyTax: vi.fn(actual.calculatePropertyTax) };
});
vi.mock("@/lib/api/complex", () => ({
  getOfficialPrices: () => Promise.resolve({
    complex_no: "C001", year: "2026", items: [{ prvuse_ar: 84.43, price_median: 650_000_000, ho_count: 200 }],
  }),
  searchComplexesDb: () => Promise.resolve({ complexes: [] }),
}));
vi.mock("@/hooks/useFavorites", () => ({
  useFavorites: () => ({ favorites: [{ complex_no: "C001", complex_name: "은마아파트", added_at: 0 }], isFavorite: () => true, toggle: vi.fn() }),
}));
vi.mock("@/hooks/useCompare", () => ({ useCompare: () => ({ list: [] }) }));

const renderCalc = () => render(<TestQueryProvider><PropertyTaxCalculator /></TestQueryProvider>);
const input = (name: string) => screen.getByRole("spinbutton", { name }) as HTMLInputElement;
const fill = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const pick = (label: "1주택" | "2주택" | "3주택 이상") => fireEvent.click(screen.getByLabelText(label));
const homeGroups = () => screen.queryAllByRole("group", { name: /^집 \d+$/ });
const lastInput = () => vi.mocked(calculatePropertyTax).mock.lastCall![0];
const total = (won: string) => expect(screen.getByText(won, { selector: ".text-2xl" })).toBeInTheDocument();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-01T00:00:00+09:00"));
});
afterEach(() => { vi.useRealTimers(); });

describe("주택 수 고르기 ↔ 집 줄", () => {
  it("1주택이면 줄이 없고 한 채용 칸 그대로, 2주택이면 2줄 · 3주택 이상이면 3줄과 「+ 집 추가」", () => {
    renderCalc();
    expect(homeGroups()).toHaveLength(0);
    expect(input("공시가격 (만원)")).toBeInTheDocument();
    pick("2주택");
    expect(homeGroups()).toHaveLength(2);
    // 한 채용 칸(공시가격·작년 공시가격·작년 재산세액·지분)과 위쪽 단지 불러오기는 숨는다
    for (const name of ["공시가격 (만원)", "작년 공시가격 (만원, 선택)", "작년 재산세액 (만원, 선택)", /공동명의 본인 지분/]) {
      expect(screen.queryByRole("spinbutton", { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByLabelText("단지 검색")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ 집 추가" })).not.toBeInTheDocument();
    pick("3주택 이상");
    expect(homeGroups()).toHaveLength(3);
    expect(screen.getByRole("button", { name: "+ 집 추가" })).toBeInTheDocument();
  });

  it("「+ 집 추가」는 10채까지", () => {
    renderCalc();
    pick("3주택 이상");
    for (let i = 0; i < 7; i++) fireEvent.click(screen.getByRole("button", { name: "+ 집 추가" }));
    expect(homeGroups()).toHaveLength(10);
    expect(screen.queryByRole("button", { name: "+ 집 추가" })).not.toBeInTheDocument();
    expect(lastInput().homes).toHaveLength(10);
  });

  it("지우면 그 집만 빠지고 뒤 집이 당겨지며, 주택 수 고르기도 줄 수를 따라간다 (3 → 2 → 1주택)", () => {
    renderCalc();
    pick("3주택 이상");
    fill("집 1 공시가격 (만원)", "70000");
    fill("집 2 공시가격 (만원)", "65000");
    fill("집 3 공시가격 (만원)", "50000");
    fireEvent.click(screen.getByRole("button", { name: "집 2 지우기" }));
    expect(homeGroups()).toHaveLength(2);
    expect((screen.getByLabelText("2주택") as HTMLInputElement).checked).toBe(true);
    expect([input("집 1 공시가격 (만원)").value, input("집 2 공시가격 (만원)").value]).toEqual(["70000", "50000"]);
    fireEvent.click(screen.getByRole("button", { name: "집 1 지우기" }));
    expect((screen.getByLabelText("1주택") as HTMLInputElement).checked).toBe(true);
    expect(input("공시가격 (만원)").value).toBe("50000"); // 남은 집이 한 채용 칸으로
  });

  it("주택 수를 줄여 안 보이던 줄은, 보이는 줄을 지워도 끼어들지 않는다", () => {
    renderCalc();
    pick("3주택 이상");
    fill("집 3 공시가격 (만원)", "50000");
    pick("2주택");
    expect(homeGroups()).toHaveLength(2);
    expect(lastInput().homes).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "집 2 지우기" }));
    expect((screen.getByLabelText("1주택") as HTMLInputElement).checked).toBe(true);
    pick("2주택");
    expect(input("집 2 공시가격 (만원)").value).toBe("");
  });

  it("1채 ↔ 2채: 집 1 의 공시가격·지분·작년 값이 이어지고, 2채로 다시 가면 집 2 값도 살아 있다", () => {
    renderCalc();
    fill("공시가격 (만원)", "70000");
    fireEvent.change(screen.getByLabelText(/공동명의 본인 지분/), { target: { value: "60" } });
    fill("작년 공시가격 (만원, 선택)", "62000");
    fill("작년 재산세액 (만원, 선택)", "80.5");
    pick("2주택");
    expect(["공시가격 (만원)", "내 지분 (%)", "작년 공시가격 (만원, 선택)", "작년 재산세액 (만원, 선택)"].map((n) => input(`집 1 ${n}`).value))
      .toEqual(["70000", "60", "62000", "80.5"]);
    fill("집 2 공시가격 (만원)", "65000");
    fill("집 1 공시가격 (만원)", "71000");
    pick("1주택");
    expect(input("공시가격 (만원)").value).toBe("71000");
    expect((screen.getByLabelText(/공동명의 본인 지분/) as HTMLInputElement).value).toBe("60");
    pick("2주택");
    expect(input("집 2 공시가격 (만원)").value).toBe("65000");
  });

  it("초기화는 모든 줄을 비우고 1주택으로 돌아간다", () => {
    renderCalc();
    pick("3주택 이상");
    fill("집 1 공시가격 (만원)", "70000");
    fill("집 3 공시가격 (만원)", "50000");
    fireEvent.click(screen.getByRole("checkbox", { name: /^집 2 합산배제/ }));
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(input("공시가격 (만원)").value).toBe("");
    pick("3주택 이상");
    for (const n of [1, 2, 3]) expect(input(`집 ${n} 공시가격 (만원)`).value).toBe("");
    expect((screen.getByRole("checkbox", { name: /^집 2 합산배제/ }) as HTMLInputElement).checked).toBe(false);
  });
});

describe("집 줄 → 계산", () => {
  it("7억 + 6.5억 = 3,010,096원 · 결과 카드에 집마다 재산세", () => {
    renderCalc();
    pick("2주택");
    fill("집 1 공시가격 (만원)", "70000");
    fill("집 2 공시가격 (만원)", "65000");
    total("3,010,096원");
    expect(screen.getByRole("row", { name: "재산세 (2채를 따로 계산해 더함) 1,980,000원" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "└ 집 1 (0.4% 구간) 1,050,000원" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "└ 집 2 (0.4% 구간) 930,000원" })).toBeInTheDocument();
  });

  it("합산배제를 체크한 집만 종부세에서 빠져 합계가 줄고, 풀면 되돌아온다", () => {
    renderCalc();
    pick("3주택 이상");
    fill("집 1 공시가격 (만원)", "120000");
    fill("집 2 공시가격 (만원)", "70000");
    fill("집 3 공시가격 (만원)", "65000");
    const before = screen.getByText(/원$/, { selector: ".text-2xl" }).textContent!;
    fireEvent.click(screen.getByRole("checkbox", { name: /^집 2 합산배제/ }));
    expect(lastInput().homes?.map((h) => h.excluded)).toEqual([false, true, false]);
    total("6,927,846원");
    expect(screen.getByRole("row", { name: "└ 집 2 (0.4% 구간) · 합산배제 1,050,000원" })).toBeInTheDocument();
    expect(screen.getByText("합산배제 신고: 1채를 종부세에서 뺌 (종부세 주택 수 2채)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /^집 2 합산배제/ }));
    total(before);
    expect(before).not.toBe("6,927,846원");
  });

  it("지분이 하나라도 100% 미만이면 「내가 내는 돈」 이름표", () => {
    renderCalc();
    pick("2주택");
    fill("집 1 공시가격 (만원)", "160000");
    fill("집 2 공시가격 (만원)", "90000");
    expect(screen.getByText("총 부담 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
    fill("집 1 내 지분 (%)", "50");
    total("5,190,819원");
    expect(screen.getByText("내가 내는 돈 (재산세 + 종부세 + 농특세)")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "└ 집 1 (0.4% 구간) · 내 지분 50% 1,605,000원" })).toBeInTheDocument();
  });

  it("1주택으로 돌아오면 집 1 의 합산배제 체크도 집 2 값도 계산에 새지 않는다", () => {
    renderCalc();
    fill("공시가격 (만원)", "150000");
    const one = screen.getByText(/원$/, { selector: ".text-2xl" }).textContent!;
    pick("2주택");
    fill("집 2 공시가격 (만원)", "90000");
    fireEvent.click(screen.getByRole("checkbox", { name: /^집 1 합산배제/ }));
    pick("1주택");
    expect(lastInput().homes).toBeUndefined();
    total(one);
    expect(screen.queryByText(/합산배제 신고:/)).not.toBeInTheDocument();
  });

  it("부부 특례 체크한 채 2주택 → 집 1 의 작년 재산세액은 내 몫으로 받고 옛 상한 110% 가 걸린다 (5억 · 20만원 → 220,000원)", () => {
    renderCalc();
    fill("공시가격 (만원)", "50000");
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    fireEvent.click(screen.getByLabelText(/부부 공동명의 1주택자 특례 신청/));
    expect(screen.getByText("두 분 작년 재산세 합계(집 전체)")).toBeInTheDocument();
    pick("2주택");
    expect(screen.queryByText("두 분 작년 재산세 합계(집 전체)")).not.toBeInTheDocument();
    expect(screen.getByText(/공동명의면 내 몫이고/)).toBeInTheDocument();
    fill("집 1 작년 재산세액 (만원, 선택)", "20");
    total("220,000원");
  });

  it("작년 공시가격이 빈 집이 있으면 어느 집인지 안내한다 · 합산배제한 집은 비어 있어도 된다", () => {
    renderCalc();
    pick("3주택 이상");
    fill("집 1 공시가격 (만원)", "150000");
    fill("집 1 작년 공시가격 (만원, 선택)", "100000");
    fill("집 2 공시가격 (만원)", "110000");
    fill("집 3 공시가격 (만원)", "70000");
    fireEvent.click(screen.getByRole("checkbox", { name: /^집 3 합산배제/ }));
    expect(screen.getByText(/^집 2에 작년 공시가격이 없습니다\. 합산배제하지 않은 집 모두에/)).toBeInTheDocument();
    expect(screen.getByText(/^집 1에만 적용했습니다\. 지방세법 §110③/)).toBeInTheDocument();
    fill("집 2 작년 공시가격 (만원, 선택)", "80000");
    total("9,673,083원");
    expect(screen.getByText(/^합산배제한 집은 올해와 작년 모두 빼고 견주었습니다/)).toBeInTheDocument();
  });

  it("작년 1주택 특례 칸은 작년 재산세액을 넣은 그 집에만 생긴다", () => {
    renderCalc();
    pick("2주택");
    fill("집 1 공시가격 (만원)", "65000");
    fill("집 2 공시가격 (만원)", "70000");
    fill("집 2 작년 재산세액 (만원, 선택)", "42");
    const boxes = screen.getAllByRole("checkbox", { name: /작년엔 1주택 특례세율로 냈어요$/ });
    expect(boxes).toHaveLength(1);
    fireEvent.click(boxes[0]);
    expect(lastInput().homes?.map((h) => h.prevYearSingleRate)).toEqual([false, true]);
    expect(screen.getByText(/^집 2: 작년 세금 420,000원을 일반세율로 다시 계산하면 570,000원입니다\. /)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/법인 보유/)); // 칸이 사라지면 체크도 안 넘어간다
    expect(lastInput().homes?.map((h) => h.prevYearSingleRate)).toEqual([false, false]);
  });

  it("법인이면 지분 칸이 꺼지고 합산배제는 쓸 수 있다", () => {
    renderCalc();
    pick("2주택");
    fireEvent.click(screen.getByLabelText(/법인 보유/));
    expect(input("집 1 내 지분 (%)")).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /^집 1 합산배제/ })).toBeEnabled();
  });
});

describe("집 줄에 붙는 안내 (세션 569 2차)", () => {
  const corpException = /법인은 조정대상지역의 매입임대주택\(장기일반·단기\)이면, .*2020년 6월 17일.* 합산배제가 안 되니/;
  const personException = /집이 있는 세대가 조정대상지역에서 새로 산 매입임대주택과 2020년 7월 11일 이후/;
  const onlyOneLeft = /한 채만 남습니다/; // 「집 N」 자리에 무엇이 와도 잡는다
  const blankRow = /주택 수에 넣어 계산했습니다/;
  const exclude = (n: number) => fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(`^집 ${n} 합산배제`) }));

  it("합산배제가 안 되는 집 설명은 법인 버튼에 따라 법인용·개인용 하나만 나온다", () => {
    renderCalc();
    pick("2주택");
    const expectOnly = (shown: RegExp, hidden: RegExp) => {
      expect(screen.getByText(shown)).toBeInTheDocument();
      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
    };
    expectOnly(personException, corpException);
    fireEvent.click(screen.getByLabelText(/법인 보유/));
    expectOnly(corpException, personException);
    fireEvent.click(screen.getByLabelText(/법인 보유/));
    expectOnly(personException, corpException);
    expect(screen.getByRole("link", { name: "합산배제가 안 되는 집 자세히 보기" })).toHaveAttribute("href", "/blog/property-tax-exclusion-guide");
  });

  it("빈 줄도 주택 수에 넣었다는 안내는 빈 줄이 있을 때만 — 합산배제한 빈 줄은 주택 수에서 빠지므로 말하지 않는다", () => {
    renderCalc();
    pick("3주택 이상");
    fill("집 1 공시가격 (만원)", "300000");
    expect(screen.getByText("공시가격이 빈 집 2·집 3도 주택 수에 넣어 계산했습니다. 없는 집이면 그 줄을 지우세요.")).toBeInTheDocument();
    exclude(2);
    expect(screen.getByText(/^공시가격이 빈 집 3도 주택 수에/)).toBeInTheDocument();
    exclude(2);
    fill("집 2 공시가격 (만원)", "200000");
    const threeHomes = screen.getByText(/원$/, { selector: ".text-2xl" }).textContent!;
    fireEvent.click(screen.getByRole("button", { name: "집 3 지우기" })); // 안내대로 지우면 2채 세율로 줄어든다
    expect(screen.queryByText(blankRow)).not.toBeInTheDocument();
    expect(screen.getByText(/원$/, { selector: ".text-2xl" }).textContent).not.toBe(threeHomes);
  });

  it("합산배제를 빼고 한 채만 남으면 12억 공제 안내 — 두 채가 남거나 모두 뺐거나 법인이면 안 나온다", () => {
    renderCalc();
    pick("3주택 이상");
    fill("집 1 공시가격 (만원)", "70000");
    fill("집 2 공시가격 (만원)", "150000");
    fill("집 3 공시가격 (만원)", "60000");
    expect(screen.queryByText(onlyOneLeft)).not.toBeInTheDocument();
    exclude(1);
    expect(screen.queryByText(onlyOneLeft)).not.toBeInTheDocument(); // 두 채 남음
    exclude(3);
    expect(screen.getByText(/합산배제한 집을 빼면 집 2 한 채만 남습니다/)).toHaveTextContent(/12억 원을 공제받을 수 있습니다.*주민등록을 두고 실제로 살고 있어야 합니다.*이 계산기는 9억 원만 공제/);
    fireEvent.click(screen.getByLabelText(/법인 보유/));
    expect(screen.queryByText(onlyOneLeft)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/법인 보유/));
    exclude(2);
    for (const n of [1, 2, 3]) expect(screen.getByRole("checkbox", { name: new RegExp(`^집 ${n} 합산배제`) })).toBeChecked();
    expect(screen.queryByText(onlyOneLeft)).not.toBeInTheDocument(); // 모두 뺌
  });

  it("남은 한 채의 공시가격이 비어 있으면 12억 공제 안내를 띄우지 않고, 넣으면 띄운다", () => {
    renderCalc();
    pick("2주택");
    fill("집 1 공시가격 (만원)", "70000");
    exclude(1);
    expect(screen.queryByText(onlyOneLeft)).not.toBeInTheDocument();
    fill("집 2 공시가격 (만원)", "150000");
    expect(screen.getByText(/합산배제한 집을 빼면 집 2 한 채만 남습니다/)).toBeInTheDocument();
  });

  it("공시가격이 음수이거나 너무 큰 집은 몇 번째 집인지 알려 준다 · 빈 줄과 1주택 화면은 예전 글 그대로", () => {
    renderCalc();
    const wrong = /공시가격을 확인해 주세요/;
    pick("3주택 이상");
    expect(screen.getByText(/공시가격을 입력하세요/)).toBeInTheDocument(); // 모두 빈 줄
    expect(screen.queryByText(wrong)).not.toBeInTheDocument();
    fill("집 1 공시가격 (만원)", "70000");
    fill("집 2 공시가격 (만원)", "-5");
    expect(screen.getByText(/^집 2의 공시가격을 확인해 주세요/)).toBeInTheDocument();
    expect(screen.queryByText(/공시가격을 입력하세요/)).not.toBeInTheDocument();
    fill("집 3 공시가격 (만원)", "700000000000");
    expect(screen.getByText(/^집 2·집 3의 공시가격을 확인해 주세요/)).toBeInTheDocument();
    fill("집 2 공시가격 (만원)", "65000");
    fill("집 3 공시가격 (만원)", "");
    expect(screen.queryByText(wrong)).not.toBeInTheDocument();
    fill("집 1 공시가격 (만원)", "-5");
    pick("1주택");
    expect(screen.getByText(/공시가격을 입력하세요/)).toBeInTheDocument();
    expect(screen.queryByText(wrong)).not.toBeInTheDocument();
  });

  it("안내 글에 별표·영어 열쇠 이름이 그대로 보이지 않는다 (굵은 글씨로)", () => {
    renderCalc();
    fill("공시가격 (만원)", "150000");
    const notes = screen.getAllByRole("note").map((n) => n.textContent).join("\n");
    expect(notes).not.toMatch(/\*\*|`/);
    expect(screen.getByText(/^합산배제·공동명의·법인 단일세율.*모두 반영 완료$/).tagName).toBe("STRONG");
  });

  it("1주택 화면에는 세 안내가 모두 없다", () => {
    renderCalc();
    fill("공시가격 (만원)", "150000");
    fireEvent.click(screen.getByLabelText(/법인 보유/));
    for (const text of [corpException, personException, onlyOneLeft, blankRow]) expect(screen.queryByText(text)).not.toBeInTheDocument();
  });
});

describe("복사 글·상한 설명·부부 특례", () => {
  it("복사 글에 집마다 재산세와 합산배제 표시가 들어간다", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    renderCalc();
    pick("2주택");
    fill("집 1 공시가격 (만원)", "120000");
    fill("집 2 공시가격 (만원)", "70000");
    fireEvent.click(screen.getByRole("checkbox", { name: /^집 2 합산배제/ }));
    fireEvent.click(screen.getByRole("button", { name: "보유세 결과 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining("\n재산세 3,300,000원 = 집 1 2,250,000원 + 집 2 1,050,000원(합산배제)\n"),
    ));
    vi.unstubAllGlobals();
  });

  it("1.5배 상한으로 깎았을 때 「합산배제한 집은 빼고 견줌」은 합산배제한 집이 있을 때만", () => {
    renderCalc();
    pick("3주택 이상");
    fill("집 1 공시가격 (만원)", "150000");
    fill("집 1 작년 공시가격 (만원, 선택)", "100000");
    fill("집 2 공시가격 (만원)", "110000");
    fill("집 2 작년 공시가격 (만원, 선택)", "80000");
    fill("집 3 공시가격 (만원)", "70000");
    fill("집 3 작년 공시가격 (만원, 선택)", "30000");
    const basis = () => screen.getByText(/^작년 세금은 작년 공시가격으로 다시 계산한 값/);
    expect(basis()).not.toHaveTextContent("합산배제한 집은 빼고 견줌");
    fireEvent.click(screen.getByRole("checkbox", { name: /^집 3 합산배제/ }));
    expect(basis()).toHaveTextContent(/1\.5배 = 7,747,903원\) · 합산배제한 집은 빼고 견줌$/);
  });

  it("부부 특례를 켜면 집 1 의 지분이 비워져 2주택으로 바꿔도 되살아나지 않는다", () => {
    renderCalc();
    fill("공시가격 (만원)", "150000");
    fireEvent.change(screen.getByLabelText(/공동명의 본인 지분/), { target: { value: "60" } });
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    fireEvent.click(screen.getByLabelText(/부부 공동명의 1주택자 특례 신청/));
    pick("2주택");
    expect(input("집 1 내 지분 (%)").value).toBe("");
    expect(lastInput().homes?.[0].ownershipRatio).toBe(1);
  });
});

describe("단지에서 불러오기", () => {
  it("숨은 줄의 불러오기는 닫힌다 (3주택 → 2주택 → 3주택)", () => {
    renderCalc();
    pick("3주택 이상");
    fireEvent.click(screen.getByRole("button", { name: "집 3 단지에서 불러오기" }));
    pick("2주택");
    pick("3주택 이상");
    expect(screen.queryByLabelText("단지 검색")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "집 3 단지에서 불러오기" })).toBeInTheDocument();
  });

  it("누른 집 줄에만 채우고, 한 번에 한 줄만 열린다", async () => {
    renderCalc();
    pick("2주택");
    fill("집 1 공시가격 (만원)", "70000");
    fireEvent.click(screen.getByRole("button", { name: "집 1 단지에서 불러오기" }));
    fireEvent.click(screen.getByRole("button", { name: "집 2 단지에서 불러오기" }));
    expect(screen.getAllByLabelText("단지 검색")).toHaveLength(1);
    const second = within(homeGroups()[1]);
    fireEvent.click(second.getByRole("button", { name: "은마아파트" }));
    await waitFor(() => expect(second.getByLabelText("공시가격 평형 선택")).toBeInTheDocument());
    fireEvent.change(second.getByLabelText("공시가격 평형 선택"), { target: { value: "84.43" } });
    expect([input("집 1 공시가격 (만원)").value, input("집 2 공시가격 (만원)").value]).toEqual(["70000", "65000"]);
    // 집 1 을 지우면 줄 번호가 당겨진다 → 열린 불러오기를 닫는다
    pick("3주택 이상");
    fireEvent.click(screen.getByRole("button", { name: "집 1 지우기" }));
    expect(screen.queryByLabelText("단지 검색")).not.toBeInTheDocument();
  });
});
