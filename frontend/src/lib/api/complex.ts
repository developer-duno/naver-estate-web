/**
 * 단지 검색/조회 API
 */

import type {
  Complex,
  KaptInfo,
  NeighborhoodInfo,
  OfficialPriceResponse,
  PublicPriceHistory,
  RegionTrend,
  SubwayNearResponse,
} from "@/types";
import * as direct from "@/lib/api-direct";
import { ApiError, fetchApi, isBackendAvailable, optionalAuthHeaders } from "./core";

/** 검색 응답 — BE 가 네이버 쿨다운으로 DB 폴백 시 source/notice 포함 */
export interface SearchResponse {
  complexes: Complex[];
  total: number;
  source?: "db_fallback";
  notice?: string;
}

// 네이버 실시간 검색 FE 측 상한 — BE 는 15s wall-timeout + DB 폴백 내장.
// 기존 120s 는 2분 대기 후 에러 유발. 30s 로 낮춰 FE direct 폴백까지의 체감 절감.
const SEARCH_TIMEOUT_MS = 30_000;

/** 단지 키워드 검색 */
export async function searchComplexes(keyword: string, signal?: AbortSignal, types?: string) {
  if (!isBackendAvailable()) return direct.searchComplexesDirect(keyword);
  try {
    let url = `/api/live/search?q=${encodeURIComponent(keyword)}`;
    if (types) url += `&types=${encodeURIComponent(types)}`;
    // 로그인이면 토큰을 실어야 매물 수가 담긴 응답을 받는다(비로그인은 BE 가 걷어냄, 세션 481)
    return await fetchApi<SearchResponse>(
      url,
      { signal, timeoutMs: SEARCH_TIMEOUT_MS, headers: await optionalAuthHeaders() } as RequestInit & { timeoutMs?: number },
    );
  } catch {
    return direct.searchComplexesDirect(keyword);
  }
}

/** 지역별 단지 조회 */
export async function getComplexesByRegion(sido: string, sigungu?: string, dong?: string, signal?: AbortSignal, types?: string) {
  if (!isBackendAvailable()) return direct.getComplexesByRegionDirect(sido, sigungu, dong);
  try {
    // 세종처럼 sido === sigungu인 경우 중복 전달 방지
    const effectiveSigungu = sigungu && sigungu !== sido ? sigungu : undefined;
    let path = `/api/live/region?sido=${encodeURIComponent(sido)}`;
    if (effectiveSigungu) path += `&sigungu=${encodeURIComponent(effectiveSigungu)}`;
    if (dong) path += `&dong=${encodeURIComponent(dong)}`;
    if (types) path += `&types=${encodeURIComponent(types)}`;
    return await fetchApi<SearchResponse>(path, { signal, timeoutMs: SEARCH_TIMEOUT_MS, headers: await optionalAuthHeaders() } as RequestInit & { timeoutMs?: number });
  } catch {
    return direct.getComplexesByRegionDirect(sido, sigungu, dong);
  }
}


/** 단지 상세 — 로그인이면 토큰을 실어 전체 응답(매물 수·필터 옵션)을 받는다. 비로그인은 BE 가 걷어냄(세션 481) */
export async function getComplex(complexNo: string) {
  return fetchComplex(complexNo, optionalAuthHeaders);
}

/**
 * 단지 상세 — 로그인해도 토큰을 싣지 않는다(단지 화면용, 세션 583). 누구나 비로그인과 같은 답을 받아
 * 정지(403)·만료(401) 손님도 막히지 않는다. getComplex 와 칸이 달라(네이버 칸 없음) 저장 칸을 따로 쓴다 —
 * queryKeys.publicComplex.
 */
export async function getPublicComplex(complexNo: string) {
  return fetchComplex(complexNo, async () => ({}));
}

