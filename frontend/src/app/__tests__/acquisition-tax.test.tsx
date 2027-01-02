/**
 * /tools/acquisition-tax 페이지 통합 테스트
 * 실행: npx vitest run src/app/__tests__/acquisition-tax.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import AcquisitionTaxToolPage from "../tools/acquisition-tax/page";

// CopyButton 이 쓰는 sonner 토스트 모킹 (Toaster 미마운트)
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// 개정 알림 띠·꼬리표는 오늘(한국 날짜)에 따라 줄고 내려간다 — 시각을 고정하지 않으면 2027-04-01 부터 모습이 달라진다
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-15T03:00:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

/** 생애최초 묶음과 그 안의 라디오 셋 */
const firstHomeGroup = () => screen.getByRole("group", { name: /생애최초 구입 감면/ });
const firstHomeRadios = () => within(firstHomeGroup()).getAllByRole("radio");
const FIRST_HOME_HELP = "본인과 배우자가 집을 가진 적이 없고, 본인이 살 집이나 오피스텔을 살 때 고르세요. 2027년 1월 1일 이후 잔금분부터입니다. 이 계산기는 잔금일(먼저 등기하면 등기일)의 만 나이로 셈합니다. 법에는 나이를 재는 날이 따로 적혀 있지 않습니다.";

