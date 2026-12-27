/**
 * 양도소득세 계산 진입점 (소득세법 §95② + §103① + §104 · 2027-01-01 시행 법률 제22151호 반영 · 2028년 §95 개정은 미반영).
 * 6분기 분기 → branch 함수는 transfer-tax-branches.ts 에 분리.
 * UI는 만원→원 변환 후 호출. 모든 금액은 원(KRW) 단위.
 */

import { type TransferInput, type TransferResult, type TransferNoticeKey, EMPTY_RESULT } from "./transfer-tax-types";
import {
  SHORT_TERM_UNDER_1Y, SHORT_TERM_1Y_TO_2Y,
  HEAVY_RATE_2_HOUSES, HEAVY_RATE_3_HOUSES,
  EXEMPTION_END_DATE, EXEMPTION_CONTRACT_LAST_DATE, HIGH_VALUE_THRESHOLD, MAX_AMOUNT_WON,
  LONG_TERM_REFORM_DATE, findLoweredHeavyPeriod,
} from "./transfer-brackets";
import {
  lossBranch, unregisteredBranch, singleHouseExemptBranch,
  singleHouseProrateBranch, generalBranch,
} from "./transfer-tax-branches";

export type { TransferInput, TransferResult, TransferNoticeKey } from "./transfer-tax-types";
export { EMPTY_RESULT } from "./transfer-tax-types";
export { EXEMPTION_END_DATE } from "./transfer-brackets";

const validateAmount = (won: number) =>
  won >= 0 && Number.isFinite(won) && won <= MAX_AMOUNT_WON;

function computeShortTermRate(holdYears: number): number {
  if (holdYears < 1) return SHORT_TERM_UNDER_1Y;
  if (holdYears < 2) return SHORT_TERM_1Y_TO_2Y;
  return 0;
}

function originalHeavyRate(houses: 1 | 2 | 3): number {
  if (houses === 2) return HEAVY_RATE_2_HOUSES;
  if (houses === 3) return HEAVY_RATE_3_HOUSES;
  return 0;
}

// 한시배제: 양도일 ≤ 2026-05-09 + 보유 2년+ + 조정 다주택 → 중과 0 (장특공은 branch 함수에서).
function computeHeavyRate(input: TransferInput): number {
  if (input.exemptionOverride === "force-exclude") return 0;
  if (input.houses === 1) return 0;
  if (!input.isRegulatedAtTransfer) return 0;
  if (input.exemptionOverride === "force-apply") return originalHeavyRate(input.houses);
  if (input.holdYears < 2) return originalHeavyRate(input.houses);
  if (input.transferDate <= EXEMPTION_END_DATE) return 0;
  return originalHeavyRate(input.houses);
}

// 「2027년 1월 1일 이후에 신고」 칸이 뜻이 있는 경우 (부칙 제14조②) — 화면이 칸을 보일지도 이 함수로 정한다.
export function canChooseFiledAfter2027(
  input: Pick<TransferInput, "transferDate" | "houses" | "isRegulatedAtTransfer">,
): boolean {
  return input.houses >= 2 && input.isRegulatedAtTransfer
    && findLoweredHeavyPeriod(input.transferDate)?.needsFilingAfter2027 === true;
}

// 낮춘 가산 (§104⑧ · 부칙 제14조②) — 자동 판정 · 다주택 · 조정 · 보유 2년 이상만. 해당 없으면 undefined.
// 보유 2년 미만에 쓰지 않는 것은 법이 아니라 시행령이 나오기 전 우리 가정이다(2026-12-27): 대상 주택을 정할 시행령이 「보유기간 등을 고려」해
// 나오는데 아직 없고, §104⑨ 는 2년 미만에도 제8항 세율을 견주게 해 여지가 있다 → 본래 가산으로 세고 안내(multi-heavy-short-hold)를 붙인다.
function computeLoweredHeavyRate(input: TransferInput): number | undefined {
  if (input.exemptionOverride !== "auto") return undefined;
  if (input.houses === 1 || !input.isRegulatedAtTransfer || input.holdYears < 2) return undefined;
  const period = findLoweredHeavyPeriod(input.transferDate);
  if (!period || (period.needsFilingAfter2027 && !input.filedAfter2027)) return undefined;
  return input.houses === 2 ? period.houses2 : period.houses3;
}

