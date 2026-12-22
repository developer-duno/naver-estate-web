/**
 * 「이렇게 계산해요」 예시 글에서 숫자를 순서대로 뽑는 시험 도우미(세션 570).
 * 시험은 뽑은 목록을 계산 함수 값으로 만든 목록과 toEqual 로 맞댄다 — 글의 숫자 하나만 달라도 실패한다.
 */

/** 「5억원」·「3억 5,000만원」·「256만 5,000원」·「0원」 꼴 금액 */
const MONEY = /\d[\d,]*(?:억(?: \d[\d,]*만)?(?: \d[\d,]*)?|만(?: \d[\d,]*)?)?원/g;
/** 「1.67%」·「70%」 꼴 비율(괄호 뒤 % 는 식의 일부라 안 뽑힌다) */
const PERCENT = /\d+(?:\.\d+)?%/g;

export const moneyTokens = (lines: string[]): string[] => lines.join("\n").match(MONEY) ?? [];
export const percentTokens = (lines: string[]): string[] => lines.join("\n").match(PERCENT) ?? [];

/** 원 → 반올림 없이 그대로 읽은 글(「1억 4,000만원」·「256만 5,000원」·「0원」) */
export function wonExact(won: number): string {
  const eok = Math.floor(won / 100_000_000);
  const man = Math.floor((won % 100_000_000) / 10_000);
  const rest = won % 10_000;
  const parts: string[] = [];
  if (eok > 0) parts.push(`${eok}억`);
  if (man > 0) parts.push(`${man.toLocaleString("ko-KR")}만`);
  if (rest > 0) parts.push(rest.toLocaleString("ko-KR"));
  return parts.length ? `${parts.join(" ")}원` : "0원";
}

/** 원 → 만원 단위 반올림 글(「1,169만원」) — 취득세 결과 카드와 같은 반올림 */
export const wonToManwon = (won: number): string => `${Math.round(won / 10_000).toLocaleString("ko-KR")}만원`;

/** 비율(0.0167) → 「1.67%」 · 소수 자릿수를 주면 그만큼(끝 0 은 지움) */
export function pct(rate: number, digits = 2): string {
  return `${Number((rate * 100).toFixed(digits))}%`;
}
