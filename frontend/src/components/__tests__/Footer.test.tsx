/**
 * Footer 단위 테스트 — 광고법 컴플라이언스 가드
 * 실행: npx vitest run src/components/__tests__/Footer.test.tsx
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import Footer from "@/components/Footer";
import { LOCKED_PATHS } from "@/lib/locked-paths";

describe("Footer — 광고법 면책 조항", () => {
  // 세션 509(B36 ①) — 사장님이 고른 A 문장: 공공 자료라는 사실 + 계약 전 등기부등본·공인중개사 확인 안내
  it("안내 문장 — 공공기관 공개 자료 + 등기부등본·공인중개사 확인", () => {
    render(<Footer />);
    expect(
      screen.getByText(
        "실거래가·공시가격·관리비는 정부·공공기관이 공개한 자료로 보여 드립니다. 계약 전에는 등기부등본과 공인중개사를 통해 한 번 더 확인하세요.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/정확성·완전성·적시성/)).not.toBeInTheDocument();
  });

  it("법적 고지 링크 5종 — /terms · /privacy · /refund · /updates · /help", () => {
    render(<Footer />);
    expect(screen.getByRole("link", { name: "이용약관" })).toHaveAttribute(
      "href",
      "/terms",
    );
    expect(
      screen.getByRole("link", { name: "개인정보처리방침" }),
    ).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: "환불정책" })).toHaveAttribute(
      "href",
      "/refund",
    );
    expect(screen.getByRole("link", { name: "도움말" })).toHaveAttribute(
      "href",
      "/help",
    );
    // 세션 437 의견함 — "고쳤습니다" 는 도움말 바로 앞
    expect(screen.getByRole("link", { name: "고쳤습니다" })).toHaveAttribute(
      "href",
      "/updates",
    );
    const legal = screen.getByRole("navigation", { name: "법적 고지" });
    const labels = Array.from(legal.querySelectorAll("a")).map((a) => a.textContent);
    expect(labels).toEqual(["이용약관", "개인정보처리방침", "환불정책", "고쳤습니다", "지역별 실거래가", "도움말"]);
  });

  // 세션 484 PR 3c-1b(결정 34) — 지역 장 입구는 도움말 바로 앞
  it("지역별 실거래가 → /region", () => {
    render(<Footer />);
    expect(screen.getByRole("link", { name: "지역별 실거래가" })).toHaveAttribute("href", "/region");
  });

  it("둘러보기 — 계산기 · 새 소식 · 블로그 (세션 582)", () => {
    render(<Footer />);
    const links = within(screen.getByRole("navigation", { name: "둘러보기" })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/tools", "/news", "/blog"]);
  });

  /**
   * 세션 400 — 잠긴 경로로 가는 뒷문이 푸터에 없는지. 헤더 메뉴만 막고 푸터 링크를
   * 남기면 사용자가 그리로 들어간다(무료 전환의 구멍). 상수를 순회하므로 나중에
   * 잠기는 경로가 늘어도 함께 본다. LOCKED_PATHS 가 비면 0단언 = 의도된 상태.
   */
  it("잠긴 경로(LOCKED_PATHS)로 가는 링크가 푸터에 없다", () => {
    render(<Footer />);
    for (const locked of LOCKED_PATHS) {
      expect(document.querySelector(`a[href^="${locked}"]`)).toBeNull();
    }
  });

  // 세션 509(B36 ①) — 출처 6곳(에어코리아 뺌 · 대기질 수집은 세션604 에 삭제) + 카피라이트 새 꼬리말
  it("자료 출처 6곳(에어코리아 없음) + 카피라이트(연도 포함) 노출", () => {
    render(<Footer />);
    expect(
      screen.getByText(
        "자료 출처: 국토교통부(실거래가·공시가격) · 한국부동산원(관리비·지역 통계) · 국가데이터처(동네 통계) · 국립중앙의료원(응급의료) · 보육통합정보(어린이집) · 네이버 부동산(단지 이름·세대수 같은 기본 정보 · 2026.12.23까지)",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/에어코리아/)).not.toBeInTheDocument();
    const year = new Date().getFullYear();
    expect(
      screen.getByText(`© ${year} 그집얼마 — 아파트 실거래가·공시가격 조회`),
    ).toBeInTheDocument();
    expect(screen.queryByText(/공인중개사 업무 도구/)).not.toBeInTheDocument();
  });

  // 세션 583 — 사장님이 정하신 글자 그대로, 저작권 줄 바로 위
  it("운영자 한 줄이 글자 그대로 저작권 줄 바로 위에 있다", () => {
    render(<Footer />);
    const owner = screen.getByText("운영: 이로움기획 · 이 홈페이지는 집을 중개하지 않습니다");
    expect(owner.nextElementSibling?.textContent).toBe(
      `© ${new Date().getFullYear()} 그집얼마 — 아파트 실거래가·공시가격 조회`,
    );
  });

  // 세션 590 — 카카오 로그인 앱 심사가 확인하는 사업자 정보 두 줄(기대값은 상수를 안 보고 글자로 적는다)
  it("사업자 정보 두 줄이 글자 그대로 운영자 줄보다 앞에 있다", () => {
    render(<Footer />);
    const biz = screen.getByText("이로움기획 | 대표 김상원 | 사업자등록번호 267-02-01775");
    const address = screen.getByText(
      /^대전광역시 유성구 계룡로38번길 92, 201호\(구암동, 황제빌라\) \| 이메일/,
    );
    const mail = within(address).getByRole("link", { name: "kyh11kyh@gmail.com" });
    expect(mail).toHaveAttribute("href", "mailto:kyh11kyh@gmail.com");
    const owner = screen.getByText("운영: 이로움기획 · 이 홈페이지는 집을 중개하지 않습니다");
    expect(biz.nextElementSibling).toBe(address);
    expect(address.nextElementSibling).toBe(owner);
  });

  /**
   * 세션 432 — "함께 보면 좋은 사이트" 외부 링크 2개. 새 창 + noopener 보안 속성 회귀 가드.
   * 세션 438 — 카드형으로 변경: 이름 + 설명 + "준비 중" 꼬리표를 각각 단언.
   */
  it("함께 보면 좋은 사이트 — 외부 링크 2개가 새 창·noopener 로 연다", () => {
    render(<Footer />);
    const navi = screen.getByRole("navigation", {
      name: "함께 보면 좋은 사이트",
    });
    expect(navi).toBeInTheDocument();

    const mibunyangLink = screen.getByRole("link", {
      name: /미분양 아파트 비교/,
    });
    expect(mibunyangLink).toHaveAttribute(
      "href",
      "https://xn--hg3bi2ac4o1ig57cnoa.com",
    );
    expect(mibunyangLink).toHaveAttribute("target", "_blank");
    expect(mibunyangLink.getAttribute("rel")).toContain("noopener");
    expect(
      screen.getByText("전국 미분양 아파트를 모아 비교해요"),
    ).toBeInTheDocument();

    const sanggaLink = screen.getByRole("link", {
      name: /상가 공간분석/,
    });
    expect(sanggaLink).toHaveAttribute(
      "href",
      "https://xn--o39a90bi5t73ggug.com",
    );
    expect(sanggaLink).toHaveAttribute("target", "_blank");
    expect(sanggaLink.getAttribute("rel")).toContain("noopener");
    expect(
      screen.getByText("상가 자리와 주변 상권을 살펴봐요"),
    ).toBeInTheDocument();
    expect(within(sanggaLink).getByText("준비 중")).toBeInTheDocument();
  });
});
