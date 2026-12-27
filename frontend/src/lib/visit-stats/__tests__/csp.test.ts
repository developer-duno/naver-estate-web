/**
 * 구글 주소는 방문 통계 스위치가 켜진 빌드에서만 열린다(세션 584)
 * 실행: npx vitest run src/lib/visit-stats/__tests__/csp.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@next/mdx", () => ({ default: () => (config: unknown) => config }));
beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

async function csp(id: string): Promise<Record<string, string>> {
  vi.stubEnv("NEXT_PUBLIC_GA_ID", id);
  const { default: config } = await import("../../../../next.config");
  const all = (await config.headers?.())?.flatMap((h) => h.headers) ?? [];
  const value = all.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
  return Object.fromEntries(value.split("; ").map((part) => [part.split(" ")[0], part]));
}

describe("CSP 의 구글 주소", () => {
  it.each(["", "UA-1", "G-"])("스위치가 「%s」이면 하나도 없다", async (id) => {
    expect(Object.values(await csp(id)).join(";")).not.toMatch(/googletagmanager|google-analytics/);
  });

  it("켜면 스크립트와 전송 주소만 열고, 사진 꼴 전송은 열지 않는다", async () => {
    const rules = await csp("G-TEST000000");
    expect(rules["script-src"]).toContain(" https://www.googletagmanager.com");
    expect(rules["connect-src"]).toContain(" https://*.google-analytics.com");
    expect(rules["img-src"]).not.toContain("google");
  });
});
