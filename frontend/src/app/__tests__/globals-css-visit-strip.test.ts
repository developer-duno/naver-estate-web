/**
 * 방문 통계 띠가 떠 있는 동안의 globals.css 규칙(세션 584)
 * 화면 아래에 붙는 것들은 띠 위로 올라가고, 휴대폰 폭과 낮은 화면(눕힌 휴대폰)에서 의견 단추는 숨는다.
 * 비교 막대는 띠 위에 남은 자리까지만 쓰고, 낮은 화면에서는 띠가 머리말보다 위에 온다.
 * jsdom 은 자리를 셈하지 않아, 규칙의 선택자가 진짜 요소를 고르는지만 본다(보이는 자리는 브라우저로 잼).
 * 실행: npx vitest run src/app/__tests__/globals-css-visit-strip.test.ts
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createElement } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CompareFloatingBar from "@/components/CompareFloatingBar";
import Header from "@/components/Header";
import MbCompareFloatingBar from "@/components/mb/MbCompareFloatingBar";
import VisitStatsStrip from "@/components/visit-stats/VisitStatsStrip";

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../globals.css"), "utf-8");

/** 그 선언을 가진 규칙들 가운데 띠를 보는 것의 선택자 */
function selectorOf(source: string, declaration: string): string {
  const found = [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
    ([, selector, body]) => selector.includes("[data-visit-strip]") && body.includes(declaration),
  );
  if (!found) throw new Error(`띠 규칙을 찾지 못함: ${declaration}`);
  return found[1].replace(/\/\*[\s\S]*?\*\//g, "").trim();
}

const matches = (selector: string, attribute: string, withStrip: boolean) => {
  document.body.innerHTML = `${withStrip ? "<section data-visit-strip></section>" : ""}<div id="target" ${attribute}></div>`;
  return document.getElementById("target")!.matches(selector);
};

/** 낮은 화면(@media)에만 걸리는 규칙들 */
const lowOnly = () => {
  const low = css.split("\n@media (max-height: 500px) {")[1] ?? "";
  return low.slice(0, low.search(/\r?\n\}/));
};
/** 비교 막대 높이를 묶는 규칙의 선택자 — @media 안의 것은 빼고 찾는다(세운 휴대폰에서도 걸려야 한다) */
const barLimit = () =>
  selectorOf(
    css.replace(/\n@media[^{]*\{[\s\S]*?\n\}/g, ""),
    "max-height: calc(100dvh - var(--visit-strip-h, 0px)); overflow-y: auto;",
  );

const showStrip = () => render(createElement(VisitStatsStrip, { id: "G-TEST000000" }));

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

it.each(['data-testid="opinion-button"', "data-floating-bar", "data-version-notice", "data-sonner-toaster"])(
  "띠가 있을 때만 띠 높이만큼 올린다 — %s",
  (attribute) => {
    const raise = selectorOf(css, "translate: 0 calc(-1 * var(--visit-strip-h, 0px))");
    expect(matches(raise, attribute, true)).toBe(true);
    expect(matches(raise, attribute, false)).toBe(false);
  },
);

it("휴대폰 폭과 낮은 화면에서는 띠가 있을 때만 의견 단추를 숨기고, 비교 막대는 숨기지 않는다", () => {
  const phone = css.split("@media (max-width: 767.98px), (max-height: 500px) {")[1] ?? "";
  const hide = selectorOf(phone.slice(0, phone.search(/\r?\n\}/)), "display: none");
  expect(matches(hide, 'data-testid="opinion-button"', true)).toBe(true);
  expect(matches(hide, 'data-testid="opinion-button"', false)).toBe(false);
  expect(matches(hide, "data-floating-bar", true)).toBe(false);
});

it("비교 막대는 화면 높이와 상관없이 띠가 있을 때만 띠 위에 남은 자리까지로 묶고, 안에서 밀어 본다", () => {
  expect(matches(barLimit(), 'data-floating-bar class="bg-white"', true)).toBe(true);
  expect(matches(barLimit(), 'data-floating-bar class="bg-white"', false)).toBe(false);
  // 거래 목록의 「되돌리기」 알림은 그림자가 잘리지 않게 뺀다
  expect(matches(barLimit(), "data-floating-bar", true)).toBe(false);
});

// 규칙은 막대 부품의 표식과 bg-white 를 함께 본다 — 어느 쪽 글자가 바뀌어도 여기서 걸리게 진짜 부품을 그린다
it.each([
  [
    "단지",
    createElement(CompareFloatingBar, {
      list: [{ complex_no: "1", complex_name: "가" }],
      onRemove: vi.fn(),
      onClear: vi.fn(),
    }),
  ],
  [
    "미분양",
    createElement(MbCompareFloatingBar, { list: [{ id: "1", name: "가" }], onRemove: vi.fn(), onClear: vi.fn() }),
  ],
])("진짜 %s 비교 막대가 높이를 묶는 규칙에 걸린다", (_, bar) => {
  const el = render(bar).container.querySelector("[data-floating-bar]")!;
  expect(el.matches(barLimit())).toBe(false);
  showStrip();
  expect(el.matches(barLimit())).toBe(true);
});

it("낮은 화면에서 띠가 있을 때만 머리말이 띠 아래층으로 내려가고, 메뉴를 연 동안은 그대로 위에 있다", () => {
  const under = selectorOf(lowOnly(), "z-index: 39;");
  const header = render(createElement(Header)).container.querySelector("header")!;
  expect(header.matches(under)).toBe(false);
  const strip = showStrip().container.querySelector("[data-visit-strip]")!;
  expect(header.matches(under)).toBe(true);
  expect(strip).toHaveClass("z-40");
  fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
  expect(header.matches(under)).toBe(false);
});
