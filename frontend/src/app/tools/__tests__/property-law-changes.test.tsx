/**
 * 보유세·양도세 화면의 2027년 법 바뀜 글(세션 604) — 띠의 단계 날짜 · 바뀐 것 넷 · 신청 글 · 세율용 집 수 · 상생임대 파는 기한
 * 같은 뜻의 글이 입력 칸 설명 · 결과 안내 · 블로그에 따로 적혀 있어 함께 붙잡는다. 기대값은 법 원문에서 옮겼다.
 * 실행: npx vitest run src/app/tools/__tests__/property-law-changes.test.tsx
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TestQueryProvider } from "@/test-setup";
import { formatKoreanDate } from "@/lib/law-change";
import PropertyPage from "../property-tax/page";
import PropertyTaxNotices from "../property-tax/PropertyTaxNotices";
import { howItWorks as property } from "../property-tax/how-it-works";
import { changeLog, propertyTax2027 } from "../property-tax/law-changes";
import TransferNotices from "../transfer-tax/TransferNotices";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const GUIDE = readFileSync(resolve(process.cwd(), "src/content/blog/property-tax-guide.mdx"), "utf-8").replaceAll("**", "");
const BIG = "2027년 1월 1일부터 바뀐 집 수 특례와 신청 방법을 안내에 반영했습니다";
const SMALL = "2027년 1월 1일부터 집 수 특례와 신청 방법이 바뀌었습니다";

const textOf = (ui: ReactElement) => render(ui).container.textContent ?? "";
/** 5종 특례주택 칸의 설명은 1세대1주택자를 켜야 보인다 */
const pageText = () => {
  const { container } = render(<TestQueryProvider><PropertyPage /></TestQueryProvider>);
  fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
  return container.textContent ?? "";
};
const noticeText = (key: "special-houses-applied" | "rate-apply-exclusion-applied") =>
  textOf(<PropertyTaxNotices notes={[key]} />);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-15T03:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("보유세 「바뀐 티」 띠", () => {
  // 한국 날짜 경계 — UTC 15시가 한국의 다음 날 0시
  it.each([
    ["한국 2027-03-31 밤", "2027-03-31T14:59:59Z", "big"],
    ["한국 2027-04-01 0시", "2027-03-31T15:00:00Z", "small"],
    ["한국 2027-12-31 밤", "2027-12-31T14:59:59Z", "small"],
    ["한국 2028-01-01 0시", "2027-12-31T15:00:00Z", "off"],
  ])("%s → %s → %s", (_name, now, phase) => {
    vi.setSystemTime(new Date(now));
    render(<TestQueryProvider><PropertyPage /></TestQueryProvider>);
    const big = screen.queryByText(BIG);
    const small = screen.queryByText(SMALL);
    expect(big !== null).toBe(phase === "big");
    expect(small !== null).toBe(phase === "small");
    if (big) expect(big.closest("details")).toBeNull();
    if (small) expect(small.closest("details")).not.toHaveAttribute("open");
  });

  it("바뀐 것 넷과 계산 고침 · 「계산은 아직 2026년 법」 — 새 기한과 전 기한 · 신청 면제는 공시가격이 낮은 지방 집만 · 근거 네 조문", () => {
    render(<TestQueryProvider><PropertyPage /></TestQueryProvider>);
    const band = screen.getByText(BIG).closest('[role="note"]')!;
    const points = [...band.querySelectorAll("li")].map((li) => li.textContent ?? "");
    expect(points).toHaveLength(6);
    expect(points[0]).toMatch(/인구감소지역.*2029년 12월 31일까지 사면.*전에는 2026년 12월 31일까지/);
    expect(points[1]).toMatch(/수도권 밖 준공 후 미분양.*2027년 12월 31일까지 사면.*전에는 2026년 12월 31일까지/);
    expect(points[2]).toMatch(/공시가격 4억원 이하 지방 저가주택 한 채는 2027년 종합부동산세부터 따로 신청하지 않아도/);
    expect(points[2]).toContain("광역시의 구, 세종시의 동, 수도권 대부분은 지방 저가주택이 아닙니다");
    expect(points[3]).toMatch(/재산세 특례세율은 2029년까지/);
    expect(points[4]).toMatch(/함께 가진 집의 공시가격과 재산세를 셈에 넣도록 계산도 바로잡았습니다.*「바뀐 기록」/);
    expect(points[5]).toBe("새해 법은 안내 글에 반영했고, 세금 계산은 아직 2026년 법 기준입니다.");
    expect(band).not.toHaveTextContent(/계산은[^.]*그대로/);
    expect(points.filter((p) => p.includes("신청하지 않아도"))).toHaveLength(1);
    expect(band).toHaveTextContent("계산기 고친 날 2027년 1월 2일");
    for (const law of ["제71조의2", "제98조의9", "종합부동산세법 제8조", "지방세법 제111조의2"]) expect(band).toHaveTextContent(law);
  });

  it("「바뀐 기록」 셋이 장에 이어져 있고 글의 바뀐 기록과 같은 날", () => {
    expect(property.changes).toBe(changeLog);
    expect(changeLog.map((c) => c.kind)).toEqual(["계산 고침", "법 개정 반영", "법 개정 반영"]);
    expect(changeLog[1].text).toMatch(/인구감소지역 집은 2029년 12월 31일까지.*미분양 집은 2027년 12월 31일까지.*특례세율은 2029년까지/);
    expect(changeLog[1].text).toContain("세금 계산은 아직 2026년 법 기준입니다.");
    expect(changeLog[1].text).toContain("공시가격 4억원 이하 지방 저가주택 한 채는 2027년 종합부동산세부터");
    expect(changeLog[2].text).toContain("인구감소관심지역");
    expect(changeLog[2].text).toContain("2026년 1월 1일 이후 산 인구감소지역 집");
    expect(GUIDE).toContain("1세대1주택 재산세 특례세율은 지방세법이 따로 바뀌어 2029년까지 이어집니다.");
    expect(GUIDE).toContain(`바뀐 기록 · ${formatKoreanDate(propertyTax2027.appliedDate)}: 인구감소지역 집(2029년 12월 31일까지)과 준공 후 미분양 집(2027년 12월 31일까지)`);
  });

  // 세션 604(B143) — 세금이 잘못 나왔던 것을 숨기지 않는다
  it("「계산 고침」이 화면 「바뀐 기록」 맨 위에 보이고, 실제보다 적게 나왔다고 말한다 · 글에도 같은 뜻", () => {
    render(<TestQueryProvider><PropertyPage /></TestQueryProvider>);
    const first = screen.getByRole("heading", { name: "바뀐 기록" }).nextElementSibling!.querySelector("li")!;
    expect(first).toHaveTextContent(/^2027년 1월 2일 · 계산 고침 — 집 한 채에 이사·상속 등으로 다른 집을 함께 가진 경우/);
    expect(first).toHaveTextContent("대부분은 실제보다 적게 나왔고");
    expect(first).toHaveTextContent("함께 가진 집을 넣지 않은 계산은 그대로입니다.");
    expect(GUIDE.replaceAll("\n", " ")).toContain("전에는 빠져 있어 세금이 실제와 다르게 나왔습니다. 대부분은 적게");
  });

  it("계산 기준 첫 줄 — 특례세율은 2029년까지 정해졌고 2027년 비율만 미정", () => {
    expect(property.basis[0]).toContain("재산세 특례세율은 2029년까지 이어집니다");
    expect(property.basis[0]).toContain("2027년 비율은 아직 나오지 않았습니다");
    expect(property.basis[0]).not.toContain("달라질 수 있습니다");
  });
});

