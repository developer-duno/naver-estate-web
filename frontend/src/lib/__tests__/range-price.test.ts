/**
 * 시세 범위 글자 도우미(세션 489 PR b2 — B29 설계 §1·§2-5 ②) — 범위·건수·경계·직거래·옛 값 단지 글자.
 * 실행: npx vitest run src/lib/__tests__/range-price.test.ts
 */
import { describe, it, expect } from "vitest";
import {
  areaRangeSummary,
  countSuffix,
  jeonseRateText,
  legacyRangeTexts,
  percentRangeText,
} from "../range-price";
import type { AreaPrice, AreaTrade } from "@/types";

function trade(o: Partial<AreaTrade> = {}): AreaTrade {
  return { price: 15700, date: "2026-06-26", floor: 4, direct: false, ...o };
}

function area(o: Partial<AreaPrice> = {}): AreaPrice {
  return { area_m2: 59, households: 300, trade_count: 3, price_min: 15700, price_max: 18000, trades: [], ...o };
}

/** 6139 59㎡ 라이브 API 실측(10-31) 세 건 */
const LIVE_TRADES: AreaTrade[] = [
  trade({ price: 15700, date: "2026-06-26", floor: 4 }),
  trade({ price: 17200, date: "2026-06-05", floor: 8 }),
  trade({ price: 18000, date: "2026-05-05", floor: 7 }),
];

describe("대표 면적 범위(A1·A3·A4)", () => {
  it("범위 + 건수 N = 거래 목록 길이", () => {
    const s = areaRangeSummary(area({ trades: LIVE_TRADES }));
    expect(s.value).toBe("1억 5,700만 ~ 1억 8,000만");
    expect(countSuffix(s)).toBe(" (3건)");
  });

  it("최저=최고 → 한 값 · 건수는 꼬리로", () => {
    const two = areaRangeSummary(area({ price_min: 18000, price_max: 18000, trades: [trade({ price: 18000 }), trade({ price: 18000 })] }));
    expect(two.value + countSuffix(two)).toBe("1억 8,000만 (2건)");
    const one = areaRangeSummary(area({ price_min: 18000, price_max: 18000, trades: [trade({ price: 18000 })] }));
    expect(one.value + countSuffix(one)).toBe("1억 8,000만 (1건)");
  });

  it("거래 0건 → — · 건수 꼬리 없음", () => {
    const s = areaRangeSummary(area({ price_min: null, price_max: null, trades: [] }));
    expect(s.value).toBe("—");
    expect(countSuffix(s)).toBe("");
  });

  it("직거래만(범위 null 인데 목록 있음) → — · 꼬리 (직거래만 3건)", () => {
    const s = areaRangeSummary(area({ price_min: null, price_max: null, trades: LIVE_TRADES.map((t) => ({ ...t, direct: true })) }));
    expect(s.value).toBe("—");
    expect(countSuffix(s)).toBe(" (직거래만 3건)");
  });

  it("A4 — 목록이 비었는데 범위가 있으면 건수를 숨기고 값은 보인다", () => {
    const s = areaRangeSummary(area({ trades: [] }));
    expect(s.value).toBe("1억 5,700만 ~ 1억 8,000만");
    expect(countSuffix(s)).toBe("");
  });

  it("대표 면적 항목이 없으면 —", () => {
    expect(areaRangeSummary(undefined).value).toBe("—");
  });
});

describe("전세가율 범위(B·C)", () => {
  it("범위 · 같으면 한 값 · 둘 다 null 이면 비움", () => {
    expect(percentRangeText(72, 80)).toBe("72%~80%");
    expect(percentRangeText(66.7, 76.4)).toBe("66.7%~76.4%");
    expect(percentRangeText(75, 75)).toBe("75%");
    expect(percentRangeText(null, null)).toBeNull();
    expect(percentRangeText(undefined, undefined)).toBeNull();
    expect(percentRangeText(80, 106.7, " ~ ")).toBe("80% ~ 106.7%");
  });

  it("비교표·매물 상세 글자 — 신규 건수 꼬리 · 건수 칸 없는 옛 응답은 꼬리 없이 · 값 없으면 비움(세션 581)", () => {
    const c = { complex_no: "1", complex_name: "가" };
    expect(jeonseRateText({ ...c, jeonse_rate_min: 63.6, jeonse_rate_max: 75, rep_jeonse_new_count: 7 })).toBe("63.6%~75% (신규 7건)");
    expect(jeonseRateText({ ...c, jeonse_rate_min: 63.6, jeonse_rate_max: 75 })).toBe("63.6%~75%");
    expect(jeonseRateText({ ...c, jeonse_rate_min: null, jeonse_rate_max: null, rep_jeonse_new_count: 3 })).toBeNull();
  });
});

describe("옛 값 단지(A')", () => {
  it("범위 + 작은 줄(직거래 포함)", () => {
    expect(legacyRangeTexts({ lower: 12000, upper: 18000, month: "202503" })).toEqual({
      value: "1억 2,000만 ~ 1억 8,000만",
      note: "2025년 3월 거래 · 면적 섞임 · 직거래 포함 · 그 뒤 거래 없음",
    });
  });
  it("같으면 한 값", () => {
    expect(legacyRangeTexts({ lower: 12000, upper: 12000, month: "202411" })?.value).toBe("1억 2,000만");
  });
  it("null → — + 최근 거래 없음 · 칸 없음(undefined) → null(그리지 않음)", () => {
    expect(legacyRangeTexts(null)).toEqual({ value: "—", note: "최근 거래 없음" });
    expect(legacyRangeTexts(undefined)).toBeNull();
  });
});
