import type { AreaTrade } from "@/types";
import { formatKoreanPrice } from "@/lib/format";
import { dateDot } from "./consumer-format";

interface Props {
  id: string;
  rows: AreaTrade[];
  /** 가까운 층 줄인가 — 옅게 칠하고 화면 읽기 글을 붙인다 */
  isNearRow?: (t: AreaTrade) => boolean;
}

/** 거래 목록 표(세션 482 PR 1b #773 · 세션 600 에 최근 거래 카드에서 떼어 냄) — 줄 차례는 받은 그대로(최신순) */
export default function TradeTable({ id, rows, isNearRow }: Props) {
  return (
    <table id={id} className="w-full text-xs" data-testid="consumer-trades">
      <thead>
        <tr className="text-brand-muted text-left">
          <th className="py-1 font-medium">거래일</th>
          <th className="py-1 font-medium">층</th>
          <th className="py-1 font-medium">가격</th>
          <th className="py-1 font-medium">방식</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t, i) => {
          const near = isNearRow?.(t) ?? false;
          return (
            <tr key={`${t.date}-${t.price}-${i}`} className={`border-t border-brand-line-soft${near ? " bg-brand-orange-soft" : ""}`}>
              <td className="py-1">{dateDot(t.date) ?? "날짜 미상"}</td>
              <td className="py-1">{t.floor != null ? `${t.floor}층` : ""}{near && <span className="sr-only"> 가까운 층</span>}</td>
              <td className="py-1">{formatKoreanPrice(t.price)}</td>
              <td className="py-1">{t.direct ? "직거래" : "중개"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
