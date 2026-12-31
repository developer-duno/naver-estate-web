/**
 * 보이는 미분양 수의 이름·출처 글자 (세션 596 — 👤 2026-12-31 결정 · 미분양 사이트와 같은 글자)
 *
 * 청약홈 수는 「남은 세대」가 아니라 그 공고의 추가 모집 세대수라 이름이 다르다.
 * 종류 판정은 서버 한 곳(`backend/db/mb_query_helpers.py unsold_kind`) — 화면은 응답의
 * `unsold_kind` 만 본다. 칸이 없으면(옛 서버) 「미분양 N세대」만 그린다.
 */
import type { MbApartment } from "@/types/mibunyang";
import { unsoldListAuthority } from "./mb-unsold-hidden";

const RECRUIT_NAME = "추가 모집";

/** 수의 이름 — 청약홈은 「추가 모집」, 그 밖은 「미분양」 */
export function unsoldName(apt: Pick<MbApartment, "unsold_kind">): string {
  return apt.unsold_kind === "recruit" ? RECRUIT_NAME : "미분양";
}

/** 출처와 달 — 「청약홈 2026년 9월 공고」 · 「대구시 명단 2026년 10월」. 달이 없으면 달 없이, 종류가 없으면 undefined */
export function unsoldSource(apt: Pick<MbApartment, "unsold_kind" | "unsold_as_of" | "region">): string | undefined {
  const ym = /^(\d{4})-(\d{2})/.exec(apt.unsold_as_of ?? "");
  const month = ym && `${ym[1]}년 ${Number(ym[2])}월`;
  switch (apt.unsold_kind) {
    case "recruit":
      return ["청약홈", month, "공고"].filter(Boolean).join(" ");
    case "listed":
      return [unsoldListAuthority(apt.region), "명단", month].filter(Boolean).join(" ");
    default:
      return undefined;
  }
}

/** 한 줄 전체 — 「추가 모집 187세대 · 청약홈 2026년 9월 공고」. 낼 수가 없으면 null */
export function unsoldLine(apt: MbApartment): string | null {
  if (apt.unsold == null) return null;
  return [`${unsoldName(apt)} ${apt.unsold.toLocaleString()}세대`, unsoldSource(apt)].filter(Boolean).join(" · ");
}

/** 좁은 칸에서 수 뒤에 붙이는 글자 — 청약홈 수만 「추가 모집」, 그 밖은 빈 글자 */
export function unsoldNote(apt: Pick<MbApartment, "unsold" | "unsold_kind">): string {
  return apt.unsold != null && apt.unsold_kind === "recruit" ? RECRUIT_NAME : "";
}
