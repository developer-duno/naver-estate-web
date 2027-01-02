/**
 * 보유세 입력 정규화 (clamp + corp 강제).
 * 9 GATE 5 정정으로 신설 — UI 우회·URL 조작·극단값 방어 단일 책임.
 * - excludedHouses: 0 ≤ x ≤ houses 로 clamp (음수 → 0, houses 초과 → houses)
 * - ownershipRatio: 0 < x ≤ 1 로 clamp (0/음수 → 1, Infinity/NaN → 1, 1 초과 → 1)
 * - isCorporation === true 시: excludedHouses=0, ownershipRatio=1, isSingleHouseEligible=false 강제
 *   (법인은 합산배제·공동명의·1세대1주택 공제 모두 불가)
 * - homes 2개 이상(세션 569) 시: 위 한 채용 칸은 모두 비우고 줄마다 정리한다. 이 길에서는 법인도 합산배제를 쓴다(normalizeHomes)
 * - isSpouseJointSingleHouse === true 시: houses === 1 + 법인 아님 + 1세대1주택자 체크일 때만 유효 (그 외 false 강제) — PDF 자격 "부부가 1주택만 공동소유"
 * - specialHouses.inherited.within5Years (세션 604): 참·거짓일 때만 남긴다. 비면 그대로 비워 두고 기본값은 property-tax-homes.ts 가 정한다
 * - specialHouses (세션 112, PDF #12): houses === 1 + isSingleHouseEligible + 비법인 시만 활성. 그 외 undefined 강제.
 *   카테고리별 count 0~3 clamp / publishedAverage ≥0 clamp / count===0 시 publishedAverage 도 0 강제 (양립 모순 차단)
 */

import type {
  Houses, PropertyTaxHome, PropertyTaxInput, SpecialHousesInput, SpecialHouseEntry,
  SpecialHousesRateApplyInput, RateApplyExclusionEntry,
} from "./property-tax-types";

/** 5종 특례주택 카테고리 키 (반복 처리용) */
const SPECIAL_HOUSE_KEYS = ["temporary2", "inherited", "ruralLowPrice", "populationDecline", "postCompletionUnsold"] as const;

/** PDF #13 4종 세율 특례주택 카테고리 키 (반복 처리용) */
const RATE_APPLY_KEYS = ["inheritedRA", "unauthorizedLand", "smallNewHouse", "postCompletionUnsoldRA"] as const;

/** 카테고리 1개 정규화: count 0~3 clamp + publishedAverage ≥0 clamp + count=0 시 publishedAverage=0 강제 */
function normalizeSpecialHouseEntry(raw: SpecialHouseEntry | undefined): SpecialHouseEntry | undefined {
  if (!raw) return undefined;
  const countRaw = raw.count;
  const count = Number.isFinite(countRaw) && countRaw > 0 ? Math.min(3, Math.floor(countRaw)) : 0;
  const publishedRaw = raw.publishedAverage;
  const publishedAverage = count === 0 ? 0 : (Number.isFinite(publishedRaw) && publishedRaw > 0 ? publishedRaw : 0);
  if (count === 0 && publishedAverage === 0) return undefined; // 빈 entry 는 undefined 로 정리
  return { count, publishedAverage };
}

/** 5종 특례주택 전체 정규화 (자격 미충족 시 undefined 강제) */
function normalizeSpecialHouses(input: PropertyTaxInput, isCorp: boolean, isSingleHouseEligible: boolean): SpecialHousesInput | undefined {
  // 자격 미충족 (법인·다주택·1세대1주택 자격 무) 시 전체 undefined
  if (isCorp || input.houses !== 1 || !isSingleHouseEligible) return undefined;
  const raw = input.specialHouses;
  if (!raw) return undefined;
  const normalized: SpecialHousesInput = {};
  let hasAny = false;
  for (const key of SPECIAL_HOUSE_KEYS) {
    const entry = normalizeSpecialHouseEntry(raw[key]);
    if (entry) {
      normalized[key] = entry;
      hasAny = true;
    }
  }
  const within5Years = raw.inherited?.within5Years;
  if (normalized.inherited && typeof within5Years === "boolean") normalized.inherited = { ...normalized.inherited, within5Years };
  return hasAny ? normalized : undefined;
}

/** PDF #13 1개 카테고리 정규화: count 0~3 clamp (publishedAverage 미보유) */
function normalizeRateApplyEntry(raw: RateApplyExclusionEntry | undefined): RateApplyExclusionEntry | undefined {
  if (!raw) return undefined;
  const countRaw = raw.count;
  const count = Number.isFinite(countRaw) && countRaw > 0 ? Math.min(3, Math.floor(countRaw)) : 0;
  if (count === 0) return undefined;
  return { count };
}

/**
 * PDF #13 4종 세율 특례주택 정규화 (법인 미자격 시 undefined 강제).
 * 개인은 주택 수·1세대1주택 자격 무관 (세율 분기만 영향, PDF 본문은 다주택 전제).
 */
function normalizeRateApply(input: PropertyTaxInput, isCorp: boolean): SpecialHousesRateApplyInput | undefined {
  if (isCorp) return undefined; // PDF #13 본문 "납세의무자" = 거주자
  const raw = input.specialHousesRateApply;
  if (!raw) return undefined;
  const normalized: SpecialHousesRateApplyInput = {};
  let hasAny = false;
  for (const key of RATE_APPLY_KEYS) {
    const entry = normalizeRateApplyEntry(raw[key]);
    if (entry) {
      normalized[key] = entry;
      hasAny = true;
    }
  }
  return hasAny ? normalized : undefined;
}

