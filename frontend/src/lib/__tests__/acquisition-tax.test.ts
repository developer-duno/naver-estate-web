/**
 * 취득세 계산 단위 테스트
 * - 위택스 검증 5 케이스 (도메인 정확성 박제) + 생애최초는 2027년 개정 기준 손 계산 표
 * - 진입점 분기 (5종) + 빈 값 / 0원 / Infinity 가드
 * - 농특세 면적 가드 (85m² 임계 + area=0 비과세 오발 차단)
 * - 생애최초 12억 거부 + 다주택 거부
 */

import { describe, it, expect } from "vitest";
import {
  calculateAcquisitionTax,
  EMPTY_RESULT,
  type AcquisitionInput,
} from "../acquisition-tax";

const baseInput: AcquisitionInput = {
  amountWon: 0,
  propertyType: "house",
  houses: 1,
  isRegulatedArea: false,
  firstHome: "none",
  area_m2: 84,
};

describe("calculateAcquisitionTax — 위택스 5 케이스 (도메인 정확성 박제)", () => {
  it("케이스 1: 5억 1주택 84m² → 본세 500만, 농특 0, 교육 50만, 합계 550만", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000, area_m2: 84 });
    expect(r.baseTax).toBe(5_000_000);
    expect(r.ruralTax).toBe(0);
    expect(r.educationTax).toBe(500_000);
    expect(r.total).toBe(5_500_000);
    expect(r.branch).toBe("standard");
    expect(r.notes).toContain("area-85-exempt");
  });

  it("케이스 2: 7억 1주택 110m² → 본세 1169만, 농특 140만, 교육 116만 9천", () => {
    // (7 × 2/3 - 3)% = 1.6667% → 법이 소수점 다섯째 자리 반올림 = 0.0167 (지방세법 제11조 제1항 제8호 나목)
    // 세션 570 정정: 옛 기대값 11,666,666·14,233,332 는 반올림을 빠뜨린 값이었다
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 700_000_000, area_m2: 110 });
    expect(r.baseTax).toBe(11_690_000); // 7억 × 1.67%
    expect(r.ruralTax).toBe(1_400_000); // 7억 × 0.2% (85m² 초과)
    expect(r.educationTax).toBe(1_169_000); // 본세 × 10%
    expect(r.total).toBe(14_259_000); // 11690000 + 1400000 + 1169000
    expect(r.notes).not.toContain("area-85-exempt");
  });

  it("케이스 3: 7.5억 1주택 84m² → 본세 1500만, 농특 0, 교육 150만", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 750_000_000, area_m2: 84 });
    expect(r.baseTax).toBe(15_000_000); // 7.5억 × 2% (보간)
    expect(r.ruralTax).toBe(0); // 84m² 비과세
    expect(r.educationTax).toBe(1_500_000);
    expect(r.total).toBe(16_500_000);
  });

  it("케이스 4: 9억 1주택 110m² → 본세 2700만, 농특 180만, 교육 270만", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 900_000_000, area_m2: 110 });
    expect(r.baseTax).toBe(27_000_000); // 9억 × 3% (경계, 보간/9억초과 동일)
    expect(r.ruralTax).toBe(1_800_000); // 9억 × 0.2%
    expect(r.educationTax).toBe(2_700_000); // 9억 × 3% × 10%
    expect(r.total).toBe(31_500_000);
  });

  it("케이스 5: 10억 2주택 조정 110m² → 본세 8000만, 농특 600만, 교육 400만", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 1_000_000_000,
      houses: 2,
      isRegulatedArea: true,
      area_m2: 110,
    });
    expect(r.baseTax).toBe(80_000_000); // 10억 × 8% (중과)
    expect(r.ruralTax).toBe(6_000_000); // 10억 × 0.6% (다주택 8% 농특)
    expect(r.educationTax).toBe(4_000_000); // 10억 × 4% × 10% (중과 시 고정 4% 기준)
    expect(r.total).toBe(90_000_000);
    expect(r.branch).toBe("multi-house");
    expect(r.notes).toContain("multi-house-rural");
  });

  // 결함 수정 (세션 292): 다주택 중과여도 국민주택규모(85m² 이하)는 농특세 비과세
  // 근거 = 위택스 실측 2026-12-22 (10억 85m² 이하 3주택 84,000,000 · 4주택 124,000,000)
  it("다주택 농특세 면적 비과세: 7억 2주택 조정 84m² → 농특 0 (8% 중과여도 비과세)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 700_000_000,
      houses: 2,
      isRegulatedArea: true,
      area_m2: 84,
    });
    expect(r.baseTax).toBe(56_000_000); // 7억 × 8% (중과)
    expect(r.ruralTax).toBe(0); // 84m² → 농특 비과세 (중과세율 무관)
    expect(r.branch).toBe("multi-house");
    expect(r.notes).toContain("area-85-exempt"); // 비과세 안내 노출
  });

  it("다주택 농특세 면적 비과세: 10억 3주택 조정 84m² → 농특 0 (12% 중과여도 비과세)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 1_000_000_000,
      houses: 3,
      isRegulatedArea: true,
      area_m2: 84,
    });
    expect(r.baseTax).toBe(120_000_000); // 10억 × 12% (중과)
    expect(r.ruralTax).toBe(0); // 84m² → 농특 비과세 (1.0% 분기도 면적 가드)
    expect(r.branch).toBe("multi-house");
    expect(r.notes).toContain("area-85-exempt");
  });

  it("다주택 농특세 면적 과세: 10억 2주택 조정 110m² → 농특 600만 유지 (85m² 초과)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 1_000_000_000,
      houses: 2,
      isRegulatedArea: true,
      area_m2: 110,
    });
    expect(r.ruralTax).toBe(6_000_000); // 110m² (85 초과) → 0.6% 과세 (기존 동작 불변)
    expect(r.branch).toBe("multi-house");
    expect(r.notes).not.toContain("area-85-exempt");
  });
});

