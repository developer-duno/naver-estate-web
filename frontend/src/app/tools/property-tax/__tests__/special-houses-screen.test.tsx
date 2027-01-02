/**
 * 보유세 화면 — 함께 가진 특례주택 5종 (세션 604 · 백로그 B143).
 * 금액은 계산 시험(lib/__tests__/property-tax-special-houses-base.test.ts)의 손셈 값과 같다: 공시 18억 · 1세대1주택 · 60세 · 10년.
 * 실행: npx vitest run src/app/tools/property-tax/__tests__/special-houses-screen.test.tsx
 */
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import PropertyTaxToolPage from "../page";
import { TestQueryProvider } from "@/test-setup";

const WITHIN_5 = /^상속받은 지 5년이 안 됨/;
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** 18억 · 1세대1주택 · 60세 · 10년을 넣은 화면 */
function openPage() {
  render(<TestQueryProvider><PropertyTaxToolPage /></TestQueryProvider>);
  set("공시가격 (만원)", "180000");
  fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
  set("연령 (만 나이)", "60");
  set("보유연수", "10");
}
function addSpecial(label: string, count: number, manwon?: number) {
  set(`${label} 채수`, String(count));
  if (manwon) set(`${label} 1주택당 평균 공시가 (만원)`, String(manwon));
}
/** 결과 표에서 이름이 맞는 줄의 금액 */
const amountOf = (name: RegExp) => screen.getByText(name, { selector: "td" }).nextElementSibling!.textContent;
const noticeTitles = () => screen.getAllByRole("note").map((n) => n.textContent ?? "").join("\n");

describe("상속 줄의 「상속받은 지 5년이 안 됨」 칸", () => {
  it("상속이 1채 이상일 때만 보이고 처음 값은 체크 — 다른 종류로는 안 생긴다", () => {
    openPage();
    expect(screen.queryByLabelText(WITHIN_5)).not.toBeInTheDocument();
    addSpecial("① 일시적2주택 (신규주택)", 1);
    expect(screen.queryByLabelText(WITHIN_5)).not.toBeInTheDocument();
    addSpecial("② 상속주택", 1);
    expect(screen.getByLabelText(WITHIN_5)).toBeChecked();
    expect(screen.getByText("5년이 지났으면 체크를 빼 주세요. 재산세를 매길 때 집 수에 들어가서 원래 집의 재산세가 늘어납니다.")).toBeInTheDocument();
    addSpecial("② 상속주택", 0);
    expect(screen.queryByLabelText(WITHIN_5)).not.toBeInTheDocument();
  });

  it("빼면 세금이 늘고, 채수와 공시가격을 고쳐도 뺀 것이 남는다 — 4,220,176원 → 5,135,182원", () => {
    openPage();
    addSpecial("② 상속주택", 1, 30_000);
    expect(screen.getByText("4,220,176원")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(WITHIN_5));
    expect(screen.getByLabelText(WITHIN_5)).not.toBeChecked();
    expect(screen.getByText("5,135,182원")).toBeInTheDocument();
    addSpecial("② 상속주택", 2, 20_000);
    addSpecial("② 상속주택", 1, 30_000);
    expect(screen.getByLabelText(WITHIN_5)).not.toBeChecked();
    expect(screen.getByText("5,135,182원")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(WITHIN_5));
    expect(screen.getByText("4,220,176원")).toBeInTheDocument();
  });

  it("초기화하면 다시 체크된 채로 시작한다", () => {
    openPage();
    addSpecial("② 상속주택", 1, 30_000);
    fireEvent.click(screen.getByLabelText(WITHIN_5));
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    addSpecial("② 상속주택", 1);
    expect(screen.getByLabelText(WITHIN_5)).toBeChecked();
  });
});

