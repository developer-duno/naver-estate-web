import type { ReactNode } from "react";
import {
  BLANK, BLANK_CSS, plate, RAMP_CSS, rampColor, seam, shades, SINGLE_CSS, walls, type Stage,
} from "./block-drawing";
import { bandsOf, isNear, pricesByFloor, ratioOf, type FloorTrade } from "./floor-building";
import FloorTags, { NAVY, WIDTH } from "./FloorTags";

const SCALE = 142;
/** 튀어나오는 만큼 — 고른 층 · 가까운 층 */
const PICKED = 1.2;
const CLOSE = 1.1;
/** 바닥의 앞뒤 길이(px) — 그림 위아래 여백 셈 */
const DEPTH = 0.5991 * Math.sin((27 * Math.PI) / 180) * SCALE;

/** 층 두께 — 25층까지 17, 그 위는 전체 높이를 25층과 같게 눌러 나눈다 */
const thickness = (top: number) => (top <= 25 ? 17 : 425 / top);
const heightOf = (top: number) => Math.round(top * thickness(top) + DEPTH * 2.3 + 26);

/** 그림 상자 — 위에 단지 이름(글자 그대로 · 길면 두 줄). 이름은 화면 제목이 읽어 주므로 여기서는 읽지 않는다 */
function Frame({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="-mx-4 bg-linear-to-b from-[#e9eff7] to-[#f6f8fb] pt-3 sm:-mx-5 xl:mx-0 xl:rounded-xl">
      <div className="mx-auto max-w-[400px]">
        <p aria-hidden="true" className="break-words px-4 text-[13px] font-bold text-brand-navy" data-testid="consumer-building-name">{name}</p>
        {children}
      </div>
    </div>
  );
}

/** 자료를 받는 동안의 빈 자리 — 회색 건물을 미리 그리면 「거래 없음」으로 읽힌다 */
export function BuildingWait({ name, top }: { name: string; top: number }) {
  return (
    <Frame name={name}>
      <div style={{ aspectRatio: `${WIDTH} / ${heightOf(top)}` }} data-testid="consumer-building-wait" />
    </Frame>
  );
}

interface Props {
  name: string;
  /** 그림에 칠하는 거래(중개 · 1층 이상) — 최신순, 1건 이상 */
  painted: FloorTrade[];
  top: number;
  /** 최고층을 아나 — 모르면 지붕을 그리지 않고 위를 열어 둔다 */
  known: boolean;
  floor: number;
  /** 고른 층에 직거래까지 하나도 없나 */
  empty: boolean;
  label: string;
  onPick: (floor: number) => void;
}

/** 층을 쌓은 건물 그림 — 33도로 고정한 SVG. 층은 눌러서 고를 수 있지만 키보드는 위의 단추와 숫자 칸을 쓴다 */
export default function FloorBuilding({ name, painted, top, known, floor, empty, label, onPick }: Props) {
  const prices = pricesByFloor(painted);
  const all = painted.map((t) => t.price);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const each = thickness(top);
  const height = heightOf(top);
  const stage: Stage = { cx: 16 + 0.5991 * PICKED * SCALE, base: height - 12 - DEPTH * PICKED, scale: SCALE };
  const grow = (n: number) => (n === floor ? PICKED : isNear(n, floor) ? CLOSE : 1);

  return (
    <>
      <Frame name={name}>
        <svg
          viewBox={`0 0 ${WIDTH} ${height}`} className="block w-full" role="img" data-testid="consumer-building"
          aria-label={`${known ? `최고 ${top}층까지 쌓은 건물 그림.` : `${top}층까지 그린 건물 그림. 최고층은 알 수 없어요.`} 최근 2년 중개 거래가 있는 층 ${prices.size}개. 층과 가격은 아래 표에 있어요.`}
        >
          <path d={plate(stage, 1.32, 0)} fill="#d3dbe7" />
          <path d={plate(stage, 1.12, 0)} fill="#bcc7d7" />
          {Array.from({ length: top }, (_, i) => i + 1).map((n) => {
            const k = grow(n);
            const low = (n - 1) * each;
            const bands = bandsOf(prices.get(n) ?? []);
            const colors = bands.length ? bands.map((p) => rampColor(ratioOf(p, min, max))) : [BLANK];
            const part = each / colors.length;
            const outer = walls(stage, k, low, low + each);
            const roof = n === top ? known : grow(n + 1) < k;
            return (
              <g key={n} onClick={() => onPick(n)} className="cursor-pointer" data-floor={n} data-bands={bands.length}>
                {colors.map((c, b) => {
                  const face = walls(stage, k, low + part * b, low + part * (b + 1));
                  const tone = shades(c);
                  return (
                    <g key={b}>
                      <path d={face.left} fill={tone.left} stroke={tone.left} strokeWidth={0.6} />
                      <path d={face.right} fill={tone.right} stroke={tone.right} strokeWidth={0.6} />
                      <path d={seam(stage, k, low + part * (b + 1))} fill="none" stroke="rgba(255,255,255,.9)" />
                    </g>
                  );
                })}
                {roof && <path d={plate(stage, k, low + each)} fill={shades(colors[colors.length - 1]).top} stroke="rgba(11,31,58,.35)" strokeWidth={0.8} data-roof={n} />}
                {/* 위를 열어 둔 건물 — 튀어나온 아래층의 윗면이 빈 속으로 비쳐 보이지 않게 배경색으로 덮는다 */}
                {n === top && !known && <path d={plate(stage, k, low + each)} fill="#ebf1f8" />}
                {k > 1 && (
                  <path d={outer.left + outer.right} fill="none" stroke={n === floor ? NAVY : "rgba(11,31,58,.5)"} strokeWidth={n === floor ? 2.4 : 0.9} strokeLinejoin="round" />
                )}
              </g>
            );
          })}
          <FloorTags {...{ stage, prices, top, known, floor, empty, label, each, height, grow }} />
        </svg>
      </Frame>
      <div className="space-y-1.5 break-keep text-xs text-brand-muted">
        <p className="flex flex-wrap gap-x-3.5 gap-y-1">
          {max > min ? (
            <span className="inline-flex items-center gap-1.5">
              <i aria-hidden="true" className="h-[11px] w-11 rounded-xs" style={{ background: RAMP_CSS }} />쌀수록 옅게, 비쌀수록 진하게
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <i aria-hidden="true" className="h-[11px] w-3.5 rounded-xs" style={{ background: SINGLE_CSS }} />중개 거래 있음
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="h-[11px] w-3.5 rounded-xs" style={{ background: BLANK_CSS }} />중개 거래 없음
          </span>
        </p>
        <p>건물 모양은 실제가 아니에요. 단지의 모든 동을 한 채로 모아 층만 쌓아 그렸어요.</p>
        {!known && <p>이 단지의 최고층을 알 수 없어, 거래된 가장 높은 층({top}층)까지만 그렸어요. 이 위로 층이 더 있을 수 있어요.</p>}
        {max > min && <p>거래한 날짜가 달라, 값 차이는 층보다 날짜 때문일 수 있어요.</p>}
      </div>
    </>
  );
}