/** 지분 정리: 법인 = 1(공동명의 개념 없음) · 0/음수/NaN/1 초과 = 1 */
function normalizeRatio(ratio: number | undefined, isCorp: boolean): number {
  if (isCorp || ratio === undefined || !Number.isFinite(ratio) || ratio <= 0 || ratio > 1) return 1;
  return ratio;
}

/**
 * 집 여러 채 정규화 (세션 569). 2개 이상일 때만 값이 있고, 그때 normalizeInput 은 한 채용 칸을 모두 비운다.
 * 합산배제는 법인도 된다 — 종부세법 §8② 는 납세의무자를 가리지 않고, 시행령 §3① 은 「법인세법 제111조 사업자등록」 임대사업자를 함께 적는다.
 */
function normalizeHomes(input: PropertyTaxInput, isCorp: boolean): PropertyTaxHome[] | undefined {
  if (!input.homes || input.homes.length < 2) return undefined;
  return input.homes.map((h) => ({
    ...h,
    ownershipRatio: normalizeRatio(h.ownershipRatio, isCorp),
    excluded: h.excluded === true,
    prevYearSingleRate: !isCorp && h.prevYearSingleRate === true,
  }));
}

export function normalizeInput(input: PropertyTaxInput): PropertyTaxInput {
  const isCorp = input.isCorporation === true;
  // 세션 111: 법인 9종 일반 누진세율 특례 카테고리 — 법인 아니면 자동 undefined 강제 (양립 가드)
  const corporationGeneralRateCategory = isCorp ? input.corporationGeneralRateCategory : undefined;
  const isCorpGeneral = isCorp && corporationGeneralRateCategory != null;

  const homes = normalizeHomes(input, isCorp);
  if (homes) {
    return {
      ...input,
      homes,
      houses: Math.min(3, homes.length) as Houses,
      isCorporation: isCorp,
      corporationGeneralRateCategory,
      specialHousesRateApply: normalizeRateApply(input, isCorp),
      // 한 채용 칸은 쓰지 않는다 — 화면에서 숨긴 값이 남아 있어도 계산에 새지 않게
      isSingleHouseEligible: false, isSpouseJointSingleHouse: false, specialHouses: undefined,
      excludedHouses: homes.filter((h) => h.excluded).length,
      ownershipRatio: 1, coOwnerType: undefined,
      prevYearPublishedPriceWon: undefined, prevYearPropertyTax: undefined, prevYearSingleRate: false,
    };
  }

  // 합산배제: 단일세율 법인은 0 강제 / 일반 누진세율 신청 법인 + 개인은 입력 허용
  // (PDF #14 합산배제 신고기간 9.16~9.30 동일, 양립 가능)
  const excludedRaw = input.excludedHouses ?? 0;
  const excludedHouses = (isCorp && !isCorpGeneral)
    ? 0
    : Math.max(0, Math.min(input.houses, Math.floor(excludedRaw)));

  const ownershipRatio = normalizeRatio(input.ownershipRatio, isCorp);

  const isSingleHouseEligible = isCorp ? false : input.isSingleHouseEligible;

  // B-5 부부 공동명의 1주택자 특례: 자격 = houses === 1 + 법인 아님 + 1세대1주택자 체크 (그 외 false 강제)
  // 세션 549 B53: 화면은 1주택 체크를 풀면 특례 체크도 끈다 — 엔진도 1주택 체크 없이는 특례를 적용하지 않는다(이중 안전)
  const isSpouseJointSingleHouse =
    !isCorp && input.houses === 1 && isSingleHouseEligible && input.isSpouseJointSingleHouse === true;

  // 세션 535: 함께 가진 사람 — 법인 아님 · 부부 특례 아님 · 지분 < 1 일 때만 값(없으면 같은 세대), 그 밖에는 undefined
  const coOwnerType = (!isCorp && !isSpouseJointSingleHouse && ownershipRatio < 1)
    ? (input.coOwnerType ?? "same-household")
    : undefined;
  // 같은 세대 공유는 종부세 1세대1주택자가 아니므로 5종 특례주택(종부세법 §8④) 대상이 아님 → 입력을 비운다
  const sameHouseholdShared = coOwnerType === "same-household";

  // 세션 112: 5종 특례주택 (PDF #12) — 법인·다주택·자격 미충족 시 undefined 강제
  const specialHouses = sameHouseholdShared ? undefined : normalizeSpecialHouses(input, isCorp, isSingleHouseEligible);

  // 세션 113: PDF #13 4종 세율 특례주택 — 법인 시만 undefined 강제 (개인은 주택 수·자격 무관)
  const specialHousesRateApply = normalizeRateApply(input, isCorp);

  return {
    ...input,
    homes: undefined, // 1개짜리 목록은 쓰지 않는다 — 한 채는 늘 한 채용 칸으로
    excludedHouses,
    ownershipRatio,
    coOwnerType,
    isSingleHouseEligible,
    isCorporation: isCorp,
    isSpouseJointSingleHouse,
    corporationGeneralRateCategory,
    specialHouses,
    specialHousesRateApply,
    // 세션 568: 법인은 1주택 특례세율(§111의2)을 받을 수 없다 → 작년 특례 칸 무시
    prevYearSingleRate: !isCorp && input.prevYearSingleRate === true,
  };
}
