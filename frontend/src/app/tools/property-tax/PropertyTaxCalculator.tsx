"use client";

import { useCallback, useMemo, useState } from "react";
import { calculatePropertyTax } from "@/lib/property-tax";
import { validateAmount } from "@/lib/brokerage";
import type { PropertyTaxInput, CorporationGeneralRateCategory, SpecialHousesInput, SpecialHousesRateApplyInput, PropertyTaxNoticeKey, HoldPeriodSpecialMode } from "@/lib/property-tax-types";
import PropertyTaxInputs from "./PropertyTaxInputs";
import PropertyTaxResultCard from "./PropertyTaxResultCard";
import PropertyTaxComplexPicker from "./PropertyTaxComplexPicker";
import PropertyTaxHomeRows from "./PropertyTaxHomeRows";
import { EMPTY_HOME_ROW, isPrevYearSingleRateVisible, toPropertyTaxHome, type HomeRow } from "./home-rows";
import { isCoOwnerFieldVisible, type CoOwnerType } from "./PropertyTaxAdvancedFields";

export default function PropertyTaxCalculator() {
  // 세션 569: 집마다 한 줄. 집 1(rows[0]) = 1주택 화면의 공시가격·지분·작년 값 칸이라 1채 ↔ 2채를 오가도 이어진다.
  // 주택 수를 줄여도 뒤 줄은 지우지 않는다(다시 늘리면 살아 있게) — 계산과 화면에는 visibleRows 만 쓴다.
  const [rows, setRows] = useState<HomeRow[]>([EMPTY_HOME_ROW]);
  const [houses, setHouses] = useState<1 | 2 | 3>(1);
  const visibleRows = useMemo(() => (houses === 3 ? rows : rows.slice(0, houses)), [rows, houses]);
  const { publishedManwon, ownershipPercent, prevYearPublishedManwon, prevYearPropertyTaxManwon, prevYearSingleRate } = rows[0];
  const [isSingleHouseEligible, setIsSingleHouseEligible] = useState(false);
  const [ageYears, setAgeYears] = useState(0);
  const [holdYears, setHoldYears] = useState(0);
  // 세션 535: 함께 가진 사람 — 처음 값 = 같은 세대(사장님 결정 12-01 · 세금을 적게 잡지 않는 쪽)
  const [coOwnerType, setCoOwnerType] = useState<CoOwnerType>("same-household");
  const [isCorporation, setIsCorporation] = useState(false);
  const [isSpouseJointSingleHouse, setIsSpouseJointSingleHouse] = useState(false);
  const [corporationGeneralRateCategory, setCorporationGeneralRateCategory] =
    useState<CorporationGeneralRateCategory | "">("");
  // 5종 특례주택 (PDF #12, 세션 112) — 카테고리별 { count, publishedAverage } 저장
  const [specialHouses, setSpecialHouses] = useState<SpecialHousesInput>({});
  // PDF #13 4종 세율 특례주택 (세션 113) — 카테고리별 { count } 저장 (publishedAverage 미보유)
  const [specialHousesRateApply, setSpecialHousesRateApply] = useState<SpecialHousesRateApplyInput>({});
  // PDF #15 향교·종교단체 직접사용 토글 (세션 114) — 산식 무영향, 안내 4 카드만 push
  const [isReligiousSpecial, setIsReligiousSpecial] = useState(false);
  // PDF #16 보유기간 계산 특례 (세션 115) — 라디오 3상태 + 원래 취득연도, holdYears 자동 재계산
  const [holdPeriodSpecialMode, setHoldPeriodSpecialMode] = useState<HoldPeriodSpecialMode>("none");
  const [originalAcquisitionYear, setOriginalAcquisitionYear] = useState(0);

  const updateRow = useCallback((index: number, patch: Partial<HomeRow>) => {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }, []);
  const setPublishedManwon = (v: number) => updateRow(0, { publishedManwon: v });

  const handleHousesChange = (n: 1 | 2 | 3) => {
    setHouses(n);
    setRows((prev) => [...prev, ...Array.from({ length: Math.max(0, n - prev.length) }, () => EMPTY_HOME_ROW)]);
  };
  const handleAddRow = () => setRows((prev) => [...prev, EMPTY_HOME_ROW]); // 단추는 MAX_HOMES 까지만 보인다(PropertyTaxHomeRows)
  // 지우면 남은 줄 수가 주택 수가 된다(2채에서 지우면 1주택 화면). 안 보이던 뒤 줄은 함께 버린다 — 지운 순간 끼어들지 않게
  const handleRemoveRow = (index: number) => {
    const next = visibleRows.filter((_, i) => i !== index);
    setRows(next);
    setHouses(Math.min(3, next.length) as 1 | 2 | 3);
  };

  // 5종 특례주택 entry 갱신 핸들러 (카테고리 + 필드 + 값)
  const handleSpecialHouseEntryChange = useCallback((key: keyof SpecialHousesInput, field: "count" | "publishedAverage", value: number) => {
    setSpecialHouses((prev) => ({
      ...prev,
      // 앞의 값을 펼쳐 둔다 — 상속 줄의 within5Years 가 다른 칸을 고칠 때 사라지지 않게 (세션 604)
      [key]: { count: 0, publishedAverage: 0, ...prev[key], [field]: value },
    }));
  }, []);
  const handleInheritedWithin5YearsChange = useCallback((within5Years: boolean) => {
    setSpecialHouses((prev) => ({ ...prev, inherited: { count: 0, publishedAverage: 0, ...prev.inherited, within5Years } }));
  }, []);

  // PDF #13 4종 entry 갱신 핸들러 (count만)
  const handleRateApplyEntryChange = useCallback((key: keyof SpecialHousesRateApplyInput, count: number) => {
    setSpecialHousesRateApply((prev) => ({ ...prev, [key]: { count } }));
  }, []);

  // 세션 549 B53: 1주택 체크를 풀면 부부 특례 체크도 같이 끈다(화면 체크 상태 = 계산). 다시 체크해도 특례는 저절로 안 켜짐
  const handleIsSingleHouseEligibleChange = (v: boolean) => {
    setIsSingleHouseEligible(v);
    if (!v) setIsSpouseJointSingleHouse(false);
  };

  // 부부 토글 켤 때 ownershipPercent 자동 0 리셋 (1인 합산 납세 → 지분 % 무의미, 화면 모순 차단)
  const handleIsSpouseJointSingleHouseChange = (v: boolean) => {
    setIsSpouseJointSingleHouse(v);
    if (v) updateRow(0, { ownershipPercent: 0 });
  };

  // 법인 토글 OFF 시 9종 카테고리 자동 reset (UI 가드 + normalize 자동 undefined 강제 이중 안전망, 세션 111)
  const handleIsCorporationChange = (v: boolean) => {
    setIsCorporation(v);
    if (!v) setCorporationGeneralRateCategory("");
  };

  // PDF #16 라디오 "신청 안 함" 선택 시 원래 취득연도 자동 reset (UX 가드, 세션 115)
  const handleHoldPeriodSpecialModeChange = (v: HoldPeriodSpecialMode) => {
    setHoldPeriodSpecialMode(v);
    if (v === "none") setOriginalAcquisitionYear(0);
  };

  // 전체 초기화 — 모든 입력을 마운트 초기값으로 복원 (부수효과 핸들러 경유 금지, raw setState 직접 세팅)
  const handleReset = useCallback(() => {
    setRows([EMPTY_HOME_ROW]);
    setHouses(1);
    setIsSingleHouseEligible(false);
    setAgeYears(0);
    setHoldYears(0);
    setCoOwnerType("same-household");
    setIsCorporation(false);
    setIsSpouseJointSingleHouse(false);
    setCorporationGeneralRateCategory("");
    setSpecialHouses({});
    setSpecialHousesRateApply({});
    setIsReligiousSpecial(false);
    setHoldPeriodSpecialMode("none");
    setOriginalAcquisitionYear(0);
  }, []);

  // 세션 568: 1주택 화면의 「작년엔 1주택 특례세율로 냈어요」 칸 — 올해도 특례세율 대상이면 안 보인다 (나머지 조건 = home-rows.ts)
  const prevYearSingleRateVisible = !(isSingleHouseEligible && houses === 1) && isPrevYearSingleRateVisible(rows[0], isCorporation);

  const result = useMemo(() => {
    // single 분기: 본인 단독 1세대1주택 OR 부부 공동명의 1주택 특례 모두 ageYears/holdYears 전달
    const single = (isSingleHouseEligible || isSpouseJointSingleHouse) && houses === 1;
    // PDF #16 보유기간 자동 재계산 (세션 115) — Transfer Calculator 답습 (let + if)
    let effectiveHoldYears = holdYears;
    if (holdPeriodSpecialMode !== "none" && originalAcquisitionYear > 0) {
      const computed = new Date().getFullYear() - originalAcquisitionYear;
      if (computed > 0) effectiveHoldYears = Math.max(holdYears, computed);
    }
    // 라디오만 켜고 연도 미입력 시 산식 input 의 mode 를 "none" 으로 정규화 (UX 명확)
    const normalizedMode: HoldPeriodSpecialMode = (holdPeriodSpecialMode !== "none" && originalAcquisitionYear > 0) ? holdPeriodSpecialMode : "none";
    const homes = visibleRows.map((row) => toPropertyTaxHome(row, isCorporation));
    const input: PropertyTaxInput = {
      // 1주택 = 집 1 의 값을 한 채용 칸으로 · 2주택 이상 = homes 만 쓰고 한 채용 칸은 엔진이 비운다(normalizeInput)
      ...homes[0],
      prevYearSingleRate: prevYearSingleRateVisible && prevYearSingleRate,
      homes: houses === 1 ? undefined : homes,
      houses,
      isSingleHouseEligible: isSingleHouseEligible && houses === 1,
      ageYears: single ? ageYears : 0,
      holdYears: single ? effectiveHoldYears : 0,
      taxYear: new Date().getFullYear(), // 옛 세부담상한은 2028년까지
      coOwnerType, // 지분 100%·법인·부부 특례면 normalizeInput 이 무시한다
      isCorporation,
      isSpouseJointSingleHouse,
      corporationGeneralRateCategory: corporationGeneralRateCategory || undefined,
      specialHouses: Object.keys(specialHouses).length > 0 ? specialHouses : undefined,
      specialHousesRateApply: Object.keys(specialHousesRateApply).length > 0 ? specialHousesRateApply : undefined,
      holdPeriodSpecialMode: normalizedMode,
      originalAcquisitionYear: originalAcquisitionYear > 0 ? originalAcquisitionYear : undefined,
    };
    const base = calculatePropertyTax(input);
    if (!isReligiousSpecial) return base;
    // PDF #15 향교·종교단체 직접사용 — 산식 결과 불변, 안내 4 키만 합산 (consult-experts 앞으로 정렬은 PropertyTaxNotices TONE_ORDER 가 자동 처리)
    const religiousNotes: PropertyTaxNoticeKey[] = [
      "religious-property-tax-exempt",
      "religious-comprehensive-payer-shift",
      "religious-filing-deadline",
      "religious-joint-liability-cap",
    ];
    return { ...base, notes: [...base.notes, ...religiousNotes] };
  }, [visibleRows, houses, isSingleHouseEligible, ageYears, holdYears, prevYearSingleRateVisible, prevYearSingleRate, coOwnerType, isCorporation, isSpouseJointSingleHouse, corporationGeneralRateCategory, specialHouses, specialHousesRateApply, isReligiousSpecial, holdPeriodSpecialMode, originalAcquisitionYear]);
  const invalidHomes = houses === 1 ? undefined
    : visibleRows.flatMap((row, i) => (validateAmount(row.publishedManwon * 10_000) ? [] : [`집 ${i + 1}`]));
  // 결과 카드 요약 줄은 칸이 보일 때만 「함께 가진 사람」을 적는다
  const coOwnerVisible = isCoOwnerFieldVisible({ houses, ownershipPercent, isCorporation, isSingleHouseEligible, isSpouseJointSingleHouse });

  return (
    <div className="space-y-4">
      {houses === 1 && (
        <PropertyTaxComplexPicker
          ownershipPercent={ownershipPercent}
          publishedManwon={publishedManwon}
          onFill={setPublishedManwon}
        />
      )}
      <PropertyTaxInputs
        publishedManwon={publishedManwon}
        houses={houses}
        isSingleHouseEligible={isSingleHouseEligible}
        ageYears={ageYears}
        holdYears={holdYears}
        prevYearPublishedManwon={prevYearPublishedManwon}
        prevYearPropertyTaxManwon={prevYearPropertyTaxManwon}
        prevYearSingleRate={prevYearSingleRate}
        prevYearSingleRateVisible={prevYearSingleRateVisible}
        ownershipPercent={ownershipPercent}
        coOwnerType={coOwnerType}
        isCorporation={isCorporation}
        isSpouseJointSingleHouse={isSpouseJointSingleHouse}
        corporationGeneralRateCategory={corporationGeneralRateCategory}
        specialHouses={specialHouses}
        specialHousesRateApply={specialHousesRateApply}
        isReligiousSpecial={isReligiousSpecial}
        holdPeriodSpecialMode={holdPeriodSpecialMode}
        originalAcquisitionYear={originalAcquisitionYear}
        homeRows={houses === 1 ? undefined : (
          <PropertyTaxHomeRows
            rows={visibleRows}
            isCorporation={isCorporation}
            canAdd={houses === 3}
            onRowChange={updateRow}
            onAdd={handleAddRow}
            onRemove={handleRemoveRow}
          />
        )}
        onPublishedManwonChange={setPublishedManwon}
        onHousesChange={handleHousesChange}
        onIsSingleHouseEligibleChange={handleIsSingleHouseEligibleChange}
        onAgeYearsChange={setAgeYears}
        onHoldYearsChange={setHoldYears}
        onPrevYearPublishedManwonChange={(v) => updateRow(0, { prevYearPublishedManwon: v })}
        onPrevYearPropertyTaxManwonChange={(v) => updateRow(0, { prevYearPropertyTaxManwon: v })}
        onPrevYearSingleRateChange={(v) => updateRow(0, { prevYearSingleRate: v })}
        onOwnershipPercentChange={(v) => updateRow(0, { ownershipPercent: v })}
        onCoOwnerTypeChange={setCoOwnerType}
        onIsCorporationChange={handleIsCorporationChange}
        onIsSpouseJointSingleHouseChange={handleIsSpouseJointSingleHouseChange}
        onCorporationGeneralRateCategoryChange={setCorporationGeneralRateCategory}
        onSpecialHouseEntryChange={handleSpecialHouseEntryChange}
        onInheritedWithin5YearsChange={handleInheritedWithin5YearsChange}
        onRateApplyEntryChange={handleRateApplyEntryChange}
        onIsReligiousSpecialChange={setIsReligiousSpecial}
        onHoldPeriodSpecialModeChange={handleHoldPeriodSpecialModeChange}
        onOriginalAcquisitionYearChange={setOriginalAcquisitionYear}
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
      <PropertyTaxResultCard
        result={result}
        ownershipPercent={ownershipPercent}
        coOwnerType={coOwnerVisible ? coOwnerType : undefined}
        isSpouseJointSingleHouse={isSpouseJointSingleHouse}
        corporationGeneralRateCategory={corporationGeneralRateCategory}
        specialHouses={specialHouses}
        invalidHomes={invalidHomes}
      />
    </div>
  );
}
