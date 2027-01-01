/** 취득세 계산기에 반영한 법 개정과 계산 고침(세션 603). 띠·꼬리표는 firstHome2027, 「바뀐 기록」은 changeLog 를 쓴다. */
import type { ChangeLogEntry } from "@/components/tools/HowItWorks";
import type { LawChange } from "@/lib/law-change";

export const firstHome2027: LawChange = {
  id: "first-home-2027",
  effectiveDate: "2027-01-01",
  // 합쳐서 올리는 날로 맞춘다 — sitemap.ts 의 취득세 줄과 사용법 글(acquisition-tax-tool-guide.mdx)의 「고친 날」도 같은 날
  appliedDate: "2027-01-01",
  title: "2027년 1월 1일부터 바뀐 생애최초 감면을 반영했습니다",
  smallTitle: "2027년 1월 1일부터 생애최초 감면이 바뀌었습니다",
  points: [
    "40세 미만이면 집 종류와 크기에 관계없이 300만원까지 빼 줍니다(전에는 대부분 200만원).",
    "오피스텔도 감면 대상이 됐습니다.",
    "계약한 날이 아니라 잔금일이 2027년 1월 1일 이후인 12억원 이하 집이나 오피스텔부터입니다.",
  ],
  basis: "지방세특례제한법 제36조의3(법률 제22178호, 2026년 12월 31일 관보)",
  // 취득세 신고 기한이 취득일부터 60일(지방세법 제20조 제1항)이라 1월 잔금분이 3월까지 온다
  bigUntil: "2027-03-31",
  smallUntil: "2027-12-31",
  tagLabel: "2027년 개정",
};

/** 새 기록은 자기 날짜를 따로 적어 맨 위에 더한다 — 위 appliedDate 는 건드리지 않는다 */
export const changeLog: ChangeLogEntry[] = [
  {
    date: firstHome2027.appliedDate,
    kind: "법 개정 반영",
    text: "2027년 1월 1일 시행된 지방세특례제한법 제36조의3 개정(법률 제22178호)을 넣었습니다. 40세 미만 300만원, 오피스텔 감면, 작은 오피스텔 300만원이 새로 들어갔습니다.",
  },
  {
    date: firstHome2027.appliedDate,
    kind: "계산 고침",
    text: "생애최초 감면을 받는 전용 85㎡ 이하 집(수도권 밖 읍·면의 도시지역이 아닌 곳은 100㎡ 이하)의 지방교육세를 감면 뒤 취득세의 10%로 고쳤습니다. 전에는 감면 전 취득세의 10%로 셈했습니다.",
  },
];
