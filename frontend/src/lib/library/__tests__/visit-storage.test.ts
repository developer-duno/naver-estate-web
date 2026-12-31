/**
 * 수첩 저장(visit-storage)과 셈·복사 글(visit-summary) — 세션 600
 * - 왕복 · 틀린 모양은 빈 상태 · 모르는 이름표 보존 · 집 셋이 섞이지 않음 · 닫힌 칸의 글은 셈과 복사에 안 넣음
 * 실행: npx vitest run src/lib/library/__tests__/visit-storage.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VisitItemText } from "../visit-note";
import {
  emptyVisit, parseVisit, pressMark, readVisit, setMemo, setName, VISIT_KEY, writeVisit, type VisitState,
} from "../visit-storage";
import { countSeen, countStatus, homeName, seenHomes, statusOf, visitText } from "../visit-summary";

const ITEMS: VisitItemText[] = [
  { id: "v01", title: "값", desc: "", always: true },
  { id: "v03", title: "길", desc: "" },
  { id: "v04", title: "차", desc: "" },
];
/** 집마다 누른 수도 적은 글도 다르게 — 집을 뒤바꾸면 드러난다 */
function threeHomes(): VisitState {
  let s = emptyVisit();
  s = setName(s, 0, "큰 창 집");
  s = setMemo(s, 0, "v01", "8층 11월");
  s = pressMark(s, 0, "v03", "ok");
  s = pressMark(s, 0, "v04", "no");
  s = setMemo(s, 0, "v04", "한 대만");
  s = pressMark(s, 1, "v04", "no");
  return s;
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("수첩 저장", () => {
  it("저장 이름은 library_visit_v1 · 적은 그대로 돌아온다", () => {
    const s = { ...threeHomes(), active: 2 as const };
    expect(writeVisit(s)).toBe(true);
    expect(Object.keys(localStorage)).toEqual(["library_visit_v1"]);
    expect(readVisit()).toEqual({ ok: true, state: s });
    expect(JSON.parse(localStorage.getItem(VISIT_KEY)!).homes[0]).toEqual({
      name: "큰 창 집",
      marks: { v01: { t: "8층 11월" }, v03: { s: "ok" }, v04: { s: "no", t: "한 대만" } },
    });
  });

  it("없으면 빈 수첩(집 셋)", () => {
    expect(readVisit()).toEqual({ ok: true, state: emptyVisit() });
    expect(emptyVisit().homes).toHaveLength(3);
  });

  const home = { name: "", marks: {} };
  it.each([
    ["JSON 이 아님", "{"],
    ["null", "null"],
    ["다른 판", JSON.stringify({ v: 2, active: 0, homes: [home, home, home] })],
    ["집이 둘", JSON.stringify({ v: 1, active: 0, homes: [home, home] })],
    ["없는 집을 보는 중", JSON.stringify({ v: 1, active: 3, homes: [home, home, home] })],
    ["별명이 숫자", JSON.stringify({ v: 1, active: 0, homes: [{ name: 1, marks: {} }, home, home] })],
    ["칸 묶음이 목록", JSON.stringify({ v: 1, active: 0, homes: [{ name: "", marks: [] }, home, home] })],
    ["모르는 누름 값", JSON.stringify({ v: 1, active: 0, homes: [{ name: "", marks: { v01: { s: "x" } } }, home, home] })],
    ["글이 숫자", JSON.stringify({ v: 1, active: 0, homes: [{ name: "", marks: { v01: { t: 1 } } }, home, home] })],
  ])("모양이 틀리면 빈 상태 — %s", (_name, raw) => {
    expect(parseVisit(raw)).toEqual({ ok: false, state: emptyVisit() });
  });

  it("이 판이 모르는 이름표(v07)는 읽고 고치고 다시 써도 그대로 남는다", () => {
    const saved = threeHomes();
    saved.homes[1].marks.v07 = { s: "no", t: "가입 뒤 판에서 적은 글" };
    writeVisit(saved);
    let s = readVisit().state;
    s = pressMark(s, 1, "v03", "ok");
    s = setMemo(s, 0, "v01", "고침");
    s = setName(s, 1, "둘");
    writeVisit(s);
    expect(readVisit().state.homes[1].marks.v07).toEqual({ s: "no", t: "가입 뒤 판에서 적은 글" });
    expect(readVisit().state.homes[1].marks.v03).toEqual({ s: "ok" });
    // 「모두 지우기」가 쓰는 빈 수첩은 그것까지 지운다
    writeVisit(emptyVisit());
    expect(localStorage.getItem(VISIT_KEY)).not.toContain("v07");
  });

  it("같은 단추를 다시 누르면 풀리고, 비면 칸이 없어진다 · 바꿔 눌러도 적은 글은 남는다", () => {
    let s = pressMark(emptyVisit(), 0, "v03", "no");
    s = setMemo(s, 0, "v03", "언덕");
    s = pressMark(s, 0, "v03", "ok");
    expect(s.homes[0].marks.v03).toEqual({ s: "ok", t: "언덕" });
    s = pressMark(s, 0, "v03", "ok");
    expect(s.homes[0].marks.v03).toEqual({ t: "언덕" });
    s = setMemo(s, 0, "v03", "");
    expect(s.homes[0].marks).toEqual({});
  });

  it("고칠 때 앞 상태를 건드리지 않는다 · 별명 12자 · 글 500자", () => {
    const before = emptyVisit();
    const named = setName(before, 2, "가".repeat(13));
    expect(before).toEqual(emptyVisit());
    expect(named.homes[2].name).toHaveLength(12);
    expect(setMemo(before, 0, "v01", "나".repeat(501)).homes[0].marks.v01.t).toHaveLength(500);
  });

  it("저장이 막히면 false · 읽기가 막히면 빈 상태", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(writeVisit(emptyVisit())).toBe(false);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(readVisit()).toEqual({ ok: true, state: emptyVisit() });
  });
});

