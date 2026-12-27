/**
 * 지금 보는 화면을 세는 곳(세션 584) — 무엇을 보낼지는 screen.ts, 어떻게 보낼지는 gtag.ts.
 */
import { takeSignup } from "./goals";
import { pauseSending, sendGoal, sendView, withdrawSending } from "./gtag";
import { describeReferrer, describeScreen, FALLBACK_TITLE, isExcluded, isSafeTitle } from "./screen";

/** 화면을 옮긴 뒤 새 제목을 기다리는 가장 긴 시간 — 제목은 화면보다 늦게 올 수 있다 */
const TITLE_WAIT_MS = 2_000;
const TITLE_CHECK_MS = 100;

interface Current {
  key: string;
  /** 다음 화면의 「바로 전 화면」이 될 주소. 보내지 않는 화면이면 빈 글자 */
  address: string;
  referrer: string;
  fixedTitle: string | null;
  sent: boolean;
  usedCalculator: boolean;
}

let current: Current | null = null;
let seenTitle: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let sendNow: (() => void) | null = null;

function cancelPending(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  sendNow = null;
}

function send(id: string, screen: Current): void {
  cancelPending();
  screen.sent = true;
  seenTitle = document.title;
  sendView(id, {
    page_location: screen.address,
    page_title: screen.fixedTitle ?? (isSafeTitle(document.title) ? document.title : FALLBACK_TITLE),
    page_referrer: screen.referrer,
  });
  if (takeSignup()) sendGoal("sign_up");
}

/** @param before 앞 화면의 제목 — 이것과 달라져야 새 제목이 온 것이다 */
function sendWhenTitleReady(id: string, screen: Current, before: string | null): void {
  const deadline = Date.now() + TITLE_WAIT_MS;
  const check = () => {
    const ready = isSafeTitle(document.title) && document.title !== before;
    if (ready || Date.now() >= deadline) send(id, screen);
    else timer = setTimeout(check, TITLE_CHECK_MS);
  };
  sendNow = () => send(id, screen);
  timer = setTimeout(check, 0);
}

/** 화면이 바뀌거나 동의가 바뀔 때마다 부른다. 같은 화면은 한 번만 센다 */
export function onScreen(id: string, pathname: string, search: string, agreed: boolean): void {
  const { origin } = window.location;
  const excluded = isExcluded(pathname);
  const { address, fixedTitle } = describeScreen(origin, pathname, search);
  // 같은 주소에서 거르기·정렬만 바꾼 것은 새 화면으로 치지 않는다. 홈 → 검색 결과는 제목이 달라 새 화면이다
  const key = excluded ? pathname : `${address.split("?")[0]}\n${fixedTitle ?? ""}`;
  const moved = current !== null && current.key !== key;
  // 앞 화면의 제목을 적어 둔 적이 없으면(로그인·검색 화면) 지금 떠 있는 제목을 앞 화면 것으로 본다
  const before = current?.sent && current.fixedTitle === null ? seenTitle : document.title;
  if (current === null || moved) {
    const referrer = current ? current.address : describeReferrer(origin, document.referrer);
    cancelPending();
    current = {
      key,
      address: excluded ? "" : address,
      referrer: referrer.split("?")[0] ?? "",
      fixedTitle,
      sent: false,
      usedCalculator: false,
    };
  }
  if (excluded || !agreed) {
    cancelPending();
    // 다른 탭에서 껐을 때도 여기로 온다
    if (agreed) pauseSending(id);
    else withdrawSending(id);
  } else if (!current.sent && !sendNow) {
    if (moved && fixedTitle === null) sendWhenTitleReady(id, current, before);
    else send(id, current);
  }
}

/** 성과 한 번 — 동의가 없거나 보내지 않는 화면이면 아무 일도 하지 않는다 */
export function trackGoal(name: "calculator_use" | "share", params?: Record<string, string>): void {
  sendNow?.();
  sendGoal(name, params);
}

/** 계산기에 처음 손댔을 때 — 이름만, 한 화면에 한 번 */
export function onCalculatorInput(pathname: string): void {
  const name = /^\/tools\/([a-z0-9-]+)$/.exec(pathname)?.[1];
  if (!name || !current || current.usedCalculator || !(current.sent || sendNow)) return;
  current.usedCalculator = true;
  trackGoal("calculator_use", { calculator: name });
}
