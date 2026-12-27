import { test, expect } from "@playwright/test";
import { COMPARE_FIXED_NOW, applyCompareMocks } from "./fixtures/compare-mocks";

test.describe("compare visual regression", () => {
  test("단지 비교 페이지 렌더 + 시각 회귀", async ({ page }) => {
    // 매물 호가로 셈한 주소는 누가 봐도 부르지 않는다(세션 583)
    const listingCalls: string[] = [];
    page.on("request", (r) => {
      if (/\/(price-stats|price-history|pyeong-details|articles)(\?|$)/.test(r.url())) listingCalls.push(r.url());
    });
    // 실거래가 추이 띠의 마지막 달 = 오늘 달 → 시계 고정(세션 491). 타이머는 그대로 돈다
    await page.clock.setFixedTime(COMPARE_FIXED_NOW);
    await applyCompareMocks(page);
    await page.goto("/compare?ids=100000,200000");

    // 로딩 스피너 사라질 때까지 대기 (useQueries 병렬 로드 완료)
    await expect(page.getByText("단지 정보를 불러오는 중")).toBeHidden({ timeout: 10_000 });

    await expect(page.getByRole("heading", { name: "단지 비교" })).toBeVisible();
    await expect(page.getByRole("button", { name: "테스트단지A" })).toBeVisible();
    await expect(page.getByRole("button", { name: "테스트단지B" })).toBeVisible();

    // 실거래가 추이 카드(mock 고정)가 회색 자리에서 굳을 때까지 — 두 칸 모두 띠
    const trendCells = page.getByTestId("compare-public-trend-cell");
    await expect(trendCells).toHaveCount(2);
    await expect(trendCells.nth(0).getByTestId("consumer-bands")).toBeVisible();
    await expect(trendCells.nth(1).getByTestId("consumer-bands")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(listingCalls).toEqual([]);

    await expect(page).toHaveScreenshot("compare.png", {
      fullPage: true,
      maxDiffPixelRatio: 0.02,
    });
  });
});
