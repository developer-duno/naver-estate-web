/**
 * 미분양 엑셀 내보내기 테스트 — vi.mock("exceljs")로 버퍼 생성 검증
 * 실행: npx vitest run src/lib/__tests__/mb-export.test.ts
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockAddRow = vi.fn();
const mockWriteBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(8));
const mockAddWorksheet = vi.fn(() => ({
  columns: [] as unknown[],
  addRow: mockAddRow,
}));

vi.mock("exceljs", () => {
  class Workbook {
    addWorksheet = mockAddWorksheet;
    xlsx = { writeBuffer: mockWriteBuffer };
  }
  return { default: { Workbook } };
});

// downloadXlsxBuffer는 DOM을 건드리므로 stub (compare-export에서 재export)
vi.mock("../compare-export", async () => {
  const actual = await vi.importActual<typeof import("../compare-export")>("../compare-export");
  return {
    ...actual,
    downloadXlsxBuffer: vi.fn().mockResolvedValue(undefined),
  };
});

function makeApt(overrides = {}) {
  return { id: "A1", name: "테스트단지", region: "서울", gu: "강남구", units: 500, unsold: 10, ...overrides };
}

function makeRegion(overrides = {}) {
  return { id: 1, region: "서울", gu: "강남구", population: 500000, households: 200000, ...overrides };
}

function makeTrade(overrides = {}) {
  return { id: 1, region: "서울", gu: "강남구", apt_name: "래미안", deal_month: "202603", price: 80000, area: 84.5, ...overrides };
}

function makeHistory(overrides = {}) {
  return { id: 1, apartment_id: "A1", base_month: "2026-03", unsold_count: 10, post_completion_unsold: 3, change: -2, ...overrides };
}

describe("미분양 엑셀 내보내기 (mb-export)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWriteBuffer.mockResolvedValue(new ArrayBuffer(8));
  });

  /** 아파트 목록 export 시 addWorksheet + writeBuffer 호출 확인 */
  it("exportMbApartmentsToXlsx가 엑셀 버퍼를 생성한다", async () => {
    const { exportMbApartmentsToXlsx } = await import("../mb-export");
    await exportMbApartmentsToXlsx([makeApt()]);
    expect(mockAddWorksheet).toHaveBeenCalledWith("미분양단지");
    expect(mockWriteBuffer).toHaveBeenCalledTimes(1);
    expect(mockAddRow).toHaveBeenCalledTimes(1);
  });

  /** 세대수 열 = bundle_units ?? units — 묶음 값 전환 뒤엔 단지 전체 세대수 (B22) */
  it.each([
    ["묶음 세대수 있음 → 묶음 값", { units: 4, bundle_units: 1200 }, "1200"],
    ["묶음 세대수 없음 → 행 값", { units: 4, bundle_units: null }, "4"],
    ["묶음 세대수 = 행 값 → 그 값", { units: 300, bundle_units: 300 }, "300"],
  ])("세대수 열: %s", async (_name, units, expected) => {
    const { exportMbApartmentsToXlsx } = await import("../mb-export");
    await exportMbApartmentsToXlsx([makeApt(units)]);
    const row = mockAddRow.mock.calls[0][0] as string[];
    expect(row[3]).toBe(expected);
  });

  /** 서버가 비운 미분양 수는 0 이 아니라 빈칸, 청약홈 수는 뒤에 「추가 모집」 — 미분양률 열은 없다 (세션 596) */
  it.each([
    ["없음", { unsold: null }, ""],
    ["지자체 명단", { unsold: 25, unsold_kind: "listed" }, "25"],
    ["청약홈", { unsold: 187, unsold_kind: "recruit" }, "187 추가 모집"],
  ])("미분양 열: %s", async (_name, unsold, expected) => {
    const { exportMbApartmentsToXlsx } = await import("../mb-export");
    await exportMbApartmentsToXlsx([makeApt({ ...unsold, presale_move_in: "2028.05" })]);
    // 미분양 바로 다음 열이 입주시기 — 머리글에서 뺀 열이 칸에도 없는지
    expect((mockAddRow.mock.calls[0][0] as string[]).slice(4, 6)).toEqual([expected, "2028.05"]);
  });

  it.each([[null, ""], [14, "14"]])("지역통계 미분양 열: %s → '%s'", async (regional_unsold, expected) => {
    const { exportMbRegionsToXlsx } = await import("../mb-export");
    await exportMbRegionsToXlsx([makeRegion({ regional_unsold })]);
    expect((mockAddRow.mock.calls[0][0] as string[])[4]).toBe(expected);
  });

  /** 빈 배열 입력 시에도 정상 동작 — 헤더만 있는 시트 생성 */
  it("빈 배열을 전달해도 에러 없이 실행된다", async () => {
    const { exportMbApartmentsToXlsx } = await import("../mb-export");
    await expect(exportMbApartmentsToXlsx([])).resolves.toBeUndefined();
    expect(mockWriteBuffer).toHaveBeenCalledTimes(1);
    expect(mockAddRow).not.toHaveBeenCalled();
  });

  /** 지역 통계 export */
  it("exportMbRegionsToXlsx가 엑셀 버퍼를 생성한다", async () => {
    const { exportMbRegionsToXlsx } = await import("../mb-export");
    await exportMbRegionsToXlsx([makeRegion()]);
    expect(mockAddWorksheet).toHaveBeenCalledWith("지역통계");
    expect(mockWriteBuffer).toHaveBeenCalledTimes(1);
  });

  /** 실거래 export */
  it("exportMbTradesToXlsx가 엑셀 버퍼를 생성한다", async () => {
    const { exportMbTradesToXlsx } = await import("../mb-export");
    await exportMbTradesToXlsx([makeTrade()]);
    expect(mockAddWorksheet).toHaveBeenCalledWith("실거래");
    expect(mockWriteBuffer).toHaveBeenCalledTimes(1);
  });

  /** 미분양 추이 export */
  it("exportMbUnsoldHistoryToXlsx가 엑셀 버퍼를 생성한다", async () => {
    const { exportMbUnsoldHistoryToXlsx } = await import("../mb-export");
    await exportMbUnsoldHistoryToXlsx([makeHistory()], "래미안");
    expect(mockAddWorksheet).toHaveBeenCalledWith("미분양추이");
    expect(mockWriteBuffer).toHaveBeenCalledTimes(1);
  });
});

describe("safeCellValue 수식 인젝션 방어", () => {
  it("= + @ - 시작 문자열에 접두어를 추가한다", async () => {
    const { safeCellValue } = await import("../compare-export");
    expect(safeCellValue("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(safeCellValue("+cmd")).toBe("'+cmd");
    expect(safeCellValue("@evil")).toBe("'@evil");
    expect(safeCellValue("-calc")).toBe("'-calc");
  });

  it("일반 문자열은 그대로 반환한다", async () => {
    const { safeCellValue } = await import("../compare-export");
    expect(safeCellValue("정상 텍스트")).toBe("정상 텍스트");
    expect(safeCellValue("12345")).toBe("12345");
  });

  it("빈 문자열/null-like 입력 시 빈 문자열 반환", async () => {
    const { safeCellValue } = await import("../compare-export");
    expect(safeCellValue("")).toBe("");
  });
});
