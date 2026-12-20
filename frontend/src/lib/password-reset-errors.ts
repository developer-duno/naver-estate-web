/**
 * 비밀번호 찾기·바꾸기 오류를 우리말로 — 판정은 오류 code 로 한다.
 * 서버 글자는 「… after 37 seconds」처럼 남은 초가 매번 달라 글자 비교로는 못 알아본다(supabase/auth mail.go).
 * 영어 원문은 화면에 내지 않는다. 모르는 code 는 고정 문장.
 */
interface AuthErrorLike {
  code?: string;
  name?: string;
}

const EXPIRED_SESSION_TEXT = "확인한 지 오래되어 바꿀 수 없습니다. 비밀번호 찾기에서 메일을 다시 요청해 주세요.";

/** 재설정 메일 요청 실패 */
export function resetRequestErrorText(error: AuthErrorLike): string {
  switch (error.code) {
    // 60초 제한과 전체 메일 한도가 같은 code 로 온다
    case "over_email_send_rate_limit":
      return "방금 메일을 보냈거나 요청이 몰렸습니다. 1분쯤 뒤에 다시 시도해 주세요. 계속 안 되면 한 시간쯤 뒤에 해 주세요.";
    case "over_request_rate_limit":
      return "요청이 너무 잦습니다. 몇 분 뒤에 다시 요청해 주세요.";
    case "email_address_invalid":
    case "validation_failed":
      return "이메일 주소를 다시 확인해 주세요.";
    default:
      return "비밀번호 재설정 이메일 발송에 실패했습니다. 잠시 뒤에 다시 시도해 주세요.";
  }
}

/** 새 비밀번호 저장 실패 */
export function passwordChangeErrorText(error: AuthErrorLike): string {
  if (error.name === "AuthSessionMissingError") return EXPIRED_SESSION_TEXT;
  // 인터넷 끊김과 서버 5xx 가 같은 이름으로 온다
  if (error.name === "AuthRetryableFetchError") return "서버가 대답하지 않습니다. 인터넷 연결을 확인하고 잠시 뒤에 다시 눌러 주세요.";
  switch (error.code) {
    case "same_password":
      return "지금 쓰는 비밀번호와 같습니다. 방금 바꾸셨다면 이미 바뀐 것입니다. 아니면 다른 비밀번호로 정해 주세요.";
    case "weak_password":
      return "너무 쉽거나 밖으로 새어 나간 적이 있는 비밀번호입니다. 다른 비밀번호로 정해 주세요.";
    case "over_request_rate_limit":
      return "요청이 너무 잦습니다. 몇 분 뒤에 다시 시도해 주세요.";
    case "session_expired":
    case "session_not_found":
    case "bad_jwt":
    case "reauthentication_needed":
      return EXPIRED_SESSION_TEXT;
    default:
      return "비밀번호를 바꾸지 못했습니다. 잠시 뒤에 다시 시도해 주세요.";
  }
}
