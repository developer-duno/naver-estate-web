"use client";

import { useState } from "react";
import Link from "next/link";
import { useFavorites } from "@/hooks/useFavorites";

/**
 * 홈 즐겨찾기 — 단지 칩(앞 10개 + 더보기). 매물 즐겨찾기 링크·가격 변동 점은 세션 583 에 내렸다(저장된 자료는 그대로).
 * 세션 508 에 page.tsx HomeExtras 에서 그대로 옮겼다(동작 그대로, 색만 새 토큰).
 * 세션 509 부터 남색 검색 상자(HomeSearchBox) 안 최근 검색 칩 바로 아래에 그린다.
 */
export default function HomeFavorites() {
  const { favorites } = useFavorites();
  const [showAllFavorites, setShowAllFavorites] = useState(false);
  const visibleFavorites = showAllFavorites ? favorites : favorites.slice(0, 10);
  // 세션 509(B36 ①) — 남색 검색 상자 안으로 옮김. 단지 즐겨찾기 0개면 줄을 통째로 안 그린다(안내 문장 없음).
  if (favorites.length === 0) return null;

  return (
    <section aria-label="즐겨찾기" className="mt-4">
      <div>
        <span className="mb-1.5 block text-xs font-semibold text-brand-on-navy-muted">즐겨찾기</span>
        <div className="flex flex-wrap justify-start gap-1.5">
          {visibleFavorites.map((f) => (
            // 진짜 링크(세션 483 PR 3b — 단지로 가는 <a href>) · 칩 안에 다른 버튼이 없어 칩 전체가 링크
            <Link
              key={f.complex_no}
              href={`/complex/${f.complex_no}`}
              prefetch={false}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-brand-line bg-white px-2.5 py-1 text-xs text-brand-navy transition-colors hover:bg-brand-orange-soft"
            >
              <span className="text-brand-orange">&#9733;</span>
              {f.complex_name}
            </Link>
          ))}
          {!showAllFavorites && favorites.length > 10 && (
            <button
              type="button"
              onClick={() => setShowAllFavorites(true)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-brand-line bg-brand-bg px-2.5 py-1 text-xs text-brand-muted transition-colors hover:bg-white"
            >
              +{favorites.length - 10}개 더보기
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
