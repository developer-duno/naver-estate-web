/** 가입은 가입 화면에서 세지 않는다 — 끝났다는 표시만 이 브라우저에 두고, 그 뒤 처음 세는 화면에서 한 번 보낸다(세션 584) */
import { safeSetItem } from "@/lib/storage";
import { readConsent, visitStatsId } from "./consent";

export const SIGNUP_KEY = "visit_stats_signup";

/** 가입 신청이 받아들여졌을 때 — 동의하신 분만 표시한다 */
export function markSignup(): void {
  if (visitStatsId() && readConsent()?.answer === "agree") safeSetItem(SIGNUP_KEY, "1", "방문 통계");
}

export function clearSignup(): void {
  try {
    localStorage.removeItem(SIGNUP_KEY);
  } catch {
    // 저장소가 막힌 브라우저 — 표시도 남아 있지 않다
  }
}

/** 표시가 있으면 지우고 true */
export function takeSignup(): boolean {
  try {
    if (localStorage.getItem(SIGNUP_KEY) !== "1") return false;
  } catch {
    return false;
  }
  clearSignup();
  return true;
}
