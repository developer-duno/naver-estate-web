/**
 * 「중개 실무」(/broker) 「다가오는 날짜」 카드의 자료 — **손으로 관리한다**(세션 511).
 *
 * - 항목은 공식 원문(공고·발표)을 열어 날짜와 내용을 확인한 뒤에만 더한다. 원문 주소를 sourceUrl 에,
 *   확인한 날을 checkedAt 에 적는다.
 * - 날짜가 지난 항목은 지운다(화면은 정적 빌드라 남은 날수를 계산하지 않는다 — 지난 항목이 그대로 보인다).
 * - date 는 YYYY-MM-DD, 배열은 날짜가 이른 것부터. 시험 = `src/lib/broker/__tests__/upcoming-dates.test.ts`.
 */
export type UpcomingDate = {
  /** 그날(YYYY-MM-DD) */
  date: string;
  title: string;
  /** 한 줄 설명 */
  note: string;
  /** 공고문에 적힌 내용(있을 때만 · 한 줄에 하나) — 원문을 직접 읽고 적는다 */
  facts?: string[];
  /** 출처 기관·문서 이름 */
  sourceLabel: string;
  /** 원문을 볼 수 있는 공식 주소(https) */
  sourceUrl: string;
  /** 원문을 확인한 날(YYYY-MM-DD) */
  checkedAt: string;
};

export const UPCOMING_DATES: UpcomingDate[] = [
  {
    date: "2027-06-30",
    title: "서울 25개 구·경기 12곳 토지거래허가구역 지정기간 끝 (국토교통부 공고분)",
    note:
      "2026년 12월 31일에서 6개월 연장 · 더 연장할지는 국토교통부 발표로 확인",
    facts: [
      "지정기간: 2027년 1월 1일 ~ 2027년 6월 30일",
      "지역: 서울 25개 구 · 경기 12곳(광명, 과천, 의왕, 하남, 수원 장안·팔달·영통, 성남 분당·수정·중원, 용인 수지, 안양 동안)",
      "허가 대상 주택: 아파트 · 공고 붙임 2에 적힌 16개 단지의 연립·다세대주택",
      "허가 대상 토지면적: 주거지역 6㎡ 초과 · 상업·공업지역 15㎡ 초과 · 녹지지역 20㎡ 초과",
    ],
    sourceLabel: "국토교통부공고 제2026-1691호(2026-12-24)",
    sourceUrl: "https://www.molit.go.kr/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx=270963",
    checkedAt: "2026-12-27",
  },
  {
    date: "2027-12-31",
    title: "토지거래허가구역 안 임대 중인 주택의 실거주 유예 신청 기한",
    note: "2026년 12월 31일에서 1년 연장 · 개정 시행령 2026년 10월 1일 시행",
    sourceLabel: "국토교통부 발표(2026-09-17)",
    sourceUrl: "https://www.korea.kr/news/customizedNewsView.do?newsId=148972092",
    checkedAt: "2026-11-16",
  },
];

/** 날짜 표기 — "2026-12-31" → "2026. 12. 31." (요일·남은 날수는 붙이지 않는다) */
export function formatDateDot(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${y}. ${Number(m)}. ${Number(d)}.`;
}
