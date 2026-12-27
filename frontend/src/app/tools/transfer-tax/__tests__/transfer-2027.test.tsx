/**
 * 양도세 장 — 2027 새 법 화면(신고 칸 보임 조건 · 두 세액 나란히 · 복사 글 · 안내)과 글의 숫자가 계산과 같은지.
 * 실행: npx vitest run src/app/tools/transfer-tax/__tests__/transfer-2027.test.tsx
 */
import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { calculateTransferTax, type TransferInput } from "@/lib/transfer-tax";
import { LONG_RESIDENCE_DEDUCTION, LONG_RESIDENCE_MAX_PRICE, LOWERED_HEAVY_PERIODS } from "@/lib/transfer-brackets";
import { moneyTokens, percentTokens, wonExact, wonToManwon, pct } from "../../__tests__/example-tokens";
import { howItWorks } from "../how-it-works";
import TransferTaxToolPage from "../page";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const FILED = "2027년 1월 1일 이후에 신고";
const PENDING = /낮춘 중과의 시행령 조건은 아직 정해지지 않음 \(2026-12-27 확인\)/;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** 12억 양도 · 5억 취득 · 경비 1,000만 · 2주택 · 양도시 조정 → 과세표준 687,500,000원 */
function fillTwoHouses(transferDate: string) {
  render(<TransferTaxToolPage />);
  type("양도가액 (만원)", "120000");
  type("취득가액 (만원)", "50000");
  type("필요경비 (만원)", "1000");
  type("취득일", "2016-01-01");
  type("양도일", transferDate);
  fireEvent.click(screen.getByLabelText("2주택"));
  fireEvent.click(screen.getByLabelText("양도시 조정대상지역 (다주택 중과 적용)"));
}
/** 이름표 바로 옆 금액 */
const taxOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

