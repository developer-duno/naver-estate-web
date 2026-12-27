import type { KaptInfo } from "@/types";
import BrandCard from "@/components/brand/BrandCard";
import { cityRoadAddress, kaptFact, telText } from "./consumer-format";

type Kapt = KaptInfo | null | undefined;

/** 새 다섯 칸 — 이 가운데 하나라도 있어야 상자를 그린다(복도는 전부터 있던 칸이라 세지 않는다) */
function basisFacts(kapt: KaptInfo) {
  return {
    builder: kaptFact(kapt.builder),
    heat: kaptFact(kapt.heat_type),
    // 1층은 안 채운 기본값이다 — 실측(12-27) 1층이라 적힌 11곳이 모두 우리 자료로는 3층 이상이거나 모름 · 100층 넘게 적힌 둘은 실제 17·18층이다
    floor: kapt.top_floor && kapt.top_floor > 1 && kapt.top_floor <= 100 ? `${kapt.top_floor}층` : null,
    tel: kapt.office_tel?.trim() ? telText(kapt.office_tel) : null,
    road: kapt.road_address?.trim() ? cityRoadAddress(kapt.road_address) : null,
  };
}

/**
 * 「이 단지는」 상자를 그리나 — 받는 중·실패(undefined)·K-apt 에 없는 단지(null)·새 다섯 칸이 모두 빈 단지면 안 그린다.
 * 격자 행 수가 상자 유무에 따라 달라 부모(ConsumerComplexView)도 이 판정을 쓴다(hasJeonseCard 와 같은 방식).
 */
export function hasAboutCard(kapt: Kapt): kapt is KaptInfo {
  return !!kapt && Object.values(basisFacts(kapt)).some(Boolean);
}

/** 이 단지는(세션 583) — K-apt 기본정보 여섯 가지. 값이 없는 칸은 그리지 않는다 */
export default function AboutSection({ kapt }: { kapt: Kapt }) {
  if (!hasAboutCard(kapt)) return null;
  const { builder, heat, floor, tel, road } = basisFacts(kapt);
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
      <p className="text-xs text-brand-muted">출처: K-apt(공동주택관리정보시스템)</p>
    </BrandCard>
  );
}
