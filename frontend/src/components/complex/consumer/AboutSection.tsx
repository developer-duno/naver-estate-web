import type { KaptInfo } from "@/types";
import BrandCard from "@/components/brand/BrandCard";
import { formatCostMonth } from "@/lib/kapt-format";
import { cityRoadAddress, kaptFact, telText } from "./consumer-format";

type Kapt = KaptInfo | null | undefined;
type Floor = number | null | undefined;

/** 우리 단지 기록의 최고층과 이만큼 넘게 다르면 어느 쪽이 맞는지 몰라 층을 비운다 — 실측(12-27) 견줄 수 있는 9,729곳 가운데 5곳(예: 50층과 5층) */
const FLOOR_GAP = 2;

/** 두 최고층 기록이 어긋나나 — 「최근 거래」 건물 그림의 꼭대기도 같은 판정을 쓴다(세션 600) */
export const floorsDisagree = (a: Floor, b: Floor): boolean => !!a && !!b && Math.abs(a - b) > FLOOR_GAP;

/**
 * 믿을 수 있는 K-apt 최고층(없으면 null) — 건물 그림도 같이 쓴다.
 * 1층은 안 채운 기본값이다: 실측(12-27) 1층이라 적힌 318곳 가운데 277곳이 우리 자료로는 3층 이상, 39곳은 모름 · 100층 넘게 적힌 곳(4곳)도 잘못 적은 값이다
 */
export function kaptTopFloor(kapt: Kapt): number | null {
  const top = kapt?.top_floor;
  return top && top > 1 && top <= 100 ? top : null;
}

/** 새 다섯 칸 — 이 가운데 하나라도 있어야 상자를 그린다(복도는 전부터 있던 칸이라 세지 않는다) */
function basisFacts(kapt: KaptInfo, highFloor: Floor) {
  const top = kaptTopFloor(kapt);
  return {
    builder: kaptFact(kapt.builder),
    heat: kaptFact(kapt.heat_type),
    floor: top && !floorsDisagree(top, highFloor) ? `${top}층` : null,
    tel: kapt.office_tel?.trim() ? telText(kapt.office_tel) : null,
    road: kapt.road_address?.trim() ? cityRoadAddress(kapt.road_address) : null,
  };
}

/**
 * 「이 단지는」 상자를 그리나 — 받는 중·실패(undefined)·K-apt 에 없는 단지(null)·새 다섯 칸이 모두 빈 단지면 안 그린다.
 * 격자 행 수가 상자 유무에 따라 달라 부모(ConsumerComplexView)도 이 판정을 쓴다(hasJeonseCard 와 같은 방식).
 */
export function hasAboutCard(kapt: Kapt, highFloor?: Floor): kapt is KaptInfo {
  return !!kapt && Object.values(basisFacts(kapt, highFloor)).some(Boolean);
}

/** 합계 ÷ 세대수와 한 달 관리비, 보이는 개별 사용료와 실제 값이 이만큼(원) 넘게 다르면 안 그린다 */
const COST_GAP_WON = 1_000;
/** 공용 + 개별이 합계와 이 비율 넘게 다르면 안 그린다 */
const COST_SUM_GAP = 0.01;

/**
 * 한 세대로 나눈 관리비 — 단지 전체 금액 ÷ 세대수(세션 583, 접힌 채 시작).
 * 한 화면에 어긋난 두 숫자가 나오지 않게, 값이 하나라도 없거나 서로 안 맞는 단지는 그리지 않는다.
 * 합계 = 「한눈에 보기」의 한 달 관리비와 같은 값(cost_per_household, backend/services/public_pages.py monthly_total).
 * 개별 = 보이는 합계 − 보이는 공용 — 셋을 따로 반올림하면 네 곳 중 한 곳꼴로 두 줄의 합이 합계와 0.1만원 어긋난다.
 */
