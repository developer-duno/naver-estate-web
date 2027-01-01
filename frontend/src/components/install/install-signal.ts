import { isHandheld, isStandalone } from "./install-device";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

declare global {
  interface Window {
    /** 아직 안 쓴 설치 신호 — install-path.ts 의 스크립트가 넣는다 */
    __installPrompt?: InstallPromptEvent | null;
  }
}

/**
 * 이번 방문에 아이콘을 두었나 — 기기에 저장하지 않는다(저장하면 개인정보처리방침에 적고 미리 알려야 한다 · 세션 604).
 * 그래서 새로 열면 이미 둔 사람에게도 띠가 다시 보이고, 안내 창이 「이미 두셨다면 …」으로 알려 준다.
 */
let placed = false;

/** 신호와 「두었다」 표시가 바뀌면 알린다. 이미 둔 기기에는 신호가 오지 않으므로, 신호가 다시 오면 아이콘을 지운 것으로 본다 */
export function subscribeInstall(onChange: () => void): () => void {
  const onPrompt = () => {
    placed = false;
    onChange();
  };
  const onInstalled = () => {
    window.__installPrompt = null;
    placed = true;
    onChange();
  };
  window.addEventListener("beforeinstallprompt", onPrompt);
  window.addEventListener("appinstalled", onInstalled);
  return () => {
    window.removeEventListener("beforeinstallprompt", onPrompt);
    window.removeEventListener("appinstalled", onInstalled);
  };
}

/** 이 기기에 아이콘을 둘 수 있나(자리는 따지지 않는다) */
export function canPlaceIcon(): boolean {
  return isHandheld() && !isStandalone() && !placed;
}

/** 휴대폰의 설치 창을 띄운다 — 신호가 없거나 못 띄우면 false. 신호는 한 번만 쓸 수 있어 바로 비운다 */
export async function showInstallPrompt(): Promise<boolean> {
  const signal = window.__installPrompt;
  if (!signal) return false;
  window.__installPrompt = null;
  try {
    await signal.prompt();
    return true;
  } catch {
    return false;
  }
}
