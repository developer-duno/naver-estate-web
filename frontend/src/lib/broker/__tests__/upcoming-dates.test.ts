/**
 * 「중개 실무」 다가오는 날짜 자료 검사 — 손으로 고치는 자료라 꼴이 무너지면 시험이 막는다(세션 511).
 * 실행: npx vitest run src/lib/broker/__tests__/upcoming-dates.test.ts
 */
import { describe, it, expect } from "vitest";
import { UPCOMING_DATES, datesFrom, formatDateDot } from "../upcoming-dates";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 문자열이 실제 달력에 있는 날인지(2026-02-30 같은 것 거르기) */
function isRealDate(iso: string): boolean {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

describe("UPCOMING_DATES 자료", () => {
  it("항목이 1개 이상", () => {
    expect(UPCOMING_DATES.length).toBeGreaterThan(0);
  });

  it("date·checkedAt 은 YYYY-MM-DD 꼴의 실제 날짜", () => {
    for (const d of UPCOMING_DATES) {
      expect(d.date).toMatch(ISO_DATE);
      expect(isRealDate(d.date)).toBe(true);
      expect(d.checkedAt).toMatch(ISO_DATE);
      expect(isRealDate(d.checkedAt)).toBe(true);
    }
  });

  it("출처 주소는 https 이고 제목·설명·출처 이름이 비어 있지 않다", () => {
    for (const d of UPCOMING_DATES) {
      expect(new URL(d.sourceUrl).protocol).toBe("https:");
      expect(d.title.trim()).not.toBe("");
      expect(d.note.trim()).not.toBe("");
      expect(d.sourceLabel.trim()).not.toBe("");
    }
  });

  it("원문 확인일이 그 날짜보다 앞선다", () => {
    for (const d of UPCOMING_DATES) {
      expect(d.checkedAt < d.date).toBe(true);
    }
  });

  it("날짜가 이른 것부터 놓인다", () => {
    const dates = UPCOMING_DATES.map((d) => d.date);
    expect(dates).toEqual([...dates].sort());
  });
});

describe("2026-12-27 에 더한 네 줄 — 원문 주소와 핵심 숫자", () => {
  const NOTICE = "https://www.molit.go.kr/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx=";
  it.each([
    ["표준지공시지가(안)", `${NOTICE}270717`, "제2026-1604호", "600,000필지"],
    ["표준단독주택가격(안)", `${NOTICE}270718`, "제2026-1605호", "250,000호"],
    ["도시정비법", "https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95092739", "보도자료(2026-12-15)", "확정된 내용이 아닙니다"],
    ["용산정비창", `${NOTICE}270859`, "제2026-1670호", "0.72㎢"],
  ])("%s", (name, url, source, key) => {
    const found = UPCOMING_DATES.filter((d) => d.title.includes(name));
    expect(found).toHaveLength(1);
    expect(found[0].sourceUrl).toBe(url);
    expect(found[0].sourceLabel).toContain(source);
    expect([found[0].note, ...(found[0].facts ?? [])].join(" ")).toContain(key);
  });
});

describe("datesFrom — 지난 날짜 빼기", () => {
  const titles = (today: string) => datesFrom(today).map((d) => d.title);

  it("2026-12-27 에는 여섯 줄이 이른 것부터 · 같은 날 두 줄은 제목이 다르다", () => {
    expect(datesFrom("2026-12-27").map((d) => `${d.date} ${d.title}`)).toEqual([
      "2027-01-04 2027년 표준지공시지가(안) 의견 제출 마감",
      "2027-01-04 2027년 표준단독주택가격(안) 의견 제출 마감",
      "2027-01-25 재개발·재건축 규정을 담은 도시정비법 시행령 개정안 의견 마감",
      "2027-06-30 서울 25개 구·경기 12곳 토지거래허가구역 지정기간 끝 (국토교통부 공고분)",
      "2027-12-31 서울 용산정비창 일대 토지거래허가구역 지정기간 끝 (국토교통부 공고분)",
      "2027-12-31 토지거래허가구역 안 임대 중인 주택의 실거주 유예 신청 기한",
    ]);
  });

  it("그날은 보이고 다음 날 빠진다", () => {
    expect(titles("2027-01-25")[0]).toContain("도시정비법");
    expect(titles("2027-01-25")).toHaveLength(4);
    expect(titles("2027-01-26")[0]).toContain("서울 25개 구");
    expect(titles("2027-01-26")).toHaveLength(3);
  });

  it("모두 지나면 빈 목록", () => {
    expect(datesFrom("2027-12-31")).toHaveLength(2);
    expect(datesFrom("2028-01-01")).toEqual([]);
  });
});

describe("formatDateDot", () => {
  it("2026-12-31 → 2026. 12. 31. · 앞자리 0 은 뺀다", () => {
    expect(formatDateDot("2026-12-31")).toBe("2026. 12. 31.");
    expect(formatDateDot("2027-01-05")).toBe("2027. 1. 5.");
  });
});
