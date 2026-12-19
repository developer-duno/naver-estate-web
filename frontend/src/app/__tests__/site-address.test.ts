/**
 * 홈페이지 대표 주소 「그집얼마.com」 — 기계가 읽는 자리는 영문 꼴(xn--…), 사람이 읽는 자리는 한글(세션 569).
 * 집 서버 주소(api.2u.pe.kr)는 그대로라 예외로 둔다.
 * 실행: npx vitest run src/app/__tests__/site-address.test.ts
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ROOT = process.cwd(); // frontend/
const SITE = "https://xn--2i0b17tjtjo6d.com";
const OLD_SITE = /(?<!api\.)2u\.pe\.kr/;
const TEXT_FILE = /\.(tsx?|mdx?|css|svg|txt|json|html|xml)$/;

const files = ["src", "public"].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && TEXT_FILE.test(e.name) && !/\.test\.tsx?$/.test(e.name))
    .map((e) => relative(ROOT, join(e.parentPath, e.name)).split(sep).join("/")),
);
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("홈페이지 대표 주소", () => {
  it("환경값이 없으면 새 주소이고, 사람이 읽는 글자와 같은 곳을 가리킨다", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.resetModules();
    const { SITE_URL, SITE_HOST_LABEL } = await import("@/lib/constants");
    expect(SITE_URL).toBe(SITE);
    // 한글 주소를 영문 꼴로 바꾸면 SITE_URL 과 같아야 한다 — 한 글자만 틀려도 남의 주소가 된다
    expect(new URL(`https://${SITE_HOST_LABEL}`).origin).toBe(SITE);
  });

  it("환경값이 있으면 그 값을 쓴다", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://preview.example.com");
    vi.resetModules();
    const { SITE_URL } = await import("@/lib/constants");
    expect(SITE_URL).toBe("https://preview.example.com");
  });

  it("llms.txt 설명과 블로그 그림 7장의 주소 글자가 「그집얼마.com」 이다", () => {
    expect(read("public/llms.txt")).toContain("그집얼마(그집얼마.com)는");
    // 그림마다 「주소 · 분류」 한 줄이 있다 — 주소 꼴 글자를 전부 모아 본다
    const hosts = files
      .filter((f) => f.startsWith("public/blog-hero/") && f.endsWith(".svg"))
      .flatMap((f) => [...read(f).matchAll(/^\s*(\S+\.[a-z]+) · /gm)].map((m) => m[1]));
    expect(hosts).toEqual(Array(7).fill("그집얼마.com"));
  });

  it("손님 화면 글·공개 파일에 옛 홈페이지 주소가 없다", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => OLD_SITE.test(read(f)))).toEqual([]);
  });

  it("llms.txt 링크는 전부 새 주소다", () => {
    const origins = [...read("public/llms.txt").matchAll(/\]\((https?:\/\/[^/)]+)/g)].map((m) => m[1]);
    expect(origins.length).toBeGreaterThan(20);
    expect([...new Set(origins)]).toEqual([SITE]);
  });

  it("IndexNow 알림 스크립트의 사이트·호스트가 새 주소다", () => {
    const py = read("scripts/indexnow_ping.py");
    expect(py).toContain(`SITE = "${SITE}/"`);
    expect(py).toContain(`HOST = "${new URL(SITE).host}"`);
  });
});
