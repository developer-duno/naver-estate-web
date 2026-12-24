"use client";

import { useEffect, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { getPriceStats } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import {
  getFavoritePriceSnapshot,
  saveFavoritePriceSnapshot,
  type FavoritePrice,
  type FavoritePriceSnapshot,
} from "@/lib/storage";
import type { PriceStats, AreaPriceStat } from "@/types";

/**
 * 즐겨찾기 단지 가격 변동 배지 — 최소버전(FEATURE_BACKLOG_2026-08.md 항목2 3단계).
 *
 * getPriceStats 는 승인 중개사 전용(B2 게이트, routers/complexes.py get_price_stats)이라
 * tokenReady 가드 없이 호출하면 비승인 사용자에게 401/403 이 뜬다 — compare/page.tsx 의
 * enabled: tokenReady 패턴을 그대로 따른다. 비승인 사용자는 이 훅이 아무 요청도 안 보내고
 * changedIds 가 항상 빈 Set 이라 기존 화면과 동일하게 보인다.
 * tokenReady 는 비로그인이어도 true 가 되므로 토큰 유무도 함께 본다 — 없으면 401 헛호출(세션 491).
 */

/** 단지의 대표가 — 첫 면적의 매매가, 없으면 전세가. 아예 없으면 null(가격 정보 없음). */
function representativePrice(stats: PriceStats): FavoritePrice | null {
  const first: AreaPriceStat | undefined = stats.by_area?.[0];
  if (!first) return null;
  if (first.maemae != null) return { area: first.label, trade: "maemae", price: first.maemae, count: first.maemae_count };
  if (first.jeonse != null) return { area: first.label, trade: "jeonse", price: first.jeonse, count: first.jeonse_count };
  return null;
}

/** 지난 방문 값과 견줘 변동인가 — undefined = 처음 보는 단지, 숫자 = 무엇의 값인지 모르는 옛 저장본. */
function isChanged(before: FavoritePrice | number | null | undefined, now: FavoritePrice | null): boolean {
  // 이번 값이 없는 것은 가격 변동이 아니다 — 오래 확인 못 한 매물이 목록에서 빠지면 값이 사라진다
  if (now === null || before === undefined || typeof before === "number") return false;
  if (before === null) return true;
  // 대표가는 매물들의 평균이라 매물이 하나 빠지거나 늘기만 해도 바뀐다 — 수까지 같을 때만 견준다
  const sameBasis =
    before.area === now.area && before.trade === now.trade && before.count !== undefined && before.count === now.count;
  return sameBasis && before.price !== now.price;
}

export function useFavoritePriceChanges(
  complexNos: string[],
  sessionToken: string | undefined,
  tokenReady: boolean,
): { changedIds: Set<string> } {
  const loggedIn = tokenReady && !!sessionToken;
  const queries = useQueries({
    queries: complexNos.map((no) => ({
      queryKey: queryKeys.priceStats(no),
      queryFn: () => getPriceStats(no, sessionToken),
      enabled: loggedIn && !!no,
      staleTime: 60_000,
    })),
  });

  // React Query 는 데이터 미변경 시 동일 참조 반환 → 안정적 키로 memo (compare/page.tsx 패턴 답습)
  // memo 안에서는 키 문자열만 읽는다(react-hooks 검사가 의존성 = 본문 입력 일치를 요구).
  // 칸 값: "x" = 아직 자료 없음(로그아웃 뒤 남은 자료도 안 본다) · null = 가격 정보 없음 · 그 밖 = 대표가.
  const dataKey = JSON.stringify(queries.map((q) => (loggedIn && q.data ? representativePrice(q.data) : "x")));
  const complexNosKey = complexNos.join(",");
  const currentPrices = useMemo(() => {
    const m: Record<string, FavoritePrice | null> = {};
    if (!complexNosKey) return m;
    const prices: (FavoritePrice | null | "x")[] = JSON.parse(dataKey);
    complexNosKey.split(",").forEach((no, i) => {
      const p = prices[i];
      if (p === undefined || p === "x") return;
      m[no] = p;
    });
    return m;
  }, [dataKey, complexNosKey]);

  // 견주는 기준 = 화면을 열 때 읽은 옛 값 하나. 아래에서 새 값을 저장해도 바뀌지 않는다 —
  // 바뀌면 다른 단지 응답이 늦게 올 때 앞 단지의 점이 사라진다.
  const [baseline, setBaseline] = useState<FavoritePriceSnapshot>(() => getFavoritePriceSnapshot() ?? {});

  // 한 번 붙은 점은 화면을 떠날 때까지 남긴다(더하기만 한다)
  const [changedIds, setChangedIds] = useState<Set<string>>(() => new Set());

  // 로그인·로그아웃하면 새 방문 — 점을 비우고 기준을 다시 읽는다(로그아웃은 화면을 새로 만들지 않는다)
  const [visitLoggedIn, setVisitLoggedIn] = useState(loggedIn);
  if (visitLoggedIn !== loggedIn) {
    setVisitLoggedIn(loggedIn);
    setBaseline(getFavoritePriceSnapshot() ?? {});
    setChangedIds(new Set());
  } else {
    const newlyChanged = Object.keys(currentPrices).filter(
      (no) => !changedIds.has(no) && isChanged(baseline[no], currentPrices[no]),
    );
    if (newlyChanged.length > 0) setChangedIds(new Set([...changedIds, ...newlyChanged]));
  }

  // 새 스냅샷 저장 — 다음 방문 때 비교 기준이 되도록. 값이 실제로 도착한 것만 갱신.
  useEffect(() => {
    if (Object.keys(currentPrices).length === 0) return;
    const next = { ...getFavoritePriceSnapshot() };
    for (const [no, price] of Object.entries(currentPrices)) {
      // 빈 값으로 옛 값을 덮지 않는다 — 매물이 다시 보일 때 마지막으로 본 값과 견준다
      if (price !== null || !(no in next)) next[no] = price;
    }
    saveFavoritePriceSnapshot(next);
  }, [currentPrices]);

  return { changedIds };
}