// 화면 두 곳(입력 칸 펼침 · 결과 안내)은 shared-texts.ts 한 글이라 기대가 같고, 블로그 표는 글이 따로라 기대하는 꼴이 다르다 (세션 604)
const row = (text: string, label: string, next: string) => text.split(`${label}: `)[1].split(next)[0];

// 종합부동산세법 제8조제6항(2026-12-22 개정) — 신청 목록에서 지방 저가주택(제5항제4호)만 빠졌다
describe("5종 특례주택 신청 글", () => {
  const screens: [string, () => string][] = [
    ["입력 칸 설명", pageText],
    ["결과 안내", () => noticeText("special-houses-applied")],
  ];
  it.each([...screens, ["블로그", () => GUIDE] as [string, () => string]])("%s — 2026년까지 다섯 가지 모두, 2027년부터 지방저가주택만 면제", (_name, read) => {
    const text = read();
    const from = text.split("2026년까지는 다섯 가지 모두")[1];
    expect(from).toMatch(/^ 9월 16~30일에 신청해야 합니다/);
    expect(from.split(". ")[1].split("신청하지 않아도 되고")[0]).toBe("2027년 종합부동산세부터 지방저가주택은 ");
    expect(text).toContain("신청하지 않아도 되고, 나머지는 그대로 신청합니다.");
    expect(text).not.toMatch(/매년 9\.16~9\.30 (신청 \(별지 제24호|까지 「1세대 1주택자 판단)/);
  });

  // 시행령 제4조의2제1항 + 부칙(2026-10-01 시행) 제2조
  it.each(screens)("%s — ① 2년은 두 집 모두 조정대상지역이고 2026년 8월 4일 이후에 샀을 때만", (_name, read) => {
    const one = row(read(), "① 새로 산 집(일시적 2주택)", "② 상속받은 집");
    expect(one).toContain("새집을 산 지 3년 이하.");
    expect(one).toContain("두 집 모두 조정대상지역이고 새집을 2026년 8월 4일 이후에 샀으면 2년 이하(8월 3일이나 조정대상지역 공고일까지 계약금을 냈으면 3년).");
  });

  it.each(screens)("%s — ③ 지방저가주택은 4억원 이하 한 채 · 광역시는 군 · 세종은 읍·면만", (_name, read) => {
    const three = row(read(), "③ 지방저가주택", "④ 인구감소지역 집");
    expect(three).toContain("공시가격 4억원 이하 한 채.");
    expect(three).toContain("광역시는 군, 세종은 읍·면만");
  });

  it.each(screens)("%s — ④ 인구감소지역 9억·4억, 관심지역 4억 · 둘 다 다른 시·군·구와 기준시가", (_name, read) => {
    const text = read();
    const decline = row(text, "④ 인구감소지역 집", "④ 인구감소관심지역 집");
    const watch = row(text, "④ 인구감소관심지역 집", "⑤ 준공 후 미분양 집");
    expect(decline).toContain("기준시가가 산 날과 과세기준일 모두 9억원 이하(2025년 8월 13일 이전에 샀거나 수도권이면 4억원 이하)");
    expect(watch).toContain("2025년 11월 28일 이후에 산 집");
    expect(watch).toContain("기준시가가 산 날과 과세기준일 모두 4억원 이하");
    for (const s of [decline, watch]) {
      expect(s).toContain("먼저 가진 집과 다른 시·군·구.");
      expect(s).not.toContain("6억");
    }
  });

  it.each(screens)("%s — 금액과 지역은 지금 시행령 기준이고 다음 시행령을 기다린다는 말", (_name, read) => {
    const end = row(read(), "⑤ 준공 후 미분양 집", "확인).");
    expect(end).toContain("금액과 지역은 지금 시행령 기준입니다.");
    expect(end).toMatch(/시행령은 아직 나오지 않았습니다\(2027-01-01 $/);
  });

  it("블로그 — ① 2년 조건에도 2026.8.4 이후 취득 · ③ 한 채 · ④ 가액과 기다리는 시행령", () => {
    expect(GUIDE).toContain("종전·신규 모두 조정대상지역이고 2026.8.4 이후 취득이면 ≤2년");
    const three = GUIDE.split("③ 지방저가주택")[1].split("④ 인구감소지역주택")[0];
    expect(three).toContain("공시가 ≤4억 한 채");
    expect(three).toContain("광역시는 군, 세종은 읍·면만");
    const four = GUIDE.split("④ 인구감소지역주택")[1].split("⑤ 준공후미분양주택")[0];
    expect(four).toContain("≤9억(2025.8.13 이전 취득·수도권은 ≤4억)");
    expect(four).toMatch(/인구감소관심지역\(광역시는 군만, 2025\.11\.28 이후 취득\)은 ≤4억/);
    expect(four).not.toContain("6억");
    expect(four).toContain("가액과 지역은 지금 시행령 기준입니다.");
    expect(four).toContain("시행령은 아직 나오지 않았습니다(2027-01-01 확인).");
  });
});

// 종합부동산세법 시행령 제4조의3제3항제3호바목3)·4)
describe("세율용 집 수에서 빠지는 인구감소지역 집", () => {
  const AMOUNTS = ["인구감소지역 집(수도권 밖 9억원, 수도권 접경지역 4억원 이하)", "수도권 밖 인구감소관심지역 집(4억원 이하)도 신청하면 집 수에서 빠집니다."];
  const WHERE = "광역시는 군만 되고, 먼저 가진 집과 다른 시·군·구여야 합니다.";

  it.each<[string, () => string]>([
    ["자격 펼침", pageText],
    ["결과 안내", () => noticeText("rate-apply-exclusion-applied")],
  ])("%s — 수도권 밖 9억 · 접경지역 4억 · 관심지역 4억 · 기준시가와 공시가격 · 다른 시·군·구", (_name, read) => {
    const text = read();
    for (const s of [`2026년 1월 1일 이후에 산 ${AMOUNTS[0]}`, AMOUNTS[1], "살 때의 기준시가(집과 딸린 땅)와 과세기준일의 공시가격이 모두 그 이하여야 합니다.", WHERE]) expect(text).toContain(s);
  });

  it("넣는 칸이 없다고 세 곳 모두 밝힌다", () => {
    expect(pageText()).toContain(`${WHERE} 이 계산기에는 아직 넣는 칸이 없습니다.`);
    expect(noticeText("rate-apply-exclusion-applied")).toContain("이 계산기에 칸이 없는 집");
    expect(GUIDE).toContain(`${WHERE} 이 계산기에는 아직 넣는 칸이 없습니다.`);
  });

  it("블로그 줄은 1주택 공제가 아니라 세율을 정할 때의 집 수라고 먼저 밝히고 금액은 화면과 같다", () => {
    expect(GUIDE).toContain("아직 넣는 칸이 없는 집(종합부동산세 세율을 정할 때의 집 수) — 2026년 1월 1일 이후 산");
    for (const s of AMOUNTS) expect(GUIDE).toContain(s);
    expect(GUIDE).toContain("금액은 살 때의 기준시가(집과 딸린 땅)와 과세기준일의 공시가격이 모두 그 이하여야 합니다.");
  });

  it("입력 칸은 4종 그대로", () => {
    render(<TestQueryProvider><PropertyPage /></TestQueryProvider>);
    expect(screen.getAllByLabelText(/채수 \(세율 산정 제외\)/)).toHaveLength(4);
  });
});

// 안내 글은 계산이 그 열쇠를 붙여야 보인다 — 손님이 하는 대로 눌러 실제로 뜨는지 본다
describe("결과 안내가 장에서 실제로 뜬다", () => {
  it.each([
    ["① 일시적2주택 (신규주택) 채수", "집이 더 있어도 1세대 1주택으로 셈했습니다", "지방저가주택은 신청하지 않아도 되고"],
    ["① 상속주택 채수 (세율 산정 제외)", "세율을 정할 때 이 집들은 세지 않았습니다", "2026년 1월 1일 이후에 산 인구감소지역 집"],
  ])("%s 1채 → 「%s」", (field, title, body) => {
    render(<TestQueryProvider><PropertyPage /></TestQueryProvider>);
    fireEvent.change(screen.getByLabelText(/^공시가격 \(만원\)/), { target: { value: "150000" } });
    fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
    expect(screen.queryByText(title)).toBeNull();
    fireEvent.change(screen.getByLabelText(field), { target: { value: "1" } });
    expect(screen.getByText(title).closest('[role="note"]')).toHaveTextContent(body);
  });
});

// 소득세법 시행령 제155조의3제1항
describe("상생임대주택의 파는 기한", () => {
  it("안내 — 1년 안, 늦어도 2029.12.31 · 2026.12.31 이전에 끝났으면 2027.12.31", () => {
    const text = textOf(<TransferNotices notes={["relief-rental-house"]} />);
    expect(text).toContain("상생임대차계약(2021.12.20~2026.12.31 체결)");
    expect(text).toContain("임대가 끝난 날부터 1년 안(늦어도 2029.12.31)에 팔아야 합니다.");
    expect(text).toContain("2026.12.31 이전에 임대가 끝났으면 2027.12.31까지입니다");
  });
});