it("부부 공동명의 특례를 켠 동안에는 5종 칸에 「더해지지 않습니다」가 보이고, 끄면 사라진다", () => {
  openPage();
  const told = () => screen.queryByText(/켠 동안에는 여기 넣은 집이 금액에 더해지지 않습니다/);
  const spouse = screen.getByLabelText(/^부부 공동명의 1주택자 특례 신청/);
  expect(told()).not.toBeInTheDocument();
  fireEvent.click(spouse);
  expect(told()).toBeInTheDocument();
  addSpecial("② 상속주택", 1, 30_000);
  expect(screen.getByText("3,220,560원")).toBeInTheDocument(); // 상속 집을 넣기 전과 같은 금액
  fireEvent.click(spouse);
  expect(told()).not.toBeInTheDocument();
  expect(screen.getByText("4,220,176원")).toBeInTheDocument();
});

// 종부세법 시행령 §4의2①③ · 조특법 §71의2② 는 한 채, 상속(§4의2②)과 준공후미분양(조특법 §98의9②)은 채수를 적지 않았다
it("한 채만 되는 세 종류는 1채까지만 고르고 그렇게 적혀 있다", () => {
  openPage();
  const choices = (label: string) => [...screen.getByLabelText<HTMLSelectElement>(`${label} 채수`).options].map((o) => o.textContent);
  for (const label of ["① 일시적2주택 (신규주택)", "③ 지방저가주택", "④ 인구감소지역주택"]) {
    expect(choices(label)).toEqual(["0채", "1채"]);
    expect(screen.getByLabelText(`${label} 채수`).previousElementSibling).toHaveTextContent(`${label}한 채만 됩니다`);
  }
  for (const label of ["② 상속주택", "⑤ 준공후미분양주택"]) {
    expect(choices(label)).toEqual(["0채", "1채", "2채", "3채"]);
    expect(screen.getByLabelText(`${label} 채수`).previousElementSibling).not.toHaveTextContent("한 채만");
  }
});

describe("결과 카드의 재산세 두 줄", () => {
  // 합 = 계산 시험의 재산세 합계: 2,610,000 + 270,000 = 2,880,000 · 3,690,000 + 270,000 = 3,960,000
  it("원래 집 줄에는 원래 집의 비율과 금액만, 함께 가진 집은 따로", () => {
    openPage();
    addSpecial("② 상속주택", 1, 30_000);
    expect(amountOf(/^원래 집 재산세 \(공정시장 45% × 0\.4%\)$/)).toBe("2,610,000원");
    expect(amountOf(/^함께 가진 집의 재산세$/)).toBe("270,000원");
    fireEvent.click(screen.getByLabelText(WITHIN_5));
    expect(amountOf(/^원래 집 재산세 \(공정시장 60% × 0\.4%\)$/)).toBe("3,690,000원");
    expect(amountOf(/^함께 가진 집의 재산세$/)).toBe("270,000원");
  });

  it("특례주택이 없으면 지금처럼 한 줄, 공시가격을 안 넣었으면 0원 줄을 그리지 않는다", () => {
    openPage();
    expect(amountOf(/^재산세 \(공정시장 45% × 0\.4%\)$/)).toBe("2,610,000원");
    expect(screen.queryByText("함께 가진 집의 재산세")).not.toBeInTheDocument();
    addSpecial("② 상속주택", 1);
    expect(amountOf(/^원래 집 재산세/)).toBe("2,610,000원");
    expect(screen.queryByText("함께 가진 집의 재산세")).not.toBeInTheDocument();
  });
});

