// 글의 「7월 16~31일·9월 16~30일」이 가운데 줄(<del>)로 그려지지 않는지 본다(세션 582).
// next.config.ts 가 실제로 쓰는 remark-gfm 옵션을 읽어 글 전부를 컴파일한다.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BLOG = path.join(ROOT, "src/content/blog");

/** 설정 파일에서 주석을 뺀 뒤 singleTilde 값을 읽는다(없으면 라이브러리 기본값 true). 플러그인은 한 번만 적혀 있어야 한다. */
function gfmOptions() {
  const config = readFileSync(path.join(ROOT, "next.config.ts"), "utf8")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  expect(config.match(/remark-gfm/g), "next.config.ts 의 remark-gfm 은 한 번만").toHaveLength(1);
  return { singleTilde: !/\[\s*"remark-gfm",\s*\{\s*singleTilde:\s*false\s*,?\s*\}\s*,?\s*\]/.test(config) };
}

async function hasStrike(source, options) {
  const out = String(await compile(source, { remarkPlugins: [[remarkGfm, options]] }));
  return /_components\.del\b/.test(out);
}

describe("글의 물결표", () => {
  it("우리 설정으로는 물결표 하나가 줄로 바뀌지 않고, 기본값이면 바뀐다", async () => {
    const line = "7월 16~31일·9월 16~30일에 냅니다.";
    expect(await hasStrike(line, gfmOptions())).toBe(false);
    expect(await hasStrike(line, {})).toBe(true); // 시험이 정말 이 결함을 볼 수 있는지
  });

  it("글 전부에 뜻하지 않은 가운데 줄이 없다", async () => {
    const files = readdirSync(BLOG).filter((f) => f.endsWith(".mdx"));
    expect(files.length).toBeGreaterThan(20);
    const bad = [];
    for (const f of files) if (await hasStrike(readFileSync(path.join(BLOG, f), "utf8"), gfmOptions())) bad.push(f);
    expect(bad).toEqual([]);
  });
});