async function fetchComplex(complexNo: string, authHeaders: () => Promise<Record<string, string>>) {
  if (!isBackendAvailable()) return direct.getComplexDirect(complexNo);
  try {
    return await fetchApi<Complex>(`/api/complexes/${encodeURIComponent(complexNo)}`, { headers: await authHeaders() });
  } catch (err) {
    // 401/403 = 로그인·권한 확정 답변 — 직접 조회로 뭉개면 정지 계정이 잠금 안내 대신 오류 화면을 본다
    // (세션 481 보완, error-propagation 규칙 2)
    if (err instanceof ApiError && (err.statusCode === 401 || err.statusCode === 403)) throw err;
    return direct.getComplexDirect(complexNo);
  }
}

// ⚠ 공시가격은 direct(Supabase) 폴백 경로가 없다 — 에러를 삼키지 말고 그대로 throw
// (error-propagation.md 룰, 회귀 가드: lib/__tests__/official-price-error.test.ts).
const BACKEND_DOWN_MSG = "서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.";

/** 단지 공동주택 공시가격 (무료 공개, 게이트 없음) */
export async function getOfficialPrices(complexNo: string): Promise<OfficialPriceResponse> {
  if (!isBackendAvailable()) throw new Error(BACKEND_DOWN_MSG);
  return fetchApi<OfficialPriceResponse>(`/api/complexes/${encodeURIComponent(complexNo)}/official-prices`);
}

/**
 * 단지 인근 지하철역 (GET /api/complexes/{no}/subway — 거리순 최대 3개, 3km 이내)
 *
 * ⚠ 공시가격과 동일하게 direct(Supabase) 폴백 경로가 없다 — 에러를 빈 stations 로
 * 삼키면 React Query isError 가 prod 에서 발화하지 않는다 (error-propagation.md,
 * 회귀 가드: lib/__tests__/complex-subway-error.test.ts).
 * 데이터 없음·좌표 없음은 BE 가 200 + stations:[] 로 내려주므로 에러가 아니다.
 */
export async function getComplexSubway(complexNo: string): Promise<SubwayNearResponse> {
  if (!isBackendAvailable()) throw new Error(BACKEND_DOWN_MSG);
  return fetchApi<SubwayNearResponse>(`/api/complexes/${encodeURIComponent(complexNo)}/subway`);
}

/**
 * 단지 공동주택 관리비 (GET /api/complexes/{no}/kapt — K-apt 의무관리단지)
 *
 * ⚠ 404 는 "데이터 없음"의 **확정 답변**이라 null 로 변환한다. 전국 6.4만 단지 중 K-apt
 * 의무관리단지는 ~1.5만뿐이라 404 가 다수의 정상 케이스이고, 이를 에러로 전파하면 관리비가
 * 원래 없는 대부분의 단지에서 React Query 가 isError 로 뜬다(정상 상태를 장애로 표시).
 *
 * ⚠ 그 외 상태(5xx·429 등)는 절대 삼키지 않고 그대로 throw — 삼키면 "서버 장애"가
 * "관리비 없음"으로 위장돼 React Query isError 가 prod 에서 영영 발화하지 않는다
 * (error-propagation.md §1·§2, 회귀 가드: lib/__tests__/complex-kapt-error.test.ts).
 * 공시가격·지하철과 마찬가지로 direct(Supabase) 폴백 경로는 없다.
 */
export async function getComplexKapt(complexNo: string): Promise<KaptInfo | null> {
  if (!isBackendAvailable()) throw new Error(BACKEND_DOWN_MSG);
  try {
    return await fetchApi<KaptInfo>(`/api/complexes/${encodeURIComponent(complexNo)}/kapt`);
  } catch (err) {
    // 404 만 "데이터 없음"으로 흡수. 나머지는 원본 에러 그대로 전파(타입 보존).
    if (err instanceof ApiError && err.statusCode === 404) return null;
    throw err;
  }
}

/**
 * 단지가 속한 행정동의 동네 통계 (GET /api/complexes/{no}/neighborhood — SGIS)
 *
 * ⚠ getComplexKapt 와 같은 결: 404 는 "그 단지의 동네 통계 없음"(행정동 미매핑 등)의
 * 확정 답변이라 null 로 변환하고, 그 외 실패(5xx·429 등)는 원본 에러 그대로 throw 한다
 * (error-propagation.md §1·§2, 회귀 가드: lib/__tests__/complex-neighborhood-error.test.ts).
 * direct(Supabase) 폴백 경로는 없다.
 */
