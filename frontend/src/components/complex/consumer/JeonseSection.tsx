"use client";

import { useId, useState } from "react";
import type { AreaRent, Complex, RentDeal } from "@/types";
import BrandCard from "@/components/brand/BrandCard";
import { formatKoreanPrice } from "@/lib/format";
import { percentRangeText } from "@/lib/range-price";
import { dateDot, hasRange, isOfficetel, priceRangeText, withParticle } from "./consumer-format";

/** 계약 목록 처음에 보이는 줄 수 — 나머지는 「계약 N건 모두 보기」로 펼친다 */
export const RENTS_PREVIEW = 4;

const RENT_SOURCE = "국토교통부 전월세 실거래가";

/**
 * 카드가 다루는 면적 — 위에서 고른 면적을 따른다. 6개월 매매 범위가 없는 면적은 손님이 눌러 골랐고(chosen) 전세 신고가 있을 때만 따른다
 * (사장님 결정 N24 · 세션 600 — 화면이 저절로 고른 대표 면적이면 신규가 가장 많은 면적부터).
 * upper = 위에서 고른 면적(매매 범위가 있을 때만) · options = 단추 후보([따르는 면적] + 매매 범위 없는 면적을 신규 많은 순)
 * base = 처음 면적(후보 첫째 → 신고가 있는 첫 면적 → 위 선택).
 */
function rentAreas(complex: Complex, selected: number | null, chosen: boolean) {
  const rents = complex.area_rents ?? [];
  const ranged = new Set((complex.area_prices ?? []).filter(hasRange).map((a) => a.area_m2));
  const upper = selected != null && ranged.has(selected) ? selected : null;
  const noSale = rents
    .filter((r) => r.new_count > 0 && !ranged.has(r.area_m2))
    .sort((a, b) => b.new_count - a.new_count)
    .map((r) => r.area_m2);
  const reported = chosen && rents.some((r) => r.area_m2 === selected && (r.new_count > 0 || r.deals.length > 0));
  const follow = upper ?? (reported ? selected : null);
  const options = follow != null ? [follow, ...noSale.filter((m2) => m2 !== follow)] : noSale;
  const base = options[0] ?? (rents.find((r) => r.deals.length > 0) ?? rents[0])?.area_m2 ?? selected;
  return { upper, options, base };
}

function hasRegion(complex: Complex): boolean {
  return complex.region_jeonse_ratio != null && !!complex.region_name;
}

/**
 * 전세 카드를 그리나 — 옛 서버 응답(area_rents 칸 없음)·오피스텔·보여 줄 것이 없는 단지면 안 그린다.
 * 격자 행 수가 카드 유무에 따라 달라 부모(ConsumerComplexView)도 이 판정을 쓴다 — 카드 안에서 고른 면적은 보지 않는다
 * (안에서 면적을 바꿔도 카드가 사라지거나 부모와 판정이 갈리지 않게).
 */
export function hasJeonseCard(complex: Complex, selected: number | null, chosen = false): boolean {
  if (complex.area_rents === undefined || isOfficetel(complex)) return false;
  const { options, base } = rentAreas(complex, selected, chosen);
  return hasRegion(complex) || complex.area_rents.some(
    (r) => (r.area_m2 === base || options.includes(r.area_m2)) && (r.new_count > 0 || r.deals.length > 0),
  );
}

/** 전세 가운데 값이 매매 최저 이상일 때 사실 한 줄(사장님 결정 「다」) — 낮으면 없음. 금액은 줄 가운데서 끊기지 않게 묶는다.
 *  「중개」는 거래 목록이 있을 때만 붙인다 — 목록이 비면 직거래가 섞였을 수 있다(consumer-format tradeCountText 와 같은 규칙).
 *  신고가 짝수 건이면 가운데 값에 반 만원이 나온다 — 높고 낮음은 원래 값으로 보고, 글자와 「같아요」는 만원으로 반올림한 값으로. */
function OverLine({ median, saleLow, brokered }: { median: number; saleLow: number; brokered: boolean }) {
  if (median < saleLow) return null;
  const shown = Math.round(median);
  const low = formatKoreanPrice(saleLow);
  const same = shown === saleLow;
  return (
    <p className="break-keep text-xs font-bold text-brand-orange-text" data-testid="consumer-jeonse-over">
      전세 가운데 값 <span className="whitespace-nowrap">{withParticle(formatKoreanPrice(shown), "이", "가")}</span> {brokered ? "중개 매매" : "매매"} 최저 거래{" "}
      <span className="whitespace-nowrap">{same ? withParticle(low, "과", "와") : `${low}보다`}</span> {same ? "같아요" : "높아요"}
    </p>
  );
}

