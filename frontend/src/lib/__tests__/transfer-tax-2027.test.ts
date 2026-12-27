/**
 * 양도세 2027 새 법 (소득세법 법률 제22151호 · 2026-12-22 공포 · 2027-01-01 시행) — §103① 단서 · §104⑧⑨ · 부칙 제13·14조.
 * 기대값은 조문 식으로 따로 센 값이다(엔진 상수를 다시 쓰지 않는다).
 * 실행: npx vitest run src/lib/__tests__/transfer-tax-2027.test.ts
 */
import { describe, it, expect } from "vitest";
import { calculateTransferTax, canChooseFiledAfter2027, type TransferInput } from "../transfer-tax";

const base: TransferInput = {
  transferWon: 1_200_000_000, acquisitionWon: 500_000_000, expensesWon: 10_000_000,
  acquisitionDate: "2015-01-01", transferDate: "2027-06-01", holdYears: 10, livedYears: 0, houses: 2,
  isRegulatedAtTransfer: true, isRegulatedAtAcquisition: false, areaM2: 84, isUnregistered: false, exemptionOverride: "auto",
};
const at = (over: Partial<TransferInput>) => calculateTransferTax({ ...base, ...over });

// 과세표준 = 12억 − 5억 − 1,000만 − 250만 = 687,500,000 (장기보유공제 0)
// 누진세 = 687,500,000 × 42% − 35,940,000 = 252,810,000 · 가산 1%p 마다 6,875,000
const TAX = { 0.05: 287_185_000, 0.1: 321_560_000, 0.15: 355_935_000, 0.2: 390_310_000, 0.3: 459_060_000 };

describe("다주택 중과 가산 — 양도일마다 (§104⑦⑧)", () => {
  it.each([
    ["2026-12-31", TAX[0.2], TAX[0.3], false],
    ["2027-01-01", TAX[0.05], TAX[0.1], true],
    ["2027-12-31", TAX[0.05], TAX[0.1], true],
    ["2028-01-01", TAX[0.1], TAX[0.15], true],
    ["2028-12-31", TAX[0.1], TAX[0.15], true],
    ["2029-01-01", TAX[0.2], TAX[0.3], false],
  ])("%s → 2주택 %i원 · 3주택 %i원 (낮춘 가산 %s)", (transferDate, two, three, lowered) => {
    const [r2, r3] = [at({ transferDate }), at({ transferDate, houses: 3 })];
    expect([r2.totalTax, r3.totalTax]).toEqual([two, three]);
    expect([r2.heavyFullRateTax, r3.heavyFullRateTax]).toEqual(lowered ? [TAX[0.2], TAX[0.3]] : [undefined, undefined]);
    for (const r of [r2, r3]) {
      expect(r.notes).toContain(lowered ? "multi-heavy-lowered" : "multi-heavy-applied");
      expect(r.notes).not.toContain(lowered ? "multi-heavy-applied" : "multi-heavy-lowered");
      // 낮춘 가산이어도 보유 10년 장기보유공제는 0 — 2027년까지는 §95② 본문 괄호가, 2028·2029년은
      // 2028-01-01 시행 §95④2호(법률 제22151호)가 똑같이 「제104조제7항 각 호에 따른 자산」을 공제에서 뺀다.
      expect([r.longTermDeduction, r.taxBase, r.appliedTable]).toEqual([0, 687_500_000, "none"]);
    }
  });

  // 법이 아니라 시행령이 나오기 전 우리 가정이다(2026-12-27): 2년 미만도 낮은 가산을 쓸 수 있는지는 시행령이 정한다.
  it("보유 2년 미만은 2027년에도 본래 가산과 단기세율 중 큰 쪽 — 3주택 1년 = +30%p 459,060,000원 (60%면 412,500,000원)", () => {
    const r = at({ houses: 3, holdYears: 1 });
    expect(r.totalTax).toBe(459_060_000);
    expect(r.heavyFullRateTax).toBeUndefined();
    expect(r.notes).toContain("multi-heavy-applied");
    expect(at({ houses: 3, holdYears: 2 }).totalTax).toBe(TAX[0.1]); // 딱 2년이면 낮춘 가산
  });

  it("강제 미적용 = 본래 +20%p 하나만 · 강제 적용 = 중과 0 · 비조정은 중과 없음", () => {
    const applied = at({ exemptionOverride: "force-apply" });
    expect([applied.totalTax, applied.heavyFullRateTax]).toEqual([TAX[0.2], undefined]);
    for (const r of [at({ exemptionOverride: "force-exclude" }), at({ isRegulatedAtTransfer: false })]) {
      expect([r.surchargeTax, r.heavyFullRateTax]).toEqual([0, undefined]);
    }
  });
});

