/**
 * normalizeInput 회귀 가드 (Phase A-0).
 * UI 우회·URL 조작·극단값 방어 단일 책임 — clamp + corp 강제.
 */

import { describe, it, expect } from "vitest";
import { normalizeInput } from "../property-tax-rules";
import type { PropertyTaxInput } from "../property-tax-types";

const baseInput: PropertyTaxInput = {
  publishedPriceWon: 1_000_000_000,
  houses: 2,
  isSingleHouseEligible: false,
  ageYears: 0,
  holdYears: 0,
};

describe("normalizeInput — Phase A-0 정규화 안전망", () => {
  // 케이스 1: 옵션 미입력 시 안전 기본값 (excluded=0, ratio=1, corp=false)
  it("옵션 미입력 — excludedHouses=0, ownershipRatio=1, isCorporation=false", () => {
    const result = normalizeInput(baseInput);
    expect(result.excludedHouses).toBe(0);
    expect(result.ownershipRatio).toBe(1);
    expect(result.isCorporation).toBe(false);
  });

  // 케이스 2: excludedHouses 음수 → 0 으로 clamp
  it("excludedHouses 음수 → 0 으로 clamp", () => {
    const result = normalizeInput({ ...baseInput, excludedHouses: -5 });
    expect(result.excludedHouses).toBe(0);
  });

  // 케이스 3: excludedHouses 가 houses 초과 → houses 로 clamp
  it("excludedHouses 가 houses 초과 → houses 로 clamp (houses=2 + excluded=10 → 2)", () => {
    const result = normalizeInput({ ...baseInput, houses: 2, excludedHouses: 10 });
    expect(result.excludedHouses).toBe(2);
  });

  // 케이스 4: ownershipRatio 0/음수/Infinity/NaN → 1 으로 안전 기본값
  it("ownershipRatio 0/음수/Infinity/NaN → 1 안전 기본값", () => {
    expect(normalizeInput({ ...baseInput, ownershipRatio: 0 }).ownershipRatio).toBe(1);
    expect(normalizeInput({ ...baseInput, ownershipRatio: -0.5 }).ownershipRatio).toBe(1);
    expect(normalizeInput({ ...baseInput, ownershipRatio: Infinity }).ownershipRatio).toBe(1);
    expect(normalizeInput({ ...baseInput, ownershipRatio: NaN }).ownershipRatio).toBe(1);
    expect(normalizeInput({ ...baseInput, ownershipRatio: 1.5 }).ownershipRatio).toBe(1);
  });

  // 케이스 5: ownershipRatio 정상 범위 (0 < x ≤ 1) 보존
  it("ownershipRatio 정상 범위 보존 — 0.5/0.99/1.0", () => {
    expect(normalizeInput({ ...baseInput, ownershipRatio: 0.5 }).ownershipRatio).toBe(0.5);
    expect(normalizeInput({ ...baseInput, ownershipRatio: 0.99 }).ownershipRatio).toBe(0.99);
    expect(normalizeInput({ ...baseInput, ownershipRatio: 1 }).ownershipRatio).toBe(1);
  });

  // 케이스 6: isCorporation=true 시 excluded/ratio/single 강제 (B-2/B-3 무효화)
  it("isCorporation=true 시 excludedHouses=0, ownershipRatio=1, isSingleHouseEligible=false 강제", () => {
    const result = normalizeInput({
      ...baseInput,
      isCorporation: true,
      excludedHouses: 5,
      ownershipRatio: 0.3,
      isSingleHouseEligible: true,
    });
    expect(result.isCorporation).toBe(true);
    expect(result.excludedHouses).toBe(0);
    expect(result.ownershipRatio).toBe(1);
    expect(result.isSingleHouseEligible).toBe(false);
  });
});

