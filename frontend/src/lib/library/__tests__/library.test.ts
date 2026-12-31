/**
 * 자료실 스위치(registry) · 수첩 글(visit-note) — 세션 600
 * - 번호는 앞에서부터만 열린다 · 닫힌 번호와 모르는 이름은 늘 닫힘
 * - 앞 여섯 가지만 글이 있고 뒤 스무 가지는 제목뿐(설명 칸 자체가 없다)
 * 실행: npx vitest run src/lib/library/__tests__/library.test.ts
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { homeLibraryCard, isLibraryOpen, LIBRARY, LIBRARY_OPEN_COUNT, openLibrary } from "../registry";
import { VISIT_LEAD, VISIT_LOCKED, VISIT_LOCKED_NOTE, VISIT_OPEN, VISIT_SOURCE, VISIT_TIPS } from "../visit-note";

describe("자료실 스위치", () => {
  it("지금은 닫혀 있다 — 여는 PR 에서 이 줄을 함께 고친다", () => {
    expect(LIBRARY_OPEN_COUNT).toBe(0);
    expect(openLibrary()).toEqual([]);
    expect(isLibraryOpen("visit")).toBe(false);
    expect(homeLibraryCard()).toBeUndefined();
  });

  it("0 이면 빈 목록 · 1 이면 수첩 하나 · 모르는 이름은 늘 닫힘", () => {
    expect(openLibrary(0)).toEqual([]);
    expect(openLibrary(1).map((x) => x.id)).toEqual(["visit"]);
    expect(isLibraryOpen("visit", 0)).toBe(false);
    expect(isLibraryOpen("visit", 1)).toBe(true);
    expect(isLibraryOpen("zz-unknown", 1)).toBe(false);
    expect(homeLibraryCard(0)).toBeUndefined();
    expect(homeLibraryCard(1)).toEqual({
      href: "/library/visit",
      title: "집 보러 가는 날 수첩",
      desc: "집마다 눌러 보고 견주기",
    });
  });

  it("스위치는 0 이상 정수이고 목록 길이를 넘지 않는다 · 주소는 겹치지 않고 날짜는 손으로 적은 하루", () => {
    expect(Number.isInteger(LIBRARY_OPEN_COUNT)).toBe(true);
    expect(LIBRARY_OPEN_COUNT).toBeGreaterThanOrEqual(0);
    expect(LIBRARY_OPEN_COUNT).toBeLessThanOrEqual(LIBRARY.length);
    expect(new Set(LIBRARY.map((x) => x.path)).size).toBe(LIBRARY.length);
    for (const x of LIBRARY) {
      expect(x.path).toBe(`/library/${x.id}`);
      expect(x.lastmod).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

describe("수첩 글", () => {
  const open = VISIT_OPEN.flatMap((g) => g.items);
  const locked = VISIT_LOCKED.flatMap((g) => [...g.items]);

  it("쓰는 여섯 가지 + 제목만 스무 가지 = 이름표 v01~v26 이 차례대로 하나씩", () => {
    expect(open).toHaveLength(6);
    expect(locked).toHaveLength(20);
    const ids = Array.from({ length: 26 }, (_, i) => `v${String(i + 1).padStart(2, "0")}`);
    expect([...open, ...locked].map((x) => x.id)).toEqual(ids);
  });

  it("뒤 스무 가지에는 제목 말고 다른 칸이 없다", () => {
    for (const g of VISIT_LOCKED) {
      expect(Object.keys(g).sort()).toEqual(["items", "name"]);
      for (const x of g.items) expect(Object.keys(x).sort()).toEqual(["id", "title"]);
    }
  });

  it("처음부터 적는 칸이 열린 것은 v01·v02, 「먼저 볼 것」은 주차 하나", () => {
    expect(open.filter((x) => x.always).map((x) => x.id)).toEqual(["v01", "v02"]);
    expect(open.filter((x) => x.first).map((x) => x.title)).toEqual(["주차"]);
  });

  it("잠긴 구역 글은 정하신 글자 그대로 · 없는 기능(말로 쓰기·보내기)과 여는 때를 말하지 않는다", () => {
    expect(VISIT_LOCKED_NOTE).toBe("나머지는 카카오 가입이 열리면 보실 수 있어요");
    const all = JSON.stringify([VISIT_LEAD, VISIT_TIPS, VISIT_OPEN, VISIT_LOCKED, VISIT_LOCKED_NOTE, VISIT_SOURCE, LIBRARY]);
    for (const word of ["말로", "보내기", "준비 중", "곧 "]) expect(all).not.toContain(word);
  });
});

describe("닫힌 동안 글이 브라우저로 새지 않는 길", () => {
  it('글이 든 두 파일의 첫 줄은 import "server-only"', () => {
    for (const name of ["registry.ts", "visit-note.ts"]) {
      const src = readFileSync(path.resolve(__dirname, "..", name), "utf-8");
      expect(src.split("\n")[0].trim(), name).toBe('import "server-only";');
    }
  });

  it("브라우저 부품은 글 파일에서 타입만 가져온다", () => {
    const dir = path.resolve(__dirname, "../../../components/library");
    const client = readdirSync(dir).filter((f) => /^Visit\w+\.tsx$/.test(f));
    expect(client.sort()).toEqual(["VisitCompare.tsx", "VisitItem.tsx", "VisitNote.tsx"]);
    for (const f of client) {
      const lines = readFileSync(path.join(dir, f), "utf-8").split("\n").filter((l) => /library\/(registry|visit-note)"/.test(l));
      for (const l of lines) expect(l, f).toMatch(/^import type /);
    }
  });
});