// 보유기간 = 「그 자산의 취득일부터 양도일까지」(소득세법 §95④ · §104② · 시행령 §154⑤ 는 §95④ 를 따름)
// → 취득일을 첫날로 넣어 센다(초일 산입). 그래서 「N년 이상」이 되는 첫 양도일 = N년 뒤 같은 월일의 전날.
// 갈리는 하루는 이 상수 한 곳이 정한다(0 으로 바꾸면 초일 불산입 = 같은 월일부터).
// 단 0 으로 바꿀 땐 「평년 2월 28일 취득 → 윤년 양도」 한 칸을 따로 본다(초일 불산입이면 첫날이 2월 29일인데 이 식은 2월 28일을 준다).
const DAYS_BEFORE_ANNIVERSARY = 1;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

// "YYYY-MM-DD" 글자를 숫자로 풀어 UTC 일 번호로 — 브라우저 시간대와 무관. 없는 날짜(2-30 등)·틀린 글자는 null.
function parseIsoDay(s: string): { y: number; m: number; d: number; day: number } | null {
  const hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!hit) return null;
  const [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  const ms = Date.UTC(y, m - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return { y, m, d, day: ms / MS_PER_DAY };
}

// 달력으로 센 만 N년(0 이상의 정수).
export function computeHoldYears(acquisitionDate: string, transferDate: string): number {
  const acq = parseIsoDay(acquisitionDate);
  const trf = parseIsoDay(transferDate);
  if (!acq || !trf || trf.day <= acq.day) return 0;
  // 「N년 이상」이 되는 첫날의 일 번호.
  const reachedDay = (n: number) => {
    const y = acq.y + n;
    // 2월 29일 취득인데 그 해에 2월 29일이 없으면 두 해석 모두 그 해 2월 28일(민법 §160③ 말일 만료) — 상수와 무관.
    if (acq.m === 2 && acq.d === 29 && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1) return Date.UTC(y, 1, 28) / MS_PER_DAY;
    return Date.UTC(y, acq.m - 1, acq.d) / MS_PER_DAY - DAYS_BEFORE_ANNIVERSARY;
  };
  // 1월 1일 취득은 전날이 앞 해 12월 31일이라 연도 차 + 1 부터 내려가며 센다.
  let n = trf.y - acq.y + 1;
  while (n > 0 && reachedDay(n) > trf.day) n--;
  return n;
}

// 「강제 적용(중과 0)」을 한시배제 끝난 뒤 양도일에 고른 경우 — 계산은 고른 대로 두고 안내만 바꾼다(세션 549 B43·B43-2).
// 근거: 소득세법 시행령 §167의3①12의2·§167의10①12의2 (보유 2년 이상 · 2026-05-09까지 양도, 또는 그날까지 계약·허가 신청한 유예분).
// 경고는 중과가 실제로 걸리는 경우에만: generalBranch 가 다주택·조정지역(houses ≥ 2 && 양도시 조정)일 때 넣는
// 「multi-heavy-suspended」 자리를 경고로 바꿔 끼운다 → 1주택·비조정·미등기·양도차손엔 그 안내가 없어 경고도 없고,
// 「지난 양도분 신고용 — 2026-05-09까지 양도분, 중과 0」 상자가 경고 옆에 같이 떠서 반대 말을 하지도 않는다.
export function calculateTransferTax(input: TransferInput): TransferResult {
  const result = withReformNotice(input, withHeavyHints(input, calculateCore(input)));
  if (input.exemptionOverride !== "force-exclude" || input.transferDate <= EXEMPTION_END_DATE) return result;
  const at = result.notes.indexOf("multi-heavy-suspended");
  if (at < 0) return result;
  const notes = [...result.notes];
  notes[at] = "exemption-forced-after-end";
  return { ...result, notes };
}

// 다주택 중과가 걸린 결과에 「다음에 볼 것」 안내를 중과 상자 바로 뒤에 붙인다 — 세액은 건드리지 않는다.
// 신고 칸·보유 2년 미만 판정은 조건을 다시 쓰지 않고 computeLoweredHeavyRate 에 그 값만 바꿔 넣어 본다.
function withHeavyHints(input: TransferInput, result: TransferResult): TransferResult {
  const at = result.notes.findIndex((n) => n === "multi-heavy-applied" || n === "multi-heavy-lowered");
  if (at < 0) return result;
  const hints: TransferNoticeKey[] = [];
  const filed = { ...input, filedAfter2027: true };
  if (input.holdYears < 2 && computeLoweredHeavyRate({ ...filed, holdYears: 2 }) !== undefined) hints.push("multi-heavy-short-hold");
  if (input.transferDate <= EXEMPTION_CONTRACT_LAST_DATE) hints.push("multi-heavy-contract-exempt");
  // 켜면 세액이 실제로 바뀔 때만: 지금은 본래 가산인데 켜면 낮춘 가산이 되고, 낼 세금이 있을 때.
  if (result.totalTax > 0 && computeLoweredHeavyRate(input) === undefined && computeLoweredHeavyRate(filed) !== undefined) {
    hints.push("multi-heavy-file-after-2027");
  }
  return { ...result, notes: [...result.notes.slice(0, at + 1), ...hints, ...result.notes.slice(at + 1)] };
}

// 2028-01-01 이후 양도: 장기보유공제 식이 바뀌는데 아직 옛 식이라 경고를 붙인다 — 세액이 나올 수 있는 두 갈래에만(비과세·미등기·양도차손 제외).
function withReformNotice(input: TransferInput, result: TransferResult): TransferResult {
  if (input.transferDate < LONG_TERM_REFORM_DATE) return result;
  if (result.branch !== "general" && result.branch !== "single-house-prorate") return result;
  return { ...result, notes: [...result.notes, "long-term-reform-2028"] };
}

function calculateCore(input: TransferInput): TransferResult {
  if (!validateAmount(input.transferWon)) return EMPTY_RESULT;
  if (!validateAmount(input.acquisitionWon)) return EMPTY_RESULT;
  if (input.transferWon === 0 || input.acquisitionWon === 0) return EMPTY_RESULT;

  const gain = input.transferWon - input.acquisitionWon - input.expensesWon;

  // GATE 0.5: 미등기 최우선 (loss·다주택보다 위).
  if (input.isUnregistered) return unregisteredBranch(Math.max(0, gain));

  // GATE 1: 양도차손.
  if (gain <= 0) return lossBranch();

  // GATE 2: 1세대1주택 비과세 라인.
  if (input.houses === 1 && input.holdYears >= 2) {
    const livingOK = !input.isRegulatedAtAcquisition || input.livedYears >= 2;
    if (livingOK) {
      if (input.transferWon <= HIGH_VALUE_THRESHOLD) return singleHouseExemptBranch(gain);
      // 비과세 요건을 갖춘 12억 초과 = 표2 자격과 관계없이 안분 (§95③·시행령 §160①). 공제 표는 branch 안에서.
      return singleHouseProrateBranch(input, gain);
    }
  }

  // GATE 3: 일반 (단기 + 중과 + 장특공 표1 + 누진).
  const shortRate = computeShortTermRate(input.holdYears);
  const fullHeavyRate = computeHeavyRate(input);
  const loweredRate = computeLoweredHeavyRate(input);
  const result = loweredRate === undefined
    ? generalBranch(input, gain, shortRate, fullHeavyRate)
    : generalBranch(input, gain, shortRate, loweredRate, fullHeavyRate);

  // R14: 1주택 비과세 폴백 사유 notes 활성화 (dead code 제거).
  if (input.houses === 1) {
    let failNote: TransferNoticeKey | null = null;
    if (input.holdYears < 2) failNote = "single-house-fail-hold";
    else if (input.isRegulatedAtAcquisition && input.livedYears < 2) failNote = "single-house-fail-live";
    if (failNote) return { ...result, notes: [...result.notes, failNote] };
  }
  return result;
}