describe("normalizeInput — 5종 특례주택 (PDF #12, 세션 112)", () => {
  const singleBase: PropertyTaxInput = {
    publishedPriceWon: 1_500_000_000, houses: 1,
    isSingleHouseEligible: true, ageYears: 0, holdYears: 0,
  };

  // 케이스 1: 1주택 + 자격 + 비법인 + 1 카테고리 입력 — 보존
  it("자격 충족 (1주택 + 1세대1주택 + 비법인) — specialHouses 보존", () => {
    const r = normalizeInput({ ...singleBase, specialHouses: { temporary2: { count: 1, publishedAverage: 50_000 } } });
    expect(r.specialHouses).toEqual({ temporary2: { count: 1, publishedAverage: 50_000 } });
  });

  // 케이스 2: 다주택 시 자동 차단
  it("houses !== 1 시 specialHouses=undefined 강제", () => {
    const r = normalizeInput({ ...singleBase, houses: 2, isSingleHouseEligible: false, specialHouses: { inherited: { count: 1, publishedAverage: 30_000 } } });
    expect(r.specialHouses).toBeUndefined();
  });

  // 케이스 3: 자격 미충족 시 자동 차단
  it("isSingleHouseEligible=false 시 specialHouses=undefined 강제", () => {
    const r = normalizeInput({ ...singleBase, isSingleHouseEligible: false, specialHouses: { ruralLowPrice: { count: 1, publishedAverage: 40_000 } } });
    expect(r.specialHouses).toBeUndefined();
  });

  // 케이스 4: 법인 시 자동 차단
  it("isCorporation=true 시 specialHouses=undefined 강제", () => {
    const r = normalizeInput({ ...singleBase, isCorporation: true, specialHouses: { populationDecline: { count: 1, publishedAverage: 30_000 } } });
    expect(r.specialHouses).toBeUndefined();
  });

  // 케이스 5: count 음수/Infinity/NaN/4 이상 → clamp (음수 0, 4+ → 3)
  it("count clamp — 음수 0, Infinity 0, NaN 0, 4 이상 3 강제", () => {
    expect(normalizeInput({ ...singleBase, specialHouses: { temporary2: { count: -1, publishedAverage: 50_000 } } }).specialHouses).toBeUndefined();
    expect(normalizeInput({ ...singleBase, specialHouses: { temporary2: { count: Infinity, publishedAverage: 50_000 } } }).specialHouses).toBeUndefined();
    expect(normalizeInput({ ...singleBase, specialHouses: { temporary2: { count: NaN, publishedAverage: 50_000 } } }).specialHouses).toBeUndefined();
    expect(normalizeInput({ ...singleBase, specialHouses: { temporary2: { count: 10, publishedAverage: 50_000 } } }).specialHouses).toEqual({ temporary2: { count: 3, publishedAverage: 50_000 } });
  });

  // 케이스 6: count=0 시 publishedAverage=0 강제 + entry undefined 정리
  it("count=0 시 publishedAverage=0 강제 + entry undefined 정리 (양립 모순 차단)", () => {
    const r = normalizeInput({ ...singleBase, specialHouses: { temporary2: { count: 0, publishedAverage: 50_000 }, inherited: { count: 1, publishedAverage: 30_000 } } });
    expect(r.specialHouses?.temporary2).toBeUndefined();
    expect(r.specialHouses?.inherited).toEqual({ count: 1, publishedAverage: 30_000 });
  });

  // 세션 604: 상속받은 지 5년이 안 됐는지 — 참·거짓만 남기고, 안 적은 것은 비워 둔다(기본값은 계산 쪽이 정한다)
  it("inherited.within5Years 는 참·거짓일 때만 보존", () => {
    const inherited = (within5Years: unknown) => normalizeInput({
      ...singleBase, specialHouses: { inherited: { count: 1, publishedAverage: 30_000, within5Years: within5Years as boolean } },
    }).specialHouses?.inherited;
    expect(inherited(false)).toStrictEqual({ count: 1, publishedAverage: 30_000, within5Years: false });
    expect(inherited(true)).toStrictEqual({ count: 1, publishedAverage: 30_000, within5Years: true });
    expect(inherited(undefined)).toStrictEqual({ count: 1, publishedAverage: 30_000 });
    expect(inherited("no")).toStrictEqual({ count: 1, publishedAverage: 30_000 });
  });
});

// 세션 535: 함께 가진 사람 — 법인 아님 · 부부 특례 아님 · 지분 < 1 일 때만 값(없으면 같은 세대)
describe("normalizeInput — coOwnerType (함께 가진 사람)", () => {
  const single: PropertyTaxInput = { ...baseInput, houses: 1, isSingleHouseEligible: true };
  const sh = { temporary2: { count: 1, publishedAverage: 50_000 } };

  it("지분 < 1 · 미입력 → same-household / 다른 세대 입력은 그대로", () => {
    expect(normalizeInput({ ...single, ownershipRatio: 0.5 }).coOwnerType).toBe("same-household");
    expect(normalizeInput({ ...single, ownershipRatio: 0.5, coOwnerType: "other-household" }).coOwnerType).toBe("other-household");
  });

  it("지분 100% · 부부 특례 · 법인 → undefined", () => {
    expect(normalizeInput({ ...single, coOwnerType: "other-household" }).coOwnerType).toBeUndefined();
    expect(normalizeInput({ ...single, ownershipRatio: 0.5, isSpouseJointSingleHouse: true, coOwnerType: "same-household" }).coOwnerType).toBeUndefined();
    expect(normalizeInput({ ...single, ownershipRatio: 0.5, isCorporation: true, coOwnerType: "same-household" }).coOwnerType).toBeUndefined();
  });

  it("같은 세대 공유면 5종 특례주택 입력을 비우고, 다른 세대면 그대로 둔다", () => {
    expect(normalizeInput({ ...single, ownershipRatio: 0.5, specialHouses: sh }).specialHouses).toBeUndefined();
    expect(normalizeInput({ ...single, ownershipRatio: 0.5, coOwnerType: "other-household", specialHouses: sh }).specialHouses).toEqual(sh);
    expect(normalizeInput({ ...single, specialHouses: sh }).specialHouses).toEqual(sh);
  });
});

// 세션 549 B53: 부부 공동명의 특례는 1세대1주택자 체크가 있을 때만 (화면이 체크를 끄는 것과 별개로 엔진도 막는다 — 이중 안전)
describe("normalizeInput — 부부 공동명의 특례는 1주택 체크가 있어야", () => {
  const one: PropertyTaxInput = { ...baseInput, houses: 1, isSpouseJointSingleHouse: true };

  it("1주택 · 1세대1주택자 체크 → 특례 유지", () => {
    expect(normalizeInput({ ...one, isSingleHouseEligible: true }).isSpouseJointSingleHouse).toBe(true);
  });

  it("1주택 · 1세대1주택자 체크 없음 → 특례 false", () => {
    expect(normalizeInput({ ...one, isSingleHouseEligible: false }).isSpouseJointSingleHouse).toBe(false);
  });
});
