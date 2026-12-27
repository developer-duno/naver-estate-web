/**
 * 블로그 글 아래 「단지 찾아보기」 상자 — '대출' 분류 글에는 붙이지 않는다 (세션 502)
 * 대출 경고 글 바로 아래 큰 단추가 대출 신청 단추처럼 읽히지 않게.
 * 단지 화면이 로그인 없이 열리므로 가입 대신 홈의 단지 찾기로 보낸다 (세션 584).
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import Article from "../blog/[slug]/Article";
import { getPostBySlug } from "../blog/posts";

describe("블로그 글 아래 「단지 찾아보기」 상자", () => {
  it("'대출' 분류 글에는 상자가 없다", () => {
    const post = getPostBySlug("illegal-loan-filter")!;
    expect(post.category).toBe("대출");
    const { container } = render(<Article post={post}><p>본문</p></Article>);
    expect(screen.queryByRole("link", { name: /단지 찾아보기/ })).not.toBeInTheDocument();
    expect(container.querySelector("footer")).toBeNull();
  });

  it("다른 분류 글에는 홈의 단지 찾기로 가는 단추가 있고 가입 안내가 없다", () => {
    const post = getPostBySlug("jeonse-ratio")!;
    const { container } = render(<Article post={post}><p>본문</p></Article>);
    expect(screen.getByRole("link", { name: /단지 찾아보기/ })).toHaveAttribute("href", "/");
    expect(container.querySelector('a[href="/signup"]')).toBeNull();
    expect(container.textContent).not.toContain("가입");
  });
});
