/**
 * /blog 목록 페이지 + posts 메타데이터 테스트
 * 실행: npx vitest run src/app/__tests__/blog.test.tsx
 *
 * NOTE: /blog/[slug] 상세 페이지는 dynamic import 와 async server component 라
 * vitest jsdom 에서 직접 렌더하기 어렵다 — 메타데이터 단계까지만 검증한다.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import BlogIndexPage from "../blog/page";
import { POSTS, getPostBySlug } from "../blog/posts";
import { getHeroAsset } from "@/lib/blog-hero";

describe("/blog 목록 페이지", () => {
  it("Hero 제목과 25편 카드가 모두 렌더된다", () => {
    const { container } = render(<BlogIndexPage />);
    expect(screen.getByRole("heading", { name: /부동산 인사이트/, level: 1 })).toBeInTheDocument();
    // 모든 글 제목이 카드에 표시
    POSTS.forEach((post) => {
      expect(container.textContent).toContain(post.title);
    });
  });

  it("draft 글은 '준비 중' 뱃지를 달고 비클릭, 발행 글만 클릭 가능", () => {
    render(<BlogIndexPage />);
    const draftCount = POSTS.filter((p) => p.draft).length;
    const publishedCount = POSTS.filter((p) => !p.draft).length;
    // draft 0개여도 단언 가능하도록 queryAllByText 사용 (getAllByText는 0건이면 throw)
    expect(screen.queryAllByText("준비 중").length).toBe(draftCount);
    // 발행 글만 /blog/[slug] 로 링크됨
    const links = screen.getAllByRole("link");
    const blogPostLinks = links.filter((a) => a.getAttribute("href")?.startsWith("/blog/"));
    expect(blogPostLinks.length).toBe(publishedCount);
    const publishedSlugs = POSTS.filter((p) => !p.draft).map((p) => p.slug).sort();
    const linkedSlugs = blogPostLinks
      .map((a) => a.getAttribute("href")?.replace("/blog/", "") ?? "")
      .sort();
    expect(linkedSlugs).toEqual(publishedSlugs);
  });

  // 단지 화면은 로그인 없이 열린다(세션 583) — 가입 안내 대신 홈의 단지 찾기로 보낸다
  it("맨 아래 상자는 가입이 아니라 홈의 단지 찾기로 링크된다", () => {
    const { container } = render(<BlogIndexPage />);
    expect(screen.getByRole("link", { name: /단지 찾아보기/ })).toHaveAttribute("href", "/");
    expect(container.querySelector('a[href="/signup"]')).toBeNull();
    expect(container.textContent).not.toContain("가입");
  });
});

// 세션 584 — 네이버 매물·매물 상세·중개사 인증 화면이 없어져 내린 글
describe("내린 글 3편", () => {
  const REMOVED = ["realtime-listing", "agent-verification-guide", "asking-price-trend"];
  const blogDir = resolve(__dirname, "../../content/blog");
  // next.config.ts 는 MDX 플러그인 래핑 탓에 import 하지 않고 글자로 본다(next-config-csp-portone.test.ts 와 같은 방식)
  const configSrc = readFileSync(resolve(__dirname, "../../../next.config.ts"), "utf-8");

  it.each(REMOVED)("%s — 글이 없고 옛 주소는 /blog 로 영구 이동한다", (slug) => {
    expect(getPostBySlug(slug)).toBeUndefined();
    expect(existsSync(resolve(blogDir, `${slug}.mdx`))).toBe(false);
    const line = configSrc.split(/\r?\n/).find((l) => l.includes(`source: "/blog/${slug}"`)) ?? "";
    expect(line.trim()).toBe(`{ source: "/blog/${slug}", destination: "/blog", permanent: true },`);
  });

  it("글 안의 /blog/ 링크는 모두 있는 글을 가리킨다", () => {
    const files = readdirSync(blogDir).filter((f) => f.endsWith(".mdx"));
    expect(files.map((f) => f.replace(".mdx", "")).sort()).toEqual(POSTS.map((p) => p.slug).sort());
    const broken = files.flatMap((f) =>
      [...readFileSync(resolve(blogDir, f), "utf-8").matchAll(/\]\(\/blog\/([a-z0-9-]+)/g)]
        .filter((m) => !getPostBySlug(m[1]))
        .map((m) => `${f} → ${m[1]}`),
    );
    expect(broken).toEqual([]);
  });
});

describe("blog/posts 메타데이터", () => {
  it("POSTS — slug 가 모두 unique 하고 발행 글 25편 (전체)", () => {
    expect(POSTS.length).toBe(25);
    const slugs = POSTS.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(25);
    const publishedSlugs = POSTS.filter((p) => !p.draft).map((p) => p.slug).sort();
    expect(publishedSlugs).toEqual([
      "acquisition-tax-tool-guide",
      "asking-vs-actual-price",
      "brokerage-area-tool-guide",
      "buy-timing-signals",
      "compare-workflow",
      "complex-price-analysis",
      "first-home-acquisition-tax-2027",
      "hold-period-special-guide",
      "illegal-loan-filter",
      "jeonse-ratio",
      "mibunyang-batch-compare-guide",
      "mibunyang-detail-bars-guide",
      "mibunyang-detail-sections-guide",
      "mibunyang-for-agents",
      "mibunyang-price-discount-guide",
      "mibunyang-radar-weights",
      "print-excel-workflow",
      "property-tax-exclusion-guide",
      "property-tax-guide",
      "property-tax-tool-guide",
      "realestate-calculators",
      "search-history-workflow",
      "transfer-tax-exemption-guide",
      "transfer-tax-guide",
      "transfer-tax-tool-guide",
    ]);
  });

  it("buy-timing-signals 메타 — 시세 분석 카테고리, 거래 범위·건수·미분양 키워드 (예측 없음)", () => {
    const post = getPostBySlug("buy-timing-signals");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("매수 타이밍");
    expect(post?.description).toMatch(/거래 건수/);
    expect(post?.description).toMatch(/미분양/);
    expect(post?.description).not.toMatch(/반등|저점|회복/);
    expect(post?.category).toBe("시세 분석");
  });

  it("realestate-calculators 메타 — 5종 출시 완료 톤", () => {
    const post = getPostBySlug("realestate-calculators");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("계산기");
    expect(post?.description).toMatch(/5종|출시 완료/);
    expect(post?.category).toBe("세금");
  });

  it("property-tax-exclusion-guide 메타 — 세금 카테고리, 합산배제 키워드", () => {
    const post = getPostBySlug("property-tax-exclusion-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("합산배제");
    expect(post?.description).toMatch(/임대주택|사원용|9종/);
    expect(post?.category).toBe("세금");
  });

  it("property-tax-guide 메타 — 세금 카테고리, 보유세·공제 키워드", () => {
    const post = getPostBySlug("property-tax-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("보유세");
    expect(post?.description).toMatch(/12억|9억|농특세|중과/);
    expect(post?.category).toBe("세금");
  });

  it("transfer-tax-exemption-guide 메타 — 세금 카테고리, 비과세 요건 키워드", () => {
    const post = getPostBySlug("transfer-tax-exemption-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("비과세");
    expect(post?.description).toMatch(/거주요건|조정대상지역|2년|12억/);
    expect(post?.category).toBe("세금");
  });

  it("hold-period-special-guide 메타 — 세금 카테고리, 보유기간 특례 키워드", () => {
    const post = getPostBySlug("hold-period-special-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("보유기간");
    expect(post?.description).toMatch(/재개발|배우자 상속|장기보유세액공제|9.16/);
    expect(post?.category).toBe("세금");
  });

  it("first-home-acquisition-tax-2027 메타 — 세금 카테고리, 2027 개정·40세 미만·오피스텔 키워드", () => {
    const post = getPostBySlug("first-home-acquisition-tax-2027");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.slug).toBe("first-home-acquisition-tax-2027");
    expect(post?.title).toContain("생애최초 취득세 감면");
    expect(post?.title).toContain("40세 미만 300만원");
    expect(post?.description).toMatch(/2027년 1월 1일 시행된 개정/);
    expect(post?.description).toMatch(/40세 미만은 300만원/);
    expect(post?.description).toMatch(/오피스텔/);
    expect(post?.category).toBe("세금");
    expect(post?.date).toBe("2027-01-01");
    expect(getHeroAsset(post!)).toBe("/blog-hero/first-home-acquisition-tax-2027.svg");
  });

  // 5억원 · 84㎡ · 40세 미만의 합계 — 글의 계산 예와 표지 그림이 같은 금액을 말한다
  it("first-home-acquisition-tax-2027 — 글과 표지의 계산 예가 220만원이다", () => {
    const mdx = readFileSync(resolve(__dirname, "../../content/blog/first-home-acquisition-tax-2027.mdx"), "utf-8");
    const cover = readFileSync(resolve(__dirname, "../../../public/blog-hero/first-home-acquisition-tax-2027.svg"), "utf-8");
    expect(mdx).toContain("**220만원**");
    expect(cover).toContain("220만원");
  });

  it("transfer-tax-guide 메타 — 출시 톤, /tools/transfer-tax 안내 키워드", () => {
    const post = getPostBySlug("transfer-tax-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("양도소득세");
    expect(post?.description).toMatch(/12억|중과|미등기/);
    expect(post?.category).toBe("세금");
  });

  it("compare-workflow 메타 — 도구 활용 카테고리, 17줄 비교표 키워드", () => {
    const post = getPostBySlug("compare-workflow");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("17줄");
    expect(post?.description).toMatch(/실거래가 범위/);
    expect(post?.description).toMatch(/엑셀/);
    expect(post?.description).not.toMatch(/평당가|매물|24행/);
    expect(post?.category).toBe("도구 활용");
  });

  it("property-tax-tool-guide 메타 — 도구 활용 카테고리, 보유세 도구 키워드", () => {
    const post = getPostBySlug("property-tax-tool-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("보유세");
    expect(post?.description).toMatch(/공동명의|합산배제|법인|보유기간/);
    expect(post?.category).toBe("도구 활용");
  });

  it("transfer-tax-tool-guide 메타 — 도구 활용 카테고리, 양도세 도구 키워드", () => {
    const post = getPostBySlug("transfer-tax-tool-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("양도세");
    expect(post?.description).toMatch(/12억|단기|중과|한시배제|미등기/);
    expect(post?.category).toBe("도구 활용");
  });

  it("asking-vs-actual-price 메타 — 시세 분석 카테고리, 호가·실거래가 키워드 (협상 약속 없음)", () => {
    const post = getPostBySlug("asking-vs-actual-price");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("호가");
    expect(post?.description).toMatch(/실거래가/);
    expect(`${post?.title} ${post?.description}`).not.toMatch(/협상|절약/);
    expect(post?.category).toBe("시세 분석");
  });

  it("acquisition-tax-tool-guide 메타 — 도구 활용 카테고리, 취득세 도구 키워드", () => {
    const post = getPostBySlug("acquisition-tax-tool-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("취득세");
    expect(post?.description).toMatch(/표준세율|중과|생애최초|85m²|보간/);
    expect(post?.category).toBe("도구 활용");
  });

  // 세션 472 PR 3: 비교 화면의 레이더·가중치·종합 우위를 지워 글을 다시 썼다(주소는 그대로)
  it("mibunyang-radar-weights 메타 — 미분양 카테고리, 비교표·기준·출처 키워드 (레이더·가중치 없음)", () => {
    const post = getPostBySlug("mibunyang-radar-weights");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("비교표");
    expect(post?.title).not.toMatch(/레이더|가중치|우위/);
    expect(post?.description).toMatch(/기준/);
    expect(post?.description).toMatch(/출처/);
    expect(post?.description).not.toMatch(/레이더|가중치|프리셋|종합 우위|78점/);
    expect(post?.category).toBe("미분양");
  });

  // 세션 472: 막대(진행바)·등급 라벨을 지우고 값 + 공인 기준·출처로 바꿔 글 제목도 바뀌었다(주소는 그대로)
  it("mibunyang-detail-bars-guide 메타 — 미분양 카테고리, 지표 14가지·기준 키워드", () => {
    const post = getPostBySlug("mibunyang-detail-bars-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("기준");
    expect(post?.title).not.toContain("진행바");
    expect(post?.description).toMatch(/세대수|최고층|주차|건폐율|미분양률|전세율|취소율|소음도/);
    expect(post?.category).toBe("미분양");
  });

  it("mibunyang-detail-sections-guide 메타 — 미분양 카테고리, 5 단원 도해 키워드", () => {
    const post = getPostBySlug("mibunyang-detail-sections-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("5 단원");
    expect(post?.description).toMatch(/개요|분양|거래|주변환경|위치|지표 14가지/);
    expect(post?.category).toBe("미분양");
    expect(post?.date).toBe("2026-05-16");
  });

  it("mibunyang-price-discount-guide 메타 — 미분양 카테고리, 분양가·할인율·평당가 키워드", () => {
    const post = getPostBySlug("mibunyang-price-discount-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("분양가");
    expect(post?.description).toMatch(/분양가|할인율|평당가|평형별|HUG/);
    expect(post?.category).toBe("미분양");
    expect(post?.date).toBe("2026-05-16");
  });

  it("mibunyang-batch-compare-guide 메타 — 미분양 카테고리, 즐겨찾기 일괄 비교 키워드", () => {
    const post = getPostBySlug("mibunyang-batch-compare-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("일괄 비교");
    expect(post?.description).toMatch(/즐겨찾기|200개|정렬 3종|선택 비교|17행/);
    expect(post?.category).toBe("미분양");
    expect(post?.date).toBe("2026-05-17");
  });

  it("search-history-workflow 메타 — 도구 활용 카테고리, 검색 기록 키워드", () => {
    const post = getPostBySlug("search-history-workflow");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("검색 기록");
    expect(post?.description).toMatch(/10개|재방문|브라우저|북마크/);
    expect(post?.category).toBe("도구 활용");
  });

  it("print-excel-workflow 메타 — 도구 활용 카테고리, 인쇄·엑셀 키워드", () => {
    const post = getPostBySlug("print-excel-workflow");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("인쇄·엑셀");
    expect(post?.description).toMatch(/단지 비교/);
    expect(post?.description).toMatch(/미분양/);
    expect(post?.description).not.toMatch(/매물/);
    expect(post?.category).toBe("도구 활용");
  });

  it("brokerage-area-tool-guide 메타 — 도구 활용 카테고리, 중개수수료·면적 변환 키워드", () => {
    const post = getPostBySlug("brokerage-area-tool-guide");
    expect(post).toBeDefined();
    expect(post?.draft).toBeUndefined();
    expect(post?.title).toContain("중개수수료");
    expect(post?.title).toContain("면적 변환");
    expect(post?.description).toMatch(/거래유형|환산보증금|평↔㎡|오피스텔/);
    expect(post?.category).toBe("도구 활용");
    expect(post?.date).toBe("2026-05-17");
  });

  it("getPostBySlug — 존재 slug 반환, 미존재 slug 는 undefined", () => {
    const post = getPostBySlug("jeonse-ratio");
    expect(post?.title).toContain("전세가율");
    expect(getPostBySlug("does-not-exist")).toBeUndefined();
  });
});
