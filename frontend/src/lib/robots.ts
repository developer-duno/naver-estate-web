import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/constants";

/**
 * 모든 봇 공통 차단 — 인증·관리자·잠긴 페이지 + 아직 닫아 둔 미분양 상세·검색·비교.
 * 단지(/complex/)는 세션 485 PR 3c-2 에서 열었다(서버 렌더 + 본문 robots 메타가 등급별로 색인을 정한다).
 */
export const COMMON_DISALLOW = [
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
  // 세션 400 무료 전환 — 잠긴 페이지(리다이렉트만으론 기존 색인·스니펫이 오래 남음)
  "/pricing",
];

/**
 * AI 학습용 수집 봇(결정 18 · v2 Y4) — 단지·지역 장은 학습에 내주지 않는다. 검색·인용 봇(OAI-SearchBot·ChatGPT-User·
 * Claude-SearchBot·Claude-User·PerplexityBot 등)은 넣지 않는다(`*` 묶음으로 허용). 이름마다 제공사 공식 문서(2026-10-29 확인):
 */
export const AI_TRAINING_BOTS = [
  // https://developers.openai.com/api/docs/bots — "used to crawl content that may be used in training our generative AI foundation models"
  "GPTBot",
  // https://support.claude.com/en/articles/8896518 — "collecting web content that could potentially contribute to their training"
  "ClaudeBot",
  // https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers — 쓰임 = training future generations of Gemini models · 구글 검색 노출엔 영향 없음
  "Google-Extended",
  // https://support.apple.com/en-us/119829 — "opt out of their website content being used to train Apple's general purpose foundation models"
  "Applebot-Extended",
  // https://developers.facebook.com/docs/sharing/webmasters/web-crawlers/ — "crawls the web for use cases such as training foundation AI models"
  "meta-externalagent",
  // https://commoncrawl.org/ccbot — 공개 웹 보관소 수집 봇. 공식 문서에 '학습' 문구는 없지만 결정 18 이 이름으로 막기로 함
  // (👤 2026-10-29 재확인 — 여러 AI 학습 자료의 출처라서)
  "CCBot",
  // https://reflection.ai/bot — "to help build and improve Reflection AI's models"(세션 588 · 2026-12-29 확인)
  "Reflectionbot",
  // https://elevenlabs.io/docs/bots — "collect content that may be used to train ElevenLabs' generative AI models" · 손님 요청용 ElevenlabsBot 은 이름이 달라 안 막힌다
  "ElevenlabsCrawler",
];

/**
 * 광고 조사용 봇(👤 2026-12-22 · 세션 570) — 검색 노출과 무관한데 7일에 6만 번 넘게 와서 사이트 전체를 막는다.
 * https://ahrefs.com/robot — AhrefsBot 은 robots.txt 를 따른다(Site Audit 도구가 쓰는 AhrefsSiteAudit 은 이름이 달라 안 막힌다)
 * SERankingBacklinksBot = 백링크 조사 봇(👤 2026-12-29 「유불리를 확인해서 … 정하면」 · 세션 587) — 7일에 약 9만 9천 번 와서 절반 넘게
 * 저장본 없이 서버가 새로 그렸다. https://seranking.com/backlinks-crawler — robots.txt 를 따르고 길어야 하루 안에 멈춘다고 적혀 있다.
 * MJ12bot(https://mj12bot.com — Majestic 링크 조사)·serpstatbot(https://serpstatbot.com — 백링크 자료) = 세션 588 에 더함. 둘 다 robots.txt 를 따른다고 적혀 있다.
 * 👤 2026-12-29: 회사 안내문에 학습용·광고 조사용이라 적혀 있고 검색에 이점이 없는 봇은 여쭙지 않고 막은 뒤 알린다.
 */
export const SEO_TOOL_BOTS = ["AhrefsBot", "SERankingBacklinksBot", "MJ12bot", "serpstatbot"];

/**
 * 첫 화면만 막는 AI 검색 봇(👤 2027-01-02 「첫 화면만 못 보게」 · 세션 605) — 첫 화면을 되풀이해 불러 하루 7만 → 반나절 49만 번으로 늘었다.
 * 단지·지역·글은 그대로 읽게 둔다. https://crawler.exa.ai/ — robots.txt 를 따르고 이름은 ExaSearchBot(손님 요청용 ExaUser 는 이름이 달라 안 걸린다).
 * 안내문에 `$`(주소 끝) 꼴을 읽는지는 적혀 있지 않다 → 하루 뒤 재서 안 줄면 사이트 전체로 바꾼다.
 */
export const HOME_LOOP_BOTS = ["ExaSearchBot"];

/**
 * `Allow: /` 줄은 두지 않는다(세션 488) — 막지 않은 경로는 원래 허용이라 없어도 같고, 구글·네이버는 순서와 무관하게
 * 더 구체적인 경로를 따른다(네이버 안내 예시 `Disallow: /` 뒤 `Allow: /$` 가 그 방식). 다만 위에서부터 처음 맞는 줄을
 * 따르는 해석기(파이썬 표준 urllib.robotparser 등)는 맨 앞 `Allow: /` 에서 멈춰 학습 봇의 /complex/·/admin 까지 허용으로 읽었다.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", disallow: COMMON_DISALLOW },
      { userAgent: AI_TRAINING_BOTS, disallow: [...COMMON_DISALLOW, "/complex/", "/region/"] },
      { userAgent: SEO_TOOL_BOTS, disallow: "/" },
      { userAgent: HOME_LOOP_BOTS, disallow: [...COMMON_DISALLOW, "/$"] },
    ],
    sitemap: [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/sitemaps/complexes.xml`, `${SITE_URL}/sitemaps/regions.xml`],
    host: SITE_URL,
  };
}

/**
 * 다음(Daum) 웹마스터도구 소유 확인 줄 — 그집얼마.com 등록분(화면에 나가는 공개값 · 세션 569).
 * Next 의 `app/robots.ts` 는 `#` 줄을 못 내서 `app/robots.txt/route.ts` 가 아래 글을 그대로 보낸다.
 */
export const DAUM_VERIFICATION =
  "#DaumWebMasterTool:4bddf921e2719e48ac60c9093a991350d44a9b2007198b1520a823024f9222ee:ubzIveTGtsxhBV8rQHuYmA==";

const toList = (v: string | string[] | undefined): string[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** robots() 를 robots.txt 글로 — 줄 꼴·순서는 Next 가 만들던 것과 같고, 맨 끝에 다음 확인 줄을 붙인다. */
export function robotsText(): string {
  const conf = robots();
  const groups = [conf.rules].flat().map((r) =>
    [
      ...toList(r.userAgent).map((v) => `User-Agent: ${v}`),
      ...toList(r.allow).map((v) => `Allow: ${v}`),
      ...toList(r.disallow).map((v) => `Disallow: ${v}`),
    ].join("\n"),
  );
  const tail = [`Host: ${conf.host}`, ...toList(conf.sitemap).map((v) => `Sitemap: ${v}`)].join("\n");
  return `${[...groups, tail].join("\n\n")}\n\n${DAUM_VERIFICATION}\n`;
}
