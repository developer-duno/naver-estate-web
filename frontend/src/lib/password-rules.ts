/** 비밀번호 규칙·강도 — 회원가입과 새 비밀번호 정하기(/reset-password)가 같이 쓴다(규칙이 두 벌이 되지 않게) */

// 자판에 있는 기호 전부 — 줄표·밑줄을 빼면 「특수문자를 넣으라」는 글이 거짓이 된다
const SPECIAL_CHAR_REGEX = /[!-/:-@[-`{-~]/;

export interface PasswordStrength {
  level: number;
  label: string;
  color: string;
}

export function getPasswordStrength(password: string): PasswordStrength {
  if (!password) return { level: 0, label: "", color: "" };
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (SPECIAL_CHAR_REGEX.test(password)) score++;

  if (score <= 1) return { level: 1, label: "약함", color: "bg-red-500" };
  if (score <= 2) return { level: 2, label: "보통", color: "bg-orange-500" };
  if (score <= 3) return { level: 3, label: "강함", color: "bg-yellow-500" };
  return { level: 4, label: "매우 강함", color: "bg-green-500" };
}

/** 규칙에 어긋나면 화면에 낼 글, 맞으면 null. 보는 순서 = 두 칸 일치 → 길이 → 글자 종류 */
export function findPasswordProblem(password: string, confirmPassword: string): string | null {
  if (password !== confirmPassword) return "비밀번호가 일치하지 않습니다.";
  if (password.length < 8) return "비밀번호는 8자 이상이어야 합니다.";
  if (!/[a-z]/i.test(password) || !/\d/.test(password) || !SPECIAL_CHAR_REGEX.test(password)) {
    return "비밀번호는 영문, 숫자, 특수문자를 각 1개 이상 포함해야 합니다.";
  }
  return null;
}
