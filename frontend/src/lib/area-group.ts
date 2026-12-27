/**
 * 전용면적 묶음 — 정수 ㎡ 로 내림 (세션 474 B27, 사장님 결정 D2 「ㄱ. 정수 ㎡로 내림」).
 *
 * BE 정본 = backend/crawler/area_group.py `area_group_of` (84.94 → 84 · 59.98 → 59 · 0 이하·못 읽음 → null).
 * 화면은 매물 목록을 같은 면적끼리 거를 때 쓴다.
 */
import type { ArticleFilters } from "@/types";

export function areaGroupOf(value: string | number | null | undefined): number | null {
  if (value == null || value === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  const group = Math.floor(num);
  return group > 0 ? group : null;
}

/**
 * 면적 묶음 N 의 매물 목록 필터 — N 이상 N+1 미만(소수점 버림 규칙과 같게, 세션 475 PR 6 보완).
 * 서버(db/query_helpers.py)는 max_area_m2 를 `<=` 로 비교하고 매물 면적은 소수 둘째 자리까지라 N+0.999 로 끊는다.
 */
export function areaGroupRange(group: number): { min_area_m2: number; max_area_m2: number } {
  return { min_area_m2: group, max_area_m2: group + 0.999 };
}

/** 같은 거래유형·같은 면적 묶음 매물 요청 필터 — 경쟁 매물과 매물 상세 부모가 같은 queryKey 를 쓰게 한 곳에서 */
export function sameAreaFilters(
  tradeTypeName: string | undefined,
  areaM2: number | null | undefined,
): ArticleFilters | undefined {
  const group = areaGroupOf(areaM2);
  const filters: ArticleFilters = {
    ...(tradeTypeName ? { trade_types: tradeTypeName } : {}),
    ...(group != null ? areaGroupRange(group) : {}),
  };
  return Object.keys(filters).length > 0 ? filters : undefined;
}

/** 층별 시세 기준 줄 — "전용 59㎡ 대 매물 기준"(세션 475 PR 6). 묶음을 모르면 null(줄 없음) */
export function floorAreaNote(area: number | null | undefined): string | null {
  return area ? `전용 ${area}㎡ 대 매물 기준` : null;
}
