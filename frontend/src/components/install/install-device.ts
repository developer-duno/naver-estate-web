/** 어떤 기기·앱 안인가 — 「두기」 띠를 보일지와 어떤 안내를 열지 가르는 데만 쓴다. 모르는 기기면 띠를 안 보인다 */

export type InstallGuide = { kind: "ios" } | { kind: "android" } | { kind: "inapp"; app: string };

/** 아이패드 사파리는 스스로를 맥이라 적는다 — 손가락 수로 가른다 */
function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPod|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** 큰 안드로이드 태블릿의 크롬은 PC 용 글자(X11; Linux)를 보낸다 — 손가락 수로 가른다(손가락 화면이 달린 리눅스 PC 도 여기에 든다) */
function isAndroid(): boolean {
  const ua = navigator.userAgent;
  return /Android/.test(ua) || (/X11; Linux/.test(ua) && navigator.maxTouchPoints > 1);
}

/** 휴대폰·태블릿 */
export function isHandheld(): boolean {
  return isIos() || isAndroid();
}

/** 바탕화면 아이콘으로 연 화면 */
export function isStandalone(): boolean {
  return (
    ("standalone" in navigator && navigator.standalone === true) ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}

export const KAKAO = "카카오톡";

const APPS: readonly [RegExp, string][] = [
  [/KAKAOTALK/i, KAKAO],
  [/NAVER\(/i, "네이버"],
  [/Instagram/i, "인스타그램"],
  [/FBAN|FBAV|FB_IAB/, "페이스북"],
  [/DaumApps/i, "다음"],
  [/\bLine\//i, "라인"],
];

/** 앱 안에서 연 화면이면 앱 이름(모르는 앱은 「이 앱」), 브라우저면 null */
function inAppName(): string | null {
  const ua = navigator.userAgent;
  const known = APPS.find(([mark]) => mark.test(ua));
  if (known) return known[1];
  // 안드로이드 앱 안 화면은 「; wv)」를 달고, 아이폰 앱 안 화면에는 브라우저마다 있는 「Safari/」가 없다
  const unknownApp = isIos() ? !/Safari\//.test(ua) : /; wv\)/.test(ua);
  return unknownApp ? "이 앱" : null;
}

/** 설치 신호가 없을 때 열 안내 */
export function installGuide(): InstallGuide {
  const app = inAppName();
  if (app) return { kind: "inapp", app };
  return { kind: isIos() ? "ios" : "android" };
}