/**
 * 생애최초 감면 — 지방세특례제한법 제36조의3(법률 제22178호 · 2027-01-01 시행), 세션 603.
 * 위택스 미리계산에는 생애최초 칸이 없어 설계 때 손으로 셈한 표를 옮겼다. 4번만 공식 숫자다(감사원 감심2025-1844).
 * 85㎡ 초과 주택과 오피스텔의 지방교육세·농특세는 감면 전 기준 그대로 — 공식 답을 확인하면 그 줄의 값이 바뀐다.
 */
describe("calculateAcquisitionTax — 생애최초 손 계산 46줄 (2027 개정)", () => {
  // [이름, 입력, 감면 전 취득세, 감면액, 지방교육세, 농특세, 합계, 꼬리표]
  it.each([
    ["1 주택 5억·84㎡·40세 미만", { amountWon: 500_000_000, firstHome: "under40" }, 5_000_000, 3_000_000, 200_000, 0, 2_200_000, true],
    ["2 주택 5억·84㎡·40세 이상", { amountWon: 500_000_000, firstHome: "over40" }, 5_000_000, 2_000_000, 300_000, 0, 3_300_000, false],
    ["3 주택 5억·84㎡·40세 이상 + 체크", { amountWon: 500_000_000, firstHome: "over40-300" }, 5_000_000, 3_000_000, 200_000, 0, 2_200_000, false],
    ["4 주택 2억 4,100만·84㎡·40세 이상(감사원 사례)", { amountWon: 241_000_000, firstHome: "over40" }, 2_410_000, 2_000_000, 41_000, 0, 451_000, false],
    ["5 주택 1억 5천·84㎡·40세 이상", { amountWon: 150_000_000, firstHome: "over40" }, 1_500_000, 1_500_000, 0, 0, 0, false],
    ["6 주택 2억·84㎡·40세 이상", { amountWon: 200_000_000, firstHome: "over40" }, 2_000_000, 2_000_000, 0, 0, 0, false],
    ["7 주택 3억·84㎡·40세 미만", { amountWon: 300_000_000, firstHome: "under40" }, 3_000_000, 3_000_000, 0, 0, 0, true],
    ["8 주택 3억 1만원·84㎡·40세 미만", { amountWon: 300_010_000, firstHome: "under40" }, 3_000_100, 3_000_000, 10, 0, 110, true],
    ["9 주택 7억·84㎡·40세 미만", { amountWon: 700_000_000, firstHome: "under40" }, 11_690_000, 3_000_000, 869_000, 0, 9_559_000, true],
    ["10 주택 9억·84㎡·40세 미만", { amountWon: 900_000_000, firstHome: "under40" }, 27_000_000, 3_000_000, 2_400_000, 0, 26_400_000, true],
    ["11 주택 9억·84㎡·40세 이상", { amountWon: 900_000_000, firstHome: "over40" }, 27_000_000, 2_000_000, 2_500_000, 0, 27_500_000, false],
    ["12 주택 12억·84㎡·40세 미만", { amountWon: 1_200_000_000, firstHome: "under40" }, 36_000_000, 3_000_000, 3_300_000, 0, 36_300_000, true],
    ["13 주택 12억 1만원·84㎡·40세 미만(거절)", { amountWon: 1_200_010_000, firstHome: "under40" }, 36_000_300, 0, 3_600_030, 0, 39_600_330, false],
    ["14 주택 5억·85㎡·40세 미만", { amountWon: 500_000_000, area_m2: 85, firstHome: "under40" }, 5_000_000, 3_000_000, 200_000, 0, 2_200_000, true],
    ["15 주택 5억·85.01㎡·40세 미만", { amountWon: 500_000_000, area_m2: 85.01, firstHome: "under40" }, 5_000_000, 3_000_000, 500_000, 1_000_000, 3_500_000, true],
    ["16 주택 5억·95㎡·읍·면 켬·40세 미만", { amountWon: 500_000_000, area_m2: 95, isNonUrbanEupMyeon: true, firstHome: "under40" }, 5_000_000, 3_000_000, 200_000, 0, 2_200_000, true],
    ["17 주택 5억·95㎡·읍·면 켬·40세 이상", { amountWon: 500_000_000, area_m2: 95, isNonUrbanEupMyeon: true, firstHome: "over40" }, 5_000_000, 2_000_000, 300_000, 0, 3_300_000, false],
    ["18 주택 5억·100.01㎡·읍·면 켬·40세 미만", { amountWon: 500_000_000, area_m2: 100.01, isNonUrbanEupMyeon: true, firstHome: "under40" }, 5_000_000, 3_000_000, 500_000, 1_000_000, 3_500_000, true],
    ["19 주택 5억·95㎡·40세 미만", { amountWon: 500_000_000, area_m2: 95, firstHome: "under40" }, 5_000_000, 3_000_000, 500_000, 1_000_000, 3_500_000, true],
    ["20 주택 5억·95㎡·40세 이상", { amountWon: 500_000_000, area_m2: 95, firstHome: "over40" }, 5_000_000, 2_000_000, 500_000, 1_000_000, 4_500_000, false],
    ["21 주택 2억 2천·95㎡·40세 미만", { amountWon: 220_000_000, area_m2: 95, firstHome: "under40" }, 2_200_000, 2_200_000, 220_000, 440_000, 660_000, true],
    ["22 주택 2억 2천·95㎡·40세 이상", { amountWon: 220_000_000, area_m2: 95, firstHome: "over40" }, 2_200_000, 2_000_000, 220_000, 440_000, 860_000, false],
    ["23 주택 1억 5천·95㎡·40세 이상", { amountWon: 150_000_000, area_m2: 95, firstHome: "over40" }, 1_500_000, 1_500_000, 150_000, 300_000, 450_000, false],
    ["24 주택 12억·110㎡·40세 미만", { amountWon: 1_200_000_000, area_m2: 110, firstHome: "under40" }, 36_000_000, 3_000_000, 3_600_000, 2_400_000, 39_000_000, true],
    ["25 주택 8억·120㎡·40세 이상", { amountWon: 800_000_000, area_m2: 120, firstHome: "over40" }, 18_640_000, 2_000_000, 1_864_000, 1_600_000, 20_104_000, false],
    ["26 주택 4억·102㎡·40세 이상 + 체크", { amountWon: 400_000_000, area_m2: 102, firstHome: "over40-300" }, 4_000_000, 3_000_000, 400_000, 800_000, 2_200_000, false],
    ["27 오피스텔 2억·59㎡·40세 미만", { amountWon: 200_000_000, propertyType: "officetel", area_m2: 59, firstHome: "under40" }, 8_000_000, 3_000_000, 800_000, 400_000, 6_200_000, true],
    ["28 오피스텔 2억·59㎡·40세 이상", { amountWon: 200_000_000, propertyType: "officetel", area_m2: 59, firstHome: "over40" }, 8_000_000, 2_000_000, 800_000, 400_000, 7_200_000, true],
    ["29 오피스텔 2억·59㎡·40세 이상 + 체크", { amountWon: 200_000_000, propertyType: "officetel", area_m2: 59, firstHome: "over40-300" }, 8_000_000, 3_000_000, 800_000, 400_000, 6_200_000, true],
    ["30 오피스텔 5억·84㎡·40세 미만", { amountWon: 500_000_000, propertyType: "officetel", firstHome: "under40" }, 20_000_000, 3_000_000, 2_000_000, 1_000_000, 20_000_000, true],
    ["31 오피스텔 5억·84㎡·40세 이상", { amountWon: 500_000_000, propertyType: "officetel", firstHome: "over40" }, 20_000_000, 2_000_000, 2_000_000, 1_000_000, 21_000_000, true],
    ["32 오피스텔 5,000만·30㎡·40세 이상", { amountWon: 50_000_000, propertyType: "officetel", area_m2: 30, firstHome: "over40" }, 2_000_000, 2_000_000, 200_000, 100_000, 300_000, true],
    ["33 오피스텔 7,500만·30㎡·40세 미만", { amountWon: 75_000_000, propertyType: "officetel", area_m2: 30, firstHome: "under40" }, 3_000_000, 3_000_000, 300_000, 150_000, 450_000, true],
    ["34 오피스텔 12억·84㎡·40세 미만", { amountWon: 1_200_000_000, propertyType: "officetel", firstHome: "under40" }, 48_000_000, 3_000_000, 4_800_000, 2_400_000, 52_200_000, true],
    ["35 오피스텔 12억 1만원·84㎡·40세 미만", { amountWon: 1_200_010_000, propertyType: "officetel", firstHome: "under40" }, 48_000_400, 0, 4_800_040, 2_400_020, 55_200_460, false],
    ["36 오피스텔 5억·2주택 조정·40세 미만을 넣음", { amountWon: 500_000_000, propertyType: "officetel", houses: 2, isRegulatedArea: true, firstHome: "under40" }, 20_000_000, 0, 2_000_000, 1_000_000, 23_000_000, false],
    ["37 오피스텔 5억·법인·40세 미만을 넣음", { amountWon: 500_000_000, propertyType: "officetel", isCorporation: true, firstHome: "under40" }, 20_000_000, 0, 2_000_000, 1_000_000, 23_000_000, false],
    ["38 오피스텔 5억·95㎡·읍·면 켬·감면 없음", { amountWon: 500_000_000, propertyType: "officetel", area_m2: 95, isNonUrbanEupMyeon: true }, 20_000_000, 0, 2_000_000, 1_000_000, 23_000_000, false],
    ["39 상가 5억·40세 미만을 넣음", { amountWon: 500_000_000, propertyType: "commercial", firstHome: "under40" }, 20_000_000, 0, 2_000_000, 1_000_000, 23_000_000, false],
    ["40 주택 5억·84㎡·감면 없음", { amountWon: 500_000_000 }, 5_000_000, 0, 500_000, 0, 5_500_000, false],
    ["41 주택 5억·84㎡·2주택 비조정·40세 미만을 넣음", { amountWon: 500_000_000, houses: 2, firstHome: "under40" }, 5_000_000, 0, 500_000, 0, 5_500_000, false],
    ["42 주택 5억·84㎡·2주택 조정", { amountWon: 500_000_000, houses: 2, isRegulatedArea: true }, 40_000_000, 0, 2_000_000, 0, 42_000_000, false],
    ["43 주택 5억·84㎡·법인·40세 미만을 넣음", { amountWon: 500_000_000, isCorporation: true, firstHome: "under40" }, 60_000_000, 0, 2_000_000, 0, 62_000_000, false],
    ["44 주택 13억·110㎡·3주택 비조정·40세 미만을 넣음", { amountWon: 1_300_000_000, area_m2: 110, houses: 3, firstHome: "under40" }, 104_000_000, 0, 5_200_000, 7_800_000, 117_000_000, false],
    // 설계서 표 뒤에 더한 두 줄 — 교육세 원 단위 버림(564,566.5원) · 12억 경계의 1원 위
    ["45 주택 6억 5,005만·84㎡·40세 미만", { amountWon: 650_050_000, firstHome: "under40" }, 8_645_665, 3_000_000, 564_566, 0, 6_210_231, true],
    ["46 오피스텔 12억 1원·84㎡·40세 미만", { amountWon: 1_200_000_001, propertyType: "officetel", firstHome: "under40" }, 48_000_000, 0, 4_800_000, 2_400_000, 55_200_000, false],
  ] as [string, Partial<AcquisitionInput>, number, number, number, number, number, boolean][])(
    "%s", (_name, over, baseTax, exemption, educationTax, ruralTax, total, usesAmendedRule) => {
      const r = calculateAcquisitionTax({ ...baseInput, ...over });
      expect({
        baseTax: r.baseTax, exemption: r.exemption, educationTax: r.educationTax,
        ruralTax: r.ruralTax, total: r.total, usesAmendedRule: r.usesAmendedRule,
      }).toEqual({ baseTax, exemption, educationTax, ruralTax, total, usesAmendedRule });
    });
});

