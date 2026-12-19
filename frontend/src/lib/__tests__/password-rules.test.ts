/** 비밀번호 규칙·강도 — 회원가입 화면에 있던 값 그대로인지(세션 569 에 공용 함수로 뺌) */
import { describe, expect, it } from "vitest";
import { findPasswordProblem, getPasswordStrength } from "../password-rules";

describe("findPasswordProblem", () => {
  it.each([
    ["Abcdef1!", "Abcdef1!", null],
    ["Abcdef1!", "Abcdef1?", "비밀번호가 일치하지 않습니다."],
    ["Abcde1!", "Abcde1!", "비밀번호는 8자 이상이어야 합니다."],
    ["abcdef1!", "abcdef1!", "비밀번호는 대문자, 소문자, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
    ["ABCDEF1!", "ABCDEF1!", "비밀번호는 대문자, 소문자, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
    ["Abcdefg!", "Abcdefg!", "비밀번호는 대문자, 소문자, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
    ["Abcdefg1", "Abcdefg1", "비밀번호는 대문자, 소문자, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
  ])("%s / %s → %s", (password, confirm, expected) => {
    expect(findPasswordProblem(password, confirm)).toBe(expected);
  });
});

describe("getPasswordStrength", () => {
  it.each([
    ["", 0, ""],
    ["abc", 1, "약함"],
    ["abcdefg1", 2, "보통"],
    ["Abcdefg1", 3, "강함"],
    ["Abcdefg1!", 4, "매우 강함"],
    ["abcdefghijkl", 2, "보통"],
  ])("%s → %i단계 %s", (password, level, label) => {
    expect(getPasswordStrength(password)).toMatchObject({ level, label });
  });
});