describe("수첩 셈과 복사 글", () => {
  it("집마다 따로 센다 — 첫째 3가지·걸림 1, 둘째 1가지·걸림 1, 셋째 0", () => {
    const s = threeHomes();
    expect([0, 1, 2].map((h) => countSeen(s, h as 0 | 1 | 2, ITEMS))).toEqual([3, 1, 0]);
    expect(countStatus(s, 0, ITEMS, "괜찮음")).toBe(1);
    expect(countStatus(s, 1, ITEMS, "괜찮음")).toBe(0);
    expect(seenHomes(s, ITEMS)).toEqual([0, 1]);
    expect(homeName(s, 0)).toBe("큰 창 집");
    expect(homeName(s, 1)).toBe("둘째 집");
  });

  it("칸 값은 넷 — 닫힌 칸에 남은 글은 「적음」으로 치지 않는다", () => {
    const [value, road] = ITEMS;
    expect(statusOf(value, undefined)).toBe("안 봄");
    expect(statusOf(value, { t: "8층" })).toBe("적음");
    expect(statusOf(value, { t: "  " })).toBe("안 봄");
    expect(statusOf(road, { s: "ok", t: "언덕" })).toBe("괜찮음");
    expect(statusOf(road, { s: "no" })).toBe("걸림");
    expect(statusOf(road, { t: "언덕" })).toBe("안 봄");
  });

  it("복사 글 — 본 집만, 걸린 것과 적은 글, 안 본 것", () => {
    expect(visitText(threeHomes(), ITEMS)).toBe(
      [
        "[큰 창 집] 괜찮은 것 1, 걸리는 것 1",
        "- 값: 8층 11월",
        "- 차 (걸림): 한 대만",
        "",
        "[둘째 집] 괜찮은 것 0, 걸리는 것 1",
        "- 차 (걸림): 적은 글 없음",
        "- 아직 안 본 것: 값, 길",
      ].join("\n"),
    );
    expect(visitText(emptyVisit(), ITEMS)).toBe("아직 본 집이 없어요.");
  });

  it("항목 차례가 바뀌어도 글이 제 줄에 남는다", () => {
    const text = visitText(threeHomes(), [...ITEMS].reverse());
    expect(text).toContain("- 차 (걸림): 한 대만\n- 값: 8층 11월");
  });
});