describe("calculateAcquisitionTax — 생애최초 공식 숫자와 경계 (2027 개정)", () => {
  const at = (over: Partial<AcquisitionInput>) => calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000, ...over });

  it("감사원 감심2025-1844 의 신고액 — 2억 4,100만원 · 85㎡ 이하 · 200만원 감면 → 취득세 410,000 · 지방교육세 41,000", () => {
    const r = at({ amountWon: 241_000_000, area_m2: 85, firstHome: "over40" });
    expect(r.baseTax - r.exemption).toBe(410_000);
    expect(r.educationTax).toBe(41_000);
    expect(r.ruralTax).toBe(0);
    expect(r.total).toBe(451_000);
  });

  it("오피스텔은 작아도 읍·면 칸을 켜도 농어촌특별세가 붙고 지방교육세는 감면 전 기준이다", () => {
    const r = at({ amountWon: 200_000_000, propertyType: "officetel", area_m2: 60, isNonUrbanEupMyeon: true, firstHome: "under40" });
    expect(r.ruralTax).toBe(400_000);
    expect(r.educationTax).toBe(800_000);
    expect(r.total).toBe(6_200_000);
  });

  it("읍·면 칸을 켠 100.00㎡ 는 작은 집 — 지방교육세가 감면 뒤 10%, 농특세 0", () => {
    const r = at({ area_m2: 100, isNonUrbanEupMyeon: true, firstHome: "under40" });
    expect([r.educationTax, r.ruralTax, r.total]).toEqual([200_000, 0, 2_200_000]);
  });

  it.each([
    ["2억(감면 200만 — 옛 법과 같은 금액)", 200_000_000, 2_000_000, false],
    ["2억 1만원(감면 2,000,100)", 200_010_000, 2_000_100, true],
  ])("꼬리표 경계 — 40세 미만 주택 %s", (_name, amountWon, exemption, tagged) => {
    const r = at({ amountWon, firstHome: "under40" });
    expect(r.exemption).toBe(exemption);
    expect(r.usesAmendedRule).toBe(tagged);
  });

  it("면적을 안 넣으면(0) 작은 집으로 보지 않는다", () => {
    const r = at({ area_m2: 0, firstHome: "over40" });
    expect([r.educationTax, r.ruralTax]).toEqual([500_000, 1_000_000]);
  });

  // 안내 열쇠 — 면책 → 감면 → 2026년 잔금분 → 면적 차례
  it.each([
    ["84㎡ 집", {}, "first-time", ["disclaimer", "first-time-applied", "first-time-2026", "area-85-exempt"]],
    ["95㎡ 집 · 읍·면 켬", { area_m2: 95, isNonUrbanEupMyeon: true }, "first-time", ["disclaimer", "first-time-applied", "first-time-2026", "area-100-exempt"]],
    ["95㎡ 집", { area_m2: 95 }, "first-time", ["disclaimer", "first-time-over85", "first-time-2026"]],
    ["59㎡ 오피스텔", { propertyType: "officetel", area_m2: 59 }, "first-time", ["disclaimer", "first-time-officetel", "first-time-2026"]],
    ["12억 초과 오피스텔(4% 그대로)", { propertyType: "officetel", amountWon: 1_200_010_000 }, "officetel", ["disclaimer"]],
    ["상가", { propertyType: "commercial" }, "officetel", ["disclaimer"]],
    ["2주택 비조정", { houses: 2 }, "standard", ["disclaimer", "area-85-exempt"]],
    ["13억 2주택 비조정(거절 안내는 1주택만)", { amountWon: 1_300_000_000, houses: 2, area_m2: 110 }, "standard", ["disclaimer"]],
    ["13억 3주택(중과가 거절보다 먼저)", { amountWon: 1_300_000_000, houses: 3, area_m2: 110 }, "multi-house", ["disclaimer", "multi-house-rural"]],
  ] as [string, Partial<AcquisitionInput>, string, string[]][])("안내 — %s", (_name, over, branch, notes) => {
    const r = at({ firstHome: "under40", ...over });
    expect(r.branch).toBe(branch);
    expect(r.notes).toEqual(notes);
  });
});

