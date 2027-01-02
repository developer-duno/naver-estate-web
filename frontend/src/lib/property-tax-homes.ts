/**
 * 보유세 1단계 = 재산세 (지방세법 §111).
 * 집 한 채의 재산세 계산 하나(housePropertyTax)를 한 채 길과 여러 채 길이 같이 쓴다 (세션 569).
 * 여러 채는 집마다 따로 계산해 더한다 — 공시가격을 한 칸에 합치면 누진세율이 합계에 걸려 실제보다 많이 나온다(지방세법 §113 ② 「주택별로 세율 적용」).
 */

import { validateAmount } from "./brokerage";
import type { HomePropertyTax, PropertyTaxHome, PropertyTaxNoticeKey, SpecialHouseEntry, SpecialHousesInput } from "./property-tax-types";
import {
  PROPERTY_TAX_BRACKETS_SINGLE, PROPERTY_TAX_BRACKETS_GENERAL,
  applyBracket, singleHouseFairMarketRatio, FAIR_MARKET_RATIO, applyPropertyTaxBaseCap,
  OLD_HOUSE_TAX_BURDEN_CAP_LAST_YEAR, oldHouseTaxBurdenCapPercent, recalcPrevYearTaxAtGeneralRate,
} from "./property-tax-brackets";

/** 집과 상관없이 같은 조건 */
export interface PropertyTaxContext {
  isSingleProperty: boolean;  // 재산세 1주택 특례 (특례세율 §111의2 + 차등 공정시장가액비율 §109)
  isCorp: boolean;
  standardRateOnly: boolean;  // 세부담 상한의 「작년 재산세」를 셀 때만 참 — 1주택 특례세율을 끈다
  taxYear: number;
}

/** 재산세 단계 결과 — 뒤의 종부세 단계가 받는 값. taxable* = 종부세를 매기는 집(합산배제 아닌 집)만의 합 */
export interface PropertyTaxStage {
  propertyTaxBase: number;
  propertyTaxWhole: number;
  propertyTax: number;
  taxablePropertyTax: number;  // 별지 35호 ⑦ · 종부세 세부담 상한(시행령 §5①「과세표준 합산의 대상이 되는 주택」)의 재산세
  taxablePublished: number;    // 별지 35호 ① = 내 몫 공시가격 합
  totalPublished: number;      // 모든 집의 내 몫 공시가격 합 (실효세율 분모)
  rate: number;                // 여러 채면 가장 높은 세율
  propertyFairMarketRatio: number;
  wasCapped: boolean;
  prevYearTaxRecalc?: { from: number; to: number };
  homes?: HomePropertyTax[];
  notes: PropertyTaxNoticeKey[];
}

