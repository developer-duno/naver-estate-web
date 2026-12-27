import { describe, it, expect } from "vitest";
import { M2_TO_PYEONG, PAGE_SIZE } from "../constants";

describe("constants", () => {
  it("M2_TO_PYEONG is correct conversion factor", () => {
    expect(M2_TO_PYEONG).toBeCloseTo(3.3058, 4);
  });

  it("33m2 is approximately 10 pyeong", () => {
    expect(33 / M2_TO_PYEONG).toBeCloseTo(9.98, 1);
  });

  it("PAGE_SIZE is reasonable", () => {
    expect(PAGE_SIZE).toBeGreaterThan(0);
    expect(PAGE_SIZE).toBeLessThanOrEqual(100);
  });
});

// 추가 상수 테스트 — 신규 상수 검증
import {
  TRADE_TYPE_COLORS,
  TRADE_TYPE_DEFAULT_COLOR,
  DEBOUNCE_MS,
} from "../constants";

describe("TRADE_TYPE_COLORS", () => {
  it("4개 거래유형 모두 포함", () => {
    expect(Object.keys(TRADE_TYPE_COLORS)).toHaveLength(4);
    expect(TRADE_TYPE_COLORS).toHaveProperty("매매");
    expect(TRADE_TYPE_COLORS).toHaveProperty("전세");
    expect(TRADE_TYPE_COLORS).toHaveProperty("월세");
    expect(TRADE_TYPE_COLORS).toHaveProperty("단기임대");
  });
});

describe("TRADE_TYPE_DEFAULT_COLOR", () => {
  it("기본 색상이 정의되어 있음", () => {
    expect(TRADE_TYPE_DEFAULT_COLOR).toBeDefined();
    expect(typeof TRADE_TYPE_DEFAULT_COLOR).toBe("string");
  });
});

describe("DEBOUNCE_MS", () => {
  it("300ms", () => {
    expect(DEBOUNCE_MS).toBe(300);
  });
});

// 매물유형 색상 상수 테스트
import { ESTATE_TYPE_COLORS, ESTATE_TYPE_DEFAULT_COLOR } from "../constants";

describe("ESTATE_TYPE_COLORS", () => {
  it("6개 매물유형 색상 포함", () => {
    expect(Object.keys(ESTATE_TYPE_COLORS)).toHaveLength(6);
  });

  it("아파트/오피스텔/재건축/재개발 포함", () => {
    expect(ESTATE_TYPE_COLORS).toHaveProperty("아파트");
    expect(ESTATE_TYPE_COLORS).toHaveProperty("오피스텔");
    expect(ESTATE_TYPE_COLORS).toHaveProperty("재건축");
    expect(ESTATE_TYPE_COLORS).toHaveProperty("재개발");
    expect(ESTATE_TYPE_COLORS).toHaveProperty("아파트분양권");
    expect(ESTATE_TYPE_COLORS).toHaveProperty("오피스텔분양권");
  });
});

describe("ESTATE_TYPE_DEFAULT_COLOR", () => {
  it("기본 색상이 정의되어 있음", () => {
    expect(ESTATE_TYPE_DEFAULT_COLOR).toBeDefined();
    expect(typeof ESTATE_TYPE_DEFAULT_COLOR).toBe("string");
  });
});

// 매물유형 탭/필터 옵션 상수 테스트
import { ESTATE_TYPE_TABS } from "../constants";

describe("ESTATE_TYPE_TABS", () => {
  it("6개 탭 정의", () => {
    expect(ESTATE_TYPE_TABS).toHaveLength(6);
  });

  it("모든 탭에 code와 label 존재", () => {
    for (const tab of ESTATE_TYPE_TABS) {
      expect(tab.code).toBeDefined();
      expect(tab.label).toBeDefined();
    }
  });

  it("APT가 첫 번째", () => {
    expect(ESTATE_TYPE_TABS[0].code).toBe("APT");
  });
});
