/**
 * kapt-format 순수 함수 단위 테스트 — 기준월 파싱.
 * 실행: npx vitest run src/lib/__tests__/kapt-format.test.ts
 */
import { describe, it, expect } from "vitest";
import { formatCostMonth } from "@/lib/kapt-format";

describe("formatCostMonth", () => {
  it("YYYYMM 을 'YYYY년 M월분' 으로 (월 앞 0 제거)", () => {
    expect(formatCostMonth("202603")).toBe("2026년 3월분");
    expect(formatCostMonth("202512")).toBe("2025년 12월분");
  });

  it("형식이 어긋나면 null (호출부가 기준월 표기를 생략)", () => {
    expect(formatCostMonth(null)).toBeNull();
    expect(formatCostMonth("")).toBeNull();
    expect(formatCostMonth("2026")).toBeNull();
    expect(formatCostMonth("2026-03")).toBeNull();
    expect(formatCostMonth("202613")).toBeNull(); // 13월
    expect(formatCostMonth("202600")).toBeNull(); // 0월
  });
});
