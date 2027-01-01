"use client";

import type { ReactNode } from "react";
import type { AreaPrice, AreaTrade, OfficialPriceResponse } from "@/types";
import BrandCard from "@/components/brand/BrandCard";
import { formatKoreanPrice } from "@/lib/format";
import FloorTrades from "./FloorTrades";
import LoadRetry from "./LoadRetry";
import {
  hasRange,
  officialForArea,
  officialRatioText,
  priceRangeText,
  representativeOfficial,
  wonToManwon,
} from "./consumer-format";

export interface AreaChipsProps {
  areaPrices: AreaPrice[];
  /** 최근 2년 중개 거래가 있는 면적(서버 요약) — 없으면 6개월 범위만으로 정한다 */
  tradeAreas?: number[];
  selected: number | null;
  onSelect: (area: number) => void;
  label: string;
}

/** 면적 칩을 하나라도 누를 수 있나 — 6개월 범위나 2년 중개 거래가 있는 면적이 있을 때(세션 600) */
export const hasAreaChips = (areaPrices: AreaPrice[], tradeAreas: number[] = []) => areaPrices.some(hasRange) || tradeAreas.length > 0;

/** 면적 칩 — 2년 중개 거래가 없는 면적은 흐리게(누를 수 없음). 면적표에 없는 거래 면적도 뒤에 붙인다. S1·S4 가 같은 선택을 쓴다 */
export function AreaChips({ areaPrices, tradeAreas, selected, onSelect, label }: AreaChipsProps) {
  const extra = (tradeAreas ?? []).filter((m2) => !areaPrices.some((a) => a.area_m2 === m2));
  const chips = [...areaPrices, ...extra.map((m2): AreaPrice => ({ area_m2: m2, households: null, trade_count: null, price_min: null, price_max: null }))];
  const none = tradeAreas ? " · 최근 2년 중개 거래 없음" : " · 거래 없음";
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {chips.map((ap) => {
        const on = ap.area_m2 === selected;
        const usable = hasRange(ap) || !!tradeAreas?.includes(ap.area_m2);
        return (
          <button
            key={ap.area_m2}
            type="button"
            disabled={!usable}
            aria-pressed={on}
            onClick={() => onSelect(ap.area_m2)}
            className={`h-8 px-3 rounded-full border text-xs transition-colors ${
              on
                ? "bg-brand-navy text-white border-brand-navy"
                : usable
                  ? "bg-white text-brand-navy border-brand-line hover:border-brand-navy-line"
                  : "bg-brand-bg text-brand-muted border-brand-line-soft cursor-not-allowed"
            }`}
          >
            {ap.area_m2}㎡{usable ? (ap.households ? ` · ${ap.households}세대` : "") : none}
          </button>
        );
      })}
    </div>
  );
}

interface Props {
  /** 단지 이름 — 건물 그림 위 글자 */
  name: string;
  areaPrices: AreaPrice[];
  tradeAreas?: number[];
  selected: number | null;
  onSelect: (area: number) => void;
  /** 선택 면적의 2년 범위(B1 two_year) — 없으면 막대 생략 */
  twoYear: { min: number; max: number } | null;
  /** 2년 범위 답을 받았나(받기 전엔 "2년 기록 없음"을 단정하지 않는다) */
  twoYearReady?: boolean;
  /** 고른 면적의 2년 거래(세션 600) — undefined 는 옛 답·받는 중·실패(6개월 표를 그대로 보인다) */
  trades?: AreaTrade[];
  /** 2년 거래를 받는 중 */
  tradesLoading?: boolean;
  highFloor?: number | null;
  /** 관리사무소 자료의 최고층 — highFloor 가 비었을 때 쓴다 */
  kaptTop?: number | null;
  /** 관리사무소 자료를 받는 중 */
  kaptLoading?: boolean;
  /** 공시가격 — 고른 면적의 공시가격·실거래 대비 비율 작은 상자(면적 칩을 바꾸면 따라 바뀐다, #773 그대로) */
  official?: OfficialPriceResponse | null;
  /** 오피스텔·오피스텔분양권 — 정부 실거래를 받지 않는다(보완 F4) */
  officetel?: boolean;
  /** 이 카드 자료 중 불러오지 못한 것이 있으면 다시 시도(보완 A-4) */
  onRetry?: () => void;
}

/** 6개월 범위가 없을 때 본문 한 줄(보완 F4·F5) — 고른 면적 하나만 본 말이라 면적을 적고, 직거래는 빼고 세므로 「중개 거래」라 적는다(B91) */
function noRangeText(
  officetel: boolean, area: number | null, twoYear: { min: number; max: number } | null, ready: boolean,
): ReactNode {
  if (officetel) return "오피스텔은 정부 실거래 자료를 아직 받지 않아요";
  const head = area != null ? `전용 ${area}㎡ · ` : "";
  if (twoYear) {
    // 금액은 줄 가운데서 끊기지 않게 묶는다
    return <>{head}최근 6개월 중개 거래 없음 · 2년 범위 <span className="whitespace-nowrap">{priceRangeText(twoYear.min, twoYear.max)}</span></>;
  }
  return `${head}${ready ? "최근 2년 중개 거래 기록 없음" : "최근 6개월 중개 거래 없음"}`;
}

