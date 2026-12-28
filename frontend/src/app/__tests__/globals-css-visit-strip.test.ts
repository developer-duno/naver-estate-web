/**
 * 방문 통계 띠가 떠 있는 동안의 globals.css 규칙(세션 584)
 * 화면 아래에 붙는 것들은 띠 위로 올라가고, 휴대폰 폭과 낮은 화면(눕힌 휴대폰)에서 의견 단추는 숨는다.
 * jsdom 은 자리를 셈하지 않아, 규칙의 선택자가 진짜 요소를 고르는지만 본다(보이는 자리는 브라우저로 잼).
 * 실행: npx vitest run src/app/__tests__/globals-css-visit-strip.test.ts
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";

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

afterEach(() => {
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

it("낮은 화면에서 비교 막대는 띠가 있을 때만 띠 위에 남은 자리까지로 묶고, 안에서 밀어 본다", () => {
  const low = css.split("\n@media (max-height: 500px) {")[1] ?? "";
  const rule = low.slice(0, low.search(/\r?\n\}/));
  const limit = selectorOf(rule, "max-height: calc(100dvh - var(--visit-strip-h, 0px)); overflow-y: auto;");
  expect(matches(limit, 'data-floating-bar class="bg-white"', true)).toBe(true);
  expect(matches(limit, 'data-floating-bar class="bg-white"', false)).toBe(false);
  // 거래 목록의 「되돌리기」 알림은 그림자가 잘리지 않게 뺀다
  expect(matches(limit, "data-floating-bar", true)).toBe(false);
});
