import { useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getPublicComplex } from "@/lib/api";
import { queryKeys } from "@/lib/query-keys";

/**
 * 단지 행/카드 hover 시 단지 정보 프리페치 훅.
 * hover 200ms 유지 시에만 실행 (빠른 스크롤 시 불필요한 요청 방지).
 * 데스크톱 ComplexRow / 모바일 ComplexCardMobile 공용.
 * 매물은 화면에 두지 않으므로 미리 부르지 않는다 — 로그인해도 같다(세션 583).
 */
export function useComplexPrefetch(complexNo: string) {
  const queryClient = useQueryClient();
  const prefetchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const onMouseEnter = useCallback(() => {
    prefetchTimer.current = setTimeout(() => {
      queryClient.prefetchQuery({
        // 단지 화면(ComplexClientView)이 쓰는 칸 그대로
        queryKey: queryKeys.publicComplex(complexNo),
        queryFn: () => getPublicComplex(complexNo),
        staleTime: 60_000,
      });
    }, 200);
  }, [complexNo, queryClient]);

  const onMouseLeave = useCallback(() => {
    clearTimeout(prefetchTimer.current);
  }, []);

  return { onMouseEnter, onMouseLeave };
}
