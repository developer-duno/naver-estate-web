/** 프론트엔드 공유 상수 (백엔드 shared/constants.py와 동기화) */

/** 제곱미터 → 평 변환 계수 */
export const M2_TO_PYEONG = 3.3058;

/** 면적 단위 변환 (빈 문자열·NaN·음수는 그대로 반환)
 * m² → 평: ÷ 3.3058, 소수점 1자리 라운딩 ("84" → "25.4")
 * 평 → m²: × 3.3058, 정수 라운딩 ("25.4" → "84") */
export function convertArea(value: string, from: "m²" | "평", to: "m²" | "평"): string {
  if (!value || from === to) return value;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return value;
  if (from === "m²" && to === "평") {
    return (Math.round((n / M2_TO_PYEONG) * 10) / 10).toString();
  }
  return Math.round(n * M2_TO_PYEONG).toString();
}

/** 페이지당 매물 수 */
export const PAGE_SIZE = 50;

/** 크롤링 상태 폴링 간격 (ms) */
export const CRAWL_STATUS_POLL_MS = 3_000;

/** 매물 목록 폴링 간격 (ms) */
export const ARTICLES_POLL_MS = 8_000;

/** 실거래가 수집 폴링 간격 (ms) — 네이버 IP 차단 방지 (spec §네이버 보호 답습) */
export const PRICE_COLLECT_POLL_MS = 5_000;

/** 실거래가 수집 최대 폴링 횟수 (36회 × 5초 = 3분 타임아웃 유지) */
export const MAX_PRICE_COLLECT_POLLS = 36;

/** 거래유형별 뱃지 색상 */
export const TRADE_TYPE_COLORS: Record<string, string> = {
  "매매": "bg-red-100 text-red-700",
  "전세": "bg-blue-100 text-blue-700",
  "월세": "bg-green-100 text-green-700",
  "단기임대": "bg-yellow-100 text-yellow-700",
};

export const TRADE_TYPE_DEFAULT_COLOR = "bg-gray-100 text-gray-700";

/** 매물유형별 뱃지 색상 */
export const ESTATE_TYPE_COLORS: Record<string, string> = {
  "아파트": "bg-teal-100 border-teal-400 text-teal-800",
  "아파트분양권": "bg-orange-100 border-orange-400 text-orange-800",
  "오피스텔": "bg-purple-100 border-purple-400 text-purple-800",
  "오피스텔분양권": "bg-pink-100 border-pink-400 text-pink-800",
  "재건축": "bg-amber-100 border-amber-400 text-amber-800",
  "재개발": "bg-rose-100 border-rose-400 text-rose-800",
};

export const ESTATE_TYPE_DEFAULT_COLOR = "bg-gray-100 border-gray-400 text-gray-700";

/** 매물유형 탭 (네이버 API 코드 기준 — 홈/검색 페이지용) */
export const ESTATE_TYPE_TABS = [
  { code: "APT", label: "아파트" },
  { code: "ABYG", label: "아파트분양권" },
  { code: "JGC", label: "재건축" },
  { code: "OPST", label: "오피스텔" },
  { code: "OBYG", label: "오피스텔분양권" },
  { code: "RDV", label: "재개발" },
] as const;

/** 매물유형 탭 기본 선택 — 아파트만 (사장님 결정 2026-10-11). 선택은 URL `types` 로만 전달(기기 기억 없음). */
export const DEFAULT_ESTATE_TYPES = ["APT"] as const;

/** 매물유형 필터 옵션 (FilterBar 드롭다운용 — 매물 레벨 필터) */
export const ESTATE_TYPE_FILTER_OPTIONS = [
  { code: "apt", label: "아파트" },
  { code: "opst", label: "오피스텔" },
  { code: "presale", label: "분양권" },
  { code: "jgc", label: "재건축" },
  { code: "rdv", label: "재개발" },
] as const;

/** 층수 프리셋 */
export const FLOOR_PRESETS: Record<string, { min: number; max?: number }> = {
  "저층": { min: 1, max: 5 },
  "중층": { min: 6, max: 10 },
  "고층": { min: 11 },
};

/** 디바운스 대기 시간 (ms) */
export const DEBOUNCE_MS = 300;

/** 최대 엑셀 내보내기 행 수 */
export const MAX_EXPORT_ROWS = 5000;

