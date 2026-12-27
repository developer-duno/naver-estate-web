import type { NewsItem } from "@/types/news";

/** 창구 답 한 건 — 값은 약속(plan)의 예시 꼴. 글번호 1 = 우리가 정리하지 않은 글(details.ts 에 없다) */
export const makeNews = (over: Partial<NewsItem> = {}): NewsItem => ({
  id: "molit-press-1",
  agency: "국토교통부",
  title: "공실 공적임대주택, 입주기준 완화해 무주택자에게 신속히 공급 추진",
  published_on: "2026-12-23",
  url: "https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=1",
  kind: "임대",
  is_big: false,
  notice_no: null,
  area: null,
  ...over,
});
