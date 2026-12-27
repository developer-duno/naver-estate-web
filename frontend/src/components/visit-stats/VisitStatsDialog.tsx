"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConsent, type Consent } from "@/lib/visit-stats/consent";
import { answerStats } from "@/lib/visit-stats/forget";
import VisitStatsForm, { ANSWER_BUTTON } from "./VisitStatsForm";

function statusText(consent: Consent | null | undefined): string {
  if (consent?.answer !== "agree") return "지금: 꺼져 있음";
  const at = new Date(consent.at);
  if (Number.isNaN(at.getTime())) return "지금: 켜져 있음";
  return `지금: 켜져 있음 (${at.getFullYear()}년 ${at.getMonth() + 1}월 ${at.getDate()}일에 동의)`;
}

interface Props {
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** 지금 켜져 있는지 보여 주고, 켜져 있으면 끄고 꺼져 있으면 띠와 같은 글로 다시 고른다 */
export default function VisitStatsDialog({ id, open, onOpenChange }: Props) {
  const consent = useConsent();
  const on = consent?.answer === "agree";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-md" data-testid="visit-stats-dialog">
        <DialogHeader>
          <DialogTitle>방문 통계 설정</DialogTitle>
          <DialogDescription>{statusText(consent)}</DialogDescription>
        </DialogHeader>
        {on ? (
          <>
            <p className="text-brand-muted">
              끄면 앞으로 보내지 않고, 이미 보낸 기록도 구글에 지워 달라고 요청합니다.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={ANSWER_BUTTON}
                onClick={() => answerStats(id, "decline", { collect: false, transfer: false })}
              >
                끄기
              </button>
              <button type="button" className={ANSWER_BUTTON} onClick={() => onOpenChange(false)}>
                닫기
              </button>
            </div>
          </>
        ) : (
          <VisitStatsForm
            onAnswer={(answer, boxes) => {
              answerStats(id, answer, boxes);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
