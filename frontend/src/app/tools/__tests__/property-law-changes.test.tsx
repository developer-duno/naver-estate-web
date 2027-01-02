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
import type { PropertyTaxNoticeKey } from "@/lib/property-tax-types";
import PropertyPage, { metadata } from "../property-tax/page";
import PropertyTaxNotices from "../property-tax/PropertyTaxNotices";
import { howItWorks as property } from "../property-tax/how-it-works";
import { changeLog, propertyTax2027 } from "../property-tax/law-changes";
import TransferNotices from "../transfer-tax/TransferNotices";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const GUIDE = readFileSync(resolve(process.cwd(), "src/content/blog/property-tax-guide.mdx"), "utf-8").replaceAll("**", "");
/** 줄바꿈을 걷어 낸 글 — 문장이 두 줄에 걸쳐 있어도 찾는다 */
const FLAT_GUIDE = GUIDE.replace(/\s+/g, " ");
const BIG = "2027년 1월 1일부터 바뀐 집 수 특례와 신청 방법을 안내에 반영했습니다";
const SMALL = "2027년 1월 1일부터 집 수 특례와 신청 방법이 바뀌었습니다";

const textOf = (ui: ReactElement) => render(ui).container.textContent ?? "";
/** 5종 특례주택 칸의 설명은 1세대1주택자를 켜야 보인다 */
const pageText = () => {
  const { container } = render(<TestQueryProvider><PropertyPage /></TestQueryProvider>);
  fireEvent.click(screen.getByLabelText(/^1세대1주택자 \(공제 12억/));
  return container.textContent ?? "";
};
const noticeText = (key: PropertyTaxNoticeKey) =>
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

  it("「바뀐 기록」 넷이 장에 이어져 있고 글의 바뀐 기록과 같은 날", () => {
    expect(property.changes).toBe(changeLog);
    expect(changeLog.map((c) => c.kind)).toEqual(["안내 고침", "계산 고침", "법 개정 반영", "법 개정 반영"]);
    const [, , deadlines, rateHouses] = changeLog;
    expect(deadlines.text).toMatch(/인구감소지역 집은 2029년 12월 31일까지.*미분양 집은 2027년 12월 31일까지.*특례세율은 2029년까지/);
    expect(deadlines.text).toContain("세금 계산은 아직 2026년 법 기준입니다.");
    expect(deadlines.text).toContain("공시가격 4억원 이하 지방 저가주택 한 채는 2027년 종합부동산세부터");
    expect(rateHouses.text).toContain("인구감소관심지역");
    expect(rateHouses.text).toContain("2026년 1월 1일 이후 산 인구감소지역 집");
    expect(GUIDE).toContain("1세대1주택 재산세 특례세율은 지방세법이 따로 바뀌어 2029년까지 이어집니다.");
    expect(GUIDE).toContain(`바뀐 기록 · ${formatKoreanDate(propertyTax2027.appliedDate)}: 인구감소지역 집(2029년 12월 31일까지)과 준공 후 미분양 집(2027년 12월 31일까지)`);
  });

  // 세션 604(B143) — 세금이 잘못 나왔던 것을 숨기지 않는다
  it("화면 「바뀐 기록」 맨 위는 「안내 고침」, 그다음이 「계산 고침」 — 실제보다 적게 나왔다고 말한다 · 글에도 같은 뜻", () => {
    render(<TestQueryProvider><PropertyPage /></TestQueryProvider>);
    const [guideFix, first] = screen.getByRole("heading", { name: "바뀐 기록" }).nextElementSibling!.querySelectorAll("li");
    expect(guideFix).toHaveTextContent(/^2027년 1월 3일 · 안내 고침 — .*2026년 12월 31일까지 산 인구감소지역 집뿐이라는 안내를 더했습니다\. 계산은 그대로라, 2027년 이후에 산 집이면 원래 집의 실제 재산세는 계산보다 많습니다\.$/);
    expect(first).toHaveTextContent(/^2027년 1월 2일 · 계산 고침 — 집 한 채에 이사·상속 등으로 다른 집을 함께 가진 경우/);
    expect(first).toHaveTextContent("대부분은 실제보다 적게 나왔고");
    expect(first).toHaveTextContent("함께 가진 집을 넣지 않은 계산은 그대로입니다.");
    expect(FLAT_GUIDE).toContain("전에는 빠져 있어 세금이 실제와 다르게 나왔습니다. 대부분은 적게");
  });

  it("계산 기준 첫 줄 — 특례세율은 2029년까지 정해졌고 2027년 비율만 미정", () => {
    expect(property.basis[0]).toContain("재산세 특례세율은 2029년까지 이어집니다");
    expect(property.basis[0]).toContain("2027년 비율은 아직 나오지 않았습니다");
    expect(property.basis[0]).not.toContain("달라질 수 있습니다");
  });
});

