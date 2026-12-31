"use client";

import { useCallback, useMemo, useState } from "react";
import {
  calculateAcquisitionTax,
  DEFAULT_AREA_M2,
  type AcquisitionHouses,
  type AcquisitionInput,
  type AcquisitionPropertyType,
} from "@/lib/acquisition-tax";
import AcquisitionInputs from "./AcquisitionInputs";
import AcquisitionResultCard from "./AcquisitionResultCard";

/**
 * 취득세 계산기 컨테이너.
 * 생애최초 비활성 사유: 법인(우선순위 1) > 오피스텔(2) > 12억 초과(3) > 다주택(4).
 */
export default function AcquisitionCalculator() {
  const [propertyType, setPropertyType] = useState<AcquisitionPropertyType>("house");
  const [isCorporation, setIsCorporation] = useState(false);
  const [houses, setHouses] = useState<AcquisitionHouses>(1);
  const [isRegulatedArea, setIsRegulatedArea] = useState(false);
  const [isFirstTime, setIsFirstTime] = useState(false);
  const [areaM2, setAreaM2] = useState<number>(DEFAULT_AREA_M2);
  const [isNonUrbanEupMyeon, setIsNonUrbanEupMyeon] = useState(false);
  const [amountManwon, setAmountManwon] = useState(0);

  const amountWon = amountManwon * 10_000;

  const firstTimeDisabledReason: string | null =
    isCorporation
      ? "법인은 생애최초 감면 대상이 아닙니다"
      : propertyType === "officetel-commercial"
        ? "오피스텔·상가는 생애최초 감면 대상이 아닙니다"
        : amountWon > 1_200_000_000
          ? "12억 초과 매물은 생애최초 감면 대상이 아닙니다"
          : houses >= 2
            ? "다주택자는 생애최초 감면 대상이 아닙니다"
            : null;

  // 집 수·조정대상지역은 손대지 않는다 — 개인으로 되돌리면 앞의 값 그대로
  const handleIsCorporationChange = (next: boolean) => {
    setIsCorporation(next);
    if (next) setIsFirstTime(false);
  };

  const handleHousesChange = (next: AcquisitionHouses) => {
    setHouses(next);
    if (next >= 2) setIsFirstTime(false);
  };

  const handlePropertyTypeChange = (next: AcquisitionPropertyType) => {
    setPropertyType(next);
    if (next === "officetel-commercial") setIsFirstTime(false);
  };

  // 전체 초기화 — 모든 입력을 마운트 초기값으로 복원 (areaM2 는 DEFAULT_AREA_M2=84, 0 금지)
  const handleReset = useCallback(() => {
    setPropertyType("house");
    setIsCorporation(false);
    setHouses(1);
    setIsRegulatedArea(false);
    setIsFirstTime(false);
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
      isFirstTime: firstTimeDisabledReason ? false : isFirstTime,
      isCorporation,
      area_m2: areaM2,
      isNonUrbanEupMyeon,
    };
    return calculateAcquisitionTax(input);
  }, [amountWon, propertyType, houses, isRegulatedArea, isFirstTime, isCorporation, areaM2, isNonUrbanEupMyeon, firstTimeDisabledReason]);

  return (
    <div className="space-y-4">
      <AcquisitionInputs
        propertyType={propertyType}
        isCorporation={isCorporation}
        houses={houses}
        isRegulatedArea={isRegulatedArea}
        isFirstTime={isFirstTime}
        areaM2={areaM2}
        isNonUrbanEupMyeon={isNonUrbanEupMyeon}
        amountManwon={amountManwon}
        firstTimeDisabledReason={firstTimeDisabledReason}
        onPropertyTypeChange={handlePropertyTypeChange}
        onIsCorporationChange={handleIsCorporationChange}
        onHousesChange={handleHousesChange}
        onIsRegulatedAreaChange={setIsRegulatedArea}
        onIsFirstTimeChange={setIsFirstTime}
        onAreaM2Change={setAreaM2}
        onIsNonUrbanEupMyeonChange={setIsNonUrbanEupMyeon}
        onAmountChange={setAmountManwon}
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
      <AcquisitionResultCard result={result} />
    </div>
  );
}
