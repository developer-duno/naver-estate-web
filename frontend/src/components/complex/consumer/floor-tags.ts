/**
 * 건물 그림 옆 이름표 놓기(세션 600) — 어느 층에 이름표를 달고 어느 높이에 둘지. DOM 0.
 * 자리가 모자라면 덜 중요한 것부터 뺀다: 고른 층 → 가까운 층 → 최저·최고 층 → 나머지 최근 순 → 1층·꼭대기·5층마다.
 */
import { isNear } from "./floor-building";

/** 이름표끼리 이만큼은 떨어져야 겹치지 않는다(px) */
export const TAG_GAP = 15;

export interface FloorTag { floor: number; y: number }

export function placeTags({ prices, top, floor, yOf, minY, maxY }: {
  /** 층별 가격(싼 것부터) — 넣은 차례 = 최근 순 */
  prices: Map<number, number[]>;
  top: number;
  floor: number;
  /** 그 층 가운데의 화면 높이 */
  yOf: (floor: number) => number;
  minY: number;
  maxY: number;
}): FloorTag[] {
  const traded = [...prices.keys()];
  // 고른 층과 거래가 있는 가까운 층은 모두 단다 — 층이 얇으면 고른 층에서 위아래로 벌린다
  const near = traded.filter((n) => n !== floor && isNear(n, floor)).sort((a, b) => a - b);
  const tags: FloorTag[] = [{ floor, y: yOf(floor) }];
  let y = yOf(floor);
  for (const n of near.filter((v) => v > floor)) tags.push({ floor: n, y: (y = Math.min(yOf(n), y - TAG_GAP)) });
  y = yOf(floor);
  for (const n of near.filter((v) => v < floor).reverse()) tags.push({ floor: n, y: (y = Math.max(yOf(n), y + TAG_GAP)) });
  const ys = tags.map((t) => t.y);
  const shift = Math.max(0, minY - Math.min(...ys)) || Math.min(0, maxY - Math.max(...ys));
  for (const t of tags) t.y += shift;

  const all = [...prices.values()].flat();
  const min = Math.min(...all);
  const max = Math.max(...all);
  const edge = (price: number) => traded.filter((n) => prices.get(n)?.includes(price)).slice(0, 1);
  const fives = Array.from({ length: Math.floor(top / 5) }, (_, i) => (i + 1) * 5);
  for (const n of [...edge(min), ...edge(max), ...traded, 1, top, ...fives]) {
    const at = yOf(n);
    if (tags.every((t) => t.floor !== n && Math.abs(t.y - at) >= TAG_GAP)) tags.push({ floor: n, y: at });
  }
  return tags;
}

/** 글자 폭 어림(px) — 한글 · 숫자 · 빈칸과 점. 이름표 배경과 줄임에만 쓴다 */
export const textWidth = (text: string, size: number) =>
  [...text].reduce((sum, c) => sum + (c >= "가" ? 0.98 : /[\d~+]/.test(c) ? 0.64 : 0.3), 0) * size;
