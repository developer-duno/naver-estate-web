/**
 * 구글로 보내는 화면 주소와 제목에 손님이 친 글자가 섞이지 않는지(세션 584)
 * 실행: npx vitest run src/lib/visit-stats/__tests__/screen.test.ts
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { describeReferrer, describeScreen, isExcluded, isSafeTitle } from "../screen";

const SITE = "https://xn--2i0b17tjtjo6d.com";
const address = (pathname: string, search = "") => describeScreen(SITE, pathname, search).address;

describe("보내는 주소", () => {
  it("「?」 뒤는 버리고 홍보 표시 두 가지만 남긴다", () => {
    expect(address("/search", "q=홍길동&utm_source=blog&utm_medium=post_1&utm_campaign=x&gclid=1")).toBe(
      `${SITE}/search?utm_source=blog&utm_medium=post_1`,
    );
    expect(address("/tools/property-tax", "price=900000000")).toBe(`${SITE}/tools/property-tax`);
  });

  it("홍보 표시도 영문·숫자·밑줄·붙임표 40자까지만", () => {
    expect(address("/", `utm_source=${"a".repeat(40)}`)).toBe(`${SITE}/?utm_source=${"a".repeat(40)}`);
    for (const bad of ["a".repeat(41), "홍길동", "a@b.com", "a b", ""]) {
      expect(address("/", new URLSearchParams({ utm_source: bad }).toString())).toBe(`${SITE}/`);
    }
  });

  it("우리 화면이 아닌 주소는 손님이 친 글자일 수 있어 정해 둔 이름으로 바꾼다", () => {
    for (const path of ["/홍길동", "/010-0000-0000", "/complex/hong", "/blog/a@b.com", "/region/11110/x", "/search/kim"]) {
      expect(describeScreen(SITE, path, "?q=1")).toEqual({
        address: `${SITE}/not-found`,
        fixedTitle: "찾을 수 없는 화면",
      });
    }
  });

  it("app 폴더의 모든 화면이 보내는 화면이거나 보내지 않는 화면이다", () => {
    const samples: Record<string, string> = {
      "[no]": "13543",
      "[sigungu5]": "11110",
      "[dong10]": "1111010100",
      "[id]": "ah-2024910172",
      "[slug]": "jeonse-ratio",
      "[type]": "sale-buyer",
    };
    const root = join(process.cwd(), "src/app");
    const pages = readdirSync(root, { recursive: true })
      .map((file) => String(file).replaceAll("\\", "/"))
      .filter((file) => /(?:^|\/)page\.tsx$/.test(file))
      .map((file) => {
        const parts = file.split("/").slice(0, -1).filter((part) => !part.startsWith("("));
        return `/${parts.map((part) => samples[part] ?? part).join("/")}`;
      });
    expect(pages.length).toBeGreaterThan(30);
    expect(pages.filter((path) => !isExcluded(path) && address(path) !== SITE + path)).toEqual([]);
  });
});

describe("보내지 않는 화면", () => {
  it("로그인·가입·비밀번호·인증·관리자와 그 아래", () => {
    for (const path of ["/login", "/signup", "/forgot-password", "/reset-password", "/verify", "/admin", "/admin/users"]) {
      expect(isExcluded(path), path).toBe(true);
    }
  });

  it("이름이 비슷한 다른 화면은 아니다", () => {
    for (const path of ["/", "/administration", "/login-help", "/complex/13543"]) {
      expect(isExcluded(path), path).toBe(false);
    }
  });
});

describe("제목", () => {
  const fixed = (pathname: string, search = "") => describeScreen(SITE, pathname, search).fixedTitle;

  it("손님 글자가 들어가는 화면은 정해 둔 글자", () => {
    expect(fixed("/search")).toBe("검색");
    expect(fixed("/", "q=홍길동")).toBe("검색");
    expect(fixed("/", "sido=서울특별시&sigungu=강남구")).toBe("검색");
    expect(fixed("/mibunyang", "region=홍길동")).toBe("미분양 현황");
    expect(fixed("/mibunyang/ah-2024910172")).toBe("미분양 상세");
  });

  it("나머지는 화면 제목 — 우리 꼬리가 붙은 것만", () => {
    expect(fixed("/")).toBeNull();
    expect(fixed("/complex/13543")).toBeNull();
    expect(isSafeTitle("은마 실거래가 | 그집얼마")).toBe(true);
    expect(isSafeTitle('"홍길동" 검색 결과 - 아파트·오피스텔')).toBe(false);
    expect(isSafeTitle("")).toBe(false);
  });
});

describe("바로 전 화면", () => {
  it("다른 사이트는 이름만, 우리 사이트는 경로만", () => {
    expect(describeReferrer(SITE, "https://search.naver.com/search.naver?query=홍길동")).toBe("https://search.naver.com/");
    expect(describeReferrer(SITE, `${SITE}/search?q=홍길동`)).toBe(`${SITE}/search`);
  });

  it("보내지 않는 화면·모르는 주소는 비운다", () => {
    for (const from of [`${SITE}/login?next=/x`, "", "이상한 글자", "android-app://com.example.app/홍길동"]) {
      expect(describeReferrer(SITE, from)).toBe("");
    }
  });
});
