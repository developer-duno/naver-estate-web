/**
 * 뿌리 틀에 「바탕화면에 두기」가 꽂혀 있나(세션 604) — 설치 신호를 받는 스크립트와 띠
 * 실행: npx vitest run src/app/__tests__/layout-install.test.tsx
 */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

// 글꼴은 빌드 때만 되는 함수라 이름만 준다
vi.mock("next/font/google", () => ({ Geist_Mono: () => ({ variable: "f1" }) }));
vi.mock("next/font/local", () => ({ default: () => ({ variable: "f2" }) }));
// 로그인·자료 받기를 품은 틀은 속만 그대로 통과시킨다
vi.mock("@/components/Providers", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/Header", () => ({ default: () => null }));
vi.mock("@/components/Footer", () => ({ default: () => null }));
// 띠는 서버 그림에 없으므로(기기를 모름) 자리 표시로 바꿔 꽂혀 있는지만 본다
vi.mock("@/components/install/InstallBar", () => ({ default: () => <i id="install-bar-here" /> }));

import { INSTALL_CAPTURE_SCRIPT } from "@/components/install/install-path";
import RootLayout from "../layout";

it("설치 신호 스크립트는 본문보다 먼저, 띠는 모든 화면에 한 번 그린다", () => {
  const html = renderToStaticMarkup(<RootLayout>본문자리</RootLayout>);
  const script = html.indexOf(`<script>${INSTALL_CAPTURE_SCRIPT}</script>`);
  expect(script).toBeGreaterThan(-1);
  expect(script).toBeLessThan(html.indexOf("본문자리"));
  expect(html.split('id="install-bar-here"')).toHaveLength(2);
});
