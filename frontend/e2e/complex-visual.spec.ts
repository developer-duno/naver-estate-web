import { expect, test } from "@playwright/test";
import { applyComplexMocks } from "./fixtures/complex-mocks";

test.describe("complex detail visual regression", () => {
  test("/complex/[no] 단지 상세 페이지 렌더 + 시각 회귀", async ({ page }) => {
    // 이 화면은 누구에게나 같다(세션 583) — 관리자로 로그인한 채 찍어 「관리자도 같은 화면」까지 같이 본다
    const naver: string[] = [];
    page.on("request", (r) => { if (/\/articles|\/api\/live\/|pyeong/.test(r.url())) naver.push(r.url()); });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await applyComplexMocks(page);
    await page.goto("/complex/100000");

    // Header role 결정: 프로필 응답이 admin 으로 들어와야 "관리자" 뱃지가 렌더. 응답이 늦으면 public 헤더로 찍힌다.
    await expect(page.getByText("관리자", { exact: true })).toBeVisible({ timeout: 10_000 });

    // 화면이 굳은 시점 — 단지명 heading 은 서버 h1(띠)이라 처음부터 보여 대기 기준이 못 된다(세션 524 B40 PR 1 보완).
    // 로딩 글자가 사라진 뒤에도 늦게 오는 응답마다 카드가 끼어들어 fullPage 높이가 바뀌므로, 따로 받는 자료를 쓰는 자리를 하나씩 기다린다.
    await expect(page.getByText("단지 정보를 불러오는 중...")).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByTestId("consumer-rents")).toBeVisible(); // 전세 신고(단지 정보)
    await expect(page.getByTestId("consumer-range-bar")).toBeVisible(); // 공개 가격 기록
    await expect(page.getByTestId("consumer-building")).toBeVisible(); // 층을 쌓은 건물(공개 가격 기록의 거래)
    await expect(page.getByTestId("consumer-region-sentence")).toBeVisible(); // 지역 흐름
    await expect(page.getByTestId("consumer-cost-details")).toBeVisible(); // K-apt
    await expect(page.getByTestId("consumer-neighborhood")).toBeVisible(); // 동네
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("consumer-load-retry")).toHaveCount(0); // 못 받은 자료가 있으면 끼는 줄
    expect(naver).toEqual([]);

    await expect(page).toHaveScreenshot("complex.png", {
      fullPage: true,
      maxDiffPixelRatio: 0.02,
    });
  });
});