describe("calculateAcquisitionTax — 진입점 분기 5종", () => {
  it("0원 입력 → EMPTY_RESULT", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 0 });
    expect(r).toEqual(EMPTY_RESULT);
  });

  it("Infinity 입력 → EMPTY_RESULT (validateAmount 가드)", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: Infinity });
    expect(r.branch).toBe("empty");
  });

  it("음수 입력 → EMPTY_RESULT (validateAmount 가드)", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: -1 });
    expect(r.branch).toBe("empty");
  });

  it("오피스텔 → 4.6% 고정 (4% + 0.2% + 0.4%)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 500_000_000,
      propertyType: "officetel",
    });
    expect(r.baseTax).toBe(20_000_000); // 5억 × 4%
    expect(r.ruralTax).toBe(1_000_000); // 5억 × 0.2%
    expect(r.educationTax).toBe(2_000_000); // 5억 × 4% × 10%
    expect(r.total).toBe(23_000_000);
    expect(r.branch).toBe("officetel");
  });

  it("3주택 조정 110m² → 12% 중과 (농특 1.0%, 85m² 초과 과세)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 1_000_000_000,
      houses: 3,
      isRegulatedArea: true,
      area_m2: 110, // 85m² 초과 → 농특 1.0% 분기 검증
    });
    expect(r.baseTax).toBe(120_000_000); // 10억 × 12%
    expect(r.ruralTax).toBe(10_000_000); // 10억 × 1.0%
    expect(r.educationTax).toBe(4_000_000); // 10억 × 4% × 10%
    expect(r.branch).toBe("multi-house");
  });

  it("2주택 비조정 → 표준 fallback (중과세율 0)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 500_000_000,
      houses: 2,
      isRegulatedArea: false,
    });
    expect(r.baseTax).toBe(5_000_000); // 5억 × 1% (표준)
    expect(r.branch).toBe("standard");
  });

  it("3주택 비조정 → 8% 중과", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 1_000_000_000,
      houses: 3,
      isRegulatedArea: false,
    });
    expect(r.baseTax).toBe(80_000_000); // 10억 × 8%
    expect(r.branch).toBe("multi-house");
  });
});

