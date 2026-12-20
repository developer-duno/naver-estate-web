"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CircleCheck, Link2Off, Loader2, MailQuestion, type LucideIcon } from "lucide-react";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { checkRecoveryLink, markRecoveryLinkUsed, type BlockedLinkState, type RecoveryLink } from "@/lib/recovery-link";
import { NewPasswordForm } from "./NewPasswordForm";

const PAGE_TITLE = "새 비밀번호 정하기";

/** 입력칸이 없는 화면들 — 바꿈 끝 + 막힌 까닭(메일 링크는 한 번 열면 끝이라 어느 쪽이든 새 메일이 필요하다) */
type NoticeState = BlockedLinkState | "other-account" | "done";
const NOTICES: Record<NoticeState, { icon: LucideIcon; title: string; description: string; action: string }> = {
  done: {
    icon: CircleCheck,
    title: "비밀번호를 바꿨습니다",
    description: "이미 로그인되어 있습니다. 다음부터 새 비밀번호로 로그인해 주세요.",
    action: "첫 화면으로 가기",
  },
  expired: {
    icon: Link2Off,
    title: "시간이 지났거나 이미 쓴 링크입니다",
    description: "메일 속 링크는 한 번만 쓸 수 있습니다. 새 메일을 요청해 주세요.",
    action: "다시 요청하기",
  },
  "other-device": {
    icon: Link2Off,
    title: "메일을 요청한 곳에서 열어 주세요",
    description:
      "비밀번호 찾기를 누른 그 기기, 그 브라우저에서 열어야 합니다. 이 링크는 이제 쓸 수 없으니, 여기서 새 메일을 요청해 이 브라우저에서 열어 주세요.",
    action: "다시 요청하기",
  },
  "other-account": {
    icon: Link2Off,
    title: "다른 계정으로 로그인되어 있습니다",
    description: "그사이 로그인한 계정이 바뀌어 비밀번호를 바꾸지 않았습니다. 메일 속 링크를 새로 요청해 주세요.",
    action: "다시 요청하기",
  },
  failed: {
    icon: Link2Off,
    title: "링크를 확인하지 못했습니다",
    description: "인터넷 연결을 확인하고 새 메일을 요청해 주세요.",
    action: "다시 요청하기",
  },
  none: {
    icon: MailQuestion,
    title: "메일 속 링크로 들어와 주세요",
    description: "비밀번호 찾기에서 메일을 요청하면, 새 비밀번호를 정하는 링크를 보내 드립니다.",
    action: "비밀번호 찾기",
  },
};

export function ResetPasswordClient({ hasCode }: { hasCode: boolean }) {
  const [link, setLink] = useState<RecoveryLink | { state: NoticeState | "checking" }>({ state: "checking" });

  useEffect(() => {
    let alive = true;
    void checkRecoveryLink(hasCode).then((next) => {
      if (alive) setLink(next);
    });
    return () => { alive = false; };
  }, [hasCode]);

  if (link.state === "ready") {
    return (
      <AuthLayout
        title={PAGE_TITLE}
        description={<span className="break-keep wrap-anywhere">{link.email} 계정의 새 비밀번호를 정해 주세요</span>}
        hideBadges
      >
        <NewPasswordForm
          userId={link.userId}
          onClose={(state) => {
            markRecoveryLinkUsed();
            setLink({ state });
          }}
        />
      </AuthLayout>
    );
  }

  if (link.state === "checking") {
    return (
      <AuthLayout title={PAGE_TITLE} hideBadges>
        <div role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          링크를 확인하고 있습니다...
        </div>
      </AuthLayout>
    );
  }

  const notice = NOTICES[link.state];
  return (
    <AuthLayout title={PAGE_TITLE} hideBadges>
      <div className="break-keep">
        <EmptyState
          icon={notice.icon}
          title={notice.title}
          description={notice.description}
          action={
            <Button asChild className="bg-accent-blue hover:bg-accent-blue/90 text-white">
              <Link href={link.state === "done" ? "/" : "/forgot-password"}>{notice.action}</Link>
            </Button>
          }
        />
      </div>
    </AuthLayout>
  );
}
