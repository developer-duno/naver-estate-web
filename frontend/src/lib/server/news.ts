import "server-only";

/**
 * 「부동산 새 소식」 받기 — 서버 렌더 전용(세션 582). region-pages.ts 와 같은 틀: 서버 렌더 열쇠 머리 · next.revalidate ·
 * 실패(404·429·5xx·네트워크·답 꼴이 다름)는 전부 throw — 빈 목록으로 바꾸지 않는다(error-propagation 룰).
 * 못 받았을 때 무엇을 보일지는 부르는 화면이 정한다(/news = 못 받음 글 · 홈 = 칸 숨김).
 */
import { getNewsDetail } from "@/lib/news/details";
import type { NewsItem, NewsKind, NewsResponse } from "@/types/news";
import { ssrKeyHeaders } from "./public-summary";

/** 새로 받는 주기(초) */
export const NEWS_REVALIDATE_SEC = 600;
/** 서버가 대답 없이 붙잡고 있을 때 기다리는 한도 — 넘으면 다른 실패처럼 throw */
const NEWS_TIMEOUT_MS = 5_000;

export async function fetchNews({
  kind,
  limit,
  offset = 0,
}: {
  kind?: NewsKind;
  limit: number;
  offset?: number;
}): Promise<NewsResponse> {
  const base = process.env.NEXT_PUBLIC_API_URL || "";
  if (!base) throw new Error("백엔드 주소가 없어 새 소식을 받지 못했어요");
  const query = new URLSearchParams({ ...(kind ? { kind } : {}), limit: String(limit), offset: String(offset) });
  const res = await fetch(`${base}/api/news?${query}`, {
    headers: ssrKeyHeaders(),
    next: { revalidate: NEWS_REVALIDATE_SEC },
    signal: AbortSignal.timeout(NEWS_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`새 소식을 받지 못했어요 (HTTP ${res.status})`);
  const body = (await res.json()) as NewsResponse | null;
  if (!Array.isArray(body?.items) || typeof body.total !== "number") throw new Error("새 소식 답의 꼴이 달라요");
  return body;
}

/** 홈 카드 한 장 — href 가 `/` 로 시작하면 우리 장, 아니면 정부 원문 */
export type HomeNewsCard = { id: string; kind: NewsKind; agency: string; publishedOn: string; title: string; href: string };

const HOME_CARDS = 3;
const BIG_WITHIN_MS = 30 * 86_400_000;

/** 홈에 놓을 소식 고르기 — 최근 30일 안의 큰 규제 먼저, 그다음 최신(items 는 최신 먼저로 온다) */
export function pickHomeNews(items: NewsItem[], now: number): HomeNewsCard[] {
  // 게시일은 한국 날짜 — 그날 0시(+09:00)로 읽는다
  const isRecentBig = (n: NewsItem) => n.is_big && now - Date.parse(`${n.published_on}T00:00:00+09:00`) <= BIG_WITHIN_MS;
  return [...items.filter(isRecentBig), ...items.filter((n) => !isRecentBig(n))].slice(0, HOME_CARDS).map((n) => {
    const detail = getNewsDetail(n.id);
    return {
      id: n.id,
      kind: n.kind,
      agency: n.agency,
      publishedOn: n.published_on,
      title: detail?.title ?? n.title,
      href: detail ? `/news/${n.id}` : n.url,
    };
  });
}

/**
 * 홈 카드 재료 — 못 받으면 빈 배열(홈이 칸 전체를 숨긴다 · 홈이 500 이 되지 않게). 실패는 로그에 남긴다.
 * 한계: 다시 그리는 순간 서버가 꺼져 있으면 다음 주기(10분)까지 칸이 사라진다.
 */
export async function loadHomeNews(now: number = Date.now()): Promise<HomeNewsCard[]> {
  try {
    return pickHomeNews((await fetchNews({ limit: 100 })).items, now);
  } catch (e) {
    console.error("[home] 새 소식 칸을 숨겼어요:", e);
    return [];
  }
}