describe("/tools/acquisition-tax 페이지", () => {
  it("Hero 제목과 면책 안내가 렌더된다", () => {
    const { container } = render(<AcquisitionTaxToolPage />);
    expect(screen.getByRole("heading", { name: "취득세 계산기", level: 1 })).toBeInTheDocument();
    expect(container.textContent).toMatch(/지방세법 \+ 농특세법/);
    expect(container.textContent).toMatch(/위택스/);
  });

  it("매물유형 select + 6 입력 필드 + 일시적 2주택 안내가 렌더된다", () => {
    render(<AcquisitionTaxToolPage />);
    expect(screen.getByLabelText("매물 유형")).toBeInTheDocument();
    expect(screen.getByLabelText("매매가 (만원)")).toBeInTheDocument();
    expect(screen.getByLabelText("전용면적 (m²)")).toBeInTheDocument();
    expect(screen.getAllByText(/일시적 2주택/).length).toBeGreaterThan(0);
    expect(screen.getByText(/조정대상지역 \(다주택 중과 적용\)/)).toBeInTheDocument();
    expect(firstHomeRadios()).toHaveLength(3);
  });

  it("초기 상태 — 결과 카드가 회색 placeholder 표시", () => {
    render(<AcquisitionTaxToolPage />);
    expect(screen.getByText("매매가를 입력하면 결과가 표시됩니다.")).toBeInTheDocument();
  });

  it("5억 1주택 84m² 입력 → 합계 550만원 + 면책 안내 노출", () => {
    render(<AcquisitionTaxToolPage />);
    const amount = screen.getByLabelText("매매가 (만원)") as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "50000" } });
    const result = screen.getByRole("status");
    expect(within(result).getByText("합계")).toBeInTheDocument();
    expect(within(result).getAllByText(/550만원/).length).toBeGreaterThan(0);
    expect(within(result).getByText("면책 안내")).toBeInTheDocument();
  });

  it("85㎡ 이하 주택 → 농특세 비과세 안내 노출", () => {
    render(<AcquisitionTaxToolPage />);
    fireEvent.change(screen.getByLabelText("매매가 (만원)"), { target: { value: "50000" } });
    const result = screen.getByRole("status");
    expect(within(result).getByText("85㎡ 이하 농어촌특별세 비과세")).toBeInTheDocument();
  });

  it("다주택 라디오 선택 시 조정대상지역 체크 활성화", () => {
    render(<AcquisitionTaxToolPage />);
    const regulatedCheckbox = screen.getByRole("checkbox", { name: /조정대상지역/ }) as HTMLInputElement;
    expect(regulatedCheckbox.disabled).toBe(true); // 1주택 시 비활성
    fireEvent.click(screen.getByLabelText("2주택"));
    expect(regulatedCheckbox.disabled).toBe(false);
  });

  it("12억 초과 매매가 → 생애최초 칸이 꺼지고 까닭이 보이며 표준세율로 계산한다", () => {
    render(<AcquisitionTaxToolPage />);
    fireEvent.change(screen.getByLabelText("매매가 (만원)"), { target: { value: "130000" } });
    for (const radio of firstHomeRadios()) expect(radio).toBeDisabled();
    expect(screen.getByText(/12억 초과 매물은 생애최초 감면 대상이 아닙니다/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("합계4,290만원"); // 3,900만 + 지방교육세 390만
  });

  it("상가 선택 → 생애최초 비활성 + 사유 노출", () => {
    render(<AcquisitionTaxToolPage />);
    const select = screen.getByLabelText("매물 유형") as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toEqual(["주택 (아파트·단독·다세대)", "오피스텔 (4.6%)", "상가·그 밖의 건물 (4.6%)"]);
    fireEvent.change(select, { target: { value: "commercial" } });
    expect(screen.getByText("상가는 생애최초 감면 대상이 아닙니다")).toBeInTheDocument();
    for (const radio of firstHomeRadios()) expect(radio).toBeDisabled();
  });

  /** 생애최초 비활성 시 사유 p 를 aria-describedby 로 연결 (스크린리더가 비활성 이유 공지) — 세션 287 */
  it("생애최초 비활성 시 aria-describedby 가 사유 p 와 연결, 활성 시 미연결", () => {
    render(<AcquisitionTaxToolPage />);
    const firstTime = firstHomeGroup();
    // 초기(1주택 house) 상태: 활성 → describedby 없음
    expect(firstTime).not.toHaveAttribute("aria-describedby");
    expect(screen.getByText(FIRST_HOME_HELP)).toBeInTheDocument();
    // 상가 선택 → 비활성 + describedby 가 사유 p 의 id 를 가리킴
    fireEvent.change(screen.getByLabelText("매물 유형"), { target: { value: "commercial" } });
    expect(firstTime).toHaveAttribute("aria-describedby", "first-time-disabled-reason");
    expect(firstTime).toHaveAccessibleDescription("상가는 생애최초 감면 대상이 아닙니다");
    // 꺼진 까닭이 뜨면 조건 한 줄은 감춘다
    expect(screen.queryByText(FIRST_HOME_HELP)).toBeNull();
  });

  /** 초기화 버튼 — 입력값을 마운트 초기값으로 복원 (areaM2=84, houses=1, propertyType='house', '전부 0' 금지) */
  it("초기화 버튼 — 매매가·면적·매물유형이 마운트 초기값으로 복귀", () => {
    render(<AcquisitionTaxToolPage />);
    const amount = screen.getByLabelText("매매가 (만원)") as HTMLInputElement;
    const area = screen.getByLabelText("전용면적 (m²)") as HTMLInputElement;
    const propType = screen.getByLabelText("매물 유형") as HTMLSelectElement;
    // 값 변경
    fireEvent.change(amount, { target: { value: "130000" } });
    fireEvent.change(area, { target: { value: "120" } });
    fireEvent.change(propType, { target: { value: "officetel" } });
    fireEvent.click(screen.getByLabelText("2주택"));
    expect(amount.value).toBe("130000");
    // 초기화
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    // 마운트 초기값 복귀: 매매가 빈값 → placeholder 안내 / 면적 84 (0 아님) / 매물유형 house
    expect(screen.getByText("매매가를 입력하면 결과가 표시됩니다.")).toBeInTheDocument();
    expect((screen.getByLabelText("전용면적 (m²)") as HTMLInputElement).value).toBe("84");
    expect((screen.getByLabelText("매물 유형") as HTMLSelectElement).value).toBe("house");
  });

  /** 결과 복사 버튼 (세션 265) */
  it("결과 입력 후 복사 버튼 클릭 → 합계 + 참고용 면책 복사", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true, writable: true });
    render(<AcquisitionTaxToolPage />);
    fireEvent.change(screen.getByLabelText("매매가 (만원)"), { target: { value: "50000" } });

    fireEvent.click(screen.getByRole("button", { name: "취득세 결과 복사" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain("취득세 합계");
    // 면책 문구 누락 방지 가드 (사용자 명시 요구)
    expect(copied).toContain("참고용");
  });
});

