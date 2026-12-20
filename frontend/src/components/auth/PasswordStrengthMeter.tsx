import { getPasswordStrength } from "@/lib/password-rules";

/** 비밀번호 강도 막대 4칸 + 글자 — 회원가입·새 비밀번호 정하기 공용 */
export function PasswordStrengthMeter({ password }: { password: string }) {
  if (!password) return null;
  const strength = getPasswordStrength(password);
  return (
    <div>
      <div className="flex gap-1 mb-1">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className={`h-1 flex-1 rounded-full ${i <= strength.level ? strength.color : "bg-gray-200"}`}
          />
        ))}
      </div>
      <span className={`text-xs ${strength.level <= 1 ? "text-red-500" : strength.level <= 2 ? "text-orange-500" : "text-green-600"}`}>
        비밀번호 강도: {strength.label}
      </span>
    </div>
  );
}
