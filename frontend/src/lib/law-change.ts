/**
 * 법·기준이 바뀐 것을 화면에 알리는 자료와 단계(세션 603 · 사장님 2027-01-01 「바뀐 티를 확실히」).
 * 큰 띠 → 접힌 한 줄 → 내림. 단계는 서버가 오늘(한국 날짜)로 정해 화면에 넘긴다 — 브라우저에서 날짜를 재지 않는다.
 */
export interface LawChange {
  id: string;
  /** 시행일 (YYYY-MM-DD) */
  effectiveDate: string;
  /** 우리가 계산기를 고쳐 올린 날 (YYYY-MM-DD) — 띠의 「계산기 고친 날」과 「바뀐 기록」이 이 값을 쓴다 */
  appliedDate: string;
  /** 큰 띠 제목 */
  title: string;
  /** 한 줄 단계 제목 */
  smallTitle: string;
  points: string[];
  /** 근거 법령 */
  basis: string;
  /** 자세히 보기 — 주소가 없으면 링크를 그리지 않는다 */
  href?: { label: string; path: string };
  /** 큰 띠를 보이는 마지막 날 (그날 포함) */
  bigUntil: string;
  /** 한 줄과 꼬리표를 보이는 마지막 날 (그날 포함) */
  smallUntil: string;
  /** 바뀐 값 옆에 붙는 꼬리표 글자 — 부품에 직접 적지 않는다 */
  tagLabel: string;
}

export type LawChangePhase = "big" | "small" | "off";

/** 오늘(한국 날짜 YYYY-MM-DD)의 단계 */
export function lawChangePhase(change: Pick<LawChange, "bigUntil" | "smallUntil">, today: string): LawChangePhase {
  if (today <= change.bigUntil) return "big";
  return today <= change.smallUntil ? "small" : "off";
}

/** "2027-01-01" → "2027년 1월 1일" */
export function formatKoreanDate(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${y}년 ${Number(m)}월 ${Number(d)}일`;
}