/**
 * S1 · 최근 거래(옛 「얼마짜리 집인가」) — 이 단지 값은 범위로만(중위 없음).
 * 세션 483 PR 3b(결정 23·26): 면적별 범위 숫자·공시가격·관리비는 서버 '한눈에 보기' 표로 옮겼다 —
 * 이 카드는 면적 칩 · 2년 거래 건수 · 2년 안에서 최근 6개월이 어디쯤인지 막대 · 2년 최저/최고 · 층을 쌓은 건물과 거래 표(세션 600, FloorTrades).
 */
export default function PriceRangeSection({
  name, areaPrices, tradeAreas, selected, onSelect, twoYear, twoYearReady = true, trades, tradesLoading = false,
  highFloor, kaptTop, kaptLoading = false, official, officetel = false, onRetry,
}: Props) {
  const ap = areaPrices.find((a) => a.area_m2 === selected);
  const ranged = hasRange(ap) ? ap : null;
  const chips = hasAreaChips(areaPrices, tradeAreas);

  // 2년 중개 거래 — 옛 답·받는 중이면 모름(null)이라 건수를 적지 않는다
  const brokered = trades ? trades.filter((t) => !t.direct).length : null;
  const summary = brokered ? `전용 ${selected}㎡ · 최근 2년 중개 거래 ${brokered}건` : null;
  // 건물이 나올 자리만 미리 비워 둔다 — 최고층을 관리사무소 자료로 채워야 하는 단지는 그 답까지 기다린다
  const drawable = brokered != null ? brokered > 0 : ranged != null || (selected != null && !!tradeAreas?.includes(selected));
  const waiting = drawable && (tradesLoading || (trades != null && !highFloor && kaptLoading));

  // 공시가격 상자 — 선택 면적 ±1㎡(비율은 6개월 범위가 있을 때만), 누를 면적이 하나도 없으면 대표 평형(비율 없이). '한눈에 보기' 표는 대표 면적 하나 그대로
  const items = official?.items ?? [];
  const off = !chips ? representativeOfficial(items) : selected != null ? officialForArea(items, selected) : null;
  const offNote = off && ranged ? officialRatioText(off.price_median, ranged.price_min, ranged.price_max) : null;
  const offLabel = `공시가격${official?.year ? ` ${official.year}` : ""}${off && !ranged ? ` · 전용 ${Math.floor(off.prvuse_ar)}㎡` : ""}`;
  const bar = ranged && twoYear && twoYear.max > twoYear.min ? twoYear : null;
  const pct = (v: number) => (bar ? Math.min(100, Math.max(0, ((v - bar.min) / (bar.max - bar.min)) * 100)) : 0);

  return (
    <BrandCard className="p-4 sm:p-5 space-y-3" aria-labelledby="consumer-q1">
      <h2 id="consumer-q1" className="text-[15px] font-black text-brand-navy">최근 거래</h2>
      {chips && <AreaChips areaPrices={areaPrices} tradeAreas={tradeAreas} selected={selected} onSelect={onSelect} label="면적 고르기" />}
      {summary && <p className="text-xs text-brand-muted" data-testid="consumer-trade-count">{summary}</p>}
      {ranged && bar && (
        <div data-testid="consumer-range-bar">
          <div className="relative h-2.5 rounded-full bg-slate-200" aria-hidden="true">
            <i
              className="absolute inset-y-0 rounded-full bg-amber-500"
              style={{ left: `${pct(ranged.price_min)}%`, right: `${100 - pct(ranged.price_max)}%` }}
            />
          </div>
          <div className="mt-1 flex justify-between text-xs text-brand-muted">
            <span>2년 최저 {formatKoreanPrice(bar.min)}</span>
            <span>2년 최고 {formatKoreanPrice(bar.max)}</span>
          </div>
          <p className="mt-1 text-xs text-brand-muted">주황 띠 = 전용 {ranged.area_m2}㎡ 최근 6개월 거래 범위</p>
        </div>
      )}
      {ranged && !bar && twoYear && (
        <p className="text-xs text-brand-muted">2년 거래 {priceRangeText(twoYear.min, twoYear.max)}</p>
      )}
      {!ranged && (
        <p className="text-sm text-brand-navy" data-testid="consumer-no-range">{noRangeText(officetel, summary ? null : selected, twoYear, twoYearReady)}</p>
      )}
      <FloorTrades
        name={name} area={selected} trades={trades} recent={ranged?.trades ?? []} highFloor={highFloor} kaptTop={kaptTop} waiting={waiting}
      />
      {off && (
        <div className="bg-brand-bg rounded-[10px] p-2.5" data-testid="consumer-official-box">
          <span className="block text-xs text-brand-muted mb-0.5">{offLabel}</span>
          <b className="text-sm text-brand-navy">{formatKoreanPrice(wonToManwon(off.price_median))}</b>
          {offNote && <span className="text-xs text-brand-muted"> · {offNote}</span>}
        </div>
      )}
      {onRetry && <LoadRetry onRetry={onRetry} />}
    </BrandCard>
  );
}
