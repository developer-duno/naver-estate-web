import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "그집얼마 — 아파트 실거래가·공시가격",
    short_name: "그집얼마",
    description:
      "전국 아파트의 실거래가 범위·공시가격·관리비·동네 통계를 누구나 무료로. 세금·중개수수료 계산기와 계약 체크 목록까지.",
    // id 는 크롬이 지금까지 스스로 셈하던 값("/")과 같다 — 먼저 둔 아이콘도 같은 앱으로 남고 여는 화면만 계산기 모음으로 바뀐다(세션 604)
    id: "/",
    start_url: "/tools",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0b1f3a",
    lang: "ko",
    icons: [
      {
        src: "/icon",
        sizes: "32x32",
        type: "image/png",
      },
      // 홈 화면·앱 설치용 큰 그림(세션 509) — public/ 정적 PNG · scripts/gen-app-icons.py 로 만든다
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
