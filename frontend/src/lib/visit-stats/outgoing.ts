/**
 * 구글로 나가는 마지막 문(세션 584).
 *
 * 구글 코드(gtag.js)는 신호를 최대 5초 모았다가 보내고, 모아 둔 것은 `ga-disable-<ID>` 를 켜도 그대로 나간다
 * (2026-12-28 진짜 gtag.js 로 잼). 그래서 끈 뒤나 로그인 화면에서도 앞 화면의 신호가 나갈 수 있다.
 * 또 구글 콘솔의 「향상된 측정」이 켜져 있으면 검색어(?q=)와 원래 주소를 스스로 실어 보낸다.
 * → 구글 코드를 부르기 전에 fetch·sendBeacon 을 감싸, 구글로 가는 요청만 여기서 살핀다. 다른 주소는 손대지 않는다.
 *   사진 꼴 요청은 여기로 안 오므로 CSP 의 img-src 에 구글을 넣지 않는다(next.config.ts).
 */
const GOOGLE = /(?:^|\.)(?:google|google-analytics|googletagmanager|googleadservices|googlesyndication|doubleclick)\.[a-z.]+$/;
const COLLECTOR = /(?:^|\.)google-analytics\.com$/;
/** 동의 글에 적은 것만 — user_engagement 는 머문 시간 */
const EVENTS = new Set(["page_view", "user_engagement", "calculator_use", "share", "sign_up"]);

export interface View {
  page_location: string;
  page_title: string;
  page_referrer: string;
}

const keyOf = (v: View) => [v.page_location, v.page_title, v.page_referrer].join("\n");

let open = false;
let installed = false;
/** 보내기로 정한 화면들 — 여기에 없는 주소·제목이 실린 신호는 버린다 */
const issued = new Set<string>();
/** 이 화면의 첫 신호에서는 머문 시간을 뺀다 — 직전에 있던 로그인 같은 화면의 시간이 섞인다 */
let dropTimeFor: string | null = null;
let skippedScreen = false;

export function openGate(view: View): void {
  issued.add(keyOf(view));
  if (skippedScreen) dropTimeFor = keyOf(view);
  skippedScreen = false;
  open = true;
}

export function closeGate(): void {
  open = false;
  skippedScreen = true;
}

/** 내보낼 요청. null = 보내지 않는다. 한 번에 여러 신호가 오면 본문의 줄마다 하나씩이다 */
export function filterOutgoing(address: string, body: string): { address: string; body: string } | null {
  const url = new URL(address);
  if (!open || !COLLECTOR.test(url.hostname) || !url.pathname.endsWith("/g/collect")) return null;
  const lines = body.split("\r\n").flatMap((line) => {
    const own = new URLSearchParams(line);
    const read = (name: string) => own.get(name) ?? url.searchParams.get(name) ?? "";
    const key = keyOf({ page_location: read("dl"), page_title: read("dt"), page_referrer: read("dr") });
    if (!EVENTS.has(read("en")) || !issued.has(key)) return [];
    if (key !== dropTimeFor) return [line];
    dropTimeFor = null;
    url.searchParams.delete("_et");
    own.delete("_et");
    return [own.toString()];
  });
  return lines.length > 0 ? { address: url.href, body: lines.join("\r\n") } : null;
}

function isGoogle(address: string): boolean {
  try {
    return GOOGLE.test(new URL(address, window.location.href).hostname);
  } catch {
    return false;
  }
}

export function installGate(): void {
  if (installed) return;
  installed = true;
  const realFetch = window.fetch.bind(window);
  const realBeacon = navigator.sendBeacon?.bind(navigator);
  const text = (body: unknown) => (typeof body === "string" ? body : "");
  window.fetch = (input, init) => {
    const address = input instanceof Request ? input.url : String(input);
    if (!isGoogle(address)) return realFetch(input, init);
    const out = filterOutgoing(address, text(init?.body));
    if (!out) return Promise.resolve(new Response(null, { status: 204 }));
    return realFetch(out.address, { ...init, body: out.body || undefined });
  };
  if (!realBeacon) return;
  navigator.sendBeacon = (address, data) => {
    if (!isGoogle(String(address))) return realBeacon(address, data);
    const out = filterOutgoing(String(address), text(data));
    // 버린 것도 「보냈다」로 답한다 — 실패로 답하면 구글 코드가 다른 길로 다시 보낸다
    return out ? realBeacon(out.address, out.body) : true;
  };
}