/** 집 한 채의 재산세 */
export function housePropertyTax(home: PropertyTaxHome, ctx: PropertyTaxContext): PropertyTaxStage {
  const { isSingleProperty, isCorp, standardRateOnly, taxYear } = ctx;
  const ownershipRatio = home.ownershipRatio ?? 1;
  const notes: PropertyTaxNoticeKey[] = [];
  // v3-A ①: 1세대1주택은 시가표준액 구간별 차등 공정시장가액비율 (§109, 43~45%) 적용. 그 외는 60%.
  const propertyFairMarketRatio = isSingleProperty ? singleHouseFairMarketRatio(home.publishedPriceWon) : FAIR_MARKET_RATIO;
  notes.push(isSingleProperty ? "single-house-fair-market-ratio" : "fair-market-ratio-60");
  const rawPropertyTaxBase = Math.floor(home.publishedPriceWon * propertyFairMarketRatio);
  // 재산세 과세표준상한 (지방세법 §110③ + 시행령 §109의2) — 작년 공시가격 입력 시만 활성화 (세션 549 B50: 옛 「작년 과표 × 1.05」 → 법 식).
  // 세율을 곱하기 전 "과세표준" 단계에 적용 (재산세+종부세 150% 상한과는 별개 층위 — brackets.ts 주석 참조).
  const baseCap = applyPropertyTaxBaseCap(rawPropertyTaxBase, home.prevYearPublishedPriceWon, propertyFairMarketRatio);
  const propertyTaxBase = baseCap.cappedBase;
  notes.push(baseCap.wasCapped || home.prevYearPublishedPriceWon ? "property-tax-base-cap-applied" : "property-tax-base-cap-not-input");
  // §111의2 특례세율(SINGLE)은 "시가표준액 9억원 이하 주택에 한정" (지방세법 시행령 §110의2①).
  // FMR(§109 차등 공정시장가액비율)은 9억 초과도 45% 적용(게이트 없음)이라 별도 — 두 법령의 9억
  // 게이트가 다르므로 brackets 선택에만 게이트 적용. 9억 초과 1주택은 일반세율(GENERAL) 적용.
  const useSingleRate = !standardRateOnly && isSingleProperty && home.publishedPriceWon <= 900_000_000;
  const propertyBrackets = useSingleRate ? PROPERTY_TAX_BRACKETS_SINGLE : PROPERTY_TAX_BRACKETS_GENERAL;
  const propertyResult = applyBracket(propertyTaxBase, propertyBrackets);
  // 1주택 특례(공정비율·특례세율) 판정은 집 전체 가격 그대로, 세액에만 지분을 곱한다(지방세법 §113 ③).
  const propertyTaxWhole = Math.floor(propertyResult.tax);           // 집 한 채 전체 재산세
  // 내 몫 재산세 (지분이 없으면 같은 값) · +1e-6 = 소수 오차로 1원 모자라는 것 보정(4,770,000 × 0.41 → 1,955,700)
  let propertyTax = Math.floor(propertyTaxWhole * ownershipRatio + 1e-6);
  if (useSingleRate) notes.push("single-house-special-rate");
  // 세션 549 B50-2: 옛 주택 세부담상한 (종전 지방세법 §122 · 부칙 <19230> 제15조 — 2024 전부터 과세된 주택은 2028년까지).
  // 상당액 = 작년에 그 납세의무자에게 과세된 세액(시행령 §118 2호 가목 단서) → 손님이 넣은 작년 재산세액(고지서 · 내 몫).
  // 2024 전부터 과세된 주택인지는 손님이 그 칸을 넣었을 때만으로 본다. 과세표준상한 뒤 세액과 비교해 낮은 쪽(사장님 결정 12-08).
  // propertyTaxWhole(집 전체)은 옛 상한 전 값 그대로 — 옛 상한은 납세의무자 몫 세액끼리 견준다.
  // 세션 568: 작년엔 특례세율 · 올해는 일반세율이면 작년 세액을 일반세율로 다시 계산한 값이 상당액(시행령 §118 3호).
  // 올해 9억 초과로 일반세율이 된 집은 고지서 세액 그대로(같은 조 4호).
  let oldCapApplied = false;
  let prevYearTaxRecalc: PropertyTaxStage["prevYearTaxRecalc"];
  if (taxYear <= OLD_HOUSE_TAX_BURDEN_CAP_LAST_YEAR) {
    const prevTax = home.prevYearPropertyTax;
    if (prevTax !== undefined && prevTax > 0) {
      if (home.prevYearSingleRate && !useSingleRate && home.publishedPriceWon <= 900_000_000) {
        prevYearTaxRecalc = { from: prevTax, to: recalcPrevYearTaxAtGeneralRate(prevTax, ownershipRatio) };
      }
      const oldCapTax = Math.floor(((prevYearTaxRecalc?.to ?? prevTax) * oldHouseTaxBurdenCapPercent(home.publishedPriceWon, isCorp)) / 100);
      if (propertyTax > oldCapTax) { propertyTax = oldCapTax; oldCapApplied = true; }
      notes.push("property-tax-old-cap-applied");
      if (prevYearTaxRecalc) notes.push("property-tax-old-cap-prev-recalculated");
    } else {
      notes.push("property-tax-old-cap-not-input");
    }
  }
  const myPublished = home.publishedPriceWon * ownershipRatio;
  return {
    propertyTaxBase, propertyTaxWhole, propertyTax,
    taxablePropertyTax: propertyTax, taxablePublished: myPublished, totalPublished: myPublished,
    rate: propertyResult.rate, propertyFairMarketRatio,
    wasCapped: baseCap.wasCapped || oldCapApplied,
    prevYearTaxRecalc, notes,
  };
}

