/** 미분양 수의 이름·출처 글자 시험 — 사장님이 정하신 틀과 글자 그대로 같은지 (세션 596 · 👤 2026-12-31) */
import { describe, expect, it } from "vitest";
import { unsoldLine, unsoldName, unsoldNote, unsoldSource } from "@/lib/mb-unsold-label";
import type { MbApartment } from "@/types";

function apt(over: Partial<MbApartment> = {}): MbApartment {
  return { id: "a", name: "단지", region: "대구", ...over };
}

describe("unsoldLine — 한 줄 전체", () => {
  it.each<[string, Partial<MbApartment>, string | null]>([
    ["청약홈 + 달", { region: "광주", unsold: 187, unsold_kind: "recruit", unsold_as_of: "2026-09-11" }, "추가 모집 187세대 · 청약홈 2026년 9월 공고"],
    ["청약홈 + 달 없음", { unsold: 187, unsold_kind: "recruit", unsold_as_of: null }, "추가 모집 187세대 · 청약홈 공고"],
    ["명단 + 달", { unsold: 25, unsold_kind: "listed", unsold_as_of: "2026-10-31" }, "미분양 25세대 · 대구시 명단 2026년 10월"],
    ["명단 + 달 없음", { unsold: 1025, unsold_kind: "listed" }, "미분양 1,025세대 · 대구시 명단"],
    ["낼 수가 없음", { unsold: null, unsold_kind: null }, null],
    ["종류 칸이 없는 옛 응답", { unsold: 25 }, "미분양 25세대"],
  ])("%s", (_name, over, expected) => {
    expect(unsoldLine(apt(over))).toBe(expected);
  });
});

describe("좁은 칸 글자", () => {
  it("청약홈 수에만 「추가 모집」이 붙는다", () => {
    expect(unsoldNote(apt({ unsold: 187, unsold_kind: "recruit" }))).toBe("추가 모집");
    expect(unsoldNote(apt({ unsold: 25, unsold_kind: "listed" }))).toBe("");
    expect(unsoldNote(apt({ unsold: null, unsold_kind: null }))).toBe("");
  });

  it("비공개 단지는 이름이 「미분양」이고 출처 줄이 없다", () => {
    const hidden = apt({ unsold: null, unsold_kind: null, unsold_hidden: true });
    expect(unsoldName(hidden)).toBe("미분양");
    expect(unsoldSource(hidden)).toBeUndefined();
  });
});
