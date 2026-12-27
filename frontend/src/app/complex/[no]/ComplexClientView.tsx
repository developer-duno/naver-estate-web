"use client";

/**
 * 단지 화면의 클라이언트 부분(세션 483 PR 3b — 옛 page.tsx 본문 그대로 옮김).
 * 서버 껍데기(page.tsx)가 빵부스러기·h1·'한눈에 보기'·같은 동 단지를 먼저 그리고, 이 컴포넌트가 그 아래 화면을 그린다.
 * 비로그인·회원·승인 중개사·관리자가 모두 같은 화면이다(세션 583 사장님 결정) — 그래서 로그인·승인 확인을 기다리지 않는다.
 * 네이버 매물·평형표·호가는 이 화면에 없고 그 주소도 부르지 않는다(가드 = __tests__/page-one-screen.test.tsx).
 */
import { useState, useEffect, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { getComplex } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useFavoriteStatus } from "@/hooks/useFavorites";
import { useCompare } from "@/hooks/useCompare";
import { useSessionToken } from "@/hooks/useSessionToken";
import CompareFloatingBar from "@/components/CompareFloatingBar";
import ComplexLoadState from "@/components/complex/ComplexLoadState";
import ConsumerComplexView from "@/components/complex/consumer/ConsumerComplexView";
import PrintButton from "@/components/complex/PrintButton";
import { Card } from "@/components/ui/card";
import LockedDataCard, { isAuthGateError, lockReasonOf } from "@/components/ui/locked-data-card";
import type { ClientSeed } from "@/types/public-summary";

interface Props {
  complexNo: string;
  /** 서버가 받은 공개 요약 중 화면에 쓰는 칸 — 한 줄 링크·initialData·기준월 재료(없으면 기존 동작) */
  seed?: ClientSeed | null;
  /** 서버가 그린 '한눈에 보기' — 화면 맨 위 */
  glance?: ReactNode;
}

export default function ComplexClientView({ complexNo, seed = null, glance = null }: Props) {
  const goBack = useSmartBack();
  const { starred, toggle: toggleFavorite } = useFavoriteStatus(complexNo);
  const compare = useCompare();
  const [error, setError] = useState("");
  const { tokenError, dismissTokenError } = useSessionToken();
  // 인쇄 대상 — '한눈에 보기'부터 출처 줄까지
  const printRef = useRef<HTMLDivElement>(null);
  const validNo = /^\d+$/.test(complexNo);

  const complexQuery = useQuery({
    queryKey: queryKeys.complex(complexNo),
    queryFn: () => getComplex(complexNo),
    enabled: validNo,
    staleTime: 60_000,
  });
  const complex = complexQuery.data ?? null;

  // 제목은 서버 generateMetadata 가 정한다 — 브라우저에서 document.title 을 덮어쓰지 않는다(세션 483 PR 3b)

  useEffect(() => {
    if (complexQuery.isError) {
      setError("단지 정보를 불러올 수 없습니다."); // eslint-disable-line react-hooks/set-state-in-effect -- 에러 상태 동기화
    }
  }, [complexQuery.isError]);

  if (!validNo) {
    return <ComplexLoadState kind="invalid" />;
  }

  // 서버가 그린 '한눈에 보기'는 받는 중·실패에도 그대로 보인다
  if (complexQuery.isLoading) {
    return (
      <div className="space-y-8">
        {glance}
        <ComplexLoadState kind="loading" />
      </div>
    );
  }

  // 단지 정보 401(깨진·만료 토큰) / 403(정지 계정) — 오류 화면이 아니라 잠금 안내(세션 481 보완)
  if (complexQuery.isError && isAuthGateError(complexQuery.error)) {
    return (
      <div className="space-y-8">
        {glance}
        <div className="max-w-4xl mx-auto py-8">
          <LockedDataCard label="단지 정보" reason={lockReasonOf(complexQuery.error)} />
        </div>
      </div>
    );
  }
  if (error || !complex) {
    return (
      <div className="space-y-8">
        {glance}
        <ComplexLoadState kind="error" error={error} />
      </div>
    );
  }

  return (
    <div ref={printRef} className="space-y-8">
      {/* 인쇄 단추는 이 상자만 찍어 띠의 h1 이 빠진다 — 종이에 h1 이 없을 때만 보이는 이름(globals.css .print-title) */}
      <p className="print-title">{complex.complex_name}</p>
      {/* 남색 띠에 걸치는 '한눈에 보기' — 로그인 경고는 그 아래(세션 524 B40 PR 1 · 설계 D7) */}
      {glance}
      {tokenError && (
        <Card className="bg-amber-50 border-amber-200 text-amber-800 px-3 py-2 no-print">
          <div className="flex justify-between items-center gap-2 text-xs">
            <span>로그인 세션을 확인할 수 없어 일부 기능(실거래가 수집)이 제한됩니다. 새로고침하거나 다시 로그인해 주세요.</span>
            <button
              type="button"
              onClick={dismissTokenError}
              aria-label="닫기"
              className="text-amber-600 hover:text-amber-900 shrink-0"
            >×</button>
          </div>
        </Card>
      )}
      <ConsumerComplexView
        complex={complex}
        seed={seed}
        starred={starred}
        onBack={goBack}
        onToggleFavorite={() => toggleFavorite(complex.complex_name, complex.cortar_address)}
        isCompared={compare.isInCompare(complexNo)}
        compareFull={compare.isFull}
        onToggleCompare={() => compare.toggle({ complex_no: complexNo, complex_name: complex.complex_name })}
        printButton={<PrintButton contentRef={printRef} documentTitle={complex.complex_name} />}
      />
      {/* 비교 플로팅 바 — printRef 내부라 no-print 필수 */}
      <div className="no-print">
        <CompareFloatingBar list={compare.list} onRemove={compare.remove} onClear={compare.clear} />
        {compare.list.length > 0 && <div className="pb-16" />}
      </div>
    </div>
  );
}
