/**
 * 취득세 「바뀐 기록」 자료의 날짜(세션 603) — 고친 날 꼴 · 시행일 뒤 · 사용법 글과 같은 날 · 시안의 「○일」이 남지 않았나
 * 실행: npx vitest run src/app/tools/__tests__/acquisition-law-changes.test.ts
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, it, expect } from "vitest";
import LawChangeNote from "@/components/tools/LawChangeNote";
import { formatKoreanDate } from "@/lib/law-change";
import { howItWorks } from "../acquisition-tax/how-it-works";
import { changeLog, firstHome2027 } from "../acquisition-tax/law-changes";

const GUIDE = readFileSync(resolve(process.cwd(), "src/content/blog/acquisition-tax-tool-guide.mdx"), "utf-8");
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** 달력에 있는 날짜인가 — 2027-02-30 같은 값은 되돌려 쓰면 달라진다 */
const isRealDate = (ymd: string) => YMD.test(ymd) && new Date(`${ymd}T00:00:00Z`).toISOString().startsWith(ymd);

describe("생애최초 2027 개정 자료", () => {
  it("날짜 넷이 모두 있는 날짜이고 시행일 ≤ 고친 날 ≤ 큰 띠 끝 < 한 줄 끝", () => {
    const { effectiveDate, appliedDate, bigUntil, smallUntil } = firstHome2027;
    for (const d of [effectiveDate, appliedDate, bigUntil, smallUntil]) expect(isRealDate(d), d).toBe(true);
    expect(appliedDate >= effectiveDate).toBe(true);
    expect(appliedDate <= bigUntil).toBe(true);
    expect(bigUntil < smallUntil).toBe(true);
  });

  it("「바뀐 기록」은 장에 이어져 있고, 날짜가 모두 있는 날짜이며 새것부터", () => {
    expect(howItWorks.changes).toBe(changeLog);
    const dates = changeLog.map((c) => c.date);
    for (const d of dates) expect(isRealDate(d), d).toBe(true);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(changeLog.map((c) => c.kind)).toEqual(expect.arrayContaining(["법 개정 반영", "계산 고침"]));
  });

  it("띠와 기록 글에 시안의 「○」가 남지 않았고 고친 날이 글자로 나온다", () => {
    const band = renderToString(createElement(LawChangeNote, { change: firstHome2027, phase: "big" }));
    expect(band).toContain(formatKoreanDate(firstHome2027.appliedDate));
    expect(band + JSON.stringify(changeLog)).not.toContain("○");
  });

  it("사용법 글의 고친 날이 띠의 고친 날과 같다", () => {
    expect(GUIDE).not.toContain("○일");
    expect(GUIDE).toContain(`고친 날 ${formatKoreanDate(firstHome2027.appliedDate)}`);
  });
});