const KIND_CLASS = {
  신규: "rounded bg-brand-navy px-1.5 py-0.5 text-white",
  갱신: "rounded bg-brand-line-soft px-1.5 py-0.5 text-brand-navy",
} as const;

/** 이 카드 안에서만 쓰는 면적 단추 — 크기·색은 위 카드 AreaChips(PriceRangeSection)와 같게 */
function RentAreaChips({ options, area, rents, onSelect }: {
  options: number[]; area: number | null; rents: AreaRent[]; onSelect: (area: number) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="전세 면적 고르기">
      {options.map((m2) => (
        <button
          key={m2}
          type="button"
          aria-pressed={m2 === area}
          onClick={() => onSelect(m2)}
          className={`h-8 px-3 rounded-full border text-xs transition-colors ${
            m2 === area
              ? "bg-brand-navy text-white border-brand-navy"
              : "bg-white text-brand-navy border-brand-line hover:border-brand-navy-line"
          }`}
        >
          {m2}㎡ · 신규 {rents.find((r) => r.area_m2 === m2)?.new_count ?? 0}건
        </button>
      ))}
    </div>
  );
}

/** 계약 목록 — 부모가 면적을 key 로 준다(면적이 바뀌면 접힌 채로 다시 시작) */
function RentDealTable({ deals }: { deals: RentDeal[] }) {
  const [expanded, setExpanded] = useState(false);
  const tableId = useId();
  const shown = expanded ? deals : deals.slice(0, RENTS_PREVIEW);
  return (
    <>
      <table id={tableId} className="w-full text-xs" data-testid="consumer-rents">
        <thead>
          <tr className="text-brand-muted text-left">
            <th className="py-1 font-medium">계약일</th>
            <th className="py-1 font-medium">층</th>
            <th className="py-1 font-medium">보증금</th>
            <th className="py-1 font-medium">구분</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((d, i) => (
            <tr key={`${d.date}-${d.deposit}-${i}`} className="border-t border-brand-line-soft">
              <td className="py-1">{dateDot(d.date) ?? "날짜 미상"}</td>
              <td className="py-1">{d.floor != null ? `${d.floor}층` : ""}</td>
              <td className="py-1">{formatKoreanPrice(d.deposit)}</td>
              <td className="py-1">
                {d.kind ? <span className={KIND_CLASS[d.kind]}>{d.kind}</span> : <span className="text-brand-muted">구분 없음</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {deals.length > RENTS_PREVIEW && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={tableId}
          onClick={() => setExpanded(!expanded)}
          className="no-print flex min-h-11 w-full items-center justify-center rounded-lg border border-brand-line text-sm font-bold text-brand-navy hover:bg-brand-bg"
          data-testid="consumer-rents-toggle"
        >
          {expanded ? "접기 ▴" : `계약 ${deals.length}건 모두 보기 ▾`}
        </button>
      )}
    </>
  );
}

/**
 * 전세는 얼마인가(세션 581) — 정부 전세 신고 최근 6개월. 위 「최근 거래」 카드에서 고른 면적을 따라 바뀌고,
 * 6개월 중개 매매가 없는 다른 면적은 이 카드 안 단추로도 고른다(이 카드만 바뀐다).
 * 보증금 범위·전세가율은 신규 계약만(BE area_rents) · 갱신과 구분 없음은 목록에만 보인다.
 * 신규가 없으면 이 단지 전세가율 없이 시군구 값만 보여 주고 까닭을 적는다(네이버 전세로 메우지 않는다).
 */
export default function JeonseSection({ complex, selected, chosen = false }: {
  complex: Complex;
  selected: number | null;
  /** 손님이 눌러 고른 면적인가 — 화면이 처음에 저절로 고른 면적이면 false */
  chosen?: boolean;
}) {
  // 카드 안에서 고른 면적 — 위 선택이 바뀌는 순간 지운다(A→안에서 C→위에서 B→A 면 A).
  // 저절로 골라져 있던 면적을 손님이 위에서 누르면 면적은 그대로이고 chosen 만 바뀐다 — 그때도 지우려고 둘을 함께 견준다
  const [picked, setPicked] = useState<number | null>(null);
  const upperChoice = `${selected}/${chosen}`;
  const [seenChoice, setSeenChoice] = useState(upperChoice);
  if (seenChoice !== upperChoice) {
    setSeenChoice(upperChoice);
    setPicked(null);
  }
  if (!hasJeonseCard(complex, selected, chosen)) return null;
  const rents = complex.area_rents ?? [];
  const { upper, options, base } = rentAreas(complex, selected, chosen);
  const area = picked != null && options.includes(picked) ? picked : base;
  const rent = rents.find((r) => r.area_m2 === area);
  const deals = rent?.deals ?? [];
  const newCount = rent?.new_count ?? 0;
  const rateText = percentRangeText(rent?.rate_min, rent?.rate_max, " ~ ");
  const period = complex.region_jeonse_period ? ` (${complex.region_jeonse_period})` : "";
  const region = hasRegion(complex) ? { name: `${complex.region_name} 아파트`, value: `${complex.region_jeonse_ratio}%` } : null;

  // 이 단지 전세가율이 없는 까닭 — 신규가 없거나, 신규는 있는데 견줄 같은 면적 매매(중개거래)가 없거나
  const noNew = newCount === 0;
  const elsewhereNew = rents.some((r) => r.new_count > 0);
  // 「확인된」 = 신고는 있는데 지번·이름이 달라 이 단지에 못 붙인 것이 있을 수 있다(세션 581 검사 — 표본 14시군구 신규 신고의 8.8%). 「없다」고 단정하지 않는다
  // 구분이 비어 있는 신고는 신규일 수도 있다 — 그런 신고가 있으면 「신규로 적힌」 신고가 없다고만 말한다
  const hasUnknown = (elsewhereNew ? [rent] : rents).some((r) => (r?.unknown_count ?? 0) > 0);
  const noNewText = `${elsewhereNew ? `전용 ${area}㎡로` : "이 단지로"} 확인된 최근 6개월 ${hasUnknown ? "신규로 적힌" : "신규"} 전세 신고가 없${region ? "어 지역 값만 보여요." : "어요."}`;
  const hasTrades = (complex.area_prices?.find((a) => a.area_m2 === area)?.trades ?? []).length > 0;
  const noSaleText = `최근 6개월 같은 면적 매매 ${hasTrades ? "거래가 직거래뿐이라" : "거래가 없어"} 이 단지 전세가율은 계산하지 않았어요`;
  // 「신고가 없다」의 근거도 국토교통부 자료라 전세 신고 출처는 늘 적는다
  const source = region ? `${RENT_SOURCE} · 지역 값은 한국부동산원` : RENT_SOURCE;

  return (
    <BrandCard className="p-4 sm:p-5 space-y-3" aria-labelledby="consumer-jeonse">
      <h2 id="consumer-jeonse" className="text-[15px] font-black text-brand-navy">전세는 얼마인가</h2>
      {options.length > 1 && (
        <div className="space-y-1.5">
          {upper != null && <p className="text-xs text-brand-muted">최근 6개월 중개 매매가 없는 면적의 전세도 볼 수 있어요</p>}
          <RentAreaChips options={options} area={area} rents={rents} onSelect={setPicked} />
        </div>
      )}
      {rent && (
        <div data-testid="consumer-jeonse-deposit">
          <p className="text-xs text-brand-muted">전용 {area}㎡ · 최근 6개월 신규 전세 {newCount}건</p>
          {rent.deposit_min != null && rent.deposit_max != null && (
            // 금액 하나 안("2억 / 2,000만")에서 줄이 갈리지 않게 억 뒤 띄어쓰기만 붙인다
            <p className="text-[22px] font-black leading-tight text-brand-navy">
              {priceRangeText(rent.deposit_min, rent.deposit_max, true).replace(/억 (?=\d)/g, "억\u00a0")}
            </p>
          )}
        </div>
      )}
      {(rateText || region || !noNew) && (
        <div className="bg-brand-bg rounded-[10px] p-2.5 space-y-0.5" data-testid="consumer-jeonse-box">
          {rent && rateText ? (
            <>
              <p className="text-xs text-brand-muted">전세가율 · {hasTrades ? "중개 매매" : "매매"} {rent.sale_count}건과 비교</p>
              <p className="text-[22px] font-black leading-tight text-brand-navy">{rateText}</p>
              {rent.deposit_median != null && rent.sale_low != null && (
                <OverLine median={rent.deposit_median} saleLow={rent.sale_low} brokered={hasTrades} />
              )}
              {region && <p className="text-xs text-brand-muted">{region.name} {region.value}{period}</p>}
            </>
          ) : (
            <>
              {region && (
                <>
                  <p className="text-xs text-brand-muted">{region.name} 전세가율{period}</p>
                  <p className="text-[22px] font-black leading-tight text-brand-navy">{region.value}</p>
                </>
              )}
              {!noNew && <p className="break-keep text-xs text-brand-muted">{noSaleText}</p>}
            </>
          )}
        </div>
      )}
      {deals.length > 0 && <RentDealTable key={area} deals={deals} />}
      <p className="break-keep text-xs text-brand-muted" data-testid="consumer-jeonse-note">
        {noNew ? noNewText : "전세가율은 신규 계약만으로 계산해요. 갱신 계약은 목록에만 보여요."} 출처: {source}
      </p>
    </BrandCard>
  );
}