/** 단지 비교 차트 색상 (최대 4개 단지) */
export const COMPARE_COLORS = [
  { main: "#ef4444", light: "#ef444420" },  // red
  { main: "#3b82f6", light: "#3b82f620" },  // blue
  { main: "#f59e0b", light: "#f59e0b20" },  // amber
  { main: "#10b981", light: "#10b98120" },  // emerald
] as const;

/** 단지 비교 테이블 텍스트 색상 (Tailwind 클래스) */
export const COMPARE_TEXT_COLORS = [
  "text-red-600", "text-blue-600", "text-amber-600", "text-emerald-600",
] as const;

/** 정렬 옵션 (매물 단위 — /complex/{no} 매물 표) */
export const SORT_OPTIONS = [
  { v: "rank", l: "기본순" },
  { v: "price_asc", l: "가격↑" },
  { v: "price_desc", l: "가격↓" },
  { v: "area_asc", l: "면적↑" },
  { v: "area_desc", l: "면적↓" },
  { v: "ppyeong_asc", l: "평당가↑" },
  { v: "ppyeong_desc", l: "평당가↓" },
  { v: "maintenance_asc", l: "관리비↑" },
  { v: "maintenance_desc", l: "관리비↓" },
  { v: "confirm_desc", l: "최신순" },
  { v: "confirm_asc", l: "오래된순" },
] as const;

/** 단지 정렬 옵션 (/search 단지 목록 — 클라이언트 정렬) */
export const COMPLEX_SORT_OPTIONS = [
  { v: "default", l: "기본순" },
  { v: "name_desc", l: "단지명↓" },
  { v: "household_desc", l: "세대수↓" },
  { v: "household_asc", l: "세대수↑" },
  { v: "year_desc", l: "신축순" },
  { v: "year_asc", l: "오래된순" },
  { v: "article_desc", l: "매물 많은순" },
] as const;

/** 준공년도 필터 옵션 */
export const BUILDING_AGE_OPTIONS = [
  { v: "0", l: "전체" },
  { v: "5", l: "5년 이내" },
  { v: "10", l: "10년 이내" },
  { v: "15", l: "15년 이내" },
  { v: "20", l: "20년 이내" },
  { v: "25", l: "25년 이내" },
  { v: "30", l: "30년 이내" },
] as const;

/** 입주가능일 옵션 */
export const MOVE_IN_OPTIONS = ["전체", "즉시입주", "1개월", "3개월", "6개월", "협의"] as const;

/** 프리셋 타입 */
export interface RangePreset {
  label: string;
  min?: number;
  max?: number;
}

/** 가격 프리셋 (만원 단위) — 데스크톱 앱 동기화 */
export const PRICE_PRESETS: RangePreset[] = [
  { label: "전체" },
  { label: "~3억", max: 30000 },
  { label: "3~6억", min: 30000, max: 60000 },
  { label: "6~9억", min: 60000, max: 90000 },
  { label: "9~12억", min: 90000, max: 120000 },
  { label: "12~15억", min: 120000, max: 150000 },
  { label: "15억~", min: 150000 },
];

/** 면적 프리셋 (m² 단위) — 데스크톱 앱 동기화 */
export const AREA_PRESETS: RangePreset[] = [
  { label: "전체" },
  { label: "~59m²", max: 60 },
  { label: "59m²", min: 59, max: 60 },
  { label: "84m²", min: 84, max: 85 },
  { label: "114m²", min: 114, max: 115 },
  { label: "135m²~", min: 135 },
];

/** 면적 프리셋 (평 단위 라벨, min/max는 m² 기준 유지) */
export const AREA_PRESETS_PYEONG: RangePreset[] = [
  { label: "전체" },
  { label: "~18평", max: 60 },
  { label: "18평", min: 59, max: 60 },
  { label: "25평", min: 84, max: 85 },
  { label: "34평", min: 114, max: 115 },
  { label: "41평~", min: 135 },
];

/** 오피스텔 면적 프리셋 (m² 단위) — 실사용 면적대 기준
 * 원룸/1.5룸/투룸/쓰리룸+ 분류 (1평≈3.3058m²)
 * 8평=26m², 12평=40m², 18평=60m² */
export const AREA_PRESETS_OFFICETEL: RangePreset[] = [
  { label: "전체" },
  { label: "원룸(~26m²)", max: 26 },
  { label: "1.5룸(26~40m²)", min: 26, max: 40 },
  { label: "투룸(40~60m²)", min: 40, max: 60 },
  { label: "쓰리룸~(60m²~)", min: 60 },
];

