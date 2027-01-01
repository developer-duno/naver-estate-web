"use client";

import { keepNumbers } from "@/components/tools/HowItWorks";
import type { AcquisitionNoticeKey } from "@/lib/acquisition-tax";

type AcquisitionNoticeTone = "info" | "warn";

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
  "first-time-base-only": {
    tone: "info",
    title: "생애최초 감면 안내",
    body: "이 계산기는 감면액을 취득세 본세에서만 뺍니다. 지방교육세도 함께 줄어들 수 있으니 정확한 금액은 시·군·구청에 확인하세요.",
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

export default function AcquisitionNotices({ notes }: { notes: AcquisitionNoticeKey[] }) {
  if (notes.length === 0) return null;
  return (
    <div className="space-y-2 break-keep">
      {notes.map((key) => {
        const msg = NOTICE_MESSAGES[key];
        const styles = TONE_STYLES[msg.tone];
        return (
          <div key={key} className={styles.container} role="note">
            <p className={styles.title}>{msg.title}</p>
            <p className={styles.body}>{keepNumbers(msg.body)}</p>
          </div>
        );
      })}
    </div>
  );
}