// 화면 두 곳(입력 칸 펼침 · 결과 안내)은 shared-texts.ts 한 글이고, 블로그도 같은 문장을 옮겨 적어 셋의 기대가 같다 (세션 606)
const row = (text: string, label: string, next: string) => text.split(`${label}: `)[1].split(next)[0];

// 종합부동산세법 제8조제6항(2026-12-22 개정) — 신청 목록에서 지방 저가주택(제5항제4호)만 빠졌다
describe("5종 특례주택 신청 글", () => {
  const screens: [string, () => string][] = [
    ["입력 칸 설명", pageText],
    ["결과 안내", () => noticeText("special-houses-applied")],
    ["블로그", () => GUIDE],
  ];
  it.each(screens)("%s — 2026년까지 다섯 가지 모두, 2027년부터 지방저가주택만 면제", (_name, read) => {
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

  // 시행령 제4조의2제2항
  it.each(screens)("%s — ② 상속은 5년 · 지분 40% · 지분 공시가격 6억원(수도권 밖 3억원)", (_name, read) => {
    expect(row(read(), "② 상속받은 집", "③ 지방저가주택"))
      .toContain("상속받은 지 5년 이하이거나, 내 지분이 40% 이하이거나, 내 지분의 공시가격이 6억원(수도권 밖 3억원) 이하");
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
    expect(decline).toContain("기준시가가 산 날과 과세기준일 모두 9억원 이하(2025년 8월 13일 이전에 샀거나 수도권이면 4억원 이하). 수도권은 접경지역, 광역시는 군만.");
    expect(watch).toMatch(/^수도권 밖\(광역시는 군만\)에서 2025년 11월 28일 이후에 산 집\(2029년 12월 31일까지\)\./);
    expect(watch).toContain("기준시가가 산 날과 과세기준일 모두 4억원 이하");
    for (const s of [decline, watch]) {
      expect(s).toContain("먼저 가진 집과 다른 시·군·구.");
      expect(s).not.toContain("6억");
    }
  });

  it.each(screens)("%s — ⑤ 미분양은 수도권 밖 85㎡ 이하 · 산 값 7억원(2026년 2월 26일 이전 6억원)", (_name, read) => {
    expect(row(read(), "⑤ 준공 후 미분양 집", "분양한 회사"))
      .toBe("2024년 1월 10일~2027년 12월 31일에 산 수도권 밖 전용 85㎡ 이하. 산 값 7억원 이하(2026년 2월 26일 이전에 샀으면 6억원 이하). ");
  });

  // 지방세법 시행령 §110의2①12호 — 계산기는 산 날을 묻지 않고 늘 뺀 것으로 셈해, 그 밖의 해에 산 집은 실제와 다르다
  it.each(screens.slice(0, 2))("%s — 재산세에서 빠지는 것은 2026년 12월 31일까지 산 집 · 관심지역은 2026년에 산 집 · 그 밖은 실제 재산세가 더 많다", (_name, read) => {
    const text = read();
    const decline = row(text, "④ 인구감소지역 집", "④ 인구감소관심지역 집");
    const watch = row(text, "④ 인구감소관심지역 집", "⑤ 준공 후 미분양 집");
    expect(decline).toContain("재산세를 매길 때 집 수에서 빠지는 것은 2026년 12월 31일까지 산 집뿐입니다.");
    expect(decline).toContain("2027년 이후에 샀으면 원래 집의 실제 재산세는 이 계산보다 많습니다.");
    expect(decline).toContain("증여받았거나 조정대상지역에 있는 집도 재산세에서는 빠지지 않습니다");
    expect(watch).toContain("2025년이나 2027년 이후에 샀으면 원래 집의 실제 재산세는 이 계산보다 많습니다. 증여받았거나 조정대상지역에 있는 집도 재산세에서는 빠지지 않습니다");
  });

  it("블로그 — 재산세 혜택이 남는 집의 산 날 · 증여와 조정대상지역 · 그 밖은 실제 재산세가 더 많다", () => {
    const section = FLAT_GUIDE.split("### 원래 집의 재산세도 달라질 수 있습니다")[1].split("### 계산기에 넣기")[0];
    expect(section).toContain("2026년 12월 31일까지 사거나 새로 지은 집만 됩니다. 증여받은 집과 조정대상지역 집은 안 됩니다. 관심지역 집은 2026년 1월 1일~12월 31일에 산 집만 됩니다.");
    expect(section).toContain("2027년 이후에 산 집이거나 2025년에 산 관심지역 집이면 원래 집의 실제 재산세는 이 계산보다 많습니다.");
  });

  // 국세청 안내(cntntsId=238930) — 2026년부터 지분이 작은 사람도 된다. 「특례 안 됨」은 2025년까지의 옛 규칙
  it("블로그 — 부부가 두 집을 나눠 가졌을 때의 표 다섯 줄이 국세청 지금 안내와 같다", () => {
    const rows = GUIDE.split("### 부부가 두 집을 나눠 가졌다면")[1].split("\n## ")[0].split(/\r?\n/)
      .filter((line) => /^\| 본인/.test(line)).map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
    expect(rows).toEqual([
      ["본인 50%, 배우자 50%", "배우자 100%", "배우자"],
      ["본인 100%", "본인 50%, 배우자 50%", "본인"],
      ["본인 50%, 배우자 50%", "본인 50%, 배우자 50%", "둘 중 고름"],
      ["본인 70%, 배우자 30%", "배우자 100%", "배우자"],
      ["본인 70%, 배우자 30%", "본인 30%, 배우자 70%", "둘 중 고름"],
    ]);
    expect(GUIDE).not.toContain("특례 안 됨");
  });

  it("블로그 — 한집 가족에는 잠시 나가 사는 사람도 들어간다", () => {
    expect(FLAT_GUIDE).toContain("생계를 같이하는 가족(학교, 요양, 일 때문에 잠시 나가 사는 가족 포함)");
  });

  it.each(screens)("%s — 금액과 지역은 지금 시행령 기준이고 다음 시행령을 기다린다는 말", (_name, read) => {
    const end = row(read(), "⑤ 준공 후 미분양 집", "확인).");
    expect(end).toContain("금액과 지역은 지금 시행령 기준입니다.");
    expect(end).toMatch(/시행령은 아직 나오지 않았습니다\(2027-01-01 $/);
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

  // 종합부동산세법 시행령 제4조의3제3항 — 견주는 금액은 공시가격이 아니라 산 값(취득가액)이다
  it.each<[string, () => string]>([
    ["입력 칸 설명", pageText],
    ["결과 안내", () => noticeText("rate-apply-exclusion-applied")],
    ["블로그", () => GUIDE],
  ])("%s — ③ 새로 지은 작은 집은 산 값 6억원(수도권 밖 3억원) 이하 · 아파트는 도시형 생활주택만", (_name, read) => {
    expect(row(read(), "③ 새로 지은 작은 집", "④ 준공 후 미분양 집")).toContain("전용 60㎡ 이하. 산 값 6억원(수도권 밖 3억원) 이하. 아파트는 안 되고 도시형 생활주택인 아파트는 됨. ");
  });
});

// 종합부동산세법 제9조제2항제1호 · 시행령 제4조의4제1항·제2항 · 제5조의2제5항 · 조세특례제한법 제104조의13
describe("법인·종단·부부 특례 글 — 화면과 블로그", () => {
  const between = (start: string, end: string) => FLAT_GUIDE.split(start)[1].split(end)[0];

  it.each<[string, () => string]>([
    ["결과 안내", () => noticeText("corporation-flat-rate-applied")],
    ["블로그", () => between("| ⑧ 사회적기업등", "| ⑨")],
  ])("%s — ⑧ 사회적기업은 설립 목적이 구성원의 주택 공동 사용이나 취약계층 등의 주거 지원", (_name, read) => {
    expect(read()).toMatch(/설립 목적이 구성원의 주택 공동 사용이(거)?나 취약계층 등의 주거 지원이고,? 그 목적에 쓰는 집만/);
  });

  it.each<[string, () => string]>([
    ["결과 안내", () => noticeText("corporation-flat-rate-applied")],
    ["블로그", () => between("| ⑦ 도시개발사업시행자", "| ⑧")],
  ])("%s — ⑦ 도시개발사업시행자는 임대주택을 지어 공급해야 하는 사업시행자만", (_name, read) => {
    expect(read()).toContain("(임대주택을 지어 공급해야 하는 도시개발·재정비촉진 사업시행자");
  });

  it.each<[string, () => string]>([
    ["결과 안내", () => noticeText("religious-comprehensive-payer-shift")],
    ["블로그", () => between("### 향교와 종교단체", "## 셈하는 식과 법 조문")],
  ])("%s — 향교재단이나 종교단체(종단) 이름으로 등기된 집", (_name, read) => {
    expect(read()).toContain("향교재단이나 종교단체(종단) 이름으로 등기된");
  });

  it("블로그 — 9가지 법인 표는 ①~⑨ 두 칸이고, 3채 이상에서 중과세율인 것은 ① 하나", () => {
    const rows = GUIDE.split("| 법인 | 세율 |")[1].split("기본세율은 위")[0].split(/\r?\n/)
      .filter((line) => /^\| [①-⑨]/.test(line)).map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
    expect(rows.map((cells) => cells[0][0]).join("")).toBe("①②③④⑤⑥⑦⑧⑨");
    expect(rows.map((cells) => cells[1])).toEqual(["2채 이하는 기본세율, 3채 이상은 중과세율", ...Array(8).fill("집 수와 상관없이 기본세율")]);
  });

  // 국토교통부 2026-11-20 결정(2027년 공동주택 현실화율 69.0% · 9억 미만 68.1 · 9~15억 69.2 · 15억 이상 75.3). 해마다 새로 정하니 바뀌면 세 곳을 함께 고친다
  it("공시가격은 아파트 평균 시세의 69% — 계산기 화면 · 보유세 글 · 모음 글이 같은 말", () => {
    const collection = readFileSync(resolve(process.cwd(), "src/content/blog/realestate-calculators.mdx"), "utf-8");
    const page = pageText();
    expect(page).toContain("아파트는 평균 시세의 69% 수준이며");
    expect(collection).toContain("아파트는 평균 시세의 69% 수준입니다");
    expect(FLAT_GUIDE).toContain("아파트는 평균 시세의 69%(집값에 따라 약 68~75%)라, 시세 15억원 아파트의 공시가격은 10억~11억원쯤입니다");
    for (const text of [page, collection]) expect(text).not.toContain("70~80%");
  });

  // 이 글들에서 「산 집 · 산 날」은 사들였다는 뜻이라, 들어가 산 기간을 「산 기간」이라 적으면 거꾸로 읽힌다
  it("2027년 장기보유 공제는 「산 기간」이 아니라 「거주 기간」이라고 적는다", () => {
    const hold = readFileSync(resolve(process.cwd(), "src/content/blog/hold-period-special-guide.mdx"), "utf-8");
    for (const text of [GUIDE, hold]) {
      expect(text).toContain("2028년부터");
      expect(text).toContain("거주 기간만 봅니다.");
      expect(text).not.toContain("산 기간");
    }
  });

  it("계산기 모음 글 — 1세대1주택은 가족의 집까지 보고, 법인 신고는 처음 한 번", () => {
    const text = readFileSync(resolve(process.cwd(), "src/content/blog/realestate-calculators.mdx"), "utf-8");
    expect(text).toContain("- **1세대1주택 자격** — 세대에서 한 사람만 집 한 채를 가져야 합니다. 배우자나 함께 사는 가족에게 집이 있으면 대개 12억원이 아니라 9억원을 공제합니다. 예외는 [보유세 계산법](/blog/property-tax-guide)에 있습니다.");
    expect(text).toContain("처음에 9월 16~30일에 별지 제28호 서식으로 신고하면 한 가지 세율 대신 개인과 같은 누진세율로 냅니다. 9억원 공제와 1.5배 상한도 받습니다. 바뀐 것이 없으면 다음 해부터는 안 해도 됩니다.");
    expect(text).not.toContain("매년 9.16");
    expect(text).not.toContain("거주(신청 시)");
  });

  it.each([
    ["9가지 법인", "### 개인과 같은 세율을 쓰는 9가지 법인", "### 향교와 종교단체"],
    ["부부 특례", "### 특례 신청하기", "### 계산기로 견주기"],
  ])("블로그 — %s 신청은 해마다가 아니라 처음 한 번", (_name, start, end) => {
    const text = between(start, end);
    expect(text).toContain("처음에 9월 16~30일에");
    expect(text).toContain("바뀐 것이 없으면 다음 해부터는 안 해도 됩니다.");
    expect(text).not.toMatch(/매년|해마다/);
  });
});

it("보유세 계산기의 공유 미리보기 설명은 검색 설명과 같다", () => {
  expect(metadata.description).toContain("1년 보유세를 바로 계산합니다");
  expect(metadata.openGraph?.description).toBe(metadata.description);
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