describe("calculateAcquisitionTax — 생애최초 12억 거부", () => {
  it("12억 초과 생애최초 → first-time-rejected (표준세율 적용)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 1_300_000_000,
      firstHome: "over40",
      area_m2: 110,
    });
    expect(r.branch).toBe("first-time-rejected");
    expect(r.exemption).toBe(0); // 감면 없음
    expect(r.baseTax).toBe(39_000_000); // 13억 × 3%
    expect(r.notes).toContain("first-time-rejected");
    expect(r.notes).toEqual(["disclaimer", "first-time-rejected"]);
  });

  it("12억 정확히 → 생애최초 적용 (경계값)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 1_200_000_000,
      firstHome: "over40",
      area_m2: 84,
    });
    expect(r.branch).toBe("first-time");
    expect(r.exemption).toBe(2_000_000);
  });

  it("12억 + 1원 → 거부 (12억 초과)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 1_200_000_001,
      firstHome: "over40",
      area_m2: 84,
    });
    expect(r.branch).toBe("first-time-rejected");
  });
});

describe("calculateAcquisitionTax — 농특세 면적 가드 (85m² 임계 + area=0)", () => {
  it("area_m2=85 (경계, 1주택 표준) → 농특 0 (비과세 포함)", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000, area_m2: 85 });
    expect(r.ruralTax).toBe(0);
    expect(r.notes).toContain("area-85-exempt");
  });

  it("area_m2=85.1 (경계 초과) → 농특 부과 + 안내 미노출", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000, area_m2: 85.1 });
    expect(r.ruralTax).toBe(1_000_000); // 5억 × 0.2%
    expect(r.notes).not.toContain("area-85-exempt");
  });

  it("area_m2=0 (미입력) → area-85-exempt 노출 안 함 (오발 차단)", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000, area_m2: 0 });
    expect(r.ruralTax).toBe(1_000_000); // 0 < 85 인데도 area>0 가드로 부과
    expect(r.notes).not.toContain("area-85-exempt");
  });

  // 결함 수정 (세션 292): 다주택 중과여도 국민주택규모(85m² 이하)는 농특세 비과세.
  // 근거 = 위택스 실측 2026-12-22 (10억 85m² 이하 3주택 84,000,000 · 4주택 124,000,000).
  // (이전 테스트는 "다주택은 면적 무관 부과"로 결함을 의도된 것처럼 단언했으나 법령 위반이었음)
  it("다주택 + 작은 면적 → 면적 비과세 (multi-house 분기, 중과세율 무관)", () => {
    const r = calculateAcquisitionTax({
      ...baseInput,
      amountWon: 1_000_000_000,
      houses: 2,
      isRegulatedArea: true,
      area_m2: 60, // 85m² 이하 → 다주택 중과여도 농특 비과세
    });
    expect(r.ruralTax).toBe(0); // 60m² → 농특 0 (8% 중과세율 무관)
    expect(r.notes).toContain("area-85-exempt");
  });
});

