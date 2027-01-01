"use client";

import { useId, useState } from "react";
import type { AreaTrade } from "@/types";
import { formatKoreanPrice } from "@/lib/format";
import { dateDot } from "./consumer-format";
import FloorBuilding, { BuildingWait } from "./FloorBuilding";
import FloorPicker from "./FloorPicker";
import TradeTable from "./TradeTable";
import { buildingTop, FLOOR_LABEL, highestTraded, isNear, nearText, paintedTrades, startFloor } from "./floor-building";

/** 거래 목록 처음에 보이는 줄 수 — 나머지는 「N건 모두 보기」로 펼친다(세션 524 B40 PR 1) */
export const TRADES_PREVIEW = 5;
/** 누른 층 글에 적는 거래 수 — 나머지는 표에 있다 */
const HERE_PREVIEW = 3;

interface Props {
  /** 단지 이름 — 건물 위 글자 */
  name: string;
  area: number | null;
  /** 최근 2년 거래(최신순 · 직거래 포함) — undefined 는 옛 답·받는 중·실패라 「거래 없음」으로 읽지 않는다 */
  trades: AreaTrade[] | undefined;
  /** 2년 거래가 없을 때 보일 최근 6개월 거래 */
  recent: AreaTrade[];
  highFloor?: number | null;
  /** 관리사무소 자료의 최고층(걸러 낸 값) */
  kaptTop?: number | null;
  /** 건물이 나올 면적인데 거래나 최고층을 아직 받는 중 */
  waiting?: boolean;
}

/** 넓은 화면(카드 안쪽이 넉넉한 xl 부터)만 두 칸 — 왼쪽 그림, 오른쪽 거래. DOM 차례는 휴대폰 한 열 그대로(order 로 뒤집지 않는다) */
const SPLIT = "xl:grid xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] xl:grid-rows-[auto_auto_auto_auto_1fr] xl:gap-x-5";
const LEFT = "space-y-3 xl:col-start-1 xl:row-start-1 xl:row-span-5 xl:mb-0";

/** 「최근 거래」 카드의 층 부분(세션 600) — 층 고르기 · 가까운 층 상자 · 건물 · 누른 층 거래 · 표 */
export default function FloorTrades({ name, area, trades, recent, highFloor, kaptTop, waiting = false }: Props) {
  // null = 손님이 아직 안 고름(가장 최근 층을 보인다). 고른 층은 면적을 바꿔도 그대로 둔다
  const [picked, setPicked] = useState<number | null>(null);
  // 펼친 면적 번호 — 고른 면적이 바뀌는 순간(이 카드 칩이든 대출 판 칩이든) 접힘으로 되돌린다.
  // 번호만 비교하면 A 펼침 → B → A 에서 A 가 펼친 채로 돌아온다(세션 524 검사 🟡①). 렌더 중 이전 값 비교 = effect 없이 한 번에
  const [openArea, setOpenArea] = useState<number | null>(null);
  const [seenArea, setSeenArea] = useState(area);
  if (seenArea !== area) {
    setSeenArea(area);
    setOpenArea(null);
  }
  const expanded = area != null && openArea === area;
  const tableId = useId();

  const list = trades ?? recent;
  const { top, known } = buildingTop(highFloor, kaptTop, highestTraded(list));
  const start = trades && !waiting ? startFloor(trades) : null;
  const floor = start ? Math.min(top, Math.max(1, picked ?? start.floor)) : null;

  const nearRow = (t: AreaTrade) => floor != null && !t.direct && t.floor != null && t.floor >= 1 && isNear(t.floor, floor);
  const here = list.filter((t) => t.floor === floor);
  // 접힌 표 — 고른 층은 직거래까지 모두 넣고(「외 N건은 아래 표에」가 늘 맞게) 남는 자리에 가까운 층 최신 거래. 줄 차례는 최신순 그대로
  const keep = new Set([...here, ...list.filter((t) => t.floor !== floor && nearRow(t))].slice(0, Math.max(TRADES_PREVIEW, here.length)));
  const short = floor != null ? list.filter((t) => keep.has(t)) : list.slice(0, TRADES_PREVIEW);
  const rows = expanded ? list : short;
  const more = short.length < list.length;
  const below = list.filter((t) => t.floor != null && t.floor < 1).length;
  const near = floor != null ? nearText(paintedTrades(list), floor, top) : null;
  const split = waiting || floor != null;
  const label = start && picked == null ? start.label : FLOOR_LABEL.picked;

  return (
    <>
      {floor != null && (
        <>
          <FloorPicker label={label} floor={floor} top={top} onPick={setPicked} />
          {picked == null && <p className="no-print break-keep text-xs text-brand-muted">그림의 층을 누르거나 층 번호를 바꾸면 그 층과 가까운 층 거래를 보여 드려요.</p>}
        </>
      )}
      {(split || rows.length > 0) && (
        <div className={`space-y-3${split ? ` ${SPLIT}` : ""}`} data-testid="consumer-floor-body">
          {waiting && <div className={LEFT}><BuildingWait name={name} top={top || 15} /></div>}
          {near && (
            <div className="rounded-[10px] bg-brand-orange-soft p-3 text-xs text-brand-navy xl:col-start-2" aria-live="polite" data-testid="consumer-near-floors">
              <span className="block">{near.head}</span>
              <b className="block text-[15px]">{near.main}</b>
              <span className="block">{near.tail}</span>
            </div>
          )}
          {floor != null && (
            <>
              <div className={LEFT}>
                <FloorBuilding
                  name={name} painted={paintedTrades(list)} top={top} known={known} floor={floor} empty={here.length === 0} label={label} onPick={setPicked}
                />
              </div>
              <div className="text-[13px] text-brand-navy xl:col-start-2" data-testid="consumer-floor-here">
                <b className="block text-[15px]">{floor}층 거래 {here.length ? `${here.length}건` : "없음"}</b>
                {here.length === 0 && <p>최근 2년 동안 이 층의 전용 {area}㎡ 거래가 없어요.</p>}
                {here.slice(0, HERE_PREVIEW).map((t, i) => (
                  <p key={i}>{dateDot(t.date) ?? "날짜 미상"} · {formatKoreanPrice(t.price)}{t.direct && " · 직거래(색·가격 범위 제외)"}</p>
                ))}
                {here.length > HERE_PREVIEW && <p>외 {here.length - HERE_PREVIEW}건은 아래 표에 있어요.</p>}
              </div>
            </>
          )}
          {rows.length > 0 && <div className="xl:col-start-2"><TradeTable id={tableId} rows={rows} isNearRow={floor != null ? nearRow : undefined} /></div>}
          {floor != null && below > 0 && (
            <p className="text-xs text-brand-muted xl:col-span-full xl:row-start-6 xl:mb-0 xl:mt-3">지하층 거래 {below}건은 {!expanded && more ? <>그림에 없어요.<span className="no-print"> 「모두 보기」를 누르면 표에 나와요.</span></> : "그림에 없고 표에만 있어요."}</p>
          )}
          {more && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={rows.length > 0 ? tableId : undefined}
              onClick={() => setOpenArea(expanded ? null : area)}
              className="no-print flex min-h-11 w-full items-center justify-center rounded-lg border border-brand-line text-sm font-bold text-brand-navy hover:bg-brand-bg xl:col-start-2"
              data-testid="consumer-trades-toggle"
            >
              {expanded ? "접기 ▴" : `${list.some((t) => t.direct) ? "직거래 포함 " : ""}${list.length}건 모두 보기 ▾`}
            </button>
          )}
        </div>
      )}
    </>
  );
}
