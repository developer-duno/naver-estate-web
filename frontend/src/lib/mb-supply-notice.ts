/**
 * 평형별 공급 줄을 모집공고별로 가르기.
 *
 * 한 단지에 본 청약과 그 뒤의 추가 모집(무순위·임의공급) 공고가 함께 실린다. 추가 모집은 본 청약에서 남은
 * 집을 다시 모집한 것이라 더하면 같은 집을 두 번 센다 — 그래서 여기서도 합계를 내지 않는다.
 * 가르는 기준 = 청약 일정(schedules)에 그 공고번호가 있으면 본 청약, 없으면 추가 모집.
 */
import type { MbPresaleSchedule, MbUnitSupply } from "@/types";

export interface SupplyNotice {
  noticeNo: string;
  /** 본 청약이면 그 공고의 일정, 추가 모집이면 null */
  schedule: MbPresaleSchedule | null;
  units: MbUnitSupply[];
}

/** 본 청약 먼저 → 추가 모집, 각각 공고번호 큰 것(새 공고)부터. 공고 안의 줄 순서는 서버가 준 그대로 */
export function groupByNotice(units: MbUnitSupply[], schedules: MbPresaleSchedule[]): SupplyNotice[] {
  const scheduleOf = new Map(schedules.map((s) => [s.house_manage_no, s]));
  const groups = new Map<string, SupplyNotice>();
  for (const u of units) {
    const noticeNo = u.house_manage_no;
    const group = groups.get(noticeNo) ?? { noticeNo, schedule: scheduleOf.get(noticeNo) ?? null, units: [] };
    group.units.push(u);
    groups.set(noticeNo, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.schedule != null) - Number(a.schedule != null) ||
      b.noticeNo.localeCompare(a.noticeNo, "en", { numeric: true }),
  );
}

/** 「본 청약 · 2025년 11월 공고 · 190세대」 — 날짜나 세대수가 없으면 그 토막만 뺀다 */
export function mainNoticeTitle(s: MbPresaleSchedule): string {
  const ym = /^(\d{4})-(\d{2})/.exec(s.recruit_date ?? "");
  return [
    "본 청약",
    ym && `${ym[1]}년 ${Number(ym[2])}월 공고`,
    s.tot_supply ? `${s.tot_supply.toLocaleString()}세대` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
