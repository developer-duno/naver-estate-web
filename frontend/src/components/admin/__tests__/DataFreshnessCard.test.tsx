/**
 * DataFreshnessCard 컴포넌트 테스트
 * 실행: npx vitest run src/components/admin/__tests__/DataFreshnessCard.test.tsx
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { TestQueryProvider } from "@/test-setup";
import DataFreshnessCard from "../DataFreshnessCard";
import type { DataFreshnessResponse } from "@/types/admin";

vi.mock("@/lib/api", () => ({
  getDataFreshness: vi.fn(),
}));

import { getDataFreshness } from "@/lib/api";
const mockGet = vi.mocked(getDataFreshness);

function renderCard(token = "test-token") {
  return render(
    <TestQueryProvider>
      <DataFreshnessCard token={token} />
    </TestQueryProvider>,
  );
}

const baseItem = (overrides: Partial<DataFreshnessResponse["items"][number]> = {}) => ({
  key: "x",
  label: "x",
  count: 0,
  last_updated: null,
  expected_interval_seconds: 86400,
  status: "green" as const,
  spinning: false,
  last_job: null,
  new_rows: null,
  ...overrides,
});

const baseFixture = (): DataFreshnessResponse => {
  const now = new Date();
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  return {
    generated_at: now.toISOString(),
    items: [
      baseItem({ key: "complexes", label: "단지", count: 63360, last_updated: ago(60 * 60 * 1000), expected_interval_seconds: 604800, status: "green", new_rows: 12 }),
      baseItem({ key: "articles", label: "매물", count: 620635, last_updated: ago(30 * 60 * 1000), expected_interval_seconds: 43200, status: "green", new_rows: 245, last_job: { started_at: ago(40 * 60 * 1000), completed_at: ago(20 * 60 * 1000), processed_items: 50, total_items: 50 } }),
      baseItem({ key: "complex_price_history", label: "시세 이력", count: 1200000, last_updated: ago(3 * 86400 * 1000), expected_interval_seconds: 604800, status: "green", new_rows: 1500 }),
      baseItem({ key: "unsold", label: "미분양 이력", count: 8432, last_updated: ago(50 * 86400 * 1000), expected_interval_seconds: 2592000, status: "yellow" }),
      baseItem({ key: "childcare", label: "어린이집", count: 0, last_updated: null, expected_interval_seconds: 2592000, status: "unknown" }),
      baseItem({ key: "region_stats", label: "동네 공식 통계(부동산원)", count: 2001, last_updated: ago(100 * 86400 * 1000), expected_interval_seconds: 2678400, status: "red" }),
      baseItem({ key: "public_trades", label: "실거래가(미분양 수집)", count: 173964, last_updated: ago(86400 * 1000), expected_interval_seconds: 2592000, status: "green" }),
    ],
  };
};

describe("DataFreshnessCard 컴포넌트", () => {
  it("제목과 7개 종목 라벨이 모두 렌더된다 (대기질은 세션604 폐지)", async () => {
    mockGet.mockResolvedValueOnce(baseFixture());
    renderCard();
    expect(screen.getByText("데이터 신선도")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("단지")).toBeInTheDocument();
    });
    for (const label of ["매물", "시세 이력", "미분양 이력", "어린이집", "동네 공식 통계(부동산원)", "실거래가(미분양 수집)"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("count 는 천단위 콤마로 표시된다", async () => {
    mockGet.mockResolvedValueOnce(baseFixture());
    renderCard();
    await waitFor(() => {
      expect(screen.getByText("63,360")).toBeInTheDocument();
    });
    expect(screen.getByText("620,635")).toBeInTheDocument();
    expect(screen.getByText("173,964")).toBeInTheDocument();
  });

  it("꺼 둔 수집은 회색 점 + 「꺼 둠」 배지 — 신규 0건이어도 빨간 글씨가 아니다", async () => {
    mockGet.mockResolvedValueOnce({
      generated_at: new Date().toISOString(),
      items: [baseItem({ key: "articles", label: "매물", count: 1, last_updated: new Date().toISOString(), status: "paused", new_rows: 0,
        last_job: { started_at: new Date().toISOString(), completed_at: new Date().toISOString(), processed_items: 5, total_items: 5 } })],
    });
    renderCard();
    const dot = await screen.findByLabelText("꺼 둠");
    expect(dot.className).toContain("bg-gray-300");
    expect(screen.getByText("꺼 둠")).toBeInTheDocument();
    expect(screen.getByText(/꺼 둠 = 일부러 멈춘 수집/)).toBeInTheDocument();
    expect(screen.getByText(/^신규 0건$/).className).not.toContain("text-red-600");
  });

  it("꺼 둔 수집이 없으면 배지·안내 글이 안 보인다", async () => {
    mockGet.mockResolvedValueOnce(baseFixture());
    renderCard();
    await screen.findByText("매물");
    expect(screen.queryByText(/꺼 둠/)).toBeNull();
  });

  it("status 별 dot 색이 매핑된다 (green/yellow/red/unknown)", async () => {
    mockGet.mockResolvedValueOnce(baseFixture());
    const { container } = renderCard();
    await waitFor(() => {
      expect(screen.getByText("단지")).toBeInTheDocument();
    });
    const dots = container.querySelectorAll('[aria-label]');
    const classes = Array.from(dots).map((d) => d.className);
    // green/yellow/red/unknown 각각 최소 1개 존재
    expect(classes.some((c) => c.includes("bg-green-500"))).toBe(true);
    expect(classes.some((c) => c.includes("bg-yellow-400"))).toBe(true);
    expect(classes.some((c) => c.includes("bg-red-500"))).toBe(true);
    expect(classes.some((c) => c.includes("bg-gray-300"))).toBe(true);
  });

  it("last_updated=null 이면 '미수집' 표시", async () => {
    mockGet.mockResolvedValueOnce(baseFixture());
    renderCard();
    await waitFor(() => {
      expect(screen.getByText("어린이집")).toBeInTheDocument();
    });
    // "갱신 미수집" 라벨 (어린이집은 last_updated=null 이라 '갱신 미수집' 출력)
    expect(screen.getAllByText(/미수집/).length).toBeGreaterThanOrEqual(1);
  });

  it("API 에러 시 에러 메시지 표시", async () => {
    mockGet.mockRejectedValueOnce(new Error("network down"));
    renderCard();
    await waitFor(() => {
      expect(screen.getByText(/데이터 신선도를 불러오지 못했어요/)).toBeInTheDocument();
    });
    // 개발자 에러 원문은 사장님 화면에 노출하지 않는다 (세션 410)
    expect(screen.queryByText(/network down/)).toBeNull();
  });

  it("토큰이 빈 문자열이면 fetch 실행하지 않음", async () => {
    mockGet.mockClear();
    mockGet.mockResolvedValue(baseFixture());
    renderCard("");
    await new Promise((r) => setTimeout(r, 50));
    expect(mockGet).not.toHaveBeenCalled();
  });

  it("spinning=true 인 종목에 '빈손 의심' 뱃지 표시", async () => {
    const fx = baseFixture();
    // 어린이집을 빈손 시나리오로 교체
    fx.items[4] = {
      ...fx.items[4],
      status: "red",
      spinning: true,
      last_updated: new Date().toISOString(),
      last_job: {
        started_at: new Date(Date.now() - 10 * 60_000).toISOString(),
        completed_at: new Date(Date.now() - 8 * 60_000).toISOString(),
        processed_items: 0,
        total_items: 100,
      },
    };
    mockGet.mockClear();
    mockGet.mockResolvedValueOnce(fx);
    renderCard();
    await waitFor(() => {
      expect(screen.getByText("어린이집")).toBeInTheDocument();
    });
    expect(screen.getByText("빈손 의심")).toBeInTheDocument();
    // "처리 0/100" 대신 우리말 문장 (세션 419)
    expect(screen.getByText(/100건 중 0건 처리/)).toBeInTheDocument();
  });

  it("new_rows=0 이면 빨간 강조 텍스트로 '신규 0건' 표시", async () => {
    const fx = baseFixture();
    // 매물에 작업은 돌았는데 new_rows=0
    fx.items[1] = {
      ...fx.items[1],
      status: "red",
      spinning: true,
      new_rows: 0,
      last_job: {
        started_at: new Date(Date.now() - 30 * 60_000).toISOString(),
        completed_at: new Date(Date.now() - 10 * 60_000).toISOString(),
        processed_items: 10,
        total_items: 10,
      },
    };
    mockGet.mockClear();
    mockGet.mockResolvedValueOnce(fx);
    const { container } = renderCard();
    await waitFor(() => {
      expect(screen.getByText("매물")).toBeInTheDocument();
    });
    const newRowsText = screen.getByText("신규 0건");
    expect(newRowsText.className).toContain("text-red-600");
    // 빈손 뱃지도 매물 줄에 떠야 함
    expect(container.textContent).toContain("빈손 의심");
  });

  it("last_job=null 종목은 '이 서버의 작업 기록 없음' 표시", async () => {
    mockGet.mockClear();
    mockGet.mockResolvedValueOnce(baseFixture());
    renderCard();
    await waitFor(() => {
      expect(screen.getByText("미분양 이력")).toBeInTheDocument();
    });
    // 미분양/시세이력/공공실거래/단지/동네 공식 통계 등 last_job=null 인 종목들 ≥ 1
    expect(screen.getAllByText("이 서버의 작업 기록 없음").length).toBeGreaterThanOrEqual(1);
  });

  it("기준금리 줄: 법정 전환율 상한 5.25 는 「5.25%」로 — 5.3% 로 올리지 않는다 (세션 532 · B49)", async () => {
    const fx: DataFreshnessResponse = {
      ...baseFixture(),
      legal_rates: { bok_base_rate: 3.25, bok_base_rate_date: "2026-11-26", legal_rent_conversion_cap: 5.25 },
    };
    mockGet.mockClear();
    mockGet.mockResolvedValueOnce(fx);
    renderCard();
    const line = await screen.findByTestId("legal-rates-line");
    expect(line).toHaveTextContent("기준금리 3.25%(2026-11-26)");
    expect(line).toHaveTextContent("법정 전월세 전환율 상한 5.25%");
    expect(line.textContent).not.toContain("5.3%");
  });
});
