/**
 * 미분양 상세 「분양가」 한 칸에 쓸 가격 줄 고르기.
 *
 * 미분양아파트 사이트의 VIEW(latest_prices)와 같은 순서다 — 미분양 레포 supabase/migrations/20261225000002.
 * prices 에는 같은 값이 날마다 쌓여(한 단지 41줄 실측) 표로 펼치면 같은 가격이 수십 줄 반복된다.
 */
import type { MbPrice } from "@/types";

/** 가장 새 날짜, 같은 날이면 id 가 큰 줄(고른 결과가 응답 순서에 따라 흔들리지 않게) */
function newest(rows: MbPrice[]): MbPrice | null {
  return rows.reduce<MbPrice | null>((best, row) => {
    if (!best) return row;
    const a = row.recorded_at ?? "";
    const b = best.recorded_at ?? "";
    return a > b || (a === b && row.id > best.id) ? row : best;
  }, null);
}

/** `presale_*`(모집공고 최저·최고 요약)가 아닌 줄 먼저 → 없으면 `presale_min` */
export function pickSalePrice(prices?: MbPrice[] | null): MbPrice | null {
  const rows = prices ?? [];
  return (
    newest(rows.filter((p) => !p.house_type?.startsWith("presale_"))) ??
    newest(rows.filter((p) => p.house_type === "presale_min"))
  );
}
