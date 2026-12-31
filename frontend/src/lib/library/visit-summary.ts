/**
 * 수첩에 적은 것을 세고 견주는 순수 함수(세션 600) — 집 탭·아래 막대·견주는 표·「글만 복사하기」가 같이 쓴다.
 * 닫힌 칸(「걸려요」를 푼 뒤 남은 글)은 셈·표·복사 어디에도 넣지 않는다.
 */
import type { VisitItemText } from "./visit-note";
import { HOME_INDEXES, type HomeIndex, type Mark, type VisitState } from "./visit-storage";

export const HOME_NAMES = ["첫째 집", "둘째 집", "셋째 집"] as const;

export function homeName(state: VisitState, home: HomeIndex): string {
  return state.homes[home].name.trim() || HOME_NAMES[home];
}

/** 적는 칸이 열려 있나 */
export function isMemoOpen(item: VisitItemText, mark: Mark | undefined): boolean {
  return Boolean(item.always) || mark?.s === "no";
}

function memoOf(item: VisitItemText, mark: Mark | undefined): string {
  return isMemoOpen(item, mark) ? (mark?.t ?? "").trim() : "";
}

export type CellStatus = "괜찮음" | "걸림" | "적음" | "안 봄";

export function statusOf(item: VisitItemText, mark: Mark | undefined): CellStatus {
  if (mark?.s === "ok") return "괜찮음";
  if (mark?.s === "no") return "걸림";
  return memoOf(item, mark) ? "적음" : "안 봄";
}

export function countStatus(state: VisitState, home: HomeIndex, items: readonly VisitItemText[], status: CellStatus): number {
  return items.filter((it) => statusOf(it, state.homes[home].marks[it.id]) === status).length;
}

/** 그 집에서 누르거나 적은 가짓수 */
export function countSeen(state: VisitState, home: HomeIndex, items: readonly VisitItemText[]): number {
  return items.length - countStatus(state, home, items, "안 봄");
}

/** 하나라도 본 집 */
export function seenHomes(state: VisitState, items: readonly VisitItemText[]): HomeIndex[] {
  return HOME_INDEXES.filter((h) => countSeen(state, h, items) > 0);
}

export const NO_HOME_TEXT = "아직 본 집이 없어요.";

/** 「글만 복사하기」가 담는 글 */
export function visitText(state: VisitState, items: readonly VisitItemText[]): string {
  const homes = seenHomes(state, items);
  if (homes.length === 0) return NO_HOME_TEXT;
  return homes
    .map((h) => {
      const marks = state.homes[h].marks;
      const count = (s: CellStatus) => countStatus(state, h, items, s);
      const lines = [`[${homeName(state, h)}] 괜찮은 것 ${count("괜찮음")}, 걸리는 것 ${count("걸림")}`];
      for (const it of items) {
        const bad = marks[it.id]?.s === "no";
        const memo = memoOf(it, marks[it.id]);
        if (bad || memo) lines.push(`- ${it.title}${bad ? " (걸림)" : ""}: ${memo || "적은 글 없음"}`);
      }
      const left = items.filter((it) => statusOf(it, marks[it.id]) === "안 봄").map((it) => it.title);
      if (left.length > 0) lines.push(`- 아직 안 본 것: ${left.join(", ")}`);
      return lines.join("\n");
    })
    .join("\n\n");
}
