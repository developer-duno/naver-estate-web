"use client";

import dynamic from "next/dynamic";
import type { MbApartment, MbPrice } from "@/types";
import { formatKoreanPrice, formatYearMonth, freshness } from "@/lib/format";
import { displayUnits, normalizePp } from "@/lib/mb-format";
import { formatHouseType } from "@/lib/mb-house-type";
import { isUnsoldHidden, unsoldListAuthority } from "@/lib/mb-unsold-hidden";
import { MbBundleUnitsTag } from "./MbBundleUnitsTag";
import {
  BASIS,
  finiteOrNull,
  jeonseRateBasis,
  maxFloorBasis,
  positiveOrNull,
  unitsBasis,
} from "./basis-text";

const MbTradeStatsCharts = dynamic(() => import("./MbTradeStatsCharts"), { ssr: false });

interface SectionProps {
  apartment: MbApartment;
}

/** 값(굵게) + 기준·출처 한 줄(작은 회색 글, 값이 있을 때만) — 세션 472 막대·등급 라벨 대체 */
function InfoRow({ label, value, basis }: { label: string; value: React.ReactNode; basis?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="text-sm font-medium text-gray-900">{value ?? "-"}</dd>
      {basis && value != null && <dd className="text-xs font-normal leading-snug text-gray-500">{basis}</dd>}
    </div>
  );
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white rounded-lg shadow-sm border p-4 md:p-6">
      <h3 className="text-base font-bold text-gray-800 mb-4 pb-2 border-b border-gray-200">{title}</h3>
      {children}
    </section>
  );
}

/** 개요 — 기본정보 + 시공사 */
export function OverviewSection({ apartment: a }: SectionProps) {
  const b = a.builder_info;
  const units = displayUnits(a);
  const maxFloor = finiteOrNull(a.max_floor);
  const parking = finiteOrNull(a.parking_ratio);
  const far = positiveOrNull(a.floor_area_ratio);
  const coverage = finiteOrNull(a.building_coverage_ratio);
  const exclusive = positiveOrNull(a.exclusive_ratio);
  const maintenance = finiteOrNull(a.avg_maintenance_cost);
  return (
    <SectionCard title="개요">
      <dl className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <InfoRow label="단지명" value={a.name} />
        <InfoRow label="주소" value={a.address ?? a.road_address} />
        <InfoRow label="지역" value={`${a.region} ${a.gu ?? ""} ${a.dong ?? ""}`.trim()} />
        <InfoRow
          label="세대수"
          value={
            units != null ? (
              <>
                {`${units.toLocaleString()}세대`}
                <MbBundleUnitsTag apartment={a} below />
              </>
            ) : undefined
          }
          basis={units != null ? unitsBasis(units) : undefined}
        />
        <InfoRow label="완공" value={formatYearMonth(a.completion)} />
        <InfoRow label="준공연도(네이버)" value={a.naver_build_year != null ? `${a.naver_build_year}년` : undefined} />
        <InfoRow label="난방" value={a.heating} />
        <InfoRow label="난방연료" value={a.heat_fuel} />
        <InfoRow label="복도구조" value={a.corridor_type} />
        <InfoRow label="주향" value={a.primary_direction} />
        <InfoRow label="조망" value={a.view} />
        <InfoRow
          label="최고층"
          value={maxFloor != null ? `${maxFloor}층` : undefined}
          basis={maxFloor != null ? maxFloorBasis(maxFloor) : undefined}
        />
        <InfoRow label="세대당 주차" value={parking != null ? `${parking.toFixed(2)}대` : undefined} basis={BASIS.parking} />
        <InfoRow label="용적률" value={far != null ? `${far.toFixed(0)}%` : undefined} basis={BASIS.floorAreaRatio} />
        <InfoRow label="건폐율" value={coverage != null ? `${coverage.toFixed(1)}%` : undefined} basis={BASIS.coverage} />
        <InfoRow label="전용률" value={exclusive != null ? `${exclusive.toFixed(1)}%` : undefined} basis={BASIS.exclusiveRatio} />
        <InfoRow
          label="관리비"
          value={maintenance != null ? `${maintenance.toLocaleString()}만원` : undefined}
          basis={BASIS.maintenance}
        />
        <InfoRow label="규제지역" value={a.is_regulated ? "예" : a.is_regulated === false ? "아니오" : undefined} />
        <InfoRow label="시공사" value={a.builder} />
        {b && (
          <>
            <InfoRow label="부채비율" value={b.debt_ratio != null ? `${b.debt_ratio}%` : undefined} />
            <InfoRow label="신용등급" value={b.credit_grade} />
            <InfoRow label="HUG 보증" value={b.hug_guarantee ? "가능" : b.hug_guarantee === false ? "불가" : undefined} />
            <InfoRow label="시공사 정보 갱신" value={freshness(b.updated_at)} />
          </>
        )}
        {/* 네이버 인근 시세·전세가율은 뺐다 — 구 단위 값이라 이 단지 값으로 오해된다(세션 471 · 미분양 사장님 결정 10-17) */}
        <InfoRow label="네이버 매물 수" value={a.naver_sell_count != null ? `${a.naver_sell_count}건` : undefined} />
        <InfoRow label="등록" value={a.created_at ? new Date(a.created_at).toLocaleDateString("ko-KR") : undefined} />
      </dl>
    </SectionCard>
  );
}