describe("2026-05-10~12-31 양도분을 2027년에 신고 (부칙 제14조②)", () => {
  it.each(["2026-05-10", "2026-12-31"])("%s — 켜면 +5/+10%%p, 끄면 +20/+30%%p", (transferDate) => {
    const on = [2, 3].map((h) => at({ transferDate, houses: h as 2 | 3, filedAfter2027: true }));
    expect(on.map((r) => [r.totalTax, r.heavyFullRateTax])).toEqual([[TAX[0.05], TAX[0.2]], [TAX[0.1], TAX[0.3]]]);
    expect(at({ transferDate, filedAfter2027: false })).toEqual(at({ transferDate }));
    expect(at({ transferDate }).totalTax).toBe(TAX[0.2]);
  });

  it.each(["2026-05-09", "2027-01-01", "2028-06-01", "2029-01-01"])("기간 밖 %s — 켜도 결과가 똑같다", (transferDate) => {
    expect(at({ transferDate, filedAfter2027: true })).toEqual(at({ transferDate }));
  });

  it("보유 2년 미만 · 강제 미적용이면 켜도 무시한다", () => {
    for (const over of [{ holdYears: 1 }, { exemptionOverride: "force-apply" as const }]) {
      const input = { ...over, transferDate: "2026-07-01" };
      expect(at({ ...input, filedAfter2027: true })).toEqual(at(input));
    }
  });

  it("칸은 기간 안 · 2주택 이상 · 양도시 조정지역일 때만 보인다", () => {
    const show = (over: Partial<TransferInput>) => canChooseFiledAfter2027({ ...base, transferDate: "2026-07-01", ...over });
    expect([show({}), show({ houses: 3 }), show({ transferDate: "2026-05-10" }), show({ transferDate: "2026-12-31" })]).toEqual([true, true, true, true]);
    expect([show({ houses: 1 }), show({ isRegulatedAtTransfer: false }), show({ transferDate: "2026-05-09" }), show({ transferDate: "2027-01-01" }),
      show({ transferDate: "" })]).toEqual([false, false, false, false, false]);
  });
});

describe("중과 상자 뒤에 붙는 안내 — 맞는 경우에만", () => {
  const HINTS = ["multi-heavy-short-hold", "multi-heavy-contract-exempt", "multi-heavy-file-after-2027"];
  const hints = (over: Partial<TransferInput>) => at(over).notes.filter((n) => HINTS.includes(n)).map((n) => n.replace("multi-heavy-", ""));

  it.each<[string, Partial<TransferInput>, string[]]>([
    ["2026-07-01 · 안 켬 → 켜 보세요", { transferDate: "2026-07-01" }, ["contract-exempt", "file-after-2027"]],
    ["2026-07-01 · 이미 켬", { transferDate: "2026-07-01", filedAfter2027: true }, ["contract-exempt"]],
    ["2026-07-01 · 보유 2년 미만", { transferDate: "2026-07-01", holdYears: 1 }, ["short-hold", "contract-exempt"]],
    ["2026-07-01 · 강제 미적용", { transferDate: "2026-07-01", exemptionOverride: "force-apply" }, ["contract-exempt"]],
    ["2026-07-01 · 세금 0원(차익 200만)", { transferDate: "2026-07-01", acquisitionWon: 1_188_000_000 }, ["contract-exempt"]],
    ["2026-05-09 · 보유 2년 미만(낮춘 가산 기간 전)", { transferDate: "2026-05-09", holdYears: 1 }, ["contract-exempt"]],
    ["2026-12-31", { transferDate: "2026-12-31" }, ["contract-exempt", "file-after-2027"]],
    ["2027-01-01", { transferDate: "2027-01-01" }, []],
    ["2027-06-01 · 보유 2년 미만", { holdYears: 1 }, ["short-hold"]],
    ["2027-06-01 · 보유 딱 2년", { holdYears: 2 }, []],
    ["2027-06-01 · 보유 2년 미만 · 강제 미적용", { holdYears: 1, exemptionOverride: "force-apply" }, []],
    ["2028-06-01 · 보유 2년 미만", { transferDate: "2028-06-01", holdYears: 0 }, ["short-hold"]],
    ["2029-03-01", { transferDate: "2029-03-01" }, []],
    ["2029-03-01 · 보유 2년 미만(낮춘 가산 끝남)", { transferDate: "2029-03-01", holdYears: 1 }, []],
    ["비조정", { transferDate: "2026-07-01", isRegulatedAtTransfer: false }, []],
    ["강제 적용", { transferDate: "2026-07-01", exemptionOverride: "force-exclude" }, []],
  ])("%s", (_label, over, expected) => {
    expect(hints(over)).toEqual(expected);
  });
});
