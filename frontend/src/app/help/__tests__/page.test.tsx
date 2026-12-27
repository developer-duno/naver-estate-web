/**
 * 도움말 — 지금 있는 화면만 적는다 (세션 583 에 새로 씀)
 * 실행: npx vitest run src/app/help/__tests__/page.test.tsx
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { isLockedPath } from "@/lib/locked-paths";
import HelpPage, { metadata } from "../page";

const ROOT = resolve(__dirname, "../../../..");

describe("도움말", () => {
  it("일곱 칸 제목 순서", () => {
    render(<HelpPage />);
    const h2 = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(h2).toEqual([
      "1단지 찾기",
      "2단지 화면 읽는 법",
      "3단지 비교와 즐겨찾기",
      "4계산기",
      "5중개 실무와 계약 체크 목록",
      "6자료 출처와 한계",
      "7의견 보내기 · 고쳤습니다",
    ]);
  });

  it("없어진 기능(매물 거르기·인증·매물 엑셀)과 대출 권유를 적지 않는다", () => {
    const { container } = render(<HelpPage />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/공인중개사 인증|인증 신청|매물 많은순|조건 수정|즐겨찾기 매물|데이터 갱신|실거래가 수집/);
    expect(text).not.toMatch(/상담|신청하세요|금리/);
    // 매물 낱말은 「보여 주지 않습니다」 한 곳뿐
    expect(text.match(/매물/g)).toHaveLength(1);
    expect(text).toContain("지금 팔려고 내놓은 집(매물)과 부르는 값(호가)은 보여 주지 않습니다.");
  });

  it("사이트 안 링크는 모두 있는 장이고 잠긴 길이 아니다", () => {
    const { container } = render(<HelpPage />);
    const hrefs = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href")!);
    expect(hrefs.length).toBeGreaterThan(8);
    for (const href of hrefs) {
      expect(isLockedPath(href)).toBe(false);
      const file = resolve(ROOT, "src/app", `.${href}`, "page.tsx");
      expect(existsSync(file), `${href} 화면 파일`).toBe(true);
    }
  });

  it("메타 — 제목·설명이 llms.txt 줄과 같고 og 그림이 있다", () => {
    const llms = readFileSync(resolve(ROOT, "public/llms.txt"), "utf-8");
    expect(llms).toContain(`[${metadata.title} | 그집얼마](https://xn--2i0b17tjtjo6d.com/help): ${metadata.description}`);
    const og = metadata.openGraph as { title?: string; images?: { url: string }[] };
    expect(og.title).toBe(`${metadata.title} | 그집얼마`);
    expect(og.images?.[0]?.url).toBe("/opengraph-image");
  });
});
