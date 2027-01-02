"use client";

import type { HomePropertyTax, PropertyTaxResult, CorporationGeneralRateCategory, SpecialHousesInput } from "@/lib/property-tax-types";
import PropertyTaxNotices from "./PropertyTaxNotices";
import CopyButton from "@/components/CopyButton";
import { CO_OWNER_LABEL, type CoOwnerType } from "./PropertyTaxAdvancedFields";

interface Props {
  result: PropertyTaxResult;
  ownershipPercent?: number;
  coOwnerType?: CoOwnerType; // 「함께 가진 사람」 칸이 보일 때만 넘어온다 (세션 535)
  isSpouseJointSingleHouse?: boolean;
  corporationGeneralRateCategory?: CorporationGeneralRateCategory | "";
  specialHouses?: SpecialHousesInput;
  invalidHomes?: string[]; // 공시가격이 음수이거나 너무 커서 계산하지 못한 집 이름 (집 여러 채일 때만)
}

// 5종 특례주택 카테고리 → 한글 짧은 라벨 (ResultCard 입력값 표시 행, 세션 112)
const SPECIAL_HOUSE_LABEL: Record<keyof SpecialHousesInput, string> = {
  temporary2: "① 일시적2주택",
  inherited: "② 상속주택",
  ruralLowPrice: "③ 지방저가",
  populationDecline: "④ 인구감소지역",
  postCompletionUnsold: "⑤ 준공후미분양",
};

// PDF #14 페이지 2 표 — 카테고리 → 한글 짧은 라벨 (ResultCard 입력값 표시 행)
const CORP_GENERAL_LABEL: Record<CorporationGeneralRateCategory, string> = {
  "public-charity-other": "① 공익법인등 (②미해당)",
  "public-charity-direct": "② 공익법인등 (공익목적 직접 사용)",
  "public-housing": "③ 공공주택사업자",
  "housing-association": "④ 주택조합",
  "redevelopment": "⑤ 정비사업시행자",
  "private-rental": "⑥ 민간건설임대사업자",
  "urban-development": "⑦ 도시개발사업시행자",
  "social-enterprise": "⑧ 사회적기업등",
  "clan": "⑨ 종중",
};

// 누진세율 라벨 — 0 일 때 "(공제 미만)" 인라인, R12 답습 (`|| 0` fallback NaN 방지).
// v3-A ①: 재산세는 적용 공정시장가액비율 동반 표시 (1주택 차등 43~45% vs 일반 60%).
function formatPropertyRateLabel(rate: number, kind: "property" | "comprehensive", fairMarketRatio?: number): string {
  const safeRate = rate || 0;
  const label = kind === "property" ? "재산세" : "종부세";
  if (safeRate === 0) return `${label} (공제 미만)`;
  const ratePct = (safeRate * 100).toFixed(2).replace(/\.?0+$/, "");
  if (kind === "property" && fairMarketRatio && fairMarketRatio > 0) {
    const fmrPct = Math.round(fairMarketRatio * 100);
    return `${label} (공정시장 ${fmrPct}% × ${ratePct}%)`;
  }
  return `${label} (${ratePct}%)`;
}

const BRANCH_TEXT: Record<PropertyTaxResult["branch"], { color: string; label: string }> = {
  empty: { color: "gray", label: "공시가격을 입력하세요" },
  "below-threshold": { color: "green", label: "종부세 과세표준 0 — 재산세만 부과" },
  "single-house": { color: "blue", label: "1세대1주택자 (공제 12억 + 세액공제)" },
  "multi-house": { color: "purple", label: "일반 과세 (공제 9억 · 3주택 이상은 과세표준 12억 초과분 중과)" },
  corporation: { color: "amber", label: "법인 보유 (단일세율 2.7% / 5.0%, 공제 없음)" },
};

const COLOR_CLASS: Record<string, string> = {
  gray: "bg-gray-50 border-gray-200 text-gray-900",
  green: "bg-green-50 border-green-200 text-green-900",
  blue: "bg-blue-50 border-blue-200 text-blue-900",
  purple: "bg-purple-50 border-purple-200 text-purple-900",
  amber: "bg-amber-50 border-amber-200 text-amber-900",
};

