/**
 * 방문 통계(구글 애널리틱스) 동의 기록 — 이 브라우저에만 남긴다(세션 584).
 *
 * 스위치 = NEXT_PUBLIC_GA_ID. 비었거나 「G-」 꼴이 아니면 띠도 바닥글 단추도 구글 코드도 없다.
 * 동의 글(components/visit-stats/VisitStatsForm.tsx)의 뜻이 바뀌면 CONSENT_VERSION 을 올린다 — 모두에게 다시 여쭌다.
 */
import { useSyncExternalStore } from "react";
import { readJSON, safeSetItem } from "@/lib/storage";

export const CONSENT_KEY = "visit_stats_consent";
export const CONSENT_VERSION = 1;

export interface Consent {
  /** 고를 때 보신 글의 판 번호 */
  version: number;
  /** 고른 날짜와 시각(ISO) */
  at: string;
  /** (선택) 방문 기록 모으기 칸 */
  collect: boolean;
  /** (선택) 미국 구글로 보내기 칸 */
  transfer: boolean;
  answer: "agree" | "decline";
}

export function visitStatsId(): string | null {
  const id = (process.env.NEXT_PUBLIC_GA_ID ?? "").trim();
  return /^G-[A-Z0-9]{4,20}$/.test(id) ? id : null;
}

const listeners = new Set<() => void>();
let snapshot: { raw: string; value: Consent | null } = { raw: "", value: null };
/** 저장소가 막힌 브라우저에서 이 화면을 여는 동안만 쓰는 값 */
let memory: Consent | null = null;

function parse(value: Partial<Consent> | null): Consent | null {
  if (!value || value.version !== CONSENT_VERSION) return null;
  if (value.answer !== "agree" && value.answer !== "decline") return null;
  const { version, at = "", collect = false, transfer = false, answer } = value;
  // 두 칸이 모두 참이 아닌 「동의」는 동의로 치지 않는다
  if (answer === "agree" && !(collect === true && transfer === true)) return null;
  return { version, at, collect, transfer, answer };
}

/** 지금 판 번호로 고른 답. 아직 안 골랐거나 글이 바뀌었으면 null */
export function readConsent(): Consent | null {
  const stored = readJSON<Partial<Consent> | null>(CONSENT_KEY, null) ?? memory;
  const raw = JSON.stringify(stored);
  if (raw !== snapshot.raw) snapshot = { raw, value: parse(stored) };
  return snapshot.value;
}

export function saveConsent(answer: Consent["answer"], boxes: Pick<Consent, "collect" | "transfer">): void {
  const consent: Consent = { version: CONSENT_VERSION, at: new Date().toISOString(), ...boxes, answer };
  const save = (value: Partial<Consent>) => safeSetItem(CONSENT_KEY, JSON.stringify(value), "방문 통계");
  let saved = save(consent);
  if (!saved) {
    // 저장소가 꽉 찼다 — 옛 답이 차지한 자리를 비우고 다시 적는다. 그래도 안 되면 다음 방문에 다시 묻는다(옛 「동의」로 보내지 않는다)
    try {
      localStorage.removeItem(CONSENT_KEY);
    } catch {
      /* 저장소를 아예 못 쓰는 브라우저 — 지울 옛 답도 없다 */
    }
    // 끄기 답은 「동의」보다 길어 그 자리에 안 들어간다 — 화면이 쓰지 않는 고른 때를 뺀다
    saved = save(answer === "agree" ? consent : { ...consent, at: undefined });
  }
  memory = saved ? null : consent;
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  // 다른 탭에서 끄거나 켠 것도 바로 따른다
  window.addEventListener("storage", notify);
  // 뒤로 가기로 되살아난 화면은 멈춰 있던 동안의 storage 알림을 못 받았을 수 있다
  window.addEventListener("pageshow", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", notify);
    window.removeEventListener("pageshow", notify);
  };
}

/** undefined = 아직 브라우저 기록을 읽기 전(서버가 그린 화면) */
export function useConsent(): Consent | null | undefined {
  return useSyncExternalStore<Consent | null | undefined>(subscribe, readConsent, () => undefined);
}
