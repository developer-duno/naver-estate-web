/**
 * 서비스 이름 「그집얼마」 — 옛 이름이 손님 화면 글에 다시 들어오지 않게 한다(세션 569).
 * src·public 의 글 파일을 전부 읽는다. 시험 파일은 빼고, 옛 이름을 일부러 적은 줄만 예외로 둔다.
 * 실행: npx vitest run src/app/__tests__/service-name.test.ts
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = process.cwd(); // frontend/
const OLD_NAME = /2u ?부동산|2u 쪽/gi;
/** 손님 글(블로그·public)에서는 주소가 아닌 홀로 쓴 「2u」도 옛 이름으로 본다 */
const LONE_2U = /2u(?!\.pe\.kr)/i;
const TEXT_FILE = /\.(tsx?|mdx?|css|svg|txt|json|html|xml)$/;

/** 옛 이름이 남아야 하는 곳과 그 개수 — 약관 제1조 1 · 방침 개정 예고 1 + 개정 이력 1 */
const ALLOWED: Record<string, number> = {
  "src/app/terms/page.tsx": 1,
  "src/app/privacy/page.tsx": 2,
};

/** 이름이 꼭 있어야 하는 곳 — 사라지거나 파일을 못 읽으면 여기서 잡힌다 */
const MUST_HAVE = [
  "src/app/layout.tsx",
  "src/app/manifest.ts",
  "src/app/opengraph-image.tsx",
  "src/components/Footer.tsx",
  "src/components/Header.tsx",
  "src/components/StructuredData.tsx",
  "src/lib/rss.ts",
  "public/llms.txt",
];

const files = ["src", "public"].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && TEXT_FILE.test(e.name) && !/\.test\.tsx?$/.test(e.name))
    .map((e) => relative(ROOT, join(e.parentPath, e.name)).split(sep).join("/")),
);
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

describe("서비스 이름", () => {
  it("옛 이름은 약관 제1조·방침 개정 예고와 이력에만 있다", () => {
    const found = Object.fromEntries(
      files.map((f) => [f, read(f).match(OLD_NAME)?.length ?? 0] as const).filter(([, n]) => n > 0),
    );
    expect(found).toEqual(ALLOWED);
  });

  it("블로그 글과 public 글에 홀로 쓴 「2u」 가 없다", () => {
    const guest = files.filter((f) => f.startsWith("src/content/") || f.startsWith("public/"));
    expect(guest.length).toBeGreaterThan(20);
    expect(guest.filter((f) => LONE_2U.test(read(f)))).toEqual([]);
  });

  it("공유 카드에 나가는 사이트 이름이 새 이름이다", () => {
    expect(read("src/app/layout.tsx")).toContain('siteName: "그집얼마"');
  });

  it("새 이름이 머리글·꼬리말·구조화 자료·공유 그림·안내 파일에 있다", () => {
    expect(MUST_HAVE.filter((f) => !files.includes(f) || !read(f).includes("그집얼마"))).toEqual([]);
  });
});
