"use client";

import type { TransferNoticeKey } from "@/lib/transfer-tax";

type Tone = "info" | "warn" | "danger";

const NOTICE_MESSAGES: Record<TransferNoticeKey, { title: string; body: string; tone: Tone }> = {
  "disclaimer": {
    tone: "info",
    title: "면책 안내",
    body:
      "본 계산기는 표준 기준 참고치입니다. 4구 보완·상생임대주택·일시적 2주택·재개발/재건축 입주권 등 특례는 미반영. 정확한 세액은 세무사 상담 권장.",
  },
  "out-of-scope": {
    tone: "warn",
    title: "적용 범위 안내",
    body:
      "상가·토지·해외부동산·증여·상속·분양권·입주권은 본 계산기 범위 밖입니다. 별도 세무 상담 필요.",
  },
  "loss-no-tax": {
    tone: "info",
    title: "양도차손 발생",
    body:
      "산출세액 0원. 동일 연도 다른 부동산 양도소득과 통산 가능 (소득세법 §102).",
  },
  "unregistered-70": {
    tone: "danger",
    title: "⚠ 미등기 양도 형사책임",
    body:
      "미등기 거래는 부동산실명법 위반(5년 이하 징역 또는 2억원 이하 벌금)입니다. 본 계산기는 이미 적발된 미등기 양도분의 세액 참고용일 뿐, 미등기 거래를 권장·교사하지 않습니다. 70% 단독 적용, 장기보유공제·기본공제 모두 배제.",
  },
  "single-house-exempt-met": {
    tone: "info",
    title: "1세대1주택 비과세 충족",
    body:
      "12억 이하 양도 + 보유 2년+ + 거주 2년 (조정지역 취득시) 충족. 산출세액 0원.",
  },
  "single-house-prorate": {
    tone: "info",
    title: "12억 초과 안분 적용",
    body:
      "양도가 12억 초과분에 한해 과세. 안분 산식: 양도차익 × (양도가 - 12억) / 양도가. 표2 보유+거주 합산 공제 (최대 80%) 적용.",
  },
  "single-house-prorate-table1": {
    tone: "info",
    title: "12억 초과 안분 적용",
    body:
      "양도가 12억 초과분에 한해 과세. 안분 산식: 양도차익 × (양도가 - 12억) / 양도가. 거주 2년 미만이라 표2 대신 표1 보유기간 공제 (연 2%, 최대 30%) 적용.",
  },
  "single-house-prorate-no-deduction": {
    tone: "info",
    title: "12억 초과 안분 적용",
    body:
      "양도가 12억 초과분에 한해 과세. 안분 산식: 양도차익 × (양도가 - 12억) / 양도가. 보유 3년 미만이라 장기보유공제는 없음.",
  },
  "single-house-fail-hold": {
    tone: "warn",
    title: "보유 2년 미충족 — 비과세 불가",
    body:
      "1세대1주택 비과세는 보유 2년 이상 필수. 보유 기간이 모자라 단기 보유 세율(1년 미만 70% · 1년 이상 2년 미만 60%)로 계산했습니다.",
  },
  "single-house-fail-live": {
    tone: "warn",
    title: "거주 2년 미충족 — 비과세 불가",
    body:
      "조정지역 취득 1주택은 거주 2년 이상 필수. 거주연수 미달로 일반 누진 과세 적용. 상생임대주택 특례 가능성 별도 확인.",
  },
  "short-term-70": {
    tone: "warn",
    title: "단기보유 70% 단일세율",
    body:
      "보유 1년 미만은 70% 단독 과세 (소득세법 §104). 장기보유공제 미적용.",
  },
  "short-term-60": {
    tone: "warn",
    title: "단기보유 60% 단일세율",
    body:
      "보유 1년 이상 2년 미만은 60% 단독 과세. 장기보유공제 미적용.",
  },
  "multi-heavy-suspended": {
    tone: "info",
    title: "한시배제 (지난 양도분 신고용 — 2026-05-09까지 양도분, 중과 0)",
    body:
      "보유 2년 이상 다주택은 2026-05-09까지 판 집에 중과를 빼고 표1 장특공을 적용할 수 있습니다(그날까지 계약하고 기한(4~6개월) 안에 판 집도 같음 · 소득세법 시행령 §167의3①12의2·§167의10①12의2). 그 밖의 양도는 본래 +20%p/+30%p 중과이고, 2027년과 2028년에는 시행령으로 정하는 집에 더 낮은 가산을 씁니다.",
  },
  "multi-heavy-applied": {
    tone: "danger",
    title: "⚠ 다주택 중과 적용",
    body:
      "2주택 +20%p / 3주택 이상 +30%p 가산. 장기보유공제 모두 배제 (소득세법 §95 · §104⑦).",
  },
  "multi-heavy-short-hold": {
    tone: "warn",
    title: "보유 2년 미만은 낮은 가산 없이 계산했습니다",
    body:
      "보유 2년 미만인 집도 낮은 가산을 쓸 수 있는지는 시행령이 정합니다. 아직 정해지지 않아(2026-12-27 확인) 본래 가산과 단기세율 가운데 세금이 큰 쪽으로 계산했습니다.",
  },
  "multi-heavy-contract-exempt": {
    tone: "info",
    title: "2026-05-09까지 계약한 집이라면",
    body:
      "2026-05-09까지 계약하고 기한(4~6개월) 안에 판 집(보유 2년 이상)은 한시배제 대상이니 「강제 적용」을 고르세요.",
  },
  "multi-heavy-file-after-2027": {
    tone: "info",
    title: "2027년에 신고하면 가산이 낮아질 수 있습니다",
    body:
      "2026-05-10부터 2026-12-31까지 판 집을 2027년 1월 1일 이후에 신고하면 가산이 낮아질 수 있으니 「2027년 1월 1일 이후에 신고」 칸을 켜 보세요.",
  },
  "multi-heavy-lowered": {
    tone: "danger",
    title: "⚠ 다주택 중과 — 낮춘 가산으로 계산",
    body:
      "2027년에 파는 집은 2주택 +5%p / 3주택 이상 +10%p, 2028년에 파는 집은 +10%p / +15%p 가산입니다(소득세법 §104⑧). 2026-05-10부터 2026-12-31까지 판 집도 2027년 1월 1일 이후에 신고하면 +5%p / +10%p입니다(부칙 제14조). 장기보유공제는 없습니다. 이 가산은 보유기간 등을 따져 시행령으로 정하는 집에만 쓰는데, 그 조건은 아직 정해지지 않았습니다(2026-12-27 확인). 조건에 맞지 않으면 본래 +20%p / +30%p라서, 두 세액이 다르면 함께 보여 드립니다.",
  },
  "long-residence-deduction": {
    tone: "info",
    title: "오래 산 1주택 기본공제 2,500만원 적용",
    body:
      "2027년 1월 1일 이후에 팔고, 보유기간 중 10년 이상 살았고, 양도가 30억원 이하인 1세대1주택이라 기본공제를 250만원 대신 2,500만원으로 계산했습니다(소득세법 §103① 단서). 기본공제는 한 해에 한 번, 그 해에 판 부동산 전체에 대해 뺍니다. 특수관계인에게 팔면 이 공제를 쓸 수 없어 250만원입니다. 부부가 아닌 사람과 함께 가진 집은 공제를 지분대로 나눕니다. 1세대1주택과 특수관계인의 범위, 거주기간 세는 법은 시행령으로 정하는데 아직 정해지지 않았습니다(2026-12-27 확인).",
  },
  "long-term-reform-2028": {
    tone: "warn",
    title: "2028년부터 장기보유특별공제 계산이 바뀝니다",
    body:
      "2028년 1월 1일 이후에 파는 집은 장기보유특별공제가 거주기간 중심으로 바뀝니다(소득세법 §95 개정 · 법률 제22151호). 이 계산기는 아직 지금 식으로 계산하므로 실제 세액과 다를 수 있습니다.",
  },
  "local-income-tax": {
    tone: "info",
    title: "지방소득세 별도 안내",
    body:
      "본세에 지방소득세 약 10% 별도 부과 (본세 × 0.1). 본 계산기는 본세만 표시.",
  },
  "relief-rental-house": {
    tone: "info",
    title: "상생임대주택 특례 안내",
    body:
      "상생임대차계약(2021.12.20~2026.12.31 체결)을 맺고 임대 기간 등 요건을 갖춘 임대주택은 거주 2년 요건을 보지 않습니다. 다만 임대가 끝난 날부터 1년 안(늦어도 2029.12.31)에 팔아야 합니다. 2026.12.31 이전에 임대가 끝났으면 2027.12.31까지입니다(시행령 §155의3). 이 계산기는 일반 기준이므로 따로 확인하세요.",
  },
  "exemption-forced-after-end": {
    tone: "warn",
    title: "양도일이 한시배제 기간(2026-05-09까지) 뒤입니다",
    body:
      "강제 적용(중과 0)은 보유 2년 이상인 집 가운데 2026-05-09까지 판 집, 또는 그날까지 계약하고 계약금을 받은 뒤 계약일부터 4개월(시행령 표에 적힌 서울 21개 구·경기 일부 지역은 6개월) 안에 판 집에만 맞습니다. 토지거래허가 구역은 그날까지 허가를 신청해 허가를 받아야 하고, 2026-05-10 이후에 계약했으면 2026-09-09(표의 지역은 2026-11-09)까지 팔아야 합니다. 그 밖의 양도는 자동 판정으로 계산하세요. 근거: 소득세법 시행령 §167의3①12의2·§167의10①12의2.",
  },
};

const TONE_STYLES: Record<Tone, { container: string; title: string; body: string }> = {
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
  danger: {
    container: "rounded-md bg-red-50 border border-red-200 px-3 py-2",
    title: "text-xs font-semibold text-red-800",
    body: "text-xs text-red-700",
  },
};

const TONE_ORDER: Record<Tone, number> = { danger: 0, warn: 1, info: 2 };

export default function TransferNotices({ notes }: { notes: TransferNoticeKey[] }) {
  if (notes.length === 0) return null;
  const sorted = [...notes].sort(
    (a, b) => TONE_ORDER[NOTICE_MESSAGES[a].tone] - TONE_ORDER[NOTICE_MESSAGES[b].tone]
  );
  return (
    <div className="space-y-2">
      {sorted.map((key) => {
        const msg = NOTICE_MESSAGES[key];
        const styles = TONE_STYLES[msg.tone];
        return (
          <div key={key} className={styles.container} role="note">
            <p className={styles.title}>{msg.title}</p>
            <p className={styles.body}>{msg.body}</p>
          </div>
        );
      })}
    </div>
  );
}
