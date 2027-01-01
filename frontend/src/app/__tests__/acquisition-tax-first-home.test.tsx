/**
 * /tools/acquisition-tax 생애최초 칸과 개정 표시(세션 603 · 지방세특례제한법 제36조의3, 2027-01-01 시행)
 * - 고른 값이 어떻게 바뀌나(전이표) · 300만원 체크 글자 · 알림 금액 · 꼬리표 · 날짜가 지나면 내려가기
 * 실행: npx vitest run src/app/__tests__/acquisition-tax-first-home.test.tsx
 */
import { StrictMode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { calculateAcquisitionTax, type AcquisitionInput } from "@/lib/acquisition-tax";
import AcquisitionTaxToolPage, { revalidate } from "../tools/acquisition-tax/page";
import AcquisitionResultCard from "../tools/acquisition-tax/AcquisitionResultCard";

// CopyButton 이 쓰는 sonner 토스트 모킹 (Toaster 미마운트)
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const at = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
beforeEach(() => {
  at("2027-01-15T03:00:00Z");
});
afterEach(() => {
  vi.useRealTimers();
});

const TAG = "2027년 개정";
const SMALL_TEXT = "작은 빌라·오피스텔이거나 인구감소지역이에요 (300만원까지)";
const REGION_TEXT = "인구감소지역의 집·오피스텔이에요 (300만원까지)";
const NOTE_2026 = "2026년에 잔금을 치렀다면";
const CLAWBACK =
  "산 날부터 3년 안에 팔거나, 증여하거나, 세를 주는 것처럼 다른 용도로 쓰면 감면받은 취득세를 다시 냅니다(배우자에게 지분을 넘기는 것은 제외). 세입자가 살고 있는 집을 산 경우에는 3년을 세는 날이 다를 수 있습니다.";

const result = () => screen.getByRole("status").textContent ?? "";
const group = () => screen.getByRole("group", { name: /생애최초 구입 감면/ });
const none = () => within(group()).getByRole("radio", { name: "해당 없음" });
const under40 = () => within(group()).getByRole("radio", { name: /40세 미만/ });
const over40 = () => within(group()).getByRole("radio", { name: /40세 이상/ });
const limit300 = () => within(group()).queryByRole("checkbox");
const setAmount = (manwon: string) => fireEvent.change(screen.getByLabelText("매매가 (만원)"), { target: { value: manwon } });
const setArea = (m2: string) => fireEvent.change(screen.getByLabelText("전용면적 (m²)"), { target: { value: m2 } });
/** 칸을 지우고 한 자씩 다시 친다 — 도중에 빈 칸·「9」 같은 값이 계산기에 그대로 들어간다 */
const retype = (set: (v: string) => void, text: string) => {
  for (let n = 0; n <= text.length; n += 1) set(text.slice(0, n));
};
const setType = (value: string) => fireEvent.change(screen.getByLabelText("매물 유형"), { target: { value } });
const click = (label: string) => fireEvent.click(screen.getByLabelText(label));

const draw = (manwon = "50000", m2 = "84") => {
  render(<AcquisitionTaxToolPage />);
  setAmount(manwon);
  setArea(m2);
};
/** 40세 이상을 고르고 300만원 체크까지 켠다 */
const pick300 = () => {
  fireEvent.click(over40());
  fireEvent.click(limit300()!);
};

describe("생애최초 칸 — 고르면 합계가 바뀐다", () => {
  it("처음은 「해당 없음」이고 300만원 체크가 없다 — 550만원", () => {
    draw();
    expect(none()).toBeChecked();
    expect(limit300()).toBeNull();
    expect(result()).toContain("합계550만원");
  });

  it("5억 · 84㎡ — 40세 미만 220만원, 40세 이상 330만원, 체크까지 켜면 220만원, 체크를 끄면 다시 330만원", () => {
    draw();
    fireEvent.click(under40());
    expect(result()).toContain("합계220만원");
    expect(limit300()).toBeNull();
    fireEvent.click(over40());
    expect(over40()).toBeChecked();
    expect(result()).toContain("합계330만원");
    fireEvent.click(limit300()!);
    expect(over40()).toBeChecked();
    expect(result()).toContain("합계220만원");
    fireEvent.click(limit300()!);
    expect(result()).toContain("합계330만원");
    fireEvent.click(none());
    expect(result()).toContain("합계550만원");
  });

  it("40세 이상 + 체크 → 40세 미만이나 해당 없음에 다녀오면 체크는 꺼져 있다", () => {
    draw();
    for (const other of [under40, none]) {
      pick300();
      fireEvent.click(other());
      expect(limit300()).toBeNull();
      fireEvent.click(over40());
      expect(limit300()).not.toBeChecked();
      expect(result()).toContain("합계330만원");
    }
  });

  it("칸의 금액 글은 고른 값에서 나온다 — 체크를 켜면 「40세 이상」도 300만원까지", () => {
    draw();
    const labels = () => within(group()).getAllByRole("radio").map((r) => r.closest("label")?.textContent?.replace(/\s+/g, " ").trim());
    expect(labels()).toEqual(["해당 없음", "40세 미만 300만원까지", "40세 이상 200만원까지"]);
    pick300();
    expect(labels()).toEqual(["해당 없음", "40세 미만 300만원까지", "40세 이상 300만원까지"]);
  });

  it("StrictMode 로 두 번 그려도 고른 값과 합계가 맞는다", () => {
    render(<StrictMode><AcquisitionTaxToolPage /></StrictMode>);
    setAmount("50000");
    pick300();
    expect(limit300()).toBeChecked();
    expect(result()).toContain("합계220만원");
  });
});

describe("생애최초 칸 — 다른 칸을 바꿀 때", () => {
  it.each([
    ["40세 미만", () => fireEvent.click(under40())],
    ["40세 이상", () => fireEvent.click(over40())],
    ["40세 이상 + 체크", pick300],
  ] as [string, () => void][])("%s 을 고른 뒤 상가·법인·2주택으로 가면 풀리고, 되돌려도 「해당 없음」이다", (_name, pick) => {
    draw();
    for (const [go, back, reason] of [
      [() => setType("commercial"), () => setType("house"), "상가는 생애최초 감면 대상이 아닙니다"],
      [() => click("법인"), () => click("개인"), "법인은 생애최초 감면 대상이 아닙니다"],
      [() => click("2주택"), () => click("1주택"), "이미 집이 있으면 생애최초 감면 대상이 아닙니다. 예외는 아래 「자주 묻는 것」에 있습니다."],
    ] as [() => void, () => void, string][]) {
      pick();
      expect(none()).not.toBeChecked();
      go();
      expect(group()).toHaveAccessibleDescription(reason);
      expect(under40()).toBeDisabled();
      expect(limit300()).toBeNull();
      back();
      expect(none()).toBeChecked();
      expect(none()).toBeEnabled();
      expect(group()).not.toHaveAttribute("aria-describedby");
      expect(result()).toContain("합계550만원");
    }
  });

  it("오피스텔로 바꿔도 고른 값이 남고 4% 취득세에서 뺀다 — 2억 · 59㎡ 는 620만원 · 720만원 · 620만원", () => {
    draw("20000", "59");
    fireEvent.click(under40());
    setType("officetel");
    expect(under40()).toBeChecked();
    expect(result()).toContain("합계620만원");
    fireEvent.click(over40());
    expect(result()).toContain("합계720만원");
    fireEvent.click(limit300()!);
    expect(result()).toContain("합계620만원");
    setType("house");
    expect(limit300()).toBeChecked();
  });

  it("조정대상지역·읍·면 칸은 고른 값을 건드리지 않는다", () => {
    draw("50000", "95");
    pick300();
    fireEvent.click(screen.getByRole("checkbox", { name: /수도권 밖 읍·면/ }));
    expect(limit300()).toBeChecked();
    expect(result()).toContain("합계220만원");
  });

  it("12억을 넘기면 칸이 꺼지고 감면이 빠지며, 값을 내리면 고른 값이 돌아온다", () => {
    draw("120000");
    fireEvent.click(under40());
    expect(result()).toContain("합계3,630만원");
    setAmount("120001");
    expect(under40()).toBeDisabled();
    expect(group()).toHaveAccessibleDescription("12억 초과 매물은 생애최초 감면 대상이 아닙니다");
    expect(result()).toContain("합계3,960만원");
    setAmount("50000");
    expect(under40()).toBeEnabled();
    expect(under40()).toBeChecked();
    expect(result()).toContain("합계220만원");
  });

  it("12억을 넘기면 300만원 체크도 누를 수 없다", () => {
    draw("50000");
    pick300();
    setAmount("120001");
    expect(limit300()).toBeDisabled();
  });

  it("초기화하면 「해당 없음」으로 돌아간다", () => {
    draw();
    pick300();
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(none()).toBeChecked();
    setAmount("50000");
    expect(result()).toContain("합계550만원");
  });

  it("집 수 칸의 뜻은 오피스텔일 때만 보인다", () => {
    const text = /오피스텔을 살 때 「1주택」은 집을 가진 적이 없다는 뜻입니다/;
    draw();
    expect(screen.queryByText(text)).toBeNull();
    setType("officetel");
    expect(within(screen.getByRole("group", { name: "집 수 (이번에 사는 집 포함)" })).getByText(text)).toBeInTheDocument();
    setType("commercial");
    expect(screen.queryByText(text)).toBeNull();
  });
});

describe("300만원 체크 — 글자와 풀림", () => {
  it.each([
    ["50000", "84", "house", REGION_TEXT],
    ["60000", "60", "house", SMALL_TEXT],
    ["60001", "60", "house", REGION_TEXT],
    ["60000", "60.01", "house", REGION_TEXT],
    ["30000", "59", "house", SMALL_TEXT],
    ["", "59", "house", SMALL_TEXT],
    ["", "84", "house", REGION_TEXT],
    ["20000", "59", "officetel", SMALL_TEXT],
  ])("매매가 %s만원 · 전용 %s㎡ · %s → %s", (manwon, m2, type, text) => {
    draw(manwon, m2);
    setType(type);
    fireEvent.click(over40());
    expect(within(group()).getByRole("checkbox", { name: text })).toHaveAccessibleDescription(
      text === SMALL_TEXT ? /^전용 60㎡ 이하이고 3억원\(수도권 6억원\) 이하인/ : /인구감소지역으로 지정된 시·군·구의 집과 오피스텔만/,
    );
  });

  it.each([
    ["값을 7억으로", () => setAmount("70000"), "합계1,066만원"], // 1,169만 − 200만 = 969만 + 교육세 96.9만 = 1,065.9만(만원 단위 반올림)
    ["면적을 84㎡로", () => setArea("84"), "합계110만원"], // 300만 − 200만 = 100만 + 교육세 10만
  ] as [string, () => void, string][])("작은 집에서 켠 체크는 %s 올리면 풀린다", (_name, grow, total) => {
    draw("30000", "59");
    pick300();
    expect(result()).toContain("합계0만원");
    grow();
    expect(limit300()).not.toBeChecked();
    expect(result()).toContain(total);
  });

  it.each([
    ["5억 · 84㎡ → 면적 95", "50000", "84", () => retype(setArea, "95"), "합계350만원"], // 500만 − 300만 + 교육세 50만 + 농특세 100만
    ["2억 · 84㎡ → 면적 76", "20000", "84", () => retype(setArea, "76"), "합계0만원"],
    ["7억 · 59㎡ → 값 8억", "70000", "59", () => retype(setAmount, "80000"), "합계1,720만원"], // 1,864만 − 300만 = 1,564만 + 교육세 156.4만
    ["5억 · 84㎡ → 면적 85", "50000", "84", () => retype(setArea, "85"), "합계220만원"],
  ] as [string, string, string, () => void, string][])(
    "인구감소지역으로 켠 체크는 한 자씩 고쳐 쳐도 남는다 — %s", (_name, manwon, m2, change, total) => {
      draw(manwon, m2);
      pick300();
      change();
      expect(limit300()).toBeChecked();
      expect(result()).toContain(total);
    });

  it("작은 집에서 켠 체크는 84 로 고쳐 치면 풀리고, 작은 집 안에서 55 로 고쳐 치면 남는다", () => {
    draw("50000", "59");
    pick300();
    retype(setArea, "55");
    expect(limit300()).toBeChecked();
    expect(result()).toContain("합계220만원");
    retype(setArea, "84");
    expect(limit300()).not.toBeChecked();
    expect(result()).toContain("합계330만원");
  });

  it("어디서 켰는지는 켤 때마다 새로 적는다 — 작은 집 → 풀림 → 84㎡ 에서 다시 켜면 남고, 초기화 뒤 작은 집에서 켜면 풀린다", () => {
    draw("50000", "59");
    pick300();
    retype(setArea, "84");
    fireEvent.click(limit300()!);
    retype(setArea, "95");
    expect(limit300()).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    setAmount("50000");
    setArea("59");
    pick300();
    retype(setArea, "84");
    expect(limit300()).not.toBeChecked();
  });

  it("「40세 미만」은 작은 집에서 골라도 면적을 키웠을 때 남는다", () => {
    draw("50000", "59");
    fireEvent.click(under40());
    retype(setArea, "84");
    expect(under40()).toBeChecked();
    expect(result()).toContain("합계220만원");
  });

  it("인구감소지역으로 켠 체크는 값·면적을 바꿔 작은 집이 되어도 그대로다", () => {
    draw("50000", "84");
    pick300();
    setAmount("40000");
    expect(limit300()).toBeChecked();
    setArea("59");
    expect(limit300()).toBeChecked();
  });
});

describe("결과 알림 — 감면 셈 기준과 금액", () => {
  const notice = (title: string) => screen.getAllByRole("note").find((n) => n.textContent?.startsWith(title));

  it("85㎡ 이하 집 — 지방교육세는 남은 취득세의 10% · 다시 내는 경우", () => {
    draw();
    fireEvent.click(under40());
    expect(notice("생애최초 감면 계산")).toHaveTextContent(`지방교육세는 남은 취득세의 10%로 셈했습니다. ${CLAWBACK}`);
  });

  it.each([["40세 미만", under40, "60만원"], ["40세 이상", over40, "40만원"]] as const)(
    "95㎡ 집 · %s — 합계가 %s까지 달라질 수 있다", (_name, radio, gap) => {
      draw("50000", "95");
      fireEvent.click(radio());
      expect(notice("지방교육세·농어촌특별세 셈 기준")).toHaveTextContent(`그때 합계가 ${gap}까지 달라질 수 있습니다. ${CLAWBACK}`);
    });

  it("오피스텔 — 노란 알림 · 더 붙을 수 있는 금액은 그 계산의 감면액 20%", () => {
    draw("20000", "59");
    setType("officetel");
    fireEvent.click(over40());
    const box = notice("오피스텔 생애최초 감면 — 농어촌특별세가 더 붙을 수 있습니다");
    expect(box).toHaveTextContent("감면받은 취득세의 20%인 40만원이 농어촌특별세로 더 붙을 수 있는데");
    expect(box).toHaveTextContent(`아래 「바뀐 기록」에 적습니다. ${CLAWBACK}`);
    expect(box?.className).toContain("amber");
    fireEvent.click(under40());
    expect(box).toHaveTextContent("20%인 60만원이");
  });

  it("감면이 없으면 감면 알림도 없다", () => {
    draw();
    expect(result()).not.toMatch(/산 날부터 3년|2026년에 잔금/);
  });
});

describe("꼬리표 「2027년 개정」", () => {
  const exemptionTag = () => within(screen.getByText("감면액")).queryByText(TAG);

  it("생애최초 제목 옆에는 늘 붙는다", () => {
    draw();
    expect(within(group()).getByText(TAG)).toBeInTheDocument();
  });

  it.each([
    ["5억 집 · 40세 미만(300만원)", "50000", "house", under40, true],
    ["5억 집 · 40세 이상(한도 그대로)", "50000", "house", over40, false],
    ["1억 5천 집 · 40세 미만(감면액이 전과 같음)", "15000", "house", under40, false],
    ["5억 오피스텔 · 40세 이상", "50000", "officetel", over40, true],
    ["5억 집 · 해당 없음", "50000", "house", none, false],
  ] as const)("감면액 옆 — %s", (_name, manwon, type, radio, tagged) => {
    draw(manwon);
    setType(type);
    fireEvent.click(radio());
    expect(exemptionTag() !== null).toBe(tagged);
  });

  it("복사하는 글에는 꼬리표가 없다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true, writable: true });
    draw();
    fireEvent.click(under40());
    fireEvent.click(screen.getByRole("button", { name: "취득세 결과 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(writeText.mock.calls[0][0]).toContain("220만원");
    expect(writeText.mock.calls[0][0]).not.toContain("개정");
  });

  it("글자는 넘겨받은 그대로 그린다 — 부품에 박아 두지 않았다", () => {
    const input: AcquisitionInput = {
      amountWon: 500_000_000, propertyType: "house", houses: 1, isRegulatedArea: false, firstHome: "under40", area_m2: 84,
    };
    render(<AcquisitionResultCard result={calculateAcquisitionTax(input)} lawTag="2027년 변경" lawPhase="big" />);
    expect(screen.getByText("감면액")).toHaveTextContent("감면액2027년 변경");
    expect(screen.queryByText(TAG)).toBeNull();
  });
});

describe("날짜가 지나면 줄고 내려간다 (한국 날짜)", () => {
  const BIG = "2027년 1월 1일부터 바뀐 생애최초 감면을 반영했습니다";
  const SMALL = "2027년 1월 1일부터 생애최초 감면이 바뀌었습니다";

  it.each([
    ["2027-01-15T03:00:00Z", "큰 띠", { big: true, small: false, tags: 2, note2026: true }],
    ["2027-03-31T14:59:59Z", "큰 띠의 마지막 날", { big: true, small: false, tags: 2, note2026: true }],
    ["2027-03-31T15:00:00Z", "한국 4월 1일 — 한 줄", { big: false, small: true, tags: 2, note2026: false }],
    ["2027-12-31T14:59:59Z", "한 줄의 마지막 날", { big: false, small: true, tags: 2, note2026: false }],
    ["2027-12-31T15:00:00Z", "한국 2028년 1월 1일 — 내림", { big: false, small: false, tags: 0, note2026: false }],
  ])("%s %s", (iso, _name, expected) => {
    at(iso);
    draw();
    fireEvent.click(under40());
    expect({
      big: screen.queryByText(BIG) !== null,
      small: screen.queryByText(SMALL) !== null,
      tags: screen.queryAllByText(TAG).length,
      note2026: result().includes(NOTE_2026),
    }).toEqual(expected);
    // 계산과 「바뀐 기록」은 단계와 상관없이 그대로
    expect(result()).toContain("합계220만원");
    expect(screen.getByRole("heading", { name: "바뀐 기록" })).toBeInTheDocument();
  });

  it("띠에 제목과 바뀐 것 세 줄이 그대로 나온다", () => {
    draw();
    const band = screen.getByText(BIG).closest("[role=note]") as HTMLElement;
    expect(within(band).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "40세 미만이면 집 종류와 크기에 관계없이 300만원까지 빼 줍니다(전에는 대부분 200만원).",
      "오피스텔도 감면 대상이 됐습니다.",
      "계약한 날이 아니라 잔금일이 2027년 1월 1일 이후인 12억원 이하 집이나 오피스텔부터입니다.",
    ]);
  });

  it("장은 한 시간마다 다시 그린다 — 빠지면 배포한 날의 띠가 굳는다", () => {
    expect(revalidate).toBe(3600);
  });

  it("띠는 계산기보다 위에 있고, 주소가 없어 링크를 두지 않는다", () => {
    draw();
    const band = screen.getByText(BIG).closest("[role=note]")!;
    expect(within(band as HTMLElement).queryByRole("link")).toBeNull();
    expect(band.compareDocumentPosition(screen.getByLabelText("매물 유형"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
