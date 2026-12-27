"use client";

import type { ReactNode } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";

interface Props {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}

/** 로그인·가입 틀 — 출처 뱃지는 두지 않는다. 자료 출처는 모든 화면의 바닥글에 있다(세션 583) */
export function AuthLayout({ title, description, children }: Props) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[calc(100vh-200px)] px-4 py-8">
      <Card className="w-full max-w-md">
        <CardHeader>
          <h1 className="font-heading text-xl leading-snug font-medium">{title}</h1>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </div>
  );
}
