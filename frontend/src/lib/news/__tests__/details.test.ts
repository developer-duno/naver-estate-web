/**
 * 정리한 소식 자료 검사 — 손으로 고치는 자료라 꼴이 무너지면 시험이 막는다(세션 582).
 * 실행: npx vitest run src/lib/news/__tests__/details.test.ts
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { UPCOMING_DATES } from "@/lib/broker/upcoming-dates";
import { getChecklist } from "@/lib/broker/checklists";
import { NEWS_KINDS } from "@/types/news";
import { NEWS_DETAILS, getNewsDetail } from "../details";

const isRealDate = (iso: string) => /^\d{4}-\d{2}-\d{2}$/.test(iso) && new Date(`${iso}T00:00:00Z`).toISOString().startsWith(iso);

/** 우리 주소가 실제 화면인가 — app 폴더의 page.tsx, 체크 목록은 자료에 있는 유형인지 */
function screenExists(href: string): boolean {
  if (existsSync(path.join(process.cwd(), "src/app", href, "page.tsx"))) return true;
  const party = /^\/checklist\/([a-z-]+)$/.exec(href);
  return party != null && getChecklist(party[1], "party") != null;
}

/** 판 → 기관 · 그 기관 도메인 · 글번호가 실리는 주소 칸 */
const BOARDS: Record<string, { agency: string; host: string; param: string }> = {
  "molit-notice": { agency: "국토교통부", host: "www.molit.go.kr", param: "idx" },
  "molit-press": { agency: "국토교통부", host: "www.molit.go.kr", param: "id" },
  mois: { agency: "행정안전부", host: "www.mois.go.kr", param: "nttId" },
};

describe("NEWS_DETAILS 자료", () => {
  it("자료 열 건 — 종류·게시일·공고 번호(보도자료에는 없다)", () => {
    expect(NEWS_DETAILS.map((d) => [d.id, d.kind, d.publishedOn, d.noticeNo])).toEqual([
      ["molit-notice-270963", "규제", "2026-12-24", "국토교통부공고 제2026-1691호"],
      ["molit-notice-270859", "규제", "2026-12-24", "국토교통부공고 제2026-1670호"],
      ["molit-notice-270858", "규제", "2026-12-24", "국토교통부공고 제2026-1669호"],
      ["molit-press-95092786", "임대", "2026-12-23", undefined],
      ["molit-press-95092772", "공급", "2026-12-21", undefined],
      ["molit-press-95092753", "임대", "2026-12-17", undefined],
      ["molit-press-95092739", "공급", "2026-12-15", undefined],
      ["molit-notice-270717", "세금", "2026-12-16", "국토교통부공고 제2026-1604호"],
      ["molit-notice-270718", "세금", "2026-12-16", "국토교통부공고 제2026-1605호"],
      ["mois-131825", "대출", "2026-12-17", undefined],
    ]);
  });

  it("아직 확정 전인 예고 둘은 첫 칸이 「확인한 때의 단계」다", () => {
    const notYet = NEWS_DETAILS.filter((d) => JSON.stringify(d.facts).includes("확정 전"));
    expect(notYet.map((d) => [d.id, d.facts[0]])).toEqual([
      ["molit-press-95092786", { label: "확인한 때의 단계", text: "지침 개정안 행정예고(2026년 12월 24일 ~ 2027년 1월 4일) · 2026년 12월 27일 기준 확정 전" }],
      ["molit-press-95092739", { label: "확인한 때의 단계", text: "입법예고(2026년 12월 16일 ~ 2027년 1월 25일) · 2026년 12월 27일 기준 확정 전" }],
    ]);
  });

  it("id 가 겹치지 않고 주소에 그대로 쓸 수 있다", () => {
    expect(new Set(NEWS_DETAILS.map((d) => d.id)).size).toBe(NEWS_DETAILS.length);
    for (const d of NEWS_DETAILS) expect(d.id).toMatch(/^[a-z]+(-[a-z]+)?-\d+$/);
  });

  it.each(NEWS_DETAILS.map((d) => [d.id, d] as const))("%s — 그 기관의 https 주소 · 글번호 · 날짜 · 종류 · 빈칸 없음 · 이어지는 화면이 실제로 있다", (_id, d) => {
    const url = new URL(d.sourceUrl);
    expect(url.protocol).toBe("https:");
    const [, board, no] = /^(.+)-(\d+)$/.exec(d.id)!;
    expect(BOARDS[board], `모르는 판 ${board}`).toBeDefined();
    expect([d.agency, url.hostname, url.searchParams.get(BOARDS[board].param)]).toEqual([BOARDS[board].agency, BOARDS[board].host, no]);
    // 공고판에만 공고 번호가 있다
    if (board === "molit-notice") expect(d.noticeNo).toMatch(/^국토교통부공고 제\d{4}-\d+호$/);
    else expect(d.noticeNo).toBeUndefined();
    expect(isRealDate(d.publishedOn)).toBe(true);
    expect(isRealDate(d.checkedAt)).toBe(true);
    expect(d.checkedAt >= d.publishedOn).toBe(true);
    expect(NEWS_KINDS).toContain(d.kind);
    expect(d.facts.length).toBeGreaterThan(0);
    for (const s of [d.title, d.agency, ...d.facts.flatMap((f) => [f.label, f.text])]) expect(s.trim()).not.toBe("");
    expect(new Set(d.facts.map((f) => f.label)).size).toBe(d.facts.length);
    for (const r of d.related) expect(screenExists(r.href), r.href).toBe(true);
  });

  it("「다가오는 날짜」로 잇는 소식은 그 공고가 /broker 의 날짜 목록에 있는 것뿐이다", () => {
    const linked = NEWS_DETAILS.filter((d) => d.related.some((r) => r.href === "/broker"));
    expect(linked.map((d) => d.id)).toEqual(["molit-notice-270963"]);
    for (const d of linked) expect(UPCOMING_DATES.map((u) => u.sourceUrl)).toContain(d.sourceUrl);
  });

  it("양성 대조 — 없는 화면은 없다고 판정한다", () => {
    expect(screenExists("/checklist/none")).toBe(false);
    expect(screenExists("/no-such-page")).toBe(false);
  });

  it("「중개 실무」의 같은 공고와 한 글을 쓴다 — 지정기간만 「(6개월 연장)」을 더한다", () => {
    const detail = getNewsDetail("molit-notice-270963");
    const broker = UPCOMING_DATES.find((d) => d.date === "2027-06-30");
    expect(broker?.facts).toEqual([
      "지정기간: 2027년 1월 1일 ~ 2027년 6월 30일",
      "지역: 서울 25개 구 · 경기 12곳(광명, 과천, 의왕, 하남, 수원 장안·팔달·영통, 성남 분당·수정·중원, 용인 수지, 안양 동안)",
      "허가 대상 주택: 아파트 · 공고 붙임 2에 적힌 16개 단지의 연립·다세대주택",
      "허가 대상 토지면적: 주거지역 6㎡ 초과 · 상업·공업지역 15㎡ 초과 · 녹지지역 20㎡ 초과",
    ]);
    expect(detail?.facts[0]).toEqual({ label: "지정기간", text: "2027년 1월 1일 ~ 2027년 6월 30일(6개월 연장)" });
    expect(detail?.facts.slice(1).map((f) => `${f.label}: ${f.text}`)).toEqual(broker?.facts?.slice(1));
    expect(detail?.sourceUrl).toBe(broker?.sourceUrl);
  });

  it("없는 id 는 undefined", () => {
    expect(getNewsDetail("molit-notice-1")).toBeUndefined();
  });
});
