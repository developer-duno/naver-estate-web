/**
 * 「중개 실무」(/broker) 「다가오는 날짜」 카드의 자료 — **손으로 관리한다**(세션 511).
 *
 * - 항목은 공식 원문(공고·발표)을 열어 날짜와 내용을 확인한 뒤에만 더한다. 원문 주소를 sourceUrl 에,
 *   확인한 날을 checkedAt 에 적는다.
 * - 날짜가 지난 항목은 화면이 저절로 뺀다(`datesFrom` · /broker 가 한 시간마다 새로 그려진다). 자료에서는 다음에 고칠 때 지운다.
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
    date: "2027-01-04",
    title: "2027년 표준지공시지가(안) 의견 제출 마감",
    note: "표준지 600,000필지의 소유자가 의견을 낼 수 있습니다. 가격(안)은 부동산공시가격알리미에서 봅니다.",
    sourceLabel: "국토교통부공고 제2026-1604호(2026-12-16)",
    sourceUrl: "https://www.molit.go.kr/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx=270717",
    checkedAt: "2026-12-27",
  },
  {
    date: "2027-01-04",
    title: "2027년 표준단독주택가격(안) 의견 제출 마감",
    note: "표준주택 250,000호의 소유자가 의견을 낼 수 있습니다. 가격(안)은 부동산공시가격알리미에서 봅니다.",
    sourceLabel: "국토교통부공고 제2026-1605호(2026-12-16)",
    sourceUrl: "https://www.molit.go.kr/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx=270718",
    checkedAt: "2026-12-27",
  },
  {
    date: "2027-01-25",
    title: "재개발·재건축 규정을 담은 도시정비법 시행령 개정안 의견 마감",
    note: "2026년 12월 16일에 시작한 입법예고가 이날 끝납니다. 아직 확정된 내용이 아닙니다.",
    sourceLabel: "국토교통부 보도자료(2026-12-15)",
    sourceUrl: "https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95092739",
    checkedAt: "2026-12-27",
  },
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
    title: "서울 용산정비창 일대 토지거래허가구역 지정기간 끝 (국토교통부 공고분)",
    note: "서울 25개 구 지정(2027년 6월 30일까지)과 따로 낸 공고입니다. 더 연장할지는 국토교통부 발표로 확인합니다.",
    facts: [
      "지정기간: 2027년 1월 1일 ~ 2027년 12월 31일",
      "지역: 서울 용산구 이촌동, 한강로1가·2가·3가, 용산동3가, 원효로4가(0.72㎢ · 용산정비창 및 그 인근지역)",
      "허가 대상 토지면적: 주거지역 6㎡ 초과 · 상업·공업지역 15㎡ 초과 · 녹지지역 20㎡ 초과",
    ],
    sourceLabel: "국토교통부공고 제2026-1670호(2026-12-24)",
    sourceUrl: "https://www.molit.go.kr/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx=270859",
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

/** 오늘과 그 뒤의 날짜만 — 그날까지는 보이고 다음 날부터 빠진다. today 는 한국 날짜(`todayKST`)로 넣는다 */
export function datesFrom(today: string, dates: UpcomingDate[] = UPCOMING_DATES): UpcomingDate[] {
  return dates.filter((d) => d.date >= today);
}

/** 날짜 표기 — "2026-12-31" → "2026. 12. 31." (요일·남은 날수는 붙이지 않는다) */
export function formatDateDot(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${y}. ${Number(m)}. ${Number(d)}.`;
}
