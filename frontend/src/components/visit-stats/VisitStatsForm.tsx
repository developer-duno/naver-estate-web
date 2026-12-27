"use client";

import { useId, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import type { Consent } from "@/lib/visit-stats/consent";

/**
 * 방문 통계 동의 글과 칸 — 띠(VisitStatsStrip)와 설정 창(VisitStatsDialog)이 같은 글을 쓴다(세션 584).
 *
 * ⚠ 글은 사장님이 그림으로 고르신 그대로다. 모으는 것·보내는 곳·보관 기간이 바뀌면
 *   lib/visit-stats/consent.ts 의 CONSENT_VERSION 과 개인정보처리방침을 함께 고친다.
 */
type Boxes = Pick<Consent, "collect" | "transfer">;

const BOXES: { name: keyof Boxes; title: string; detail: string }[] = [
  {
    name: "collect",
    title: "(선택) 방문 기록 모으기",
    detail: "본 화면과 머문 시간, 누른 기능, 기기 종류, 접속 IP와 대략의 지역, 방문자 번호 · ",
  },
  {
    name: "transfer",
    title: "(선택) 미국 구글로 보내기",
    detail: "위 기록을 Google LLC에 맡겨 통계를 냅니다 · ",
  },
];

const DETAILS: [string, string][] = [
  ["받는 곳", "Google LLC(미국 · googlekrsupport@google.com)"],
  [
    "보내는 것",
    "본 화면의 주소와 제목(단지 번호와 이름 포함) · 바로 전 화면의 주소(다른 사이트는 이름만) · 어느 홍보 글에서 오셨는지 · 방문 시각과 횟수, 머문 시간 · 계산기 사용, 알림 신청, 공유, 가입을 했는지 · 언어 · 기기 종류와 기종, 운영체제와 브라우저(판 번호 포함), 화면 크기 · 접속 IP와 대략의 지역 · 쿠키의 방문자 번호",
  ],
  ["보내지 않는 것", "이름 · 연락처 · 이메일 · 회원 아이디 · 검색어 · 계산기에 넣은 숫자"],
  ["쓰는 곳", "통계를 내어 화면과 홍보를 고치는 데"],
  ["보내는 때와 방법", "동의한 뒤 화면을 보거나 기능을 쓸 때마다 암호화된 통신으로"],
  ["보관", "방문자별 기록은 14개월 뒤 지워지고 합계만 남습니다. 쿠키는 이 기기에 마지막 방문부터 최대 2년"],
  [
    "그만두기",
    "화면 맨 아래 「방문 통계 설정」에서 언제든 끌 수 있고, 이미 보낸 기록도 구글에 지워 달라고 요청합니다",
  ],
];

export const ANSWER_BUTTON =
  "min-h-11 rounded-[10px] border border-brand-navy bg-white px-3 font-bold text-brand-navy hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:border-[#c9d2e0] disabled:text-[#8a94a6] disabled:hover:bg-white";

interface Props {
  headingId?: string;
  onAnswer: (answer: Consent["answer"], boxes: Boxes) => void;
}

export default function VisitStatsForm({ headingId, onAnswer }: Props) {
  const id = useId();
  const [boxes, setBoxes] = useState<Boxes>({ collect: false, transfer: false });
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="flex min-h-0 flex-col text-sm text-brand-navy">
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        <p id={headingId} className="text-base font-bold">
          방문 통계에 넣어도 될까요?
        </p>
        <p className="mt-1 text-brand-muted">
          어떤 화면이 도움이 됐는지 세어 고치는 데 씁니다. 동의하지 않아도 모두 그대로 쓸 수 있어요. 만 14세 미만이면
          「괜찮아요」를 눌러 주세요.
        </p>
        {BOXES.map(({ name, title, detail }) => (
          <label key={name} htmlFor={`${id}-${name}`} className="mt-2.5 flex cursor-pointer items-start gap-2.5">
            <Checkbox
              id={`${id}-${name}`}
              checked={boxes[name]}
              onCheckedChange={(checked) => setBoxes((prev) => ({ ...prev, [name]: checked === true }))}
              aria-labelledby={`${id}-${name}-title`}
              aria-describedby={`${id}-${name}-detail`}
              className="mt-px size-5 border-2 border-brand-navy bg-white data-checked:border-brand-navy data-checked:bg-brand-navy"
            />
            <span className="min-w-0">
              <strong id={`${id}-${name}-title`} className="block">
                {title}
              </strong>
              <span id={`${id}-${name}-detail`}>
                {detail}
                <strong>14개월 보관</strong>
              </span>
            </span>
          </label>
        ))}
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-controls={`${id}-details`}
          className="mt-1 min-h-9 text-brand-muted underline underline-offset-2 hover:text-brand-navy focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          무엇을 어떻게 보내나요
        </button>
        <div
          id={`${id}-details`}
          hidden={!expanded}
          className="mt-1 space-y-1.5 border-t border-brand-line pt-2.5 text-[13px] leading-normal text-brand-muted"
        >
          {DETAILS.map(([name, text]) => (
            <p key={name}>
              <strong className="text-brand-navy">{name}</strong> {text}
            </p>
          ))}
        </div>
      </div>
      <div className="mt-2.5 grid shrink-0 grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!(boxes.collect && boxes.transfer)}
          onClick={() => onAnswer("agree", boxes)}
          className={ANSWER_BUTTON}
        >
          동의
        </button>
        <button type="button" onClick={() => onAnswer("decline", boxes)} className={ANSWER_BUTTON}>
          괜찮아요
        </button>
      </div>
    </div>
  );
}
