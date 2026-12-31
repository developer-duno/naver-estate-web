import { faceCenter, rightCorner, wallCorners, type Stage } from "./block-drawing";
import { isNear, tagText } from "./floor-building";
import { placeTags, TAG_GAP, textWidth } from "./floor-tags";

/** 그림판 폭(px) — 오른쪽 124 가 이름표 자리 */
export const WIDTH = 358;
export const NAVY = "#0b1f3a";
const TAG_X = WIDTH - 8 - 116;

/** 이름표 하나 — 자리보다 길면 글자를 줄이고, 알약 배경은 어림한 글자 폭으로 깐다 */
function Tag({ text, x, y, tone, middle }: { text: string; x: number; y: number; tone: "me" | "near" | "plain" | "bare"; middle?: boolean }) {
  const base = tone === "bare" || middle ? 11 : 12;
  const pill = tone === "me" || tone === "near";
  // 배경이 있는 이름표는 배경(양옆 5)까지 쳐서 카드 끝과 8 을 띄운다
  const size = middle ? base : Math.min(base, (base * (WIDTH - x - (pill ? 13 : 6))) / textWidth(text, base));
  const wide = textWidth(text, size);
  return (
    <g>
      {pill && (
        <rect x={(middle ? x - wide / 2 : x) - 5} y={y - 8} width={wide + 10} height={16} rx={middle ? 8 : 4} fill={tone === "me" ? NAVY : "#fff"} />
      )}
      <text
        x={x} y={y + size * 0.36} fontSize={size} textAnchor={middle ? "middle" : undefined} fontWeight={pill ? 700 : 400}
        fill={tone === "me" ? "#fff" : tone === "bare" ? "#4b5a72" : NAVY}
      >{text}</text>
    </g>
  );
}

interface Props {
  stage: Stage;
  prices: Map<number, number[]>;
  top: number;
  known: boolean;
  floor: number;
  empty: boolean;
  label: string;
  /** 층 하나의 두께(px) */
  each: number;
  height: number;
  grow: (floor: number) => number;
}

/** 건물 그림의 글자 — 오른쪽 층 이름표와 이음선 · 고른 층 앞면의 알약 · 최고층을 모를 때의 열린 위쪽 */
export default function FloorTags({ stage, prices, top, known, floor, empty, label, each, height, grow }: Props) {
  const middle = (n: number) => (n - 0.5) * each;
  const openY = rightCorner(stage, 1, top * each)[1] - 32;
  const tags = placeTags({
    prices, top, floor, yOf: (n) => rightCorner(stage, 1, middle(n))[1], minY: known ? 9 : openY + TAG_GAP * 2, maxY: height - 9,
  });
  const [pinX, pinY] = faceCenter(stage, grow(floor), middle(floor));
  return (
    <g aria-hidden="true" className="pointer-events-none tabular-nums" data-testid="consumer-building-tags">
      {!known && (
        <>
          {wallCorners(stage, grow(top), top * each).map(([x, y]) => (
            <path key={x} d={`M${x} ${y}V${y - 14}`} stroke="#7f8fa8" strokeDasharray="3 3" />
          ))}
          <Tag text="이 위로 층이" x={TAG_X} y={openY} tone="bare" />
          <Tag text="더 있을 수 있어요" x={TAG_X} y={openY + 14} tone="bare" />
        </>
      )}
      {tags.map(({ floor: n, y }) => {
        const [x, from] = rightCorner(stage, grow(n), middle(n));
        const mine = prices.get(n);
        return (
          <g key={n} data-tag={n} data-y={y}>
            <path d={`M${x + 2} ${from}L${TAG_X - 6} ${y}`} stroke="#7f8fa8" />
            <Tag
              text={n === floor && empty ? `${n}층 거래 없음` : tagText(n, mine)} x={TAG_X} y={y}
              tone={n === floor ? "me" : !mine ? "bare" : isNear(n, floor) ? "near" : "plain"}
            />
          </g>
        );
      })}
      <Tag text={label} x={pinX} y={pinY} tone="me" middle />
    </g>
  );
}
