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

/** 디바운스 대기 시간 (ms) */
export const DEBOUNCE_MS = 300;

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

/** 단지 정렬 옵션 (/search 단지 목록 — 클라이언트 정렬) */
export const COMPLEX_SORT_OPTIONS = [
  { v: "default", l: "기본순" },
  { v: "name_desc", l: "단지명↓" },
  { v: "household_desc", l: "세대수↓" },
  { v: "household_asc", l: "세대수↑" },
  { v: "year_desc", l: "신축순" },
  { v: "year_asc", l: "오래된순" },
] as const;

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
