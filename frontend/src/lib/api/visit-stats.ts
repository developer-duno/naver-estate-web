/**
 * 방문 통계 그만두기 API (세션 584, 서버 짝꿍 = backend/routers/visit_stats.py)
 *
 * fetchApi 를 쓰지 않는다 — 성공 답이 본문 없는 204 이고, 화면을 닫는 중에도 끝까지 가야 한다(keepalive).
 * 실패는 전부 throw 한다(.claude/rules/error-propagation.md).
 */
import { ApiError, DEFAULT_TIMEOUT_MS, getApiBase } from "./core";

export async function requestVisitorDeletion(clientId: string): Promise<void> {
  // AbortSignal.timeout 은 사파리 15 이하에 없어 쓰지 않는다
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(`${getApiBase()}/api/visit-stats/forget`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId }),
      keepalive: true,
      signal: controller.signal,
    });
    // 200 도 실패로 친다 — 서버 주소가 비어 우리 화면이 대신 답한 경우를 성공으로 적지 않는다
    if (res.status !== 204) throw new ApiError(`API 오류: ${res.status}`, res.status);
  } finally {
    clearTimeout(timer);
  }
}
