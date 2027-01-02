/**
 * robots.txt(세션 485 PR 3c-2, 설계 pr3c §2-4 · 결정 14·17·18 · v2 Y4) —
 * `*`·학습 봇 묶음에 공통 차단 전부 · 조사 봇은 사이트 전체 차단 · `*` 묶음은 /complex/·/region/ 열림 · 학습 봇 묶음은 둘 다 막힘 · 학습 봇 목록 그대로 · 사이트맵 3개.
 * 실행: npx vitest run src/app/__tests__/robots.test.ts
 */
import { describe, expect, it } from "vitest";
import robots, { AI_TRAINING_BOTS, COMMON_DISALLOW, DAUM_VERIFICATION, HOME_LOOP_BOTS, SEO_TOOL_BOTS, robotsText } from "@/lib/robots";

const conf = robots();
const rules = Array.isArray(conf.rules) ? conf.rules : [conf.rules];
const asList = (v: string | string[] | undefined) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const star = rules.find((r) => r.userAgent === "*")!;
const training = rules.find((r) => r.userAgent === AI_TRAINING_BOTS)!;
const seoTools = rules.find((r) => r.userAgent === SEO_TOOL_BOTS)!;
const homeLoop = rules.find((r) => r.userAgent === HOME_LOOP_BOTS)!;

describe("robots — 공통 차단", () => {
  it("공통 목록 = 옛 목록에서 /complex/ 를 빼고 새 비밀번호 화면을 더한 것(순서 그대로)", () => {
    expect(COMMON_DISALLOW).toEqual([
      "/admin",
      "/admin/",
      "/login",
      "/signup",
      "/forgot-password",
      "/reset-password",
      "/verify",
      "/compare",
      "/mibunyang/compare",
      "/mibunyang/",
      "/search",
      "/pricing",
    ]);
  });

  it("묶음은 넷(`*` · 학습 봇 · 조사 봇 · 첫 화면만 막는 봇)이고, 조사 봇 말고는 공통 차단을 전부 갖는다", () => {
    expect(rules).toHaveLength(4);
    for (const r of [star, training, homeLoop]) {
      const dis = asList(r.disallow);
      for (const p of COMMON_DISALLOW) expect(dis).toContain(p);
      // `Allow: /` 를 맨 앞에 두면 처음 맞는 줄을 따르는 해석기가 차단 줄을 못 본다(세션 488) — 어느 묶음에도 allow 를 두지 않는다
      expect(r.allow).toBeUndefined();
    }
  });
});

describe("robots — `*` 묶음", () => {
  it("/complex/·/region/ 은 막지 않는다", () => {
    const dis = asList(star.disallow);
    expect(dis).not.toContain("/complex/");
    expect(dis).not.toContain("/region/");
    expect(dis.some((p) => p.startsWith("/complex") || p.startsWith("/region"))).toBe(false);
  });
  it("차단 목록 = 공통 목록 그대로(사이트 전체 차단 \"/\" 같은 덧붙임 0 · 검사관 🟡1)", () => {
    expect(asList(star.disallow)).toEqual(COMMON_DISALLOW);
  });
});

describe("robots — 학습 봇 묶음(결정 18)", () => {
  it("학습 봇 목록 = 결정 18 의 여섯 + 세션 588 의 둘 그대로", () => {
    expect(AI_TRAINING_BOTS).toEqual([
      "GPTBot",
      "ClaudeBot",
      "Google-Extended",
      "Applebot-Extended",
      "meta-externalagent",
      "CCBot",
      "Reflectionbot",
      "ElevenlabsCrawler",
    ]);
    expect(training.userAgent).toEqual(AI_TRAINING_BOTS);
  });

  it("/complex/·/region/ 을 막는다", () => {
    const dis = asList(training.disallow);
    expect(dis).toContain("/complex/");
    expect(dis).toContain("/region/");
  });

  it("검색·인용 봇은 넣지 않는다", () => {
    for (const bot of ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "ElevenlabsBot", "Googlebot", "Yeti"]) {
      expect(AI_TRAINING_BOTS).not.toContain(bot);
    }
  });
});

describe("robots — 광고 조사 봇 묶음(세션 570 · 587 · 588)", () => {
  it("정한 넷만 사이트 전체를 막는다", () => {
    expect(SEO_TOOL_BOTS).toEqual(["AhrefsBot", "SERankingBacklinksBot", "MJ12bot", "serpstatbot"]);
    expect(asList(seoTools.disallow)).toEqual(["/"]);
    expect(seoTools.allow).toBeUndefined();
  });
});

describe("robots — 첫 화면만 막는 봇 묶음(세션 605)", () => {
  it("ExaSearchBot 하나만 · 공통 차단 + 첫 화면 하나(`/$`)뿐이라 단지·지역·글은 열려 있다", () => {
    expect(HOME_LOOP_BOTS).toEqual(["ExaSearchBot"]);
    expect(asList(homeLoop.disallow)).toEqual([...COMMON_DISALLOW, "/$"]);
  });
});

describe("robots — 사이트맵·host", () => {
  it("사이트맵 3개 정확히 · host 그대로", () => {
    expect(conf.sitemap).toEqual([
      "https://xn--2i0b17tjtjo6d.com/sitemap.xml",
      "https://xn--2i0b17tjtjo6d.com/sitemaps/complexes.xml",
      "https://xn--2i0b17tjtjo6d.com/sitemaps/regions.xml",
    ]);
    expect(conf.host).toBe("https://xn--2i0b17tjtjo6d.com");
  });
});

describe("robots.txt 글 — 실제로 나가는 줄", () => {
  const lines = robotsText().trimEnd().split("\n");
  it("봇 이름·차단·host·사이트맵 줄이 설정과 순서까지 같다", () => {
    const group = (agents: string[], dis: string[]) => [
      ...agents.map((a) => `User-Agent: ${a}`),
      ...dis.map((d) => `Disallow: ${d}`),
      "",
    ];
    expect(lines).toEqual([
      ...group(["*"], COMMON_DISALLOW),
      ...group(AI_TRAINING_BOTS, [...COMMON_DISALLOW, "/complex/", "/region/"]),
      ...group(SEO_TOOL_BOTS, ["/"]),
      ...group(HOME_LOOP_BOTS, [...COMMON_DISALLOW, "/$"]),
      `Host: ${conf.host}`,
      ...asList(conf.sitemap).map((s) => `Sitemap: ${s}`),
      "",
      DAUM_VERIFICATION,
    ]);
  });
  it("맨 끝 줄 = 다음 웹마스터도구 확인 줄", () => {
    expect(lines.at(-1)).toMatch(/^#DaumWebMasterTool:[0-9a-f]{64}:\S+$/);
  });
});
