/**
 * 구글로 보내도 되는 화면 주소와 제목만 만든다(세션 584).
 *
 * 손님이 친 글자는 주소의 「?」 뒤(검색어·지역·계산기 값)와 검색 화면의 제목에 들어간다. 그래서
 * - 주소는 아래 PAGE 에 있는 우리 화면의 경로만 쓰고, 「?」 뒤에서는 utm_source·utm_medium 만 남긴다.
 * - 제목은 손님 글자가 들어갈 수 있는 화면이면 정해 둔 글자를, 나머지는 우리가 붙인 꼬리(「| 그집얼마」)로 끝나는 제목만 쓴다.
 */

/** 우리 화면의 경로 — 화면을 새로 만들면 여기에 더한다(__tests__/screen.test.ts 가 app 폴더와 맞대 본다) */
const PAGE = new RegExp(
  "^/(?:" +
    [
      "",
      "search|compare|help|terms|privacy|refund|updates|pricing",
      "news(?:/[a-z0-9-]+)?|blog(?:/[a-z0-9-]+)?|broker(?:/[a-z0-9-]+)?|checklist(?:/[a-z0-9-]+)?|tools(?:/[a-z0-9-]+)?|library(?:/[a-z0-9-]+)?",
      "complex/\\d{1,8}|region(?:/\\d{5}(?:/\\d{10})?)?|mibunyang(?:/[A-Za-z0-9_-]+)?",
    ].join("|") +
    ")$",
);
/** 아무것도 보내지 않는 화면 — 로그인·가입·비밀번호·인증·관리자(즐겨찾기 매물은 잠긴 길) */
const EXCLUDED = /^\/(?:login|signup|forgot-password|reset-password|verify|admin|search\/favorites)(?:\/|$)/;
const TITLE_TAIL = " | 그집얼마";
export const FALLBACK_TITLE = "그집얼마";
const NOT_FOUND = { path: "/not-found", title: "찾을 수 없는 화면" };

export interface Screen {
  /** 사이트 주소 + 경로(+ 홍보 표시) */
  address: string;
  /** 정해 둔 제목. null 이면 화면 제목을 쓴다 */
  fixedTitle: string | null;
}

export function isExcluded(pathname: string): boolean {
  return EXCLUDED.test(pathname);
}

function campaign(search: string): string {
  const params = new URLSearchParams(search);
  const kept = ["utm_source", "utm_medium"].flatMap((name) => {
    const value = params.get(name) ?? "";
    return /^[A-Za-z0-9_-]{1,40}$/.test(value) ? [`${name}=${value}`] : [];
  });
  return kept.length > 0 ? `?${kept.join("&")}` : "";
}

export function describeScreen(origin: string, pathname: string, search: string): Screen {
  if (!PAGE.test(pathname)) return { address: origin + NOT_FOUND.path, fixedTitle: NOT_FOUND.title };
  const params = new URLSearchParams(search);
  const searching = params.has("q") || params.has("sido");
  let fixedTitle: string | null = null;
  if (pathname === "/search" || (pathname === "/" && searching)) fixedTitle = "검색";
  else if (pathname === "/mibunyang") fixedTitle = "미분양 현황";
  else if (pathname.startsWith("/mibunyang/") && pathname !== "/mibunyang/compare") fixedTitle = "미분양 상세";
  return { address: origin + pathname + campaign(search), fixedTitle };
}

export function isSafeTitle(title: string): boolean {
  return title.endsWith(TITLE_TAIL);
}

/** 바로 전 화면 — 우리 사이트면 경로만, 다른 사이트면 사이트 이름만, 모르거나 보내지 않는 화면이면 빈 글자 */
export function describeReferrer(origin: string, referrer: string): string {
  let url: URL;
  try {
    url = new URL(referrer);
  } catch {
    return "";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  if (url.origin !== origin) return `${url.origin}/`;
  return isExcluded(url.pathname) ? "" : describeScreen(origin, url.pathname, "").address;
}
