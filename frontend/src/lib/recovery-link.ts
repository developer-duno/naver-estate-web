/**
 * 비밀번호 재설정 메일 링크 확인 — /reset-password 전용.
 *
 * 지금 메일 틀은 `?code=…` 로 돌아온다. 이 code 는 메일을 요청한 브라우저 쿠키에 남은 짝(code verifier)이 있어야
 * 쓸 수 있고, 교환은 Supabase 클라이언트가 처음 만들어질 때 스스로 한 번 한다(auth-js `_initialize`).
 * 그래서 여기서 또 교환하지 않고 `initialize()` 결과(한 번만 돌고 기억됨)만 읽는다.
 * 이미 로그인한 사람이 실패한 링크를 열면 옛 세션이 그대로 남는다 — 세션이 있다는 것만으로는 열지 않고,
 * 재설정 메일로 생긴 세션인지(토큰의 amr 에 recovery)까지 본다.
 */
import { createClient } from "@/lib/supabase";

export type BlockedLinkState = "expired" | "other-device" | "failed" | "none";
/** ready 는 이 링크로 로그인된 계정을 함께 준다 — 누구의 비밀번호를 바꾸는지 보여 주고, 저장 직전에 다시 견준다 */
export type RecoveryLink = { state: "ready"; userId: string; email: string } | { state: BlockedLinkState };

// 문서가 열려 있는 동안 확인은 한 번 — StrictMode 이중 실행·화면 재방문에도 결과가 같다(메일 링크는 늘 새로 열리는 문서)
let checking: Promise<RecoveryLink> | null = null;

/** 로그인 서버가 대답하지 않아도 「확인하고 있습니다」에 머물지 않게 */
const CHECK_TIMEOUT_MS = 20_000;

/** hasCode = 서버가 받은 주소에 code 가 있었나. 클라이언트가 교환하며 주소에서 먼저 지울 수 있어 서버에서 받아 온다 */
export function checkRecoveryLink(hasCode: boolean): Promise<RecoveryLink> {
  checking ??= Promise.race([
    verifyLink(hasCode),
    new Promise<RecoveryLink>((resolve) => setTimeout(() => resolve({ state: "failed" }), CHECK_TIMEOUT_MS)),
  ]).catch(() => ({ state: "failed" as const }));
  return checking;
}

/** 비밀번호를 바꾼 뒤 — 뒤로 가기로 돌아와도 입력칸이 다시 나오지 않게 */
export function markRecoveryLinkUsed(): void {
  checking = Promise.resolve({ state: "none" });
}

async function verifyLink(hasCode: boolean): Promise<RecoveryLink> {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const linkError = query.get("error_code") ?? hash.get("error_code") ?? query.get("error") ?? hash.get("error");
  if (!hasCode && !linkError) return { state: "none" };

  const { auth } = createClient();
  const { error } = await auth.initialize();
  // 짝이 없으면 클라이언트는 오류 없이 code 를 주소에 남겨 둔다 = 다른 기기·다른 브라우저
  const codeLeft = new URLSearchParams(window.location.search).has("code");
  // null 을 넘겨야 Next 라우터가 아는 주소도 같이 바뀐다(아니면 다음 이동 때 옛 주소가 되살아난다)
  window.history.replaceState(null, "", window.location.pathname);

  if (linkError) return { state: stateOfError(linkError) };
  if (error) return { state: stateOfError(error.code) };
  if (codeLeft) return { state: "other-device" };

  const { data: { session } } = await auth.getSession();
  if (!session || !isRecoverySession(session.access_token)) return { state: "failed" };
  return { state: "ready", userId: session.user.id, email: session.user.email ?? "" };
}

/** 로그인 서버는 세션이 어떻게 생겼는지를 토큰의 amr 에 적는다(재설정 메일 = recovery · 비밀번호 = password · 카카오 = oauth) */
function isRecoverySession(accessToken: string): boolean {
  const payload = accessToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  const { amr } = JSON.parse(atob(payload)) as { amr?: { method?: string }[] };
  return amr?.some(({ method }) => method === "recovery") ?? false;
}

function stateOfError(code: string | undefined): BlockedLinkState {
  switch (code) {
    case "otp_expired":
    case "flow_state_expired":
    case "flow_state_not_found":
      return "expired";
    case "bad_code_verifier":
    case "pkce_code_verifier_not_found":
      return "other-device";
    default:
      return "failed";
  }
}