describe("안내", () => {
  const PRICE = "함께 가진 집의 공시가격을 넣어 주세요";
  const GENERAL = "원래 집의 재산세는 일반 세율로 셈했습니다";
  const RATE = "세율용 칸에는 집 수만 들어갑니다";
  const PRORATED = "함께 가진 집의 몫을 뺀 세액공제";

  it("공시가격을 안 넣었을 때만 넣어 달라고 한다", () => {
    openPage();
    expect(noticeTitles()).not.toContain(PRICE);
    addSpecial("② 상속주택", 1);
    expect(noticeTitles()).toContain(PRICE);
    addSpecial("② 상속주택", 1, 30_000);
    expect(noticeTitles()).not.toContain(PRICE);
  });

  it("원래 집이 일반 세율이 됐을 때만 알린다 — 상속 체크를 빼면 뜬다", () => {
    openPage();
    addSpecial("② 상속주택", 1, 30_000);
    expect(noticeTitles()).not.toContain(GENERAL);
    fireEvent.click(screen.getByLabelText(WITHIN_5));
    expect(noticeTitles()).toContain(GENERAL);
  });

  it("세율용 칸에만 넣은 상속주택은 세금이 빠졌다고 하고, 5종 칸에도 넣으면 사라진다", () => {
    openPage();
    set("① 상속주택 채수 (세율 산정 제외)", "1");
    expect(noticeTitles()).toContain(RATE);
    addSpecial("② 상속주택", 1, 30_000);
    expect(noticeTitles()).not.toContain(RATE);
  });

  it("인구감소지역·준공 후 미분양만 넣으면 세액공제 나눔 안내가 없고, 상속이 있으면 뜬다", () => {
    openPage();
    addSpecial("④ 인구감소지역주택", 1, 30_000);
    addSpecial("⑤ 준공후미분양주택", 1, 50_000);
    expect(screen.getByText("└ 세액공제 (연령+보유)")).toBeInTheDocument();
    expect(noticeTitles()).not.toContain(PRORATED);
    expect(screen.queryByText(/집의 몫을 빼고 적용/)).not.toBeInTheDocument();
    addSpecial("② 상속주택", 1, 30_000);
    expect(noticeTitles()).toContain(PRORATED);
    expect(screen.getByText("└ 나이·보유기간 세액공제는 일시적2주택·상속·지방저가 집의 몫을 빼고 적용")).toBeInTheDocument();
  });

  it("부부 특례를 켜면 함께 가진 집의 값과 세금이 빠졌다고 말하고 금액도 집 한 채 몫이다", () => {
    openPage();
    fireEvent.click(screen.getByLabelText(/부부 공동명의 1주택자 특례 신청/));
    const alone = amountOf(/^재산세 \(/);
    addSpecial("② 상속주택", 1, 30_000);
    expect(amountOf(/^재산세 \(/)).toBe(alone);
    expect(noticeTitles()).toContain("함께 가진 집의 공시가격과 세금은 이 금액에서 빠져 있습니다.");
    expect(noticeTitles()).toContain("보유 주택 수를 2주택 이상으로 고르고 집마다 내 지분과 함께 넣어 볼 수 있습니다.");
  });

  it("작년 공시가격을 넣어 상한을 셈하면 함께 가진 집의 작년 값은 올해와 같다고 보았다고 말한다", () => {
    const SAME = "함께 가진 집은 작년 공시가격이 올해와 같다고 보았습니다";
    openPage();
    addSpecial("② 상속주택", 1, 30_000);
    expect(noticeTitles()).not.toContain(SAME);
    set(/^작년 공시가격/, "100000");
    expect(noticeTitles()).toContain(SAME);
  });

  // 지방세법 시행령 §110의2①12호 「2026년 1월 1일부터 2026년 12월 31일까지 … 취득」
  it("인구감소지역 집은 2026년까지, 관심지역 집은 2026년에 산 것만 원래 집의 재산세 혜택이 남는다고 말한다", () => {
    openPage();
    addSpecial("④ 인구감소지역주택", 1, 30_000);
    expect(noticeTitles()).toContain("집 수에서 빠지는 것은 2026년 1월 1일~12월 31일에 산 집뿐입니다.");
    expect(noticeTitles()).toContain("집 수에서 빠지는 것은 2026년 12월 31일까지 산 집뿐입니다.");
    addSpecial("① 일시적2주택 (신규주택)", 1, 30_000);
    expect(noticeTitles()).toContain("2026년 12월 31일까지 산 인구감소지역 집(관심지역은 2026년에 산 집만) 한 채입니다.");
  });

  it("특례 안내는 함께 가진 집의 공시가격을 더한다고 말한다", () => {
    openPage();
    addSpecial("② 상속주택", 1, 30_000);
    expect(noticeTitles()).toContain("함께 가진 집의 공시가격까지 더한 금액에서 12억원을 빼고");
  });
});