/** 오피스텔 면적 프리셋 (평 단위 라벨, min/max는 m² 기준 유지) */
export const AREA_PRESETS_OFFICETEL_PYEONG: RangePreset[] = [
  { label: "전체" },
  { label: "원룸(~8평)", max: 26 },
  { label: "1.5룸(8~12평)", min: 26, max: 40 },
  { label: "투룸(12~18평)", min: 40, max: 60 },
  { label: "쓰리룸~(18평~)", min: 60 },
];

/** 관리비 프리셋 (만원 단위) — 데스크톱 앱 동기화 */
export const MAINTENANCE_PRESETS: RangePreset[] = [
  { label: "전체" },
  { label: "~5만", max: 5 },
  { label: "5~10만", min: 5, max: 10 },
  { label: "10~20만", min: 10, max: 20 },
  { label: "20만~", min: 20 },
];

/** 평당가 프리셋 (만원/평 단위) — 데스크톱 앱 동기화 */
export const PPYEONG_PRESETS: RangePreset[] = [
  { label: "전체" },
  { label: "~2천만", max: 2000 },
  { label: "2~3천만", min: 2000, max: 3000 },
  { label: "3~4천만", min: 3000, max: 4000 },
  { label: "4~5천만", min: 4000, max: 5000 },
  { label: "5천만~", min: 5000 },
];

/** 수익률 프리셋 (% 단위) */
export const YIELD_PRESETS: RangePreset[] = [
  { label: "전체" },
  { label: "~3%", max: 3 },
  { label: "3~5%", min: 3, max: 5 },
  { label: "5~8%", min: 5, max: 8 },
  { label: "8~12%", min: 8, max: 12 },
  { label: "12%~", min: 12 },
];

/** 월세 보증금 프리셋 (만원 단위) — minPrice/maxPrice 키 재사용 */
export const DEPOSIT_PRESETS: RangePreset[] = [
  { label: "전체" },
  { label: "~1천만", max: 1000 },
  { label: "1~3천만", min: 1000, max: 3000 },
  { label: "3~5천만", min: 3000, max: 5000 },
  { label: "5천만~1억", min: 5000, max: 10000 },
  { label: "1억~", min: 10000 },
];

/** 월세 프리셋 (만원 단위) — minRent/maxRent 키 */
export const MONTHLY_RENT_PRESETS: RangePreset[] = [
  { label: "전체" },
  { label: "~50만", max: 50 },
  { label: "50~100만", min: 50, max: 100 },
  { label: "100~150만", min: 100, max: 150 },
  { label: "150~200만", min: 150, max: 200 },
  { label: "200만~", min: 200 },
];

/** 사이트 절대 URL — SEO 메타·canonical·sitemap·RSS 의 단일 진실 원천.
 *  NEXT_PUBLIC_SITE_URL 미설정 시 운영 도메인으로 fallback.
 *  기계가 읽는 자리라 그집얼마.com 의 영문 꼴(xn--…)을 쓴다(세션 569). */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://xn--2i0b17tjtjo6d.com";

/** 사람이 읽는 홈페이지 주소 — 공유 그림처럼 글자로 보이는 자리에만 쓴다(링크에는 SITE_URL). */
export const SITE_HOST_LABEL = "그집얼마.com";

/** 네이버 지도 SDK 활성 여부 — Client ID 가 설정된 경우만 지도 토글 노출.
 *  미설정 시 SDK 미로드(mibunyang/layout.tsx) → 지도 토글 자체를 숨김(graceful degradation). */
export const MAP_ENABLED = Boolean(process.env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID);

/**
 * 네이버 매물을 마지막으로 받은 날(세션 573) — 이날 17시대부터 네이버 옛 부동산 창구가 닫혀 새 매물을 못 받는다.
 * 매물이 있다고 말하는 문구는 이 날짜를 같이 적는다. 다시 받게 되면 이 상수를 쓰는 문구를 함께 되돌린다.
 */
export const NAVER_LISTING_LAST_DATE = "2026년 12월 23일";

/**
 * 매물을 화면에서 숨기는 기준(일) — 마지막으로 확인한 지 이보다 오래된 매물은 서버가 목록·매물 수·호가 통계에서 뺀다.
 * 화면 문구의 숫자만 여기서 온다. 짝꿍: backend/shared/constants.py LISTING_HIDE_AFTER_DAYS — 바꾸면 둘 다.
 */
export const LISTING_HIDE_AFTER_DAYS = 30;