/** 집 여러 채의 재산세 — 집마다 계산해 더한다. 합산배제 집도 재산세는 내므로 propertyTax 에는 들어가고 taxable* 에서만 빠진다. */
export function homesPropertyTax(homes: PropertyTaxHome[], ctx: PropertyTaxContext): PropertyTaxStage {
  const rows = homes.map((home) => ({ home, tax: housePropertyTax(home, ctx) }));
  const sum = (list: typeof rows, pick: (t: PropertyTaxStage) => number) => list.reduce((acc, r) => acc + pick(r.tax), 0);
  const taxable = rows.filter((r) => !r.home.excluded);
  // 내 몫 공시가격은 원 단위로 맞춘 뒤 더한다 (+1e-6 = 소수 오차로 1원 모자라는 것 보정)
  const myPublished = (t: PropertyTaxStage) => Math.floor(t.totalPublished + 1e-6);
  return {
    propertyTaxBase: sum(rows, (t) => t.propertyTaxBase),
    propertyTaxWhole: sum(rows, (t) => t.propertyTaxWhole),
    propertyTax: sum(rows, (t) => t.propertyTax),
    taxablePropertyTax: sum(taxable, (t) => t.propertyTax),
    taxablePublished: sum(taxable, myPublished),
    totalPublished: sum(rows, myPublished),
    rate: Math.max(...rows.map((r) => r.tax.rate)),
    propertyFairMarketRatio: FAIR_MARKET_RATIO,
    wasCapped: rows.some((r) => r.tax.wasCapped),
    homes: rows.map(({ home, tax }) => ({
      publishedPriceWon: home.publishedPriceWon,
      propertyTax: tax.propertyTax,
      rate: tax.rate,
      ownershipRatio: home.ownershipRatio ?? 1,
      excluded: home.excluded === true,
      hasPrevPublished: (home.prevYearPublishedPriceWon ?? 0) > 0,
      hasPrevTax: (home.prevYearPropertyTax ?? 0) > 0,
      prevYearTaxRecalc: tax.prevYearTaxRecalc,
    })),
    // 같은 안내는 한 번만 · 아직 공시가격을 안 넣은 줄의 안내는 뺀다
    notes: [...new Set(rows.filter((r) => r.home.publishedPriceWon > 0).flatMap((r) => r.tax.notes))],
  };
}

/** 상속주택의 「상속받은 지 5년이 안 됨」이 안 적혔을 때 쓰는 값 — 바꾸려면 이 한 줄만 고친다 (세션 604) */
export const INHERITED_WITHIN_5_YEARS_DEFAULT = true;

/** 1세대1주택자가 함께 가진 5종 특례주택(종부세법 §8④ · 조특법 §71의2·§98의9)을 셈에 더할 값 (세션 604) */
export interface SpecialHousesStage {
  published: number;            // 공시가격 합 — 법 §8① 「공시가격을 합산」에 들어간다(빼 주는 것은 §8② 합산배제뿐)
  propertyTax: number;          // 재산세 합
  creditPublished: number;      // 세액공제에서 몫을 빼는 집(대체취득·상속·지방 저가)의 공시가격 합
  priceMissing: boolean;        // 채수만 있고 공시가격이 0 인 종류가 있음
  keepsSingleProperty: boolean; // 첫 집이 재산세 1주택 특례(43~45% · 특례세율)를 그대로 받는지
}

