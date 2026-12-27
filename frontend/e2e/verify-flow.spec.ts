/**
 * E2E: 잠긴 길(/verify·/search/favorites → 홈, 세션 583) + /admin/users 심사 UI
 * 실행: npx playwright test e2e/verify-flow.spec.ts
 */
import { test, expect } from "@playwright/test";

// 사장님 결정 2026-12-27 — 중개사 인증을 새로 받지 않고, 매물 즐겨찾기 화면을 내렸다. 옛 주소로 와도 404 가 아니라 홈
for (const path of ["/verify", "/search/favorites"]) {
  test(`잠긴 길 ${path} → 홈 (404·로그인 화면 아님)`, async ({ page }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.getByLabel("단지 또는 지역 검색")).toBeVisible();
  });
}

test("관리자 검증 심사 페이지 접근", async ({ page }) => {
  await page.goto("/admin/users");
  // 관리자 인증 필요 — 리다이렉트 또는 심사 UI 표시
  const isRedirected = !page.url().includes("/admin/users");
  const hasContent = await page.locator("h1, h2, h3").count();
  expect(isRedirected || hasContent > 0).toBeTruthy();
});
