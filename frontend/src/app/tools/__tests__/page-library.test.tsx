/**
 * /tools 한 화면(세션 604) — 계산기 · 자료실(열린 것만) · 집값 찾기
 * 실행: npx vitest run src/app/tools/__tests__/page-library.test.tsx
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

/** null = 레포에 적힌 진짜 값(닫힘) · 숫자 = 바꿔 끼운 값 */
const sw = vi.hoisted(() => ({ count: null as number | null, video: undefined as { title: string; url: string } | undefined }));
vi.mock("@/lib/library/registry", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/library/registry")>();
  return {
    ...real,
    openLibrary: (c?: number) =>
      real.openLibrary(c ?? sw.count ?? real.LIBRARY_OPEN_COUNT).map((x) => (sw.video ? { ...x, video: sw.video } : x)),
  };
});

import ToolsHubPage from "../page";

const NOTE = "집 보러 가는 날 수첩";
const headings = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

afterEach(() => {
  sw.count = null;
  sw.video = undefined;
});

it("계산기 여섯 칸은 정한 차례대로", () => {
  render(<ToolsHubPage />);
  const card = screen.getByRole("region", { name: "계산기" });
  expect(within(card).getAllByRole("link").map((a) => a.querySelector("span")!.textContent)).toEqual([
    "취득세",
    "보유세",
    "양도소득세",
    "중개수수료",
    "후순위 대출 한도",
    "평·㎡ 변환",
  ]);
});

it("집값 찾기 — 홈 검색 주소(/?q=)로 가는 검색창", () => {
  render(<ToolsHubPage />);
  const form = screen.getByRole("search");
  expect(form).toHaveAttribute("action", "/");
  expect(form).toHaveAttribute("method", "get");
  expect(screen.getByRole("textbox", { name: "단지 또는 지역 검색" })).toHaveAttribute("name", "q");
  expect(screen.getByRole("button", { name: "검색" })).toHaveAttribute("type", "submit");
});

describe("자료실", () => {
  it("닫혀 있으면 카드도 이름도 없고 큰 제목은 그대로다", () => {
    const { container } = render(<ToolsHubPage />);
    expect(headings()).toEqual(["계산기", "집값 찾기"]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("부동산 계산기 6종");
    expect(container).not.toHaveTextContent("자료실");
    expect(container).not.toHaveTextContent(NOTE);
    expect(container.querySelector('a[href^="/library"]')).toBeNull();
  });

  it("열리면 계산기와 집값 찾기 사이에 자료가 나오고 큰 제목이 바뀐다 · 쇼츠가 없으면 영상 글도 없다", () => {
    sw.count = 1;
    const { container } = render(<ToolsHubPage />);
    expect(headings()).toEqual(["계산기", "자료실", "집값 찾기"]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("계산기와 자료실");
    const links = within(screen.getByRole("region", { name: "자료실" })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/library/visit"]);
    expect(links[0]).toHaveTextContent(NOTE);
    expect(container).not.toHaveTextContent("영상");
    expect(container).not.toHaveTextContent("유튜브");
  });

  it("쇼츠가 있으면 자료 줄 바로 아래에 새 창으로 여는 줄이 생긴다", () => {
    sw.count = 1;
    sw.video = { title: "시험용 쇼츠 이름", url: "https://example.com/short" };
    render(<ToolsHubPage />);
    const card = screen.getByRole("region", { name: "자료실" });
    expect(card).toHaveTextContent("영상과 함께 보는 자료");
    const [note, video] = within(card).getAllByRole("link");
    expect(note).toHaveAttribute("href", "/library/visit");
    expect(video).toHaveAttribute("href", "https://example.com/short");
    expect(video).toHaveAttribute("target", "_blank");
    expect(video).toHaveAttribute("rel", "noopener noreferrer");
    expect(video).toHaveTextContent("시험용 쇼츠 이름");
    expect(video).toHaveTextContent("유튜브로 열립니다");
  });
});
