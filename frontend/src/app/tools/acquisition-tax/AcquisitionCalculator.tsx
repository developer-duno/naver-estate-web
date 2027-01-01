"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import {
  calculateAcquisitionTax,
  DEFAULT_AREA_M2,
  type AcquisitionHouses,
  type AcquisitionInput,
  type AcquisitionPropertyType,
  type FirstHomeChoice,
} from "@/lib/acquisition-tax";
import type { LawChangePhase } from "@/lib/law-change";
import AcquisitionInputs from "./AcquisitionInputs";
import AcquisitionResultCard from "./AcquisitionResultCard";
import { firstHome2027 } from "./law-changes";

/**
 * 「작은 빌라·오피스텔」 300만원에 들 수 있는 값과 면적인가 (지방세특례제한법 제36조의3 제1항 제1호).
 * 수도권인지는 모르므로 넓은 쪽(6억원)으로 가르고, 3억원 기준은 도움말이 말한다.
 */
const canBeSmallHome = (amountManwon: number, areaM2: number) => amountManwon <= 60_000 && areaM2 <= 60;

/**
 * 취득세 계산기 컨테이너.
 * 생애최초 비활성 사유: 법인(우선순위 1) > 상가(2) > 12억 초과(3) > 다주택(4).
 * lawPhase = 생애최초 개정 알림의 단계 — 서버가 오늘 날짜로 정해 넘긴다.
 */
export default function AcquisitionCalculator({ lawPhase }: { lawPhase: LawChangePhase }) {
  const [propertyType, setPropertyType] = useState<AcquisitionPropertyType>("house");
  const [isCorporation, setIsCorporation] = useState(false);
  const [houses, setHouses] = useState<AcquisitionHouses>(1);
  const [isRegulatedArea, setIsRegulatedArea] = useState(false);
  const [firstHome, setFirstHome] = useState<FirstHomeChoice>("none");
  // 300만원 체크를 「작은 집」일 때 켰나 — 켤 때마다 새로 적고, 켜져 있는 동안만 쓴다
  const checkedOnSmall = useRef(false);
  const [areaM2, setAreaM2] = useState<number>(DEFAULT_AREA_M2);
  const [isNonUrbanEupMyeon, setIsNonUrbanEupMyeon] = useState(false);
  const [amountManwon, setAmountManwon] = useState(0);

  const amountWon = amountManwon * 10_000;
  const smallHome = canBeSmallHome(amountManwon, areaM2);
  const lawTag = lawPhase === "off" ? null : firstHome2027.tagLabel;

  const firstTimeDisabledReason: string | null =
    isCorporation
      ? "법인은 생애최초 감면 대상이 아닙니다"
      : propertyType === "commercial"
        ? "상가는 생애최초 감면 대상이 아닙니다"
        : amountWon > 1_200_000_000
          ? "12억 초과 매물은 생애최초 감면 대상이 아닙니다"
          : houses >= 2
            ? "이미 집이 있으면 생애최초 감면 대상이 아닙니다. 예외는 아래 「자주 묻는 것」에 있습니다."
            : null;

  // 집 수·조정대상지역은 손대지 않는다 — 개인으로 되돌리면 앞의 값 그대로
  const handleIsCorporationChange = (next: boolean) => {
    setIsCorporation(next);
    if (next) setFirstHome("none");
  };

  const handleHousesChange = (next: AcquisitionHouses) => {
    setHouses(next);
    if (next >= 2) setFirstHome("none");
  };

  const handlePropertyTypeChange = (next: AcquisitionPropertyType) => {
    setPropertyType(next);
    if (next === "commercial") setFirstHome("none");
  };

  const handleFirstHomeChange = (next: FirstHomeChoice) => {
    if (next === "over40-300") checkedOnSmall.current = smallHome;
    setFirstHome(next);
  };

  // 작은 집이라 켠 300만원 체크가 값·면적을 키운 뒤 「인구감소지역」 체크로 남지 않게 푼다.
  // 인구감소지역이라 켠 체크는 두고, 숫자를 고쳐 치는 도중(빈 칸·「9」)에 잠깐 작은 집이 돼도 풀지 않는다
  const handleSizeChange = (nextManwon: number, nextArea: number) => {
    setAmountManwon(nextManwon);
    setAreaM2(nextArea);
    if (checkedOnSmall.current && smallHome && !canBeSmallHome(nextManwon, nextArea)) setFirstHome((prev) => (prev === "over40-300" ? "over40" : prev));
  };

  // 전체 초기화 — 모든 입력을 마운트 초기값으로 복원 (areaM2 는 DEFAULT_AREA_M2=84, 0 금지)
  const handleReset = useCallback(() => {
    setPropertyType("house");
    setIsCorporation(false);
    setHouses(1);
    setIsRegulatedArea(false);
    setFirstHome("none");
    setAreaM2(DEFAULT_AREA_M2);
    setIsNonUrbanEupMyeon(false);
    setAmountManwon(0);
  }, []);

  const result = useMemo(() => {
    const input: AcquisitionInput = {
      amountWon,
      propertyType,
      houses,
      isRegulatedArea,
      firstHome: firstTimeDisabledReason ? "none" : firstHome,
      isCorporation,
      area_m2: areaM2,
      isNonUrbanEupMyeon,
    };
    return calculateAcquisitionTax(input);
  }, [amountWon, propertyType, houses, isRegulatedArea, firstHome, isCorporation, areaM2, isNonUrbanEupMyeon, firstTimeDisabledReason]);

  return (
    <div className="space-y-4">
      <AcquisitionInputs
        propertyType={propertyType}
        isCorporation={isCorporation}
        houses={houses}
        isRegulatedArea={isRegulatedArea}
        firstHome={firstHome}
        smallHome={smallHome}
        lawTag={lawTag}
        areaM2={areaM2}
        isNonUrbanEupMyeon={isNonUrbanEupMyeon}
        amountManwon={amountManwon}
        firstTimeDisabledReason={firstTimeDisabledReason}
        onPropertyTypeChange={handlePropertyTypeChange}
        onIsCorporationChange={handleIsCorporationChange}
        onHousesChange={handleHousesChange}
        onIsRegulatedAreaChange={setIsRegulatedArea}
        onFirstHomeChange={handleFirstHomeChange}
        onAreaM2Change={(v) => handleSizeChange(amountManwon, v)}
        onIsNonUrbanEupMyeonChange={setIsNonUrbanEupMyeon}
        onAmountChange={(v) => handleSizeChange(v, areaM2)}
      />
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleReset}
          className="rounded-md border border-pink-300 bg-pink-50 px-3 py-1 text-xs font-medium text-pink-700 hover:bg-pink-100"
        >
          초기화
        </button>
      </div>
      <AcquisitionResultCard result={result} lawTag={lawTag} lawPhase={lawPhase} />
    </div>
  );
}