/** 분양 정보 — 혜택 + 분양가 */
export function PresaleSection({ apartment: a }: SectionProps) {
  const prices = a.prices;
  const unsoldRate = finiteOrNull(a.unsold_rate);
  const unsoldHidden = isUnsoldHidden(a);
  return (
    <SectionCard title="분양 정보">
      <dl className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-4">
        <InfoRow label="분양 최저가" value={a.presale_min_price != null ? formatKoreanPrice(a.presale_min_price) : undefined} />
        <InfoRow label="분양 최고가" value={a.presale_max_price != null ? formatKoreanPrice(a.presale_max_price) : undefined} />
        <InfoRow label="평당가" value={normalizePp(a.presale_pp) != null ? formatKoreanPrice(a.presale_pp!) : undefined} />
        <InfoRow label="분양유형" value={a.presale_type} />
        <InfoRow label="분양단계" value={a.presale_stage} />
        <InfoRow label="입주시기" value={a.presale_move_in} />
        <InfoRow label="할인율" value={a.discount_pct != null ? `${a.discount_pct}%` : undefined} />
        {/* 낼 수가 없으면(비공개도 아님) 줄표 대신 줄째 숨긴다 (세션 596) */}
        {(unsoldRate != null || unsoldHidden) && (
          <InfoRow
            label="미분양률"
            value={unsoldRate != null ? `${unsoldRate.toFixed(1)}%` : undefined}
            basis={BASIS.unsoldRate}
          />
        )}
        {(a.unsold != null || unsoldHidden) && (
          <InfoRow
            label="미분양 세대수"
            value={a.unsold != null ? `${a.unsold.toLocaleString()}세대` : `비공개(${unsoldListAuthority(a.region)})`}
          />
        )}
        <InfoRow label="발코니 무상" value={a.balcony_free ? "O" : a.balcony_free === false ? "X" : undefined} />
        <InfoRow label="옵션 무상" value={a.option_free ? "O" : a.option_free === false ? "X" : undefined} />
        <InfoRow label="캐시백" value={a.cashback != null ? formatKoreanPrice(a.cashback) : undefined} />
        <InfoRow label="청약 경쟁률" value={a.competition_rate != null ? `${a.competition_rate.toLocaleString()}:1` : undefined} />
        <InfoRow label="청약 신청자" value={a.competition_applicants != null ? `${a.competition_applicants.toLocaleString()}명` : undefined} />
        <InfoRow label="청약 공급세대" value={a.competition_supply != null ? `${a.competition_supply.toLocaleString()}세대` : undefined} />
      </dl>

      {prices && prices.length > 0 ? (
        <div className="overflow-x-auto border rounded-md">
          {/* 열 6개가 전부 보이는 표라 최소 너비가 없으면 좁은 화면에서 셀이 눌려 머리글이 세로로
              한 글자씩 꺾인다(390px 실측). 최소 너비를 주면 넘치는 만큼 위 div 가 가로 스크롤한다. */}
          <table className="w-full min-w-140 text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="px-3 py-2 text-left text-gray-600">타입</th>
                <th className="px-3 py-2 text-right text-gray-600">전용면적</th>
                <th className="px-3 py-2 text-right text-gray-600">공급면적</th>
                <th className="px-3 py-2 text-right text-gray-600">분양가</th>
                <th className="px-3 py-2 text-right text-gray-600">평당가</th>
                <th className="px-3 py-2 text-right text-gray-600">세대수</th>
              </tr>
            </thead>
            <tbody>
              {prices.map((p: MbPrice) => (
                <tr key={p.id} className="border-b last:border-b-0">
                  <td className="px-3 py-1.5">{formatHouseType(p.house_type)}</td>
                  <td className="px-3 py-1.5 text-right">{p.area != null ? `${p.area}㎡` : "-"}</td>
                  <td className="px-3 py-1.5 text-right">{p.supply_area != null ? `${p.supply_area}㎡` : "-"}</td>
                  <td className="px-3 py-1.5 text-right font-medium">{p.price != null ? formatKoreanPrice(p.price) : "-"}</td>
                  <td className="px-3 py-1.5 text-right">{normalizePp(p.pp) != null ? formatKoreanPrice(p.pp!) : "-"}</td>
                  <td className="px-3 py-1.5 text-right">{p.supply_count ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {prices[0]?.recorded_at && (
            <p className="px-3 py-1.5 text-xs text-gray-400 border-t bg-gray-50">분양가 {freshness(prices[0].recorded_at)}</p>
          )}
        </div>
      ) : (
        <p className="text-sm text-gray-400">분양가 데이터가 없습니다.</p>
      )}
    </SectionCard>
  );
}

/** re-export — 기존 import 호환 유지 */
export { EnvironmentSection } from "./MbEnvironmentSection";

/** 거래 통계 */
export function TradeStatsSection({ apartment: a }: SectionProps) {
  const ts = a.trade_stats;
  if (!ts) {
    return (
      <SectionCard title="거래 통계">
        <p className="text-sm text-gray-400">거래 통계 데이터가 없습니다.</p>
      </SectionCard>
    );
  }

  const jeonseRate = finiteOrNull(ts.complex_jeonse_rate);
  const pir = positiveOrNull(ts.pir);
  const cancelRatio = finiteOrNull(ts.cancel_ratio_6m);

  return (
    <SectionCard title="거래 통계">
      <dl className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-4">
        <InfoRow label="인근 시세 중위값" value={ts.nearby_median != null ? formatKoreanPrice(ts.nearby_median) : undefined} />
        <InfoRow label="최근 6개월 거래" value={ts.recent_trades_6m != null ? `${ts.recent_trades_6m}건` : undefined} />
        {/* 단지 단위 값만 쓴다 — ts.jeonse_rate 는 구(區) 단위라 이 칸에 넣지 않는다 (세션 471) */}
        {/* 대표 평수 하나의 값(미분양 complex_jeonse_rate) — 평수별 표는 B27 */}
        <InfoRow
          label="전세율(이 단지 · 대표 평수)"
          value={jeonseRate != null ? `${jeonseRate.toFixed(1)}%` : undefined}
          basis={jeonseRateBasis(ts.complex_jeonse_n, ts.complex_sale_n)}
        />
        <InfoRow label="PIR" value={pir != null ? `${pir.toFixed(1)}배` : undefined} basis={BASIS.pir} />
        <InfoRow label="PSR" value={ts.psr != null ? ts.psr.toFixed(1) : undefined} />
        <InfoRow label="평균층" value={ts.avg_floor != null ? `${ts.avg_floor.toFixed(1)}층` : undefined} />
        <InfoRow label="층 범위" value={ts.floor_range} />
        <InfoRow
          label="6개월 취소율"
          value={cancelRatio != null ? `${cancelRatio.toFixed(1)}%` : undefined}
          basis={BASIS.cancelRatio}
        />
        <InfoRow label="통계 갱신" value={freshness(ts.updated_at)} />
      </dl>
      <MbTradeStatsCharts tradeStats={ts} />
    </SectionCard>
  );
}
