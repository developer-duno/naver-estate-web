/** 「부동산 새 소식」 창구(`GET /api/news`)의 답 꼴 — 짝 = 백엔드 `routers/news.py`(세션 582) */
export const NEWS_KINDS = ["규제", "대출", "세금", "임대", "공급", "거래", "정책"] as const;
export type NewsKind = (typeof NEWS_KINDS)[number];

export interface NewsItem {
  /** `<판>-<글번호>` — 예: molit-notice-270963 */
  id: string;
  agency: string;
  /** 정부가 붙인 제목 그대로 */
  title: string;
  /** 게시일 YYYY-MM-DD(한국 날짜) */
  published_on: string;
  /** 정부 원문 주소 */
  url: string;
  kind: NewsKind;
  is_big: boolean;
  notice_no: string | null;
  area: string | null;
}

export interface NewsResponse {
  items: NewsItem[];
  total: number;
}