export async function getComplexNeighborhood(complexNo: string): Promise<NeighborhoodInfo | null> {
  if (!isBackendAvailable()) throw new Error(BACKEND_DOWN_MSG);
  try {
    return await fetchApi<NeighborhoodInfo>(`/api/complexes/${encodeURIComponent(complexNo)}/neighborhood`);
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 404) return null;
    throw err;
  }
}

/**
 * 면적 하나의 최근 24개월 정부 실거래 최저~최고 (GET /api/complexes/{no}/public-price-history — 인증 없음, 세션 482).
 * 자료 없음은 BE 가 200 + months [] 로 준다 — 에러가 아니다. 실패는 삼키지 않고 throw(error-propagation 규칙,
 * 회귀 가드: lib/__tests__/complex-public-error.test.ts). direct 폴백 없음.
 */
export async function getPublicPriceHistory(complexNo: string, areaM2?: number | null): Promise<PublicPriceHistory> {
  if (!isBackendAvailable()) throw new Error(BACKEND_DOWN_MSG);
  const q = areaM2 != null ? `?area_m2=${encodeURIComponent(areaM2)}` : "";
  return fetchApi<PublicPriceHistory>(`/api/complexes/${encodeURIComponent(complexNo)}/public-price-history${q}`);
}

/**
 * 단지 시군구의 부동산원 중위 매매가·전세가율 최근 24개월 (GET /api/complexes/{no}/region-trend — 인증 없음, 세션 482).
 * 지역 연결 없음은 200 + items []. 실패는 throw(위와 같은 가드).
 */
export async function getRegionTrend(complexNo: string): Promise<RegionTrend> {
  if (!isBackendAvailable()) throw new Error(BACKEND_DOWN_MSG);
  return fetchApi<RegionTrend>(`/api/complexes/${encodeURIComponent(complexNo)}/region-trend`);
}

/**
 * 시군구 하나의 부동산원 중위 매매가·전세가율 흐름 — 홈 「지역 시세 흐름」 카드용(세션 508).
 * GET /api/regions/{시군구5}/hub(인증 없음 — 서버 렌더 쪽 fetchRegionHub 와 같은 주소)에서 region_trend 만 쓴다.
 * 지역 통계가 없으면 null. 실패(404 포함)는 삼키지 않고 throw(error-propagation 규칙,
 * 회귀 가드: lib/__tests__/region-hub-trend-error.test.ts). direct 폴백 없음.
 */
export async function getRegionHubTrend(sigungu5: string): Promise<RegionTrend | null> {
  if (!isBackendAvailable()) throw new Error(BACKEND_DOWN_MSG);
  const hub = await fetchApi<{ region_trend: RegionTrend | null }>(`/api/regions/${encodeURIComponent(sigungu5)}/hub`);
  return hub.region_trend ?? null;
}

/**
 * 단지명 DB 검색 (GET /api/complexes/search — ILIKE, 네이버 호출 0, 무게이트 — 비로그인은 매물 수 등 걷어낸 응답)
 *
 * searchComplexes 와 달리 실시간 네이버 크롤(/api/live/search)을 타지 않는다.
 * 공개 페이지(계산기 등)에서 단지를 고를 때 쓴다 — IP 차단 위험 0.
 * ⚠ 폴백 금지: 에러를 삼키면 React Query isError 가 prod 에서 발화하지 않는다
 * (error-propagation.md §4, 회귀 가드: lib/__tests__/official-price-error.test.ts).
 */
export async function searchComplexesDb(
  keyword: string,
  signal?: AbortSignal,
  limit?: number,
): Promise<SearchResponse> {
  if (!isBackendAvailable()) throw new Error(BACKEND_DOWN_MSG);
  let url = `/api/complexes/search?q=${encodeURIComponent(keyword)}`;
  if (limit) url += `&limit=${limit}`;
  return fetchApi<SearchResponse>(url, { signal, headers: await optionalAuthHeaders() });
}