function CostDetails({ kapt }: { kapt: KaptInfo }) {
  const n = kapt.household_count ?? 0;
  const month = formatCostMonth(kapt.cost_month);
  const { total_cost: totalCost, common_cost: commonCost, individual_cost: individualCost, cost_per_household: perHome } = kapt;
  if (!(n > 0) || !month || totalCost == null || commonCost == null || individualCost == null || perHome == null) return null;
  if (Math.abs(totalCost / n - perHome) > COST_GAP_WON) return null;
  if (Math.abs(commonCost + individualCost - totalCost) > totalCost * COST_SUM_GAP) return null;
  // 셈은 천 원(= 0.1만원) 단위 정수로 — 소수끼리 빼면 15.100000000000001 같은 값이 나온다
  const total = Math.round(perHome / 1000);
  const common = Math.round(commonCost / n / 1000);
  const individual = total - common;
  if (total <= 0 || common <= 0 || individual <= 0) return null;
  if (Math.abs(individual * 1000 - individualCost / n) > COST_GAP_WON) return null;
  const man = (thousands: number) => `${(thousands / 10).toLocaleString()}만원`;
  const rows = [
    { label: "공용 관리비", note: "경비·청소·승강기처럼 함께 쓰는 돈", value: man(common) },
    { label: "개별 사용료", note: "난방·온수·전기·수도처럼 집마다 쓰는 돈", value: man(individual) },
    { label: "합계", note: `${n.toLocaleString()}세대 평균`, value: man(total) },
  ];
  return (
    // 종이에는 펼친 것만, 접힘 표시(세모) 없이
    <details className="rounded-[10px] bg-brand-bg print:[&:not([open])]:hidden" data-testid="consumer-cost-details">
      <summary className="cursor-pointer print:list-none px-3 py-2.5 text-sm font-bold text-brand-navy">한 달 관리비 자세히 보기</summary>
      <dl className="px-3 pb-2 divide-y divide-white">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="text-sm text-brand-navy">
              {r.label} <span className="block text-xs text-brand-muted">{r.note}</span>
            </dt>
            <dd className="shrink-0 text-sm font-bold text-brand-navy">{r.value}</dd>
          </div>
        ))}
      </dl>
      <p className="px-3 pb-3 text-xs text-brand-muted">{month} · 한 세대 평균이라 집마다 다릅니다</p>
    </details>
  );
}

/** 이 단지는(세션 583) — K-apt 기본정보 여섯 가지. 값이 없는 칸은 그리지 않는다 */
export default function AboutSection({ kapt, highFloor }: { kapt: Kapt; highFloor?: Floor }) {
  if (!hasAboutCard(kapt, highFloor)) return null;
  const { builder, heat, floor, tel, road } = basisFacts(kapt, highFloor);
  const facts = [
    { label: "시공사", value: builder },
    { label: "난방", value: heat },
    { label: "복도", value: kaptFact(kapt.corridor_type) },
    { label: "가장 높은 층", value: floor },
    { label: "관리사무소", value: tel },
    { label: "도로명 주소", value: road },
  ].filter((f) => f.value);

  return (
    <BrandCard className="p-4 sm:p-5 space-y-3" aria-labelledby="consumer-about">
      <h2 id="consumer-about" className="text-[15px] font-black text-brand-navy">이 단지는</h2>
      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2" data-testid="consumer-about-facts">
        {facts.map((f, i) => (
          <div
            key={f.label}
            // 칸이 홀수면 휴대폰 두 칸 줄에서 마지막 칸을 두 칸 폭으로(ComplexGlance 와 같은 방식)
            className={`bg-brand-bg rounded-[10px] p-2.5${i === facts.length - 1 && facts.length % 2 === 1 ? " col-span-2 sm:col-span-1" : ""}`}
          >
            <dt className="text-xs text-brand-muted">{f.label}</dt>
            <dd className="text-sm font-bold text-brand-navy">{f.value}</dd>
          </div>
        ))}
      </dl>
      <CostDetails kapt={kapt} />
      <p className="text-xs text-brand-muted">출처: K-apt(공동주택관리정보시스템)</p>
    </BrandCard>
  );
}
