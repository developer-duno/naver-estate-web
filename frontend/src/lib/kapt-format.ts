/**
 * 기준월 `YYYYMM` → `YYYY년 M월분`. 월은 앞의 0을 떼고 표시한다(2026년 3월분).
 * 형식이 어긋나면(길이·숫자 아님) null — 호출부가 기준월 표기를 생략한다.
 */
export function formatCostMonth(costMonth?: string | null): string | null {
  if (!costMonth || !/^\d{6}$/.test(costMonth)) return null;
  const year = costMonth.slice(0, 4);
  const month = Number(costMonth.slice(4, 6));
  if (month < 1 || month > 12) return null;
  return `${year}년 ${month}월분`;
}