describe("calculateAcquisitionTax — 결과 일관성", () => {
  it("effectiveRate = total / amountWon", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000, area_m2: 84 });
    expect(r.effectiveRate).toBeCloseTo(r.total / 500_000_000, 6);
  });

  it("notes는 항상 disclaimer 포함", () => {
    const r1 = calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000 });
    expect(r1.notes).toContain("disclaimer");
    const r2 = calculateAcquisitionTax({ ...baseInput, amountWon: 0 });
    expect(r2.notes).toContain("disclaimer");
  });

  it("appliedRate = 적용 세율 (표준 1%, 중과 8%, 오피스텔 4%)", () => {
    expect(calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000 }).appliedRate).toBe(0.01);
    expect(calculateAcquisitionTax({ ...baseInput, amountWon: 1_000_000_000, houses: 2, isRegulatedArea: true }).appliedRate).toBe(0.08);
    expect(calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000, propertyType: "officetel" }).appliedRate).toBe(0.04);
  });
});

describe("calculateAcquisitionTax — 4주택 이상 · 법인 (지방세법 제13조의2 제1항, 세션 570)", () => {
  // 손 계산 합계 = 매매가 × (취득세율 + 농특세율 + 교육세 0.4%)
  it.each([
    ["10억 비조정 4주택 84㎡", { amountWon: 1_000_000_000, houses: 4, area_m2: 84 }, 0.12, 124_000_000],
    ["10억 비조정 4주택 110㎡", { amountWon: 1_000_000_000, houses: 4, area_m2: 110 }, 0.12, 134_000_000],
    ["10억 비조정 3주택 84㎡(그대로)", { amountWon: 1_000_000_000, houses: 3, area_m2: 84 }, 0.08, 84_000_000],
    ["10억 법인 84㎡", { amountWon: 1_000_000_000, isCorporation: true, area_m2: 84 }, 0.12, 124_000_000],
    ["10억 법인 110㎡", { amountWon: 1_000_000_000, isCorporation: true, area_m2: 110 }, 0.12, 134_000_000],
    ["5억 법인 84㎡", { amountWon: 500_000_000, isCorporation: true, area_m2: 84 }, 0.12, 62_000_000],
  ] as [string, Partial<AcquisitionInput>, number, number][])("%s", (_name, over, rate, total) => {
    const r = calculateAcquisitionTax({ ...baseInput, ...over });
    expect(r.appliedRate).toBe(rate);
    expect(r.total).toBe(total);
  });

  it("4주택 이상은 조정대상지역이어도 결과가 같다", () => {
    const four = { ...baseInput, amountWon: 1_000_000_000, houses: 4 as const, area_m2: 110 };
    expect(calculateAcquisitionTax({ ...four, isRegulatedArea: true })).toEqual(calculateAcquisitionTax(four));
  });

  it("법인 주택은 집 수·조정대상지역·생애최초를 바꿔도 결과가 같다", () => {
    const corp = { ...baseInput, amountWon: 500_000_000, isCorporation: true };
    const base = calculateAcquisitionTax(corp);
    expect(base.branch).toBe("corporation");
    expect(base.exemption).toBe(0);
    for (const houses of [1, 2, 3, 4] as const) {
      for (const isRegulatedArea of [false, true]) {
        for (const firstHome of ["none", "under40"] as const) {
          expect(calculateAcquisitionTax({ ...corp, houses, isRegulatedArea, firstHome })).toEqual(base);
        }
      }
    }
  });

  it("안내 — 법인 주택은 12% 까닭, 법인 오피스텔은 대도시 중과 안내, 개인에겐 둘 다 없다", () => {
    const at = (over: Partial<AcquisitionInput>) => calculateAcquisitionTax({ ...baseInput, amountWon: 500_000_000, ...over });
    expect(at({ isCorporation: true }).notes).toEqual(["disclaimer", "corporation-heavy", "area-85-exempt"]);
    const officetel = at({ isCorporation: true, propertyType: "officetel" });
    expect(officetel.notes).toEqual(["disclaimer", "corporation-metro"]);
    expect(officetel.total).toBe(23_000_000); // 4.6% 그대로
    expect(at({}).notes).toEqual(["disclaimer", "area-85-exempt"]);
    expect(at({ propertyType: "officetel" }).notes).toEqual(["disclaimer"]);
  });
});

/**
 * 수도권 밖 읍·면의 도시지역이 아닌 곳은 전용 100㎡ 이하까지 농특세 0 (세션 603)
 * 근거 = 농어촌특별세법 제4조 제11호 · 같은 법 시행령 제4조 제5항 · 주택법 제2조 제6호.
 * 기대값은 법 대조 글의 손 계산 표(본세 · 교육세 · 농특세 · 합계)를 그대로 옮긴 것이다.
 */
