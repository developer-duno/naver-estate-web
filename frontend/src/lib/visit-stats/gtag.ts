/**
 * 구글 애널리틱스 켜고 끄기(세션 584). 동의하신 뒤 처음 세는 화면에서만 구글 코드를 부른다.
 *
 * 쓰는 꼴은 구글 공식 문서(2026-12-28 확인) — 저절로 보내는 page_view 끄기 · 화면 주소·제목 직접 정하기 · ga-disable:
 * https://developers.google.com/analytics/devguides/collection/ga4/views
 * https://developers.google.com/analytics/devguides/collection/ga4/reference/config
 * https://developers.google.com/tag-platform/security/guides/privacy
 */
import { closeGate, installGate, openGate, type View } from "./outgoing";

type GtagWindow = Window & { dataLayer?: unknown[] } & Record<`ga-disable-${string}`, boolean | undefined>;
const gtagWindow = () => window as unknown as GtagWindow;

let started = false;
/** 이 화면을 여는 동안 한 번 껐다 — 다시 동의해도 새로 열 때부터 센다(구글 코드가 지운 방문자 번호를 기억하고 있다) */
let withdrawn = false;
let sending = false;

// 구글 코드는 배열이 아니라 arguments 를 받는다(공식 붙여 넣기 글과 같은 꼴)
const gtag: (...args: unknown[]) => void = function () {
  // eslint-disable-next-line prefer-rest-params
  (gtagWindow().dataLayer ??= []).push(arguments);
};

function start(id: string, view: View): void {
  started = true;
  installGate();
  gtag("consent", "default", {
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    analytics_storage: "granted",
  });
  gtag("js", new Date());
  gtag("set", view);
  gtag("config", id, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
  document.head.appendChild(script);
}

export function sendView(id: string, view: View): void {
  if (withdrawn) return;
  gtagWindow()[`ga-disable-${id}`] = false;
  openGate(view);
  // 머문 시간처럼 구글 코드가 스스로 보내는 신호도 set 에 둔 주소와 제목을 싣는다
  if (started) gtag("set", view);
  else start(id, view);
  sending = true;
  gtag("event", "page_view");
}

export function sendGoal(name: string, params: Record<string, string> = {}): void {
  if (sending) gtag("event", name, params);
}

/** 보내지 않는 화면이거나 동의가 없다 — 구글 코드가 이미 있으면 재운다 */
export function pauseSending(id: string): void {
  sending = false;
  if (!started) return;
  gtagWindow()[`ga-disable-${id}`] = true;
  closeGate();
}

export function withdrawSending(id: string): void {
  withdrawn ||= started;
  pauseSending(id);
}