/** sh = normalizeInput 을 거친 값(채수가 있는 종류만 남아 있다) */
export function specialHousesStage(sh: SpecialHousesInput, taxYear: number): SpecialHousesStage {
  const { temporary2, inherited, ruralLowPrice, populationDecline, postCompletionUnsold } = sh;
  const sum = (list: Array<SpecialHouseEntry | undefined>, pick: (e: SpecialHouseEntry) => number) =>
    list.reduce((acc, e) => acc + (e ? e.count * pick(e) : 0), 0);
  const publishedWon = (e: SpecialHouseEntry) => e.publishedAverage * 10_000; // 만원→원
  const all = [temporary2, inherited, ruralLowPrice, populationDecline, postCompletionUnsold];
  return {
    published: sum(all, publishedWon),
    // 특례주택은 집마다 일반세율 · 60% (지방세법 §111 · §113②). 2채 이상은 평균 공시가격 한 채의 세금 × 채수 — 집마다 값이 다르면 조금 다르다
    propertyTax: sum(all, (e) => housePropertyTax({ publishedPriceWon: publishedWon(e) },
      { isSingleProperty: false, isCorp: false, standardRateOnly: false, taxYear }).propertyTax),
    // 2026년 판 종부세법 §9⑦·⑨ 는 §8④ 의 집만 나눈다 — 조특법의 두 종류(인구감소지역·준공후미분양)는 2027년 판 §9⑦5·6호에서 들어온다
    creditPublished: sum([temporary2, inherited, ruralLowPrice], publishedWon),
    priceMissing: all.some((e) => e !== undefined && e.publishedAverage === 0),
    // 재산세 주택 수에서 빼 주는 것은 5년 안 상속(지방세법 시행령 §110의2①8호)과 인구감소(관심)지역 1채(11·12호)뿐이다
    keepsSingleProperty: !temporary2 && !ruralLowPrice && !postCompletionUnsold
      && (!inherited || (inherited.within5Years ?? INHERITED_WITHIN_5_YEARS_DEFAULT))
      && (populationDecline?.count ?? 0) <= 1,
  };
}

/** 첫 집의 재산세 결과에 특례주택 몫을 더한다 — 내 몫 재산세와 공시가격 합만 바뀐다 */
export function addSpecialHouses(stage: PropertyTaxStage, special: SpecialHousesStage): PropertyTaxStage {
  return {
    ...stage,
    propertyTax: stage.propertyTax + special.propertyTax,
    taxablePropertyTax: stage.taxablePropertyTax + special.propertyTax,
    taxablePublished: stage.taxablePublished + special.published,
    totalPublished: stage.totalPublished + special.published,
  };
}

/** 여러 채 입력 검사 — 빈 줄(0)은 되고, 하나라도 범위를 벗어나거나 모두 비었으면 계산하지 않는다 */
export function isHomesInputValid(homes: PropertyTaxHome[]): boolean {
  return homes.every((h) => validateAmount(h.publishedPriceWon)) && homes.some((h) => h.publishedPriceWon > 0);
}

/**
 * 종부세 세부담 상한(종부세법 §10 · 시행령 §5②)의 「작년」 집 목록.
 * 견주는 것은 올해 종부세를 매기는 집뿐이라(시행령 §5① 과세표준합산주택) 합산배제 집은 0 으로 둔다 — 줄은 남겨 주택 수 계산을 올해와 같게 한다.
 * 종부세를 매기는 집 하나라도 작년 공시가격이 비면 undefined = 상한을 걸지 않는다(작년에 없던 새 집은 작년 값을 추정해야 해서 — 시행령 §5③).
 */
export function homesPrevYear(homes: PropertyTaxHome[]): PropertyTaxHome[] | undefined {
  const ready = homes.every((h) => h.excluded || (h.publishedPriceWon > 0
    && (h.prevYearPublishedPriceWon ?? 0) > 0 && validateAmount(h.prevYearPublishedPriceWon!)));
  if (!ready) return undefined;
  return homes.map((h) => ({
    publishedPriceWon: h.excluded ? 0 : h.prevYearPublishedPriceWon!,
    ownershipRatio: h.ownershipRatio,
    excluded: h.excluded,
  }));
}