/** 집 수 네 칸 · 사는 사람(개인·법인) 칸 (세션 570) */
describe("/tools/acquisition-tax — 4주택 이상 · 법인", () => {
  const result = () => screen.getByRole("status").textContent ?? "";
  const draw = (manwon = "100000") => {
    render(<AcquisitionTaxToolPage />);
    fireEvent.change(screen.getByLabelText("매매가 (만원)"), { target: { value: manwon } });
  };
  const regulated = () => screen.getByRole("checkbox", { name: /조정대상지역/ });

  it("집 수 칸은 이름에 「이번에 사는 집 포함」, 고르는 것은 네 개", () => {
    draw();
    const group = screen.getByRole("group", { name: "집 수 (이번에 사는 집 포함)" });
    expect(within(group).getAllByRole("radio").map((r) => r.closest("label")?.textContent)).toEqual(["1주택", "2주택", "3주택", "4주택 이상"]);
    // 「사는 사람」은 집 수 바로 위 · 기본 개인
    const buyer = screen.getByRole("group", { name: "사는 사람" });
    expect(buyer.nextElementSibling).toBe(group);
    expect(screen.getByLabelText("개인")).toBeChecked();
  });

  it("10억 3주택 8,400만원 → 4주택 이상 12,400만원, 조정대상지역 칸은 켜져 있되 결과가 같다", () => {
    draw();
    fireEvent.click(screen.getByLabelText("3주택"));
    expect(result()).toContain("합계8,400만원");
    fireEvent.click(screen.getByLabelText("4주택 이상"));
    expect(result()).toContain("합계12,400만원");
    expect(result()).toContain("중과에서 빠지는 집은 계산에 넣지 않았습니다");
    expect(regulated()).toBeEnabled();
    const before = result();
    fireEvent.click(regulated());
    expect(regulated()).toBeChecked();
    expect(result()).toBe(before);
  });

  it("법인 → 12% 계산 + 집 수·조정·생애최초 칸 꺼짐 + 까닭, 개인으로 되돌리면 앞의 값 그대로", () => {
    draw("50000");
    fireEvent.click(screen.getByLabelText("2주택"));
    fireEvent.click(regulated());
    const before = result();
    fireEvent.click(screen.getByLabelText("법인"));
    expect(result()).toContain("합계6,200만원");
    expect(result()).toContain("법인 취득세 12%");
    expect(result()).toContain("사원용 작은 집처럼 중과에서 빠지는 집은 계산에 넣지 않았습니다");
    for (const name of ["1주택", "2주택", "3주택", "4주택 이상"]) expect(screen.getByLabelText(name)).toBeDisabled();
    expect(regulated()).toBeDisabled();
    for (const radio of firstHomeRadios()) expect(radio).toBeDisabled();
    expect(firstHomeGroup()).toHaveAccessibleDescription("법인은 생애최초 감면 대상이 아닙니다");
    fireEvent.click(screen.getByLabelText("개인"));
    expect(screen.getByLabelText("2주택")).toBeChecked();
    expect(screen.getByLabelText("2주택")).toBeEnabled();
    expect(regulated()).toBeChecked();
    expect(result()).toBe(before);
  });

  it("생애최초를 고른 채 법인을 고르면 「해당 없음」으로 풀리고, 초기화하면 개인으로 돌아간다", () => {
    draw("50000");
    fireEvent.click(screen.getByRole("radio", { name: /40세 이상/ }));
    expect(result()).toContain("합계330만원");
    fireEvent.click(screen.getByLabelText("법인"));
    expect(screen.getByRole("radio", { name: "해당 없음" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(screen.getByLabelText("개인")).toBeChecked();
    fireEvent.change(screen.getByLabelText("매매가 (만원)"), { target: { value: "50000" } });
    expect(result()).toContain("합계550만원");
  });

  it.each(["officetel", "commercial"])("%s + 법인 → 4.6%% 그대로 + 대도시 법인 중과는 계산에 없다는 안내", (value) => {
    draw("50000");
    fireEvent.change(screen.getByLabelText("매물 유형"), { target: { value } });
    expect(result()).not.toContain("과밀억제권역");
    fireEvent.click(screen.getByLabelText("법인"));
    expect(result()).toContain("합계2,300만원");
    expect(result()).toMatch(/과밀억제권역.*5년이 안 된 법인.*계산에 넣지 않았습니다/);
  });
});

/** 안내 상자 글의 숫자가 휴대폰에서 두 줄로 안 갈리게(세션 570 화면 검사) */
describe("/tools/acquisition-tax — 안내 상자 숫자 묶음", () => {
  it("법인 안내의 비율은 묶이고, 상자는 낱말 가운데서 안 끊는다", () => {
    render(<AcquisitionTaxToolPage />);
    fireEvent.change(screen.getByLabelText("매매가 (만원)"), { target: { value: "50000" } });
    fireEvent.click(screen.getByLabelText("법인"));
    const box = screen.getAllByRole("note").filter((n) => n.textContent?.startsWith("법인 취득세 12%"))[0];
    expect([...box.querySelectorAll("span.whitespace-nowrap")].map((s) => s.textContent)).toEqual(["12%", "2)", "85㎡", "100㎡", "1.0%", "0.4%"]);
    expect(box.closest(".break-keep")).not.toBeNull();
  });
});

/** 수도권 밖 읍·면(도시지역 아님) 칸 — 85 초과~100㎡ 이하 주택에만 보인다 (세션 603) */
describe("/tools/acquisition-tax — 읍·면 100㎡ 칸", () => {
  const EUPMYEON = "수도권 밖 읍·면이고 도시지역이 아닌 곳의 집이에요";
  const OLD_NOTICE = "85㎡ 이하 농어촌특별세 비과세";
  const NEW_NOTICE = "100㎡ 이하 농어촌특별세 비과세(읍·면)";
  const result = () => screen.getByRole("status").textContent ?? "";
  const box = () => screen.queryByRole("checkbox", { name: EUPMYEON });
  const setArea = (value: string) => fireEvent.change(screen.getByLabelText("전용면적 (m²)"), { target: { value } });
  const setAmount = (value: string) => fireEvent.change(screen.getByLabelText("매매가 (만원)"), { target: { value } });
  const tick = () => fireEvent.click(screen.getByText(EUPMYEON)); // 글을 눌러도 켜진다
  const draw = (area: string, manwon = "50000") => {
    render(<AcquisitionTaxToolPage />);
    setAmount(manwon);
    setArea(area);
  };

  it.each([["84", false], ["85", false], ["85.01", true], ["95", true], ["100", true], ["100.01", false], ["110", false]] as [string, boolean][])(
    "전용 %s㎡ 주택 → 칸 보임 %s", (area, shown) => {
      draw(area);
      expect(box() !== null).toBe(shown);
    });

  it.each(["officetel", "commercial"])("%s 는 95㎡ 여도 칸이 없고, 켠 채 바꿔도 4.6%% 그대로", (value) => {
    draw("95");
    tick();
    fireEvent.change(screen.getByLabelText("매물 유형"), { target: { value } });
    expect(box()).toBeNull();
    expect(result()).toContain("합계2,300만원");
    expect(result()).not.toContain(NEW_NOTICE);
  });

  it("기본은 끔 · 글을 누르면 켜지고 합계 650만원 → 550만원 · 도움말이 칸에 이어져 있다", () => {
    draw("95");
    expect(box()).not.toBeChecked();
    expect(box()).toHaveAccessibleDescription(/읍·면이라도 주거·상업·공업·녹지지역이면 도시지역이라 85㎡ 기준입니다.*잘 모르면 켜지 마세요\.$/);
    expect(result()).toContain("합계650만원");
    expect(result()).not.toContain(NEW_NOTICE);
    tick();
    expect(box()).toBeChecked();
    expect(result()).toContain("합계550만원");
    expect(result()).toContain(`${NEW_NOTICE}수도권 밖 읍·면의 도시지역이 아닌 곳은 전용 100㎡ 이하 주택까지 농어촌특별세가 붙지 않습니다.`);
    expect(result()).not.toContain(OLD_NOTICE);
  });

  it("85 → 95(켬) → 84 → 95 — 84 에서는 칸 없이 옛 안내, 다시 95 면 켜진 채 새 안내", () => {
    draw("85");
    expect(box()).toBeNull();
    setArea("95");
    tick();
    expect(result()).toContain("합계550만원");
    setArea("84");
    expect(box()).toBeNull();
    expect(result()).toContain("합계550만원");
    expect(result()).toContain(OLD_NOTICE);
    expect(result()).not.toContain(NEW_NOTICE);
    setArea("95");
    expect(box()).toBeChecked();
    expect(result()).toContain("합계550만원");
    expect(result()).toContain(NEW_NOTICE);
  });

  it("켠 채 110㎡ 로 바꾸면 칸이 사라지고 농어촌특별세가 다시 붙는다", () => {
    draw("95");
    tick();
    setArea("110");
    expect(box()).toBeNull();
    expect(result()).toContain("합계650만원");
    expect(result()).not.toContain(NEW_NOTICE);
  });

  it("초기화하면 끔으로 돌아간다", () => {
    draw("95");
    tick();
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    setAmount("50000");
    setArea("95");
    expect(box()).not.toBeChecked();
    expect(result()).toContain("합계650만원");
  });

  it("10억 3주택 95㎡ 를 켜면 농어촌특별세 0원 · 다주택 안내가 100㎡ 예외를 말한다", () => {
    draw("95", "100000");
    fireEvent.click(screen.getByLabelText("3주택"));
    expect(result()).toContain("합계9,000만원");
    tick();
    expect(result()).toContain("합계8,400만원");
    expect(screen.getByText("농어촌특별세").nextElementSibling?.textContent).toMatch(/^0/);
    expect(result()).toContain("수도권 밖 읍·면의 도시지역이 아닌 곳은 100㎡ 초과일 때");
  });
});
