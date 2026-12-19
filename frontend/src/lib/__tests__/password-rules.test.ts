/** 비밀번호 규칙·강도 — 대문자는 없어도 된다(사장님 결정 2026-12-20) */
import { describe, expect, it } from "vitest";
import { findPasswordProblem, getPasswordStrength } from "../password-rules";

describe("findPasswordProblem", () => {
  it.each([
    ["Abcdef1!", "Abcdef1!", null],
    ["Abcdef1!", "Abcdef1?", "비밀번호가 일치하지 않습니다."],
    ["Abcde1!", "Abcde1!", "비밀번호는 8자 이상이어야 합니다."],
    ["abcdef1!", "abcdef1!", null],
    ["ABCDEF1!", "ABCDEF1!", null],
    ["abcdef1-", "abcdef1-", null],
    ["abcdef1 ", "abcdef1 ", "비밀번호는 영문, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
    ["abcdef1가", "abcdef1가", "비밀번호는 영문, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
    ["Abcdefg!", "Abcdefg!", "비밀번호는 영문, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
    ["Abcdefg1", "Abcdefg1", "비밀번호는 영문, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
    ["1234567!", "1234567!", "비밀번호는 영문, 숫자, 특수문자를 각 1개 이상 포함해야 합니다."],
  ])("%s / %s → %s", (password, confirm, expected) => {
    expect(findPasswordProblem(password, confirm)).toBe(expected);
  });
});

it("자판의 기호 32개를 모두 특수문자로 쳐 준다", () => {
  for (const symbol of "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~") {
    expect(findPasswordProblem(`abcdef1${symbol}`, `abcdef1${symbol}`), symbol).toBeNull();
  }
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
