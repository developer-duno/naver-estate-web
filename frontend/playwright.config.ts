import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PLAYWRIGHT_PORT ?? 3000);
// e2e API 주소 — 기본 = 가짜 API 서버(fake-api-server.mjs, 9999). CI 도 NEXT_PUBLIC_API_URL=http://localhost:9999
const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:9999";
const apiPort = Number(new URL(apiUrl).port || 9999);

export default defineConfig({
  testDir: "./e2e",
  timeout: 180_000,
  retries: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      maxDiffPixelRatio: 0.02,
      // 개발 서버 덧그림(Next 개발 표시·React Query 개발 도구)을 사진에서 뺀다 — 이유는 그 CSS 파일 머리말(세션 498)
      stylePath: "./e2e/screenshot-hide-dev-overlays.css",
    },
  },
  use: {
    baseURL: `http://localhost:${port}`,
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "setup",
      testMatch: /global\.setup\.ts$/,
    },
    {
      name: "public",
      testIgnore: [
        /global\.setup\.ts$/,
        /admin-dashboard\.spec\.ts$/,
        /admin-dashboard-sections\.spec\.ts$/,
        /admin-pages\.spec\.ts$/,
        /public-flow\.spec\.ts$/,
        /compare-visual\.spec\.ts$/,
        /complex-visual\.spec\.ts$/,
        /mibunyang-visual\.spec\.ts$/,
        /search-visual\.spec\.ts$/,
      ],
    },
    {
      name: "public-visual",
      testMatch: /(public-flow|compare-visual|mibunyang-visual|search-visual)\.spec\.ts$/,
    },
    {
      // 휴대폰 화면 시각 회귀(세션 417) — 미분양 상세의 표가 390px 에서 눌려 머리글이
      // 꺾이던 결함을 데스크톱 전용 장이 못 잡았다(그 분양가 표는 세션 602 에 「분양가」 한 칸으로 바뀜). 범위는 mibunyang-visual 하나로 좁힌다
      // (다른 시각 spec 은 데스크톱 기준 대기 조건이라 모바일에서 검증되지 않았다).
      // - browserName: iPhone 13 기술자는 기본 엔진이 webkit 인데 CI 는 chromium 만 설치한다.
      //   뷰포트·isMobile·터치·UA 만 빌려 쓰고 엔진은 chromium 으로 고정한다.
      // - deviceScaleFactor 1: 기본 3배면 fullPage PNG 가 가로·세로 3배(면적 9배)로 커진다.
      //   레이아웃 회귀 감지는 CSS 픽셀 1배로 충분하다(blog iphone 장과 같은 배율).
      // baseline = mibunyang-public-visual-mobile-linux.png
      name: "public-visual-mobile",
      testMatch: /mibunyang-visual\.spec\.ts$/,
      use: {
        ...devices["iPhone 13"],
        browserName: "chromium",
        deviceScaleFactor: 1,
      },
    },
    {
      // 일꾼 1명 — 둘이면 개발 서버가 다른 일꾼이 처음 여는 길을 컴파일할 때 이미 뜬 화면을 통째로 새로고침해
      // 덜 그려진 채 찍힌다(단지 화면 정상 높이 3674, 덜 그려지면 1860).
      name: "admin",
      workers: 1,
      testMatch: /(admin-(dashboard|dashboard-sections|pages)|complex-visual)\.spec\.ts$/,
      dependencies: ["setup"],
      use: {
        storageState: "e2e/.auth/admin.json",
      },
    },
    {
      // 관리자 대시보드 휴대폰 화면(세션 419, 사장님 "폰도 쓴다" 2026-09-26) — admin 과 같은 로그인
      // 산출물(storageState)·setup 의존을 쓰고, 뷰포트만 iPhone 13 으로 바꾼다.
      // 범위는 admin-dashboard 한 장으로 좁힌다(다른 admin spec 의 대기 조건은 데스크톱 기준으로만 검증됐다).
      // 엔진·배율은 public-visual-mobile 과 같은 이유로 chromium·1배.
      // baseline = admin-dashboard-admin-mobile-linux.png (spec 변경 없이 project 접미사로 갈린다)
      name: "admin-mobile",
      testMatch: /admin-dashboard\.spec\.ts$/,
      dependencies: ["setup"],
      use: {
        ...devices["iPhone 13"],
        browserName: "chromium",
        deviceScaleFactor: 1,
        storageState: "e2e/.auth/admin.json",
      },
    },
  ],
  webServer: [
    {
      // 서버 렌더(ISR)가 Next 서버에서 직접 부르는 요청은 page.route 로 못 가로챈다 → 가짜 API 서버(세션 483 PR 3b · 설계 v2 O11).
      // 포트 = API 주소의 포트(CI = 9999). 집 서버 백엔드(8002)·운영 API 는 부르지 않는다.
      command: "node e2e/fixtures/fake-api-server.mjs",
      port: apiPort,
      reuseExistingServer: true,
      timeout: 30_000,
      env: { E2E_FAKE_API_PORT: String(apiPort) },
    },
    {
      command: `npm run dev -- --webpack --port ${port}`,
      port,
      reuseExistingServer: true,
      timeout: 180_000,
      env: {
        // CSP connect-src 가 http://localhost:* 만 허용하므로 API URL 을 localhost 로 고정 — 기본값 = 가짜 API 서버
        NEXT_PUBLIC_API_URL: apiUrl,
      },
    },
  ],
});
