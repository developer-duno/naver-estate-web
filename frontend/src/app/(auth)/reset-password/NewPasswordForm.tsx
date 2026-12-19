"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { createClient } from "@/lib/supabase";
import { findPasswordProblem } from "@/lib/password-rules";
import { passwordChangeErrorText } from "@/lib/password-reset-errors";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function NewPasswordForm({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = findPasswordProblem(password, confirmPassword);
    setError(problem ?? "");
    if (problem) return;

    setSaving(true);
    try {
      const { error: updateError } = await createClient().auth.updateUser({ password });
      if (updateError) setError(passwordChangeErrorText(updateError));
      else onDone();
    } catch {
      setError(passwordChangeErrorText({}));
    } finally {
      setSaving(false);
    }
  };

  const inputType = showPassword ? "text" : "password";

  return (
    <form onSubmit={handleSubmit} className="space-y-4 break-keep">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-1.5">
        <div className="flex justify-between items-center">
          <Label htmlFor="new-password">새 비밀번호</Label>
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="text-gray-500 hover:text-gray-700 p-1 -m-1"
            aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 표시"}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <Input
          id="new-password"
          type={inputType}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          placeholder="8자 이상 (대문자+소문자+숫자+특수문자)"
        />
        <PasswordStrengthMeter password={password} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="new-password-confirm">새 비밀번호 확인</Label>
        <Input
          id="new-password-confirm"
          type={inputType}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
          placeholder="비밀번호 재입력"
        />
        {confirmPassword && password !== confirmPassword && (
          <p className="text-xs text-red-500">비밀번호가 일치하지 않습니다</p>
        )}
      </div>

      <Button
        type="submit"
        disabled={saving}
        className="w-full bg-accent-blue hover:bg-accent-blue/90 text-white"
      >
        {saving ? "바꾸는 중..." : "비밀번호 바꾸기"}
      </Button>
    </form>
  );
}