describe("calculateAcquisitionTax — 읍·면 농특세 문턱 100㎡", () => {
  const 억 = 100_000_000;
  const 집 = (over: Partial<AcquisitionInput>): AcquisitionInput => ({ ...baseInput, amountWon: 5 * 억, area_m2: 95, ...over });
  const 켬 = { isNonUrbanEupMyeon: true };
  const 세채 = { amountWon: 10 * 억, houses: 3 as const };
  const 법인 = { amountWon: 10 * 억, isCorporation: true };
  const 오피스텔 = { propertyType: "officetel" as const };

  it.each([
    ["ㄱ 95㎡ · 켬", { ...켬 }, 5_000_000, 0, 500_000, 0, 5_500_000],
    ["ㄴ 95㎡ · 끔", {}, 5_000_000, 0, 500_000, 1_000_000, 6_500_000],
    ["ㄷ 100.00㎡ · 켬(경계 = 이하)", { ...켬, area_m2: 100 }, 5_000_000, 0, 500_000, 0, 5_500_000],
    ["ㄷ 100.01㎡ · 켬", { ...켬, area_m2: 100.01 }, 5_000_000, 0, 500_000, 1_000_000, 6_500_000],
    ["ㄹ 85.00㎡ · 끔(경계 = 이하)", { area_m2: 85 }, 5_000_000, 0, 500_000, 0, 5_500_000],
    ["ㄹ 85.01㎡ · 끔", { area_m2: 85.01 }, 5_000_000, 0, 500_000, 1_000_000, 6_500_000],
    ["ㅁ 10억 3주택(8%) · 켬", { ...켬, ...세채 }, 80_000_000, 0, 4_000_000, 0, 84_000_000],
    ["ㅂ 10억 3주택(8%) · 끔", { ...세채 }, 80_000_000, 0, 4_000_000, 6_000_000, 90_000_000],
    ["ㅅ 84㎡ · 켬", { ...켬, area_m2: 84 }, 5_000_000, 0, 500_000, 0, 5_500_000],
    ["ㅅ 84㎡ · 끔", { area_m2: 84 }, 5_000_000, 0, 500_000, 0, 5_500_000],
    ["ㅇ 오피스텔 · 켬(칸을 무시)", { ...켬, ...오피스텔 }, 20_000_000, 0, 2_000_000, 1_000_000, 23_000_000],
    ["ㅇ 오피스텔 · 끔", { ...오피스텔 }, 20_000_000, 0, 2_000_000, 1_000_000, 23_000_000],
    ["ㅈ 10억 법인(12%) · 켬", { ...켬, ...법인 }, 120_000_000, 0, 4_000_000, 0, 124_000_000],
    ["ㅈ 10억 법인(12%) · 끔", { ...법인 }, 120_000_000, 0, 4_000_000, 10_000_000, 134_000_000],
    ["ㅊ 생애최초 · 켬", { ...켬, firstHome: "over40" }, 5_000_000, 2_000_000, 300_000, 0, 3_300_000],
    // 끔 값은 지금 동작 그대로 — 85㎡ 초과 생애최초의 감면분 농특세(백로그 B122)를 넣으면 바뀔 수 있다
    ["ㅊ 생애최초 · 끔", { firstHome: "over40" }, 5_000_000, 2_000_000, 500_000, 1_000_000, 4_500_000],
    ["ㅋ 110㎡ · 켬", { ...켬, area_m2: 110 }, 5_000_000, 0, 500_000, 1_000_000, 6_500_000],
    ["ㅋ 110㎡ · 끔", { area_m2: 110 }, 5_000_000, 0, 500_000, 1_000_000, 6_500_000],
    // 켜도 100㎡ 를 넘으면 과세 — 중과·법인·생애최초 갈래도 같은 한도
    ["ㅋ 110㎡ · 10억 3주택(8%) · 켬", { ...켬, ...세채, area_m2: 110 }, 80_000_000, 0, 4_000_000, 6_000_000, 90_000_000],
    ["ㅋ 110㎡ · 10억 법인(12%) · 켬", { ...켬, ...법인, area_m2: 110 }, 120_000_000, 0, 4_000_000, 10_000_000, 134_000_000],
    // 이 값도 백로그 B122 로 바뀔 수 있다
    ["ㅋ 110㎡ · 생애최초 · 켬", { ...켬, firstHome: "over40", area_m2: 110 }, 5_000_000, 2_000_000, 500_000, 1_000_000, 4_500_000],
  ] as [string, Partial<AcquisitionInput>, number, number, number, number, number][])(
    "%s", (_name, over, baseTax, exemption, educationTax, ruralTax, total) => {
      const r = calculateAcquisitionTax(집(over));
      expect({ baseTax: r.baseTax, exemption: r.exemption, educationTax: r.educationTax, ruralTax: r.ruralTax, total: r.total })
        .toEqual({ baseTax, exemption, educationTax, ruralTax, total });
    });

  // 안내 열쇠 — 85㎡ 이하는 칸이 켜져 있어도 옛 안내, 85 초과~100㎡ 이하는 켰을 때만 새 안내 하나
  it.each([
    ["켬 84㎡", { ...켬, area_m2: 84 }, ["disclaimer", "area-85-exempt"]],
    ["켬 85㎡", { ...켬, area_m2: 85 }, ["disclaimer", "area-85-exempt"]],
    ["켬 85.01㎡", { ...켬, area_m2: 85.01 }, ["disclaimer", "area-100-exempt"]],
    ["켬 95㎡", { ...켬 }, ["disclaimer", "area-100-exempt"]],
    ["켬 100㎡", { ...켬, area_m2: 100 }, ["disclaimer", "area-100-exempt"]],
    ["켬 100.01㎡", { ...켬, area_m2: 100.01 }, ["disclaimer"]],
    ["켬 0㎡(미입력)", { ...켬, area_m2: 0 }, ["disclaimer"]],
    ["끔 95㎡", {}, ["disclaimer"]],
    ["켬 95㎡ 3주택", { ...켬, ...세채 }, ["disclaimer", "multi-house-rural", "area-100-exempt"]],
    ["켬 95㎡ 법인", { ...켬, ...법인 }, ["disclaimer", "corporation-heavy", "area-100-exempt"]],
    ["켬 95㎡ 생애최초", { ...켬, firstHome: "over40" }, ["disclaimer", "first-time-applied", "first-time-2026", "area-100-exempt"]],
    ["켬 95㎡ 오피스텔", { ...켬, ...오피스텔 }, ["disclaimer"]],
  ] as [string, Partial<AcquisitionInput>, string[]][])("안내 — %s", (_name, over, notes) => {
    expect(calculateAcquisitionTax(집(over)).notes).toEqual(notes);
  });
});

