/**
 * 「두기」 띠가 떠 있는 동안의 globals.css 규칙(세션 604) — 바닥 여백 · 위로 올리기 · 비키기
 * jsdom 은 자리를 셈하지 않아, 규칙의 선택자가 진짜 요소를 고르는지만 본다(보이는 자리는 브라우저로 잼).
 * 실행: npx vitest run src/app/__tests__/globals-css-install-bar.test.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CompareFloatingBar from "@/components/CompareFloatingBar";

const css = readFileSync(path.resolve(__dirname, "../globals.css"), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
/** 그 선언으로 시작하는 「두기」 띠 규칙의 선택자 */
function selectorOf(declaration: string): string {
  const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
    ([, selector, body]) => selector.includes("[data-install-bar]") && body.trim().startsWith(declaration),
  );
  if (!found) throw new Error(`규칙을 찾지 못함: ${declaration}`);
  return found[1].trim();
}
const BAR = "<section data-install-bar></section>";
const VISIT = "<section data-visit-strip></section>";
const page = (html: string) => {
  document.body.innerHTML = html;
  return (target: string, declaration: string) => document.querySelector(target)!.matches(selectorOf(declaration));
};
const PAD = "padding-bottom: var(--install-bar-h, 0px)";
const RAISE = "translate: 0 calc(-1 * var(--install-bar-h, 0px))";
const HIDE = "display: none";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

it.each(['data-testid="opinion-button"', "data-version-notice", "data-sonner-toaster"])(
  "띠가 있을 때만 바닥에 여백을 두고 올린다 — %s · 방문 통계 띠가 뜨면 그쪽 규칙에 맡긴다",
  (attribute) => {
    const target = `<div id="t" ${attribute}></div>`;
    for (const [html, on] of [[BAR, true], ["", false], [BAR + VISIT, false]] as const) {
      const hits = page(html + target);
      expect(hits("#t", RAISE)).toBe(on);
      expect(hits("body", PAD)).toBe(on);
    }
  },
);

it("띠가 있을 때만 그 높이만큼 비워 두고 화면을 옮긴다 — 입력 칸에 초점이 갈 때 띠 뒤에 숨지 않게", () => {
  const SCROLL = "scroll-padding-bottom: var(--install-bar-h, 0px)";
  expect(page(BAR)("html", SCROLL)).toBe(true);
  expect(page("")("html", SCROLL)).toBe(false);
});

it("방문 통계 띠나 비교 막대가 뜨면 비키고, 자료실 수첩의 아래 막대에는 비키지 않고 그 막대를 띠 위에 붙인다", () => {
  expect(page(BAR)("[data-install-bar]", HIDE)).toBe(false);
  expect(page(BAR + VISIT)("[data-install-bar]", HIDE)).toBe(true);
  const note = page(`${BAR}<div id="t" data-floating-bar class="sticky bg-brand-navy"></div>`);
  expect(note("[data-install-bar]", HIDE)).toBe(false);
  expect(note("#t", "bottom: var(--install-bar-h, 0px)")).toBe(true);

  const bar = page(BAR);
  render(
    createElement(CompareFloatingBar, { list: [{ complex_no: "1", complex_name: "가" }], onRemove: vi.fn(), onClear: vi.fn() }),
  );
  expect(bar("[data-install-bar]", HIDE)).toBe(true);
});
