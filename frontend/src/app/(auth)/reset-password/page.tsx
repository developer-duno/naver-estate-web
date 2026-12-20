import type { Metadata } from "next";
import { ResetPasswordClient } from "./ResetPasswordClient";

export const metadata: Metadata = {
  title: "새 비밀번호 정하기",
  robots: { index: false, follow: false },
};

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** 비밀번호 재설정 메일의 링크가 도착하는 화면 — code 값은 넘기지 않고 있었는지만 넘긴다 */
export default async function ResetPasswordPage({ searchParams }: Props) {
  const { code } = await searchParams;
  return <ResetPasswordClient hasCode={!!code} />;
}
