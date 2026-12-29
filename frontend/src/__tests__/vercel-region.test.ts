import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// 화면을 만드는 서버가 서울(icn1)에서 도는지 — 자료는 한국의 집 서버(api.2u.pe.kr)에서 받는다.
// 이 줄이 없으면 Vercel 기본값인 미국 동부(iad1)라, 저장본이 없는 단지 화면을 만들 때마다 태평양을 건넌다(세션 588 · 처음 여는 단지 20곳 중간값 1.21초).
describe("vercel.json — 서버 지역", () => {
  it("서울 한 곳이다", () => {
    const conf = JSON.parse(readFileSync(resolve(process.cwd(), "vercel.json"), "utf8"));
    expect(conf.regions).toEqual(["icn1"]);
  });
});
