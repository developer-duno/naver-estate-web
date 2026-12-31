/**
 * 「최근 거래」 건물 그림의 셈(세션 600) — 고른 면적의 2년 거래를 층별로 묶고, 꼭대기·처음 층·색·이름표·가까운 층 글을 정한다. DOM 0.
 * 색과 가까운 층 셈에는 중개 거래만 쓴다(단지 범위와 같은 기준). 직거래·지하층 거래는 표에만 둔다.
 */
import { formatKoreanPrice } from "@/lib/format";
import type { AreaTrade } from "@/types";
import { floorsDisagree } from "./AboutSection";
import { dateDot, priceRangeText } from "./consumer-format";

/** 가까운 층 = 위아래로 이만큼 */
export const NEAR = 3;
/** 이름표 글자 — 처음 층 둘과 손님이 바꾼 뒤 하나. 화면에 쓰는 자리는 모두 여기를 읽는다 */
export const FLOOR_LABEL = {
  latest: "가장 최근에 거래된 층",
  latestBrokered: "가장 최근에 중개로 거래된 층",
  picked: "고른 층",
} as const;

export type FloorTrade = AreaTrade & { floor: number };

/** 그림에 칠하는 거래 — 중개이고 1층 이상 */
export function paintedTrades(trades: AreaTrade[]): FloorTrade[] {
  return trades.filter((t): t is FloorTrade => !t.direct && t.floor != null && t.floor >= 1);
}

/** 그 면적에서 거래된 가장 높은 층 — 직거래도 그 층이 있다는 증거라 함께 본다 */
export const highestTraded = (trades: AreaTrade[]): number => Math.max(0, ...trades.map((t) => t.floor ?? 0));

/** 그림의 꼭대기 — 두 자료가 어긋나거나 거래된 층이 더 높으면 어느 쪽이 맞는지 몰라 거래된 가장 높은 층까지만 쌓는다(known=false) */
export function buildingTop(highFloor: number | null | undefined, kaptTop: number | null | undefined, traded: number) {
  const stated = highFloor || kaptTop;
  if (!stated || floorsDisagree(highFloor, kaptTop) || traded > stated) return { top: traded, known: false };
  return { top: stated, known: true };
}

/** 처음 층 = 가장 최근 중개 거래의 층. 같은 날이면 비싼 쪽, 값도 같으면 높은 층. 직거래가 더 최근이면 이름표에 「중개로」 */
export function startFloor(trades: AreaTrade[]): { floor: number; label: string } | null {
  const day = (t: AreaTrade) => t.date ?? "";
  const [first] = paintedTrades(trades).sort(
    (a, b) => day(b).localeCompare(day(a)) || b.price - a.price || b.floor - a.floor,
  );
  if (!first) return null;
  const directLater = trades.some((t) => t.direct && day(t) > day(first));
  return { floor: first.floor, label: directLater ? FLOOR_LABEL.latestBrokered : FLOOR_LABEL.latest };
}

export const isNear = (n: number, floor: number) => Math.abs(n - floor) <= NEAR;

/** 가까운 층 상자의 세 줄 */
export function nearText(painted: FloorTrade[], floor: number, top: number): { head: string; main: string; tail: string } {
  const low = Math.max(1, floor - NEAR);
  const high = Math.min(top, floor + NEAR);
  const head = `가까운 층(${low === high ? low : `${low}~${high}`}층) 중개 거래`;
  const near = painted.filter((t) => isNear(t.floor, floor));
  if (near.length === 0) {
    const nearest = painted.reduce((a, b) => (Math.abs(b.floor - floor) < Math.abs(a.floor - floor) ? b : a));
    return { head, main: "최근 2년 동안 중개 거래 없음", tail: `중개 거래가 있는 가장 가까운 층은 ${nearest.floor}층이에요.` };
  }
  const prices = near.map((t) => t.price);
  return {
    head: `${head} ${near.length}건`,
    main: priceRangeText(Math.min(...prices), Math.max(...prices)),
    tail: `가장 최근: ${dateDot(near[0].date) ?? "날짜 미상"} · ${near[0].floor}층`,
  };
}

/** 층별 가격(싼 것부터) — 넣은 차례 = 그 층의 가장 최근 거래가 최근인 차례 */
export function pricesByFloor(painted: FloorTrade[]): Map<number, number[]> {
  const map = new Map<number, number[]>();
  for (const t of painted) map.set(t.floor, [...(map.get(t.floor) ?? []), t.price]);
  for (const prices of map.values()) prices.sort((a, b) => a - b);
  return map;
}

/** 한 층에 칠할 값 — 1건은 하나, 2건부터는 아래 반 최저·위 반 최고 */
export const bandsOf = (prices: number[]) => (prices.length > 1 ? [prices[0], prices[prices.length - 1]] : prices);
/** 색 눈금에서의 자리 0~1 — 값이 하나뿐이면 가운데 색 */
export const ratioOf = (price: number, min: number, max: number) => (max > min ? (price - min) / (max - min) : 0.5);

/** 짧은 값 — 억 소수 둘째 자리 반올림(정확한 값은 아래 글과 표). 1억 아래는 만원까지 */
const eok = (m: number) => (m < 10_000 ? formatKoreanPrice(m) : `${Math.round(m / 100) / 100}억`);

/** 이름표 글자 — 「12층 4.98억·5.08억」 · 세 건부터 「12층 5건 4.8~5.2억」 */
export function tagText(floor: number, prices: number[] | undefined): string {
  if (!prices) return `${floor}층`;
  if (prices.length < 3) return `${floor}층 ${prices.map(eok).join("·")}`;
  const [low, high] = bandsOf(prices).map(eok);
  const range = low === high ? low : `${low.endsWith("억") ? low.slice(0, -1) : low}~${high}`;
  return `${floor}층 ${prices.length}건 ${range}`;
}
