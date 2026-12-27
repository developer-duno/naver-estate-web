"use client";

/**
 * 로그인 회원 전용 데이터 잠금 안내 카드 (B2 게이트 단계3 세션 313 → 세션 481 공개 전환)
 * — 응답이 401/403 이거나 비로그인일 때 빈 에러 대신 표시. 매물·호가·엑셀·공인중개사 인증 약속은 세션 583 에 뺐다(그 화면을 내렸다).
 *
 * reason: "login" = 비로그인·401 → 로그인 안내 / "forbidden" = 403(정지·권한 없음) → 볼 수 없다는 안내만.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ApiError } from "@/lib/api/core";

/** 에러가 로그인·권한 거부(401/403)인지 판정 — isError 분기에서 사용. */
export function isAuthGateError(error: unknown): boolean {
  return error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403);
}

export type LockReason = "login" | "forbidden";

/** 잠금 사유 — 403 이면 "forbidden", 그 밖(401 등)은 "login". */
export function lockReasonOf(error: unknown): LockReason {
  return error instanceof ApiError && error.statusCode === 403 ? "forbidden" : "login";
}

interface Props {
  /** 어떤 데이터가 잠겼는지 (예: "단지 정보", "시세", "실거래가") */
  label?: string;
  /** 잠금 사유 — 기본 "login" */
  reason?: LockReason;
  className?: string;
  /** 로그인 안내 제목·설명을 바꿀 때(소비자 단지 화면 맨 아래 — 세션 482). 없으면 기본 문구 */
  title?: string;
  description?: string;
}

/** 로그인 유도 안내 카드. 로그인 버튼(돌아올 주소 포함). */
export default function LockedDataCard({ label = "이 정보", reason = "login", className, title, description }: Props) {
  const pathname = usePathname();
  const loginHref = pathname && pathname !== "/login"
    ? `/login?redirect=${encodeURIComponent(pathname)}`
    : "/login";
  return (
    <Card className={`text-center py-8 px-4 bg-gray-50 border-gray-200 ${className ?? ""}`}>
      <Lock className="mx-auto h-10 w-10 text-gray-400" aria-hidden="true" strokeWidth={1.5} />
      {reason === "forbidden" ? (
        <p className="mt-3 text-sm font-medium text-gray-700">이 계정으로는 볼 수 없어요</p>
      ) : (
        <>
          <p className="mt-3 text-sm font-medium text-gray-700">
            {title ?? `${label}은(는) 로그인하면 볼 수 있어요`}
          </p>
          <p className="mt-1 text-xs text-gray-500">
            {description ?? "로그인한 뒤 이 화면으로 돌아옵니다"}
          </p>
        </>
      )}
      {reason === "login" && (
        <div className="mt-5 flex items-center justify-center">
          <Link
            href={loginHref}
            className="px-4 py-2 text-sm rounded-md bg-blue-600 text-white hover:bg-blue-700"
          >
            로그인
          </Link>
        </div>
      )}
    </Card>
  );
}