/** 출처: 위택스 미리계산 2026-12-22 (원 단위 합계 · 85㎡ 이하 = 84, 초과 = 110 으로 넣음) */
describe("calculateAcquisitionTax — 위택스 미리계산 2026-12-22 실측 합계", () => {
  const 억 = 100_000_000;
  it.each([
    ["7억 1주택 85㎡ 이하", { amountWon: 7 * 억, area_m2: 84 }, 12_859_000],
    ["7억 1주택 85㎡ 초과", { amountWon: 7 * 억, area_m2: 110 }, 14_259_000],
    ["8.5억 1주택 85㎡ 이하", { amountWon: 8.5 * 억, area_m2: 84 }, 24_964_500],
    ["10억 비조정 4주택 85㎡ 이하", { amountWon: 10 * 억, houses: 4, area_m2: 84 }, 124_000_000],
    ["10억 비조정 4주택 85㎡ 초과", { amountWon: 10 * 억, houses: 4, area_m2: 110 }, 134_000_000],
    ["10억 비조정 3주택 85㎡ 이하", { amountWon: 10 * 억, houses: 3, area_m2: 84 }, 84_000_000],
    ["10억 비조정 3주택 85㎡ 초과", { amountWon: 10 * 억, houses: 3, area_m2: 110 }, 90_000_000],
    ["10억 조정 4주택 85㎡ 초과", { amountWon: 10 * 억, houses: 4, isRegulatedArea: true, area_m2: 110 }, 134_000_000],
    ["10억 조정 2주택 85㎡ 초과", { amountWon: 10 * 억, houses: 2, isRegulatedArea: true, area_m2: 110 }, 90_000_000],
  ] as [string, Partial<AcquisitionInput>, number][])("%s", (_name, over, total) => {
    expect(calculateAcquisitionTax({ ...baseInput, ...over }).total).toBe(total);
  });
});

/** 지방세법 제11조 제1항 제8호 나목 — 세율을 소수점 넷째 자리까지 반올림 */
describe("calculateAcquisitionTax — 6억 초과~9억 이하 세율 반올림", () => {
  it.each([
    ["7억(내림 아님 1.6667→1.67)", 700_000_000, 0.0167, 11_690_000, 1_169_000],
    ["8억(버려지는 쪽 2.3333→2.33)", 800_000_000, 0.0233, 18_640_000, 1_864_000],
    ["8.5억(위택스 실측 본세·교육세)", 850_000_000, 0.0267, 22_695_000, 2_269_500],
    ["6억 75만원(딱 절반 1.005→1.01)", 600_750_000, 0.0101, 6_067_575, 606_757],
    ["6억 2,325만원(소수로 곱하면 1원이 샌다)", 623_250_000, 0.0116, 7_229_700, 722_970],
    ["6억(경계)", 600_000_000, 0.01, 6_000_000, 600_000],
    ["9억(경계)", 900_000_000, 0.03, 27_000_000, 2_700_000],
  ])("%s", (_name, amountWon, rate, baseTax, educationTax) => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon });
    expect(r.appliedRate).toBe(rate);
    expect(r.baseTax).toBe(baseTax);
    expect(r.educationTax).toBe(educationTax);
  });

  // 위택스에 생애최초 칸이 없어 손 계산 — 취득세 969만 + 지방교육세 96만 9천(감면 뒤 취득세의 10%)
  it("생애최초도 같은 세율 — 7억이면 본세 1,169만에서 200만 감면", () => {
    const r = calculateAcquisitionTax({ ...baseInput, amountWon: 700_000_000, firstHome: "over40" });
    expect(r.baseTax - r.exemption).toBe(9_690_000);
    expect(r.total).toBe(10_659_000);
  });
});
