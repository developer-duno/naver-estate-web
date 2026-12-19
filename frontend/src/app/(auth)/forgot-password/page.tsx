"use client";

import { useState, type ComponentProps } from "react";
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { createClient } from "@/lib/supabase";
import { useSessionToken } from "@/hooks/useSessionToken";
import { resetRequestErrorText } from "@/lib/password-reset-errors";
import { AuthLayout } from "@/components/auth/AuthLayout";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * 로그인한 사람도 이 화면을 연다(proxy) — 그 사람이 /login 을 누르면 첫 화면으로 밀리므로 단추 글과 가는 곳을 맞춘다.
 * 따로 떼어 둔 까닭: 로그인 확인이 끝날 때 화면 전체를 다시 그리면, 그 전에 적은 이메일이 지워진다.
 */
function BackLink(props: Omit<ComponentProps<typeof Link>, "href" | "children">) {
  const { sessionToken } = useSessionToken();
  return sessionToken
    ? <Link {...props} href="/">첫 화면으로 돌아가기</Link>
    : <Link {...props} href="/login">로그인으로 돌아가기</Link>;
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // 화면이 준비되기 전에 적은 글자는 email 상태에 없다 — 칸에 실제로 적힌 것을 보낸다
    const address = String(new FormData(e.currentTarget).get("email")).trim();
    setEmail(address);
    setError("");
    setLoading(true);

    try {
      const supabase = createClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        address,
        { redirectTo: `${window.location.origin}/reset-password` },
      );

      if (resetError) {
        setError(resetRequestErrorText(resetError));
      } else {
        setSent(true);
      }
    } catch {
      setError("요청 처리 중 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <AuthLayout title="재설정 링크 발송 요청 완료" hideBadges>
        <EmptyState
          icon={MailCheck}
          title="재설정 링크를 보냈어요"
          description={`${email}로 메일을 보냈을 거예요. 1시간 안에 도착합니다.`}
          action={
            <Button asChild variant="link" className="text-accent-blue">
              <BackLink />
            </Button>
          }
        />
        <p className="text-xs text-gray-500 mt-3 text-center break-keep">
          링크는 지금 이 기기, 이 브라우저에서 열어 주세요. 다른 곳에서 열면 비밀번호를 바꿀 수 없습니다.
        </p>
        <p className="text-xs text-gray-500 mt-2 text-center">
          등록된 이메일이면 메일이 도착합니다 (보안상 미등록 이메일도 동일 메시지가 표시됩니다).
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="비밀번호 재설정"
      description="가입 이메일로 재설정 링크를 보내드립니다"
    >
      <form onSubmit={handleSubmit} className="space-y-4 break-keep">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="reset-email">이메일</Label>
          <Input
            id="reset-email"
            name="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="email@example.com"
          />
        </div>

        <Button
          type="submit"
          disabled={loading}
          className="w-full bg-accent-blue hover:bg-accent-blue/90 text-white"
        >
          {loading ? "발송 중..." : "재설정 링크 보내기"}
        </Button>

        <p className="text-center text-sm text-gray-500">
          <BackLink className="text-accent-blue hover:underline" />
        </p>
      </form>
    </AuthLayout>
  );
}
