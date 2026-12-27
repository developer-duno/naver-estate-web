import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import TransferNotices from "@/app/tools/transfer-tax/TransferNotices";

// 세션 531 B46 ①: 12억 초과 안분의 공제 표 갈래마다 안내가 하나씩만 뜨는지 검증한다.
// 옛 표2 안내의 「표2 보유+거주 합산 공제」 글이 표1·공제 없음 갈래에 같이 뜨면 틀린 말이 된다.
const TABLE2_PHRASE = "표2 보유+거주 합산 공제";
const TABLE1_PHRASE = "거주 2년 미만이라 표2 대신 표1 보유기간 공제 (연 2%, 최대 30%) 적용.";
const NONE_PHRASE = "보유 3년 미만이라 장기보유공제는 없음.";

describe("TransferNotices 12억 초과 안분 안내 (B46 ①)", () => {
  it("single-house-prorate-table1 → 표1 안내만 (표2 글 없음)", () => {
    render(<TransferNotices notes={["disclaimer", "single-house-prorate-table1"]} />);
    expect(screen.getByText("12억 초과 안분 적용")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(TABLE1_PHRASE.replace(/[()+%.]/g, "\\$&")))).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(TABLE2_PHRASE.replace(/\+/g, "\\+")))).not.toBeInTheDocument();
    expect(screen.queryByText(new RegExp(NONE_PHRASE.replace(/\./g, "\\.")))).not.toBeInTheDocument();
  });

  it("single-house-prorate-no-deduction → 공제 없음 안내만 (표2·표1 글 없음)", () => {
    render(<TransferNotices notes={["disclaimer", "single-house-prorate-no-deduction"]} />);
    expect(screen.getByText("12억 초과 안분 적용")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(NONE_PHRASE.replace(/\./g, "\\.")))).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(TABLE2_PHRASE.replace(/\+/g, "\\+")))).not.toBeInTheDocument();
    expect(screen.queryByText(/표2 대신 표1/)).not.toBeInTheDocument();
  });

  it("single-house-prorate (표2) → 기존 표2 안내 그대로 · 새 글 없음", () => {
    render(<TransferNotices notes={["disclaimer", "single-house-prorate"]} />);
    expect(screen.getByText("12억 초과 안분 적용")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(TABLE2_PHRASE.replace(/\+/g, "\\+")))).toBeInTheDocument();
    expect(screen.queryByText(/표2 대신 표1/)).not.toBeInTheDocument();
    expect(screen.queryByText(new RegExp(NONE_PHRASE.replace(/\./g, "\\.")))).not.toBeInTheDocument();
  });

  it("세 안내 모두 tone info (회색 상자)", () => {
    const { container } = render(
      <TransferNotices notes={["single-house-prorate", "single-house-prorate-table1", "single-house-prorate-no-deduction"]} />,
    );
    const boxes = container.querySelectorAll('[role="note"]');
    expect(boxes).toHaveLength(3);
    boxes.forEach((b) => expect(b.className).toContain("bg-gray-50"));
  });
});

