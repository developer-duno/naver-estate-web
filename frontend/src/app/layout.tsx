import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import { Toaster } from "sonner";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import ErrorBoundary from "@/components/ErrorBoundary";
import Providers from "@/components/Providers";
import InstallBar from "@/components/install/InstallBar";
import { INSTALL_CAPTURE_SCRIPT } from "@/components/install/install-path";
import OpinionButton from "@/components/opinion/OpinionButton";
import VisitStats from "@/components/visit-stats/VisitStats";
import { WebSiteJsonLd } from "@/components/StructuredData";
import { SITE_URL } from "@/lib/constants";

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
});

const pretendard = localFont({
  src: "./fonts/PretendardVariable.woff2",
  variable: "--font-pretendard",
  weight: "45 920",
  display: "swap",
});

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

// 검색 콘솔 소유 확인 값(화면에 나가는 공개값). 환경변수 = 옛 주소 등록분, 뒤의 글자 = 그집얼마.com 등록분(세션 569).
// 옛 주소로 들어온 확인 봇도 이 화면으로 넘어오므로 둘 다 남긴다.
const present = (v: string | undefined): v is string => Boolean(v);
const GOOGLE_VERIFICATION = [
  process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
  "WU1_gP9jcMp6gtTH1RE903DT1-UGpUGqTmWc5VeDqzo",
].filter(present);
const NAVER_VERIFICATION = [
  process.env.NEXT_PUBLIC_NAVER_SITE_VERIFICATION,
  "805923e3de7ddccb356ddade6e5a60d9a1636687",
].filter(present);

// 오피스텔은 정부 실거래가·공시가격·관리비를 받지 않아 제목·설명에 넣지 않는다(세션 573).
// 사이트 제목·설명 (세션 484 PR 3c-1a · 결정 6·31). "누구나 무료" 는 결제 재개 때 정정 — 루트 CLAUDE.md 재개 체크리스트 ⑤
const SITE_TITLE = "아파트 실거래가·공시가격 조회 — 누구나 무료";
const SITE_DESCRIPTION =
  "전국 아파트의 실거래가 범위·공시가격·관리비·동네 통계를 누구나 무료로. 세금·중개수수료 계산기와 계약 체크 목록까지.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_TITLE} | 그집얼마`,
    template: "%s | 그집얼마",
  },
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: "/",
    // 블로그 RSS 를 홈 머리에도 알린다(세션 507). 하위 장이 alternates 를 직접 쓰면 이 값은 그 장에서 빠진다 — 그 장 canonical 이 우선
    types: { "application/rss+xml": "/feed.xml" },
  },
  openGraph: {
    type: "website",
    locale: "ko_KR",
    siteName: "그집얼마",
    url: SITE_URL,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마" }],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  robots: {
    index: true,
    follow: true,
  },
  verification: {
    google: GOOGLE_VERIFICATION,
    other: { "naver-site-verification": NAVER_VERIFICATION },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ko"
      className={`${pretendard.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <body
        className="antialiased bg-gray-50 min-h-screen"
        suppressHydrationWarning
      >
        {/* 설치 신호는 React 보다 먼저 올 수 있어 첫 HTML 에서 받는다 */}
        <script>{INSTALL_CAPTURE_SCRIPT}</script>
        <WebSiteJsonLd
          name="그집얼마"
          url={SITE_URL}
          description={SITE_DESCRIPTION}
        />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[100] focus:bg-white focus:px-4 focus:py-2 focus:rounded focus:shadow-lg focus:text-blue-600 focus:text-sm"
        >
          본문으로 건너뛰기
        </a>
        {/* 화면 맨 아래에 뜨지만 키보드·화면 읽기로는 먼저 닿게 여기 둔다 */}
        <VisitStats />
        <Providers>
          <Header />
          <ErrorBoundary>
            <main id="main-content">{children}</main>
          </ErrorBoundary>
          <Footer />
          <OpinionButton />
          <InstallBar />
          {/* 쪽지는 "의견 보내기" 버튼(bottom 16px + 높이 44px) 위 8px 에 뜬다 — 겹침 방지(세션 433). */}
          <Toaster
            position="bottom-right"
            richColors
            offset={{ bottom: 68 }}
            mobileOffset={{ bottom: 68 }}
          />
        </Providers>
      </body>
    </html>
  );
}
