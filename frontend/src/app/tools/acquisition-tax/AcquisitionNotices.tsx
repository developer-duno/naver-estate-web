"use client";

import { keepNumbers } from "@/components/tools/HowItWorks";
import { fmt } from "@/lib/acquisition-format";
import type { AcquisitionNoticeKey } from "@/lib/acquisition-tax";

type AcquisitionNoticeTone = "info" | "warn";

const CLAWBACK = "산 날부터 3년 안에 팔거나, 증여하거나, 세를 주는 것처럼 다른 용도로 쓰면 감면받은 취득세를 다시 냅니다(배우자에게 지분을 넘기는 것은 제외). 세입자가 살고 있는 집을 산 경우에는 3년을 세는 날이 다를 수 있습니다.";

/** 본문의 {gap} 은 그릴 때 감면액의 20%(감면분 농어촌특별세가 붙을 때의 금액)로 바꾼다 */
const NOTICE_MESSAGES: Record<AcquisitionNoticeKey, { title: string; body: string; tone: AcquisitionNoticeTone }> = {
  "disclaimer": {
    tone: "info",
    title: "면책 안내",
    body: "취득세 과세표준 = 실거래가 (지방세법 제10조의3). 정확한 세액은 시·군·구청 또는 세무사 상담 권장.",
  },
  "multi-house-rural": {
    tone: "info",
    title: "다주택 부속세",
    body: "다주택 중과 취득세율이 8%이면 농어촌특별세는 0.6%, 12%이면 1.0%가 붙습니다(전용 85㎡ 초과일 때 · 수도권 밖 읍·면의 도시지역이 아닌 곳은 100㎡ 초과일 때). 85㎡ 이하 주택은 붙지 않습니다. 공시가격이 수도권 1억원·그 밖 2억원 이하인 집(재개발·재건축 구역은 제외)처럼 중과에서 빠지는 집은 계산에 넣지 않았습니다.",
  },
  "corporation-heavy": {
    tone: "info",
    title: "법인 취득세 12%",
    body: "법인이 집을 사면 집 수와 지역에 관계없이 취득세율이 12%입니다(지방세법 제13조의2). 농어촌특별세는 전용 85㎡(수도권 밖 읍·면의 도시지역이 아닌 곳은 100㎡)를 넘을 때 1.0%, 지방교육세는 0.4%가 붙습니다. 공시가격이 수도권 1억원·그 밖 2억원 이하인 집(재개발·재건축 구역은 제외)이나 사원용 작은 집처럼 중과에서 빠지는 집은 계산에 넣지 않았습니다.",
  },
  "corporation-metro": {
    tone: "info",
    title: "대도시 법인 중과 안내",
    body: "서울 등 과밀억제권역에서 세우거나 지점을 내거나 옮겨 온 지 5년이 안 된 법인이 그 안의 오피스텔·상가를 사면 세율이 더 높아질 수 있습니다(지방세법 제13조 제2항). 이 중과는 계산에 넣지 않았습니다.",
  },
  "first-time-applied": {
    tone: "info",
    title: "생애최초 감면 계산",
    body: `취득세에서 감면액을 빼고, 지방교육세는 남은 취득세의 10%로 셈했습니다. ${CLAWBACK}`,
  },
  "first-time-over85": {
    tone: "info",
    title: "지방교육세·농어촌특별세 셈 기준",
    body: `전용 85㎡(수도권 밖 읍·면의 도시지역이 아닌 곳은 100㎡)를 넘는 집이라 농어촌특별세가 붙습니다. 지방교육세와 농어촌특별세는 감면 전 취득세 기준으로 셈했습니다. 감면을 받을 때 이 두 세금을 어떻게 셈하는지는 2027년 1월 1일까지 저희가 찾은 공식 자료에 답이 없습니다. 답을 확인하면 계산기를 고치고 아래 「바뀐 기록」에 적습니다. 그때 합계가 {gap}원까지 달라질 수 있습니다. ${CLAWBACK}`,
  },
  "first-time-officetel": {
    tone: "warn",
    title: "오피스텔 생애최초 감면 — 농어촌특별세가 더 붙을 수 있습니다",
    body: `오피스텔은 4%로 셈한 취득세에서 감면액을 뺍니다. 감면받은 취득세의 20%인 {gap}원이 농어촌특별세로 더 붙을 수 있는데, 이 합계에는 넣지 않았습니다. 지방교육세와 농어촌특별세는 감면 전 취득세 기준(매매가의 0.4%와 0.2%)으로 셈했습니다. 오피스텔 감면은 2027년 1월 1일에 새로 생겼고, 감면을 받을 때 이 두 세금을 어떻게 셈하는지는 2027년 1월 1일까지 저희가 찾은 공식 자료에 답이 없습니다. 답을 확인하면 계산기를 고치고 아래 「바뀐 기록」에 적습니다. ${CLAWBACK}`,
  },
  "first-time-2026": {
    tone: "info",
    title: "2026년에 잔금을 치렀다면",
    body: "2026년 12월 31일까지 잔금을 치른 집은 옛 규칙입니다. 200만원까지(작은 빌라와 인구감소지역은 300만원까지)이고 오피스텔은 대상이 아닙니다. 이 계산기는 2027년 1월 1일 이후 잔금분으로 셈합니다.",
  },
  "area-85-exempt": {
    tone: "info",
    title: "85㎡ 이하 농어촌특별세 비과세",
    body: "전용 85㎡ 이하 주택은 가진 집 수나 중과 여부와 관계없이 농어촌특별세가 붙지 않습니다.",
  },
  "area-100-exempt": {
    tone: "info",
    title: "100㎡ 이하 농어촌특별세 비과세(읍·면)",
    body: "수도권 밖 읍·면의 도시지역이 아닌 곳은 전용 100㎡ 이하 주택까지 농어촌특별세가 붙지 않습니다.",
  },
  "first-time-rejected": {
    tone: "warn",
    title: "생애최초 적용 불가",
    body: "12억 초과 매물은 생애최초 감면 대상이 아닙니다. 표준세율로 계산했습니다.",
  },
};

const TONE_STYLES: Record<AcquisitionNoticeTone, { container: string; title: string; body: string }> = {
  info: {
    container: "rounded-md bg-gray-50 border border-gray-200 px-3 py-2",
    title: "text-xs font-semibold text-gray-800",
    body: "text-xs text-gray-700",
  },
  warn: {
    container: "rounded-md bg-amber-50 border border-amber-200 px-3 py-2",
    title: "text-xs font-semibold text-amber-800",
    body: "text-xs text-amber-700",
  },
};

export default function AcquisitionNotices({ notes, exemption }: { notes: AcquisitionNoticeKey[]; exemption: number }) {
  if (notes.length === 0) return null;
  const gap = fmt(Math.floor(exemption / 5));
  return (
    <div className="space-y-2 break-keep">
      {notes.map((key) => {
        const msg = NOTICE_MESSAGES[key];
        const styles = TONE_STYLES[msg.tone];
        return (
          <div key={key} className={styles.container} role="note">
            <p className={styles.title}>{msg.title}</p>
            <p className={styles.body}>{keepNumbers(msg.body.replace("{gap}", gap))}</p>
          </div>
        );
      })}
    </div>
  );
}