describe("/tools/transfer-tax 2027 새 법 화면", () => {
  it("2027년 양도 → 두 세액이 나란히 · 낮춘 중과 안내 · 복사 글에도 둘 다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    fillTwoHouses("2027-03-01");
    expect([taxOf("시행령 조건에 맞으면"), taxOf("맞지 않으면")]).toEqual(["287,185,000원", "390,310,000원"]);
    // 표의 본세·중과 줄은 낮춘 쪽 값이라 이름표에 적는다 (687,500,000 × 5% = 34,375,000)
    expect([taxOf("본세 (낮춘 중과 5% · 조건에 맞을 때)"), taxOf("중과로 늘어난 세금 · 조건에 맞을 때")]).toEqual(["287,185,000원", "34,375,000원"]);
    expect(screen.getByText(PENDING)).toBeInTheDocument();
    expect(screen.getByText("⚠ 다주택 중과 — 낮춘 가산으로 계산")).toBeInTheDocument();
    expect(screen.queryByText("⚠ 다주택 중과 적용")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "양도세 결과 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0][0]).toContain("시행령 조건에 맞으면 287,185,000원 · 맞지 않으면 390,310,000원");
    expect(writeText.mock.calls[0][0]).toMatch(PENDING);
  });

  it("두 세액이 같으면(차익 100만원 → 둘 다 0원) 한 값만 보이고 복사 글도 한 값", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    fillTwoHouses("2027-03-01");
    type("취득가액 (만원)", "118900");
    expect(screen.getByText("⚠ 다주택 중과 — 낮춘 가산으로 계산")).toBeInTheDocument();
    expect(screen.queryByText("맞지 않으면")).not.toBeInTheDocument();
    expect(taxOf("본세 (낮춘 중과 5%)")).toBe("0원");
    fireEvent.click(screen.getByRole("button", { name: "양도세 결과 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0][0]).toContain("양도세 산출세액: 0원\n");
  });

  it("「켜 보세요」 안내는 켜기 전에만 — 켜면 사라진다 · 신고 칸 도움말이 가산세와 이미 신고한 경우를 말한다", () => {
    fillTwoHouses("2026-07-01");
    expect(screen.getByText(/칸을 켜 보세요/)).toBeInTheDocument();
    const help = document.getElementById(screen.getByLabelText(FILED).getAttribute("aria-describedby") ?? "")?.textContent;
    expect(help).toContain("예정신고 기한(판 달의 말일부터 2개월)을 넘기면 가산세가 붙을 수 있습니다.");
    expect(help).toContain("2026년에 이미 예정신고를 마쳤다면 다시 신고해 낮출 수 있는지 세무서나 세무사에게 확인하세요.");
    fireEvent.click(screen.getByLabelText(FILED));
    expect(screen.queryByText(/칸을 켜 보세요/)).not.toBeInTheDocument();
  });

  it("주택 수 칸 도움말 — 다주택 중과에서 입주권·분양권도 센다", () => {
    render(<TransferTaxToolPage />);
    expect(screen.getByRole("group", { name: "보유 주택수" })).toHaveAccessibleDescription(
      "다주택 중과 판정에서는 조합원입주권과 2021년 1월 1일 이후 취득한 분양권도 주택 수에 넣어 고르세요.",
    );
  });

  it("2026-05-10~12-31 양도 → 신고 칸이 보이고, 켜면 두 세액 · 날짜를 벗어나면 칸이 사라지고 · 초기화하면 꺼진다", () => {
    fillTwoHouses("2026-07-01");
    expect(screen.getByLabelText(FILED)).not.toBeChecked();
    expect(screen.queryByText("맞지 않으면")).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(FILED));
    expect([taxOf("시행령 조건에 맞으면"), taxOf("맞지 않으면")]).toEqual(["287,185,000원", "390,310,000원"]);
    type("양도일", "2026-05-09");
    expect(screen.queryByLabelText(FILED)).not.toBeInTheDocument();
    expect(screen.queryByText("맞지 않으면")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    type("양도일", "2026-07-01");
    fireEvent.click(screen.getByLabelText("2주택"));
    fireEvent.click(screen.getByLabelText("양도시 조정대상지역 (다주택 중과 적용)"));
    expect(screen.getByLabelText(FILED)).not.toBeChecked();
  });

  it("2027년 양도 + 강제 미적용 → 본래 가산 한 값만", () => {
    fillTwoHouses("2027-03-01");
    fireEvent.click(screen.getByLabelText("강제 미적용 (한시배제·낮춘 중과 없이 본래 +20/30%p)"));
    expect(screen.queryByText("맞지 않으면")).not.toBeInTheDocument();
    expect(screen.getByText("⚠ 다주택 중과 적용")).toBeInTheDocument();
    expect(screen.getAllByText("390,310,000원").length).toBeGreaterThan(0);
  });
});

describe("글의 숫자가 계산과 같다", () => {
  const at = (over: Partial<TransferInput>) => calculateTransferTax({
    transferWon: 1_500_000_000, acquisitionWon: 800_000_000, expensesWon: 0, acquisitionDate: "2016-01-01", transferDate: "2027-06-01",
    holdYears: 10, livedYears: 10, houses: 1, isRegulatedAtTransfer: false, isRegulatedAtAcquisition: false, areaM2: 84,
    isUnregistered: false, exemptionOverride: "auto", ...over,
  });

  it("「이렇게 계산해요」 — 낮춘 가산 · 오래 산 집 공제 · 2027년 예시", () => {
    const [filed, y27, y28] = LOWERED_HEAVY_PERIODS.map((p) => [pct(p.houses2), pct(p.houses3)]);
    expect(percentTokens(howItWorks.basis.filter((s) => s.startsWith("낮춘 중과도")))).toEqual([...y27, ...y28, ...filed]);
    expect(moneyTokens(howItWorks.basis.filter((s) => s.includes("10년 이상 살았고")))).toEqual([wonExact(LONG_RESIDENCE_MAX_PRICE), wonExact(LONG_RESIDENCE_DEDUCTION)]);
    const r = at({});
    expect(moneyTokens([howItWorks.faq[0].a])).toEqual([wonExact(LONG_RESIDENCE_DEDUCTION), wonExact(r.taxBase), wonExact(r.totalTax)]);
  });

  it("블로그 활용 글 — 2027년 예시 세액", () => {
    const mdx = readFileSync("src/content/blog/transfer-tax-tool-guide.mdx", "utf-8");
    const long = at({ acquisitionWon: 500_000_000 }).totalTax;
    expect(mdx).toContain(`본세 ${wonExact(long)}, 지방소득세 약 10만원 = **합산 약 ${wonToManwon(long * 1.1)}**`);
    const three = at({ transferWon: 600_000_000, acquisitionWon: 500_000_000, houses: 3, isRegulatedAtTransfer: true });
    expect(mdx).toContain(`2027년에 팔면 본세 약 ${wonToManwon(three.totalTax)}`);
    expect(mdx).toContain(`3주택 중과면 본세 약 ${wonToManwon(three.heavyFullRateTax ?? 0)}`);
  });
});