/** 집 여러 채 — 재산세 줄 아래 집마다 짧은 줄의 이름 */
function homeLabel(home: HomePropertyTax, index: number): string {
  const name = `집 ${index + 1}`;
  if (home.publishedPriceWon === 0) return `${name} · 공시가격이 비어 있음`;
  const parts = [`${name} (${(home.rate * 100).toFixed(2).replace(/\.?0+$/, "")}% 구간)`];
  if (home.ownershipRatio < 1) parts.push(`내 지분 ${parseFloat((home.ownershipRatio * 100).toFixed(2))}%`);
  if (home.excluded) parts.push("합산배제");
  return parts.join(" · ");
}

export default function PropertyTaxResultCard({ result, ownershipPercent, coOwnerType, isSpouseJointSingleHouse, corporationGeneralRateCategory, specialHouses, invalidHomes }: Props) {
  const branchInfo = BRANCH_TEXT[result.branch];
  const empty = result.branch === "empty";
  const showRural = result.ruralTax > 0;
  const showCompPropertyCredit = result.comprehensivePropertyTaxCredit > 0;
  const showCredit = result.comprehensiveTaxCredit > 0;
  // 집 여러 채(세션 569) — 엔진이 집마다 계산한 값으로만 판정한다. 합산배제는 집 여러 채 화면에만 있다
  const homes = result.homes;
  const excludedCount = homes?.filter((h) => h.excluded).length ?? 0;
  // 공시가격이 빈 줄도 주택 수(세율)에는 들어간다 — 합산배제 체크한 빈 줄은 주택 수에서 빠지므로 뺀다
  const blankHomes = homes?.flatMap((h, i) => (h.publishedPriceWon === 0 && !h.excluded ? [`집 ${i + 1}`] : [])).join("·");
  const sharedHomes = homes?.some((h) => h.ownershipRatio < 1) ?? false;
  // 엔진이 지분을 실제로 쓴 때만(ownership-applied) — 법인·부부 특례면 지분 칸 값이 남아 있어도 엔진은 지분 1 로 계산한다
  const showOwnership = !empty && !homes && ownershipPercent !== undefined && ownershipPercent > 0 && ownershipPercent < 100
    && result.notes.includes("ownership-applied");
  // 체크가 남아 있어도 2주택·법인이면 엔진은 부부 특례를 안 쓴다(normalizeInput) → 엔진 안내 열쇠로 같이 판정 (세션 536)
  const showSpouseJoint = !empty && isSpouseJointSingleHouse === true
    && result.notes.includes("spouse-joint-single-house-applied");
  // 합계 이름: 지분 화면 = 내가 내는 돈 · 부부 특례 = 부부 합계(세션 535 사장님 결정) · 그 밖 = 총 부담
  const totalLabel = showOwnership || sharedHomes ? "내가 내는 돈" : showSpouseJoint ? "부부 합계" : "총 부담";
  const showCorpGeneral = !empty && result.branch === "corporation" && corporationGeneralRateCategory != null && corporationGeneralRateCategory !== "";
  // 5종 특례주택 표시 (count > 0 카테고리만, 행 폭증 방지)
  const specialEntries = !empty && specialHouses
    ? (Object.keys(SPECIAL_HOUSE_LABEL) as Array<keyof SpecialHousesInput>)
        .filter((k) => (specialHouses[k]?.count ?? 0) > 0)
    : [];
  const showSpecialHouses = specialEntries.length > 0 && result.notes.includes("special-houses-applied");
  // 5종 특례주택을 셈에 넣었으면 재산세를 원래 집과 함께 가진 집으로 나눠 적는다 — 세율 이름표는 원래 집의 것이다 (세션 604)
  const specialHousesPropertyTax = result.specialHousesPropertyTax;

  const copyTotalLabel = showOwnership ? `내가 내는 돈(지분 ${ownershipPercent}%)` : sharedHomes ? "내가 내는 돈(집마다 내 지분만큼)" : totalLabel;
  const copyHomes = homes
    ? `\n재산세 ${result.propertyTax.toLocaleString()}원 = ${homes.map((h, i) => `집 ${i + 1} ${h.propertyTax.toLocaleString()}원${h.excluded ? "(합산배제)" : ""}`).join(" + ")}`
    : "";

  return (
    <section
      className="rounded-lg border border-gray-200 bg-white p-4 sm:p-6 space-y-3"
      aria-live="polite"
    >
      <div className={`rounded-md border px-3 py-2 text-sm ${COLOR_CLASS[branchInfo.color]}`}>
        {empty && invalidHomes?.length
          ? `${invalidHomes.join("·")}의 공시가격을 확인해 주세요. 만원 단위이고, 음수이거나 너무 큰 값은 계산하지 않습니다.`
          : <><strong>분기:</strong> {branchInfo.label}</>}
      </div>
      {(excludedCount > 0 || showOwnership || showSpouseJoint || showCorpGeneral || showSpecialHouses) && (
        <div className="text-xs text-gray-600 space-y-0.5">
          {excludedCount > 0 && <div>합산배제 신고: {excludedCount}채를 종부세에서 뺌 (종부세 주택 수 {homes!.length - excludedCount}채)</div>}
          {showOwnership && (
            <div>
              공동명의 본인 지분: {ownershipPercent}%{coOwnerType && ` · 함께 가진 사람: ${CO_OWNER_LABEL[coOwnerType]}`}
            </div>
          )}
          {showSpouseJoint && <div>부부 공동명의 1주택자 특례 적용 (1인 합산 12억 공제)</div>}
          {showCorpGeneral && (
            <div>
              법인 일반 누진세율 신청: {CORP_GENERAL_LABEL[corporationGeneralRateCategory as CorporationGeneralRateCategory]}
            </div>
          )}
          {showSpecialHouses && (
            <>
              <div className="font-medium text-gray-700 mt-1">1세대1주택 5종 특례주택 적용:</div>
              {specialEntries.map((k) => {
                const entry = specialHouses![k]!;
                return (
                  <div key={k} className="pl-2">
                    {SPECIAL_HOUSE_LABEL[k]}: {entry.count}채 × 평균 공시가 {entry.publishedAverage.toLocaleString()}만원 = 합계 {(entry.count * entry.publishedAverage).toLocaleString()}만원
                  </div>
                );
              })}
              {result.notes.includes("special-houses-credit-prorated") && (
                <div className="pl-2 text-blue-700">└ 나이·보유기간 세액공제는 일시적2주택·상속·지방저가 집의 몫을 빼고 적용</div>
              )}
            </>
          )}
        </div>
      )}
      {!empty && (
        <>
          <table className="w-full text-sm">
            <tbody>
              <tr>
                <td className="py-1.5 text-gray-600">
                  {homes
                    ? `재산세 (${homes.length}채를 따로 계산해 더함)`
                    : `${specialHousesPropertyTax === undefined ? "" : "원래 집 "}${formatPropertyRateLabel(result.appliedRate.property, "property", result.appliedRate.propertyFairMarketRatio)}`}
                  {showOwnership && ` · 내 지분 ${ownershipPercent}%`}
                </td>
                <td className="py-1.5 text-right whitespace-nowrap">{(result.propertyTax - (specialHousesPropertyTax ?? 0)).toLocaleString()}원</td>
              </tr>
              {/* 공시가격을 안 넣어 0 이면 줄을 그리지 않는다 — 안내가 빠졌다고 말한다 */}
              {!!specialHousesPropertyTax && (
                <tr>
                  <td className="py-1.5 text-gray-600">함께 가진 집의 재산세</td>
                  <td className="py-1.5 text-right whitespace-nowrap">{specialHousesPropertyTax.toLocaleString()}원</td>
                </tr>
              )}
              {homes?.map((h, i) => (
                <tr key={i} className="text-xs text-gray-500">
                  <td className="py-1 pl-2">└ {homeLabel(h, i)}</td>
                  <td className="py-1 text-right whitespace-nowrap">{h.propertyTax.toLocaleString()}원</td>
                </tr>
              ))}
              {blankHomes && (
                <tr className="text-xs text-amber-800">
                  <td colSpan={2} className="py-1 pl-2">공시가격이 빈 {blankHomes}도 주택 수에 넣어 계산했습니다. 없는 집이면 그 줄을 지우세요.</td>
                </tr>
              )}
              <tr className={result.comprehensiveTax === 0 ? "text-gray-400" : ""}>
                <td className="py-1.5">
                  {formatPropertyRateLabel(result.appliedRate.comprehensive, "comprehensive")}
                </td>
                <td className="py-1.5 text-right">{result.comprehensiveTax.toLocaleString()}원</td>
              </tr>
              {showCompPropertyCredit && (
                <tr>
                  <td className="py-1.5 text-gray-600">
                    └ 공제할 재산세액 (이중과세 방지)
                  </td>
                  <td className="py-1.5 text-right text-green-700">
                    -{result.comprehensivePropertyTaxCredit.toLocaleString()}원
                  </td>
                </tr>
              )}
              {showCredit && (
                <tr>
                  <td className="py-1.5 text-gray-600">
                    └ 세액공제 (연령+보유)
                  </td>
                  <td className="py-1.5 text-right text-green-700">
                    -{result.comprehensiveTaxCredit.toLocaleString()}원
                  </td>
                </tr>
              )}
              {showRural && (
                <tr>
                  <td className="py-1.5 text-gray-600">농특세 (종부세 × 20%)</td>
                  <td className="py-1.5 text-right">{result.ruralTax.toLocaleString()}원</td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="rounded-md bg-blue-50 border border-blue-200 px-3 py-3 text-center">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-blue-700">
                {totalLabel} (재산세 + 종부세 + 농특세)
              </div>
              <CopyButton
                label="보유세 결과 복사"
                text={`[그집얼마] 보유세 ${copyTotalLabel}: ${result.grandTotal.toLocaleString()}원${copyHomes}\n※ 참고용 추정치입니다. 정확한 세액은 세무사 상담을 권장합니다.`}
              />
            </div>
            <div className="text-2xl font-bold text-blue-900 mt-1">
              {result.grandTotal.toLocaleString()}원
            </div>
            {result.comprehensiveWasCapped && result.comprehensiveCapBasis && (
              <div className="mt-1 space-y-1 text-xs text-blue-700">
                <p>
                  ✓ 재산세와 종부세를 더한 세금이 작년의 1.5배를 넘어, {result.comprehensiveTax > 0 && "넘는 만큼 "}종부세{" "}
                  <span className="font-semibold">{result.comprehensiveCapCut.toLocaleString()}원</span>을 {result.comprehensiveTax === 0 && "모두 "}깎았습니다
                  — 농특세까지 <span className="font-semibold">{(result.uncappedGrandTotal - result.grandTotal).toLocaleString()}원</span> 줄었습니다
                  (깎기 전 {totalLabel} <span className="font-semibold">{result.uncappedGrandTotal.toLocaleString()}원</span>).
                </p>
                <p>
                  작년 세금은 작년 공시가격으로 다시 계산한 값: 재산세 {result.comprehensiveCapBasis.prevPropertyTax.toLocaleString()}원 + 종부세 {result.comprehensiveCapBasis.prevComprehensiveTax.toLocaleString()}원 (1.5배 = {result.comprehensiveCapBasis.capAmount.toLocaleString()}원){excludedCount > 0 && " · 합산배제한 집은 빼고 견줌"}
                </p>
              </div>
            )}
          </div>
          <PropertyTaxNotices notes={result.notes} prevYearTaxRecalc={result.prevYearTaxRecalc} homes={homes} />
        </>
      )}
    </section>
  );
}
