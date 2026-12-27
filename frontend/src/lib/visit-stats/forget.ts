/**
 * 방문 통계 끄기 — 보내기를 멈추고, 이미 보낸 기록을 지워 달라고 우리 서버를 거쳐 구글에 요청한다(세션 584).
 *
 * 요청이 실패하면 방문자 번호를 이 브라우저에 남겨 다음 방문에 다시 보내고, 성공해야 지운다.
 */
import { useSyncExternalStore } from "react";
import { requestVisitorDeletion } from "@/lib/api/visit-stats";
import { readJSON, safeSetItem } from "@/lib/storage";
import { saveConsent, type Consent } from "./consent";
import { clearSignup } from "./goals";
import { withdrawSending } from "./gtag";

export const FORGET_KEY = "visit_stats_forget";
const VISITOR = /^\d{1,20}\.\d{1,20}$/;

function gaCookies(): { name: string; value: string }[] {
  return document.cookie.split(";").flatMap((pair) => {
    const [name = "", ...rest] = pair.trim().split("=");
    return name === "_ga" || name.startsWith("_ga_") ? [{ name, value: rest.join("=") }] : [];
  });
}

/** `_ga` 값은 「GA1.1.<번호>.<때>」 꼴 — 뒤의 두 마디가 방문자 번호다 */
function visitorIds(): string[] {
  const ids = gaCookies()
    .filter((c) => c.name === "_ga")
    .map((c) => c.value.split(".").slice(-2).join("."));
  return [...new Set(ids.filter((id) => VISITOR.test(id)))];
}

/** 구글 코드가 어느 도메인 꼴로 심었는지 읽을 길이 없어, 될 수 있는 꼴마다 지운다 */
function deleteGaCookies(): void {
  const labels = window.location.hostname.split(".");
  const parents = labels.slice(0, -1).map((_, i) => labels.slice(i).join("."));
  const domains = ["", ...parents.flatMap((d) => [`; domain=${d}`, `; domain=.${d}`])];
  for (const { name } of gaCookies()) {
    for (const domain of domains) document.cookie = `${name}=; path=/; max-age=0${domain}`;
  }
}

function pending(): string[] {
  const stored = readJSON<unknown>(FORGET_KEY, []);
  return Array.isArray(stored) ? stored.filter((v): v is string => typeof v === "string" && VISITOR.test(v)) : [];
}

function savePending(ids: string[]): void {
  if (ids.length > 0) safeSetItem(FORGET_KEY, JSON.stringify(ids), "방문 통계");
  else localStorage.removeItem(FORGET_KEY);
}

let running = false;
const watchers = new Set<() => void>();

function setRunning(value: boolean): void {
  running = value;
  watchers.forEach((notify) => notify());
}

function watch(notify: () => void): () => void {
  watchers.add(notify);
  // 다른 탭이 보내는 데 성공해 번호를 지운 것도 따른다
  window.addEventListener("storage", notify);
  return () => {
    watchers.delete(notify);
    window.removeEventListener("storage", notify);
  };
}

/** 삭제 요청이 실패해 다음 방문을 기다리는 번호가 있나 — 보내는 중에는 아니라고 답한다 */
export function useForgetWaiting(): boolean {
  return useSyncExternalStore(watch, () => !running && pending().length > 0, () => false);
}

/**
 * 남아 있는 삭제 요청을 보낸다. 실패한 번호는 그대로 남아 다음 방문에 다시 간다.
 * @param extra 방금 끈 번호 — 저장소가 막혀 남기지 못했어도 이번 한 번은 보낸다
 */
export async function sendPendingForgets(extra: string[] = []): Promise<void> {
  if (running) return;
  setRunning(true);
  const tried = new Set<string>();
  const next = () => [...pending(), ...extra].find((v) => !tried.has(v));
  try {
    for (let id = next(); id; id = next()) {
      const target = id;
      tried.add(target);
      try {
        await requestVisitorDeletion(target);
        const left = pending();
        if (left.includes(target)) savePending(left.filter((v) => v !== target));
      } catch (error) {
        console.warn("[방문 통계] 삭제 요청이 실패해 다음 방문에 다시 보냅니다", error);
      }
    }
  } finally {
    setRunning(false);
  }
}

/** 띠와 설정 창에서 고른 답. 「괜찮아요」와 「끄기」는 같다 — 구글 쿠키가 없으면 지울 것도 없어 답만 적는다 */
export function answerStats(
  id: string,
  answer: Consent["answer"],
  boxes: Pick<Consent, "collect" | "transfer">,
): void {
  if (answer === "agree") {
    saveConsent("agree", boxes);
    return;
  }
  withdrawSending(id);
  clearSignup();
  const visitors = visitorIds();
  if (visitors.length > 0) savePending([...new Set([...pending(), ...visitors])]);
  deleteGaCookies();
  saveConsent("decline", boxes);
  void sendPendingForgets(visitors);
}
