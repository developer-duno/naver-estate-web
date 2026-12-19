/**
 * 비밀번호 재설정 메일 링크 확인 — /reset-password 전용.
 *
 * 지금 메일 틀은 `?code=…` 로 돌아온다. 이 code 는 메일을 요청한 브라우저 쿠키에 남은 짝(code verifier)이 있어야
 * 쓸 수 있고, 교환은 Supabase 클라이언트가 처음 만들어질 때 스스로 한 번 한다(auth-js `_initialize`).
 * 그래서 여기서 또 교환하지 않고 `initialize()` 결과(한 번만 돌고 기억됨)만 읽는다.
 * 메일 틀을 `?token_hash=…&type=recovery` 꼴로 바꾸면 다른 기기에서도 열린다 — 그 꼴도 받는다.
 */
import { createClient } from "@/lib/supabase";

export type RecoveryLinkState = "ready" | "expired" | "other-device" | "failed" | "none";

// 문서가 열려 있는 동안 확인은 한 번 — StrictMode 이중 실행·화면 재방문에도 결과가 같다(메일 링크는 늘 새로 열리는 문서)
let checking: Promise<RecoveryLinkState> | null = null;

/** hasCode = 서버가 받은 주소에 code 가 있었나. 클라이언트가 교환하며 주소에서 먼저 지울 수 있어 서버에서 받아 온다 */
export function checkRecoveryLink(hasCode: boolean): Promise<RecoveryLinkState> {
  checking ??= verifyLink(hasCode).catch(() => "failed" as const);
  return checking;
}

/** 비밀번호를 바꾼 뒤 — 뒤로 가기로 돌아와도 입력칸이 다시 나오지 않게 */
export function markRecoveryLinkUsed(): void {
  checking = Promise.resolve("none");
}

async function verifyLink(hasCode: boolean): Promise<RecoveryLinkState> {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const linkError = query.get("error_code") ?? hash.get("error_code") ?? query.get("error") ?? hash.get("error");
  const tokenHash = query.get("type") === "recovery" ? query.get("token_hash") : null;
  if (!hasCode && !tokenHash && !linkError) return "none";

  const { auth } = createClient();
  const { error } = await auth.initialize();
  // 짝이 없으면 클라이언트는 오류 없이 code 를 주소에 남겨 둔다 = 다른 기기·다른 브라우저
  const codeLeft = new URLSearchParams(window.location.search).has("code");
  // null 을 넘겨야 Next 라우터가 아는 주소도 같이 바뀐다(아니면 다음 이동 때 옛 주소가 되살아난다)
  window.history.replaceState(null, "", window.location.pathname);

  if (linkError) return stateOfError(linkError);
  if (tokenHash) {
    const { error: tokenError } = await auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    return tokenError ? stateOfError(tokenError.code) : "ready";
  }
  if (error) return stateOfError(error.code);
  return codeLeft ? "other-device" : "ready";
}

function stateOfError(code: string | undefined): RecoveryLinkState {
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