// 세션 549 B43: 한시배제 끝난 뒤 강제 적용 경고는 주황(warn) 상자 · 법 근거 한 줄.
describe("TransferNotices 한시배제 강제 적용 경고 (B43)", () => {
  it("exemption-forced-after-end → 주황 상자 · 제목 · 근거 조문", () => {
    render(<TransferNotices notes={["exemption-forced-after-end"]} />);
    expect(screen.getByText("양도일이 한시배제 기간(2026-05-09까지) 뒤입니다")).toBeInTheDocument();
    expect(screen.getByText(/소득세법 시행령 §167의3①12의2·§167의10①12의2/)).toBeInTheDocument();
    expect(screen.getByRole("note").className).toContain("bg-amber-50");
    expect(screen.getByText(/보유 2년 이상인 집 가운데/)).toBeInTheDocument();
  });

  // 12-08 재확인: 기한은 조문대로(§167의3①12의2 나목4)·다목2)) — 계약일부터 4개월(표 지역 6개월) · 허가 구역 5-10 이후 계약은 9-09(표 지역 11-09).
  it("경고 본문이 계약 뒤 4·6개월 기한과 허가 구역 끝날(2026-09-09·2026-11-09)을 말한다", () => {
    render(<TransferNotices notes={["exemption-forced-after-end"]} />);
    const body = screen.getByRole("note").textContent ?? "";
    expect(body).toContain("계약일부터 4개월(시행령 표에 적힌 서울 21개 구·경기 일부 지역은 6개월) 안에 판 집");
    expect(body).toContain("토지거래허가 구역은 그날까지 허가를 신청해 허가를 받아야 하고");
    expect(body).toContain("2026-05-10 이후에 계약했으면 2026-09-09(표의 지역은 2026-11-09)까지");
  });

  // B43-2·12-08 재확인: 중과 0·중과 적용 때도 「2026-05-10 이후 = 중과」로 단정하지 않는다(2026-05-09까지 계약하고 기한 안에 판 집은 한시배제).
  // 세션 582: 중과 적용 쪽 권유는 양도일이 2026-12-31 까지일 때만 붙는 안내(multi-heavy-contract-exempt)로 떼었다 — 붙는 때는 transfer-tax-2027.test.ts.
  it.each(["multi-heavy-suspended", "multi-heavy-contract-exempt"] as const)("%s 본문이 유예분(기한 4~6개월)·2년 보유를 말한다", (key) => {
    render(<TransferNotices notes={[key]} />);
    const body = screen.getByRole("note").textContent ?? "";
    expect(body).toContain("계약하고 기한(4~6개월) 안에 판 집");
    expect(body).toContain("보유 2년 이상");
    expect(body).not.toContain("2026-11-09까지 판 집");
    expect(body).not.toContain("한시배제 종료 후 양도");
  });

  it("유예분 손님에게 「강제 적용」을 고르라고 권한다", () => {
    render(<TransferNotices notes={["multi-heavy-contract-exempt"]} />);
    expect(screen.getByRole("note").textContent).toContain("한시배제 대상이니 「강제 적용」을 고르세요.");
  });
});

// 세션 582: 어느 날짜에나 뜨는 두 중과 상자에는 「강제 적용」·「켜 보세요」 권유가 없어야 한다(맞는 경우에만 엔진이 따로 붙인다).
describe("TransferNotices 2027 새 법 안내", () => {
  const bodyOf = (key: Parameters<typeof TransferNotices>[0]["notes"][number]) => {
    render(<TransferNotices notes={[key]} />);
    return screen.getByRole("note").textContent ?? "";
  };

  it.each(["multi-heavy-applied", "multi-heavy-lowered"] as const)("%s 상자엔 권유 글이 없다", (key) => {
    const body = bodyOf(key);
    expect(body).not.toContain("강제 적용");
    expect(body).not.toContain("켜 보세요");
    expect(body).not.toContain("§95② 단서");
  });

  it("보유 2년 미만 — 시행령이 아직 없어 어떻게 계산했는지 말한다", () => {
    expect(bodyOf("multi-heavy-short-hold")).toContain(
      "보유 2년 미만인 집도 낮은 가산을 쓸 수 있는지는 시행령이 정합니다. 아직 정해지지 않아(2026-12-27 확인) 본래 가산과 단기세율 가운데 세금이 큰 쪽으로 계산했습니다.",
    );
  });

  it("2028년 안내 — 지금 식이라 실제 세액과 다를 수 있다고 말한다", () => {
    expect(bodyOf("long-term-reform-2028")).toContain("아직 지금 식으로 계산하므로 실제 세액과 다를 수 있습니다.");
  });

  it("2,500만원 공제 — 한 해에 한 번이라고 말한다", () => {
    expect(bodyOf("long-residence-deduction")).toContain("기본공제는 한 해에 한 번, 그 해에 판 부동산 전체에 대해 뺍니다.");
  });
});
