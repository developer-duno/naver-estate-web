/**
 * 입체 덩어리 그리기 셈(세션 600) — 33도로 돌려 27도 내려다본 상자의 점·면·그늘 색. DOM 0.
 * 무엇을 쌓는지는 모른다 — 바닥에서 잰 높이만 받는다(건물 그림이 쓰고, 다음 칸 돈 기둥도 같은 셈을 쓴다).
 */
type Point = readonly [number, number];
export type Rgb = readonly [number, number, number];

/** 바닥 네 점(가로, 세로 · 내려다본 눌림까지 적용). 보이는 벽은 왼쪽→앞, 앞→오른쪽 둘뿐이다 */
const BACK: Point = [0.2396, 0.2493];
const RIGHT: Point = [0.5991, -0.002];
const FRONT: Point = [-0.2396, -0.2493];
const LEFT: Point = [-0.5991, 0.002];
/** 가운데 세로줄이 오른쪽 벽과 만나는 점 — 벽에 글자를 얹는 자리 */
const FACE: Point = [0, -0.1786];

/** 그림판에 놓는 법 — cx·base = 바닥 가운데 점, scale = 바닥 1 의 길이(px) */
export interface Stage { cx: number; base: number; scale: number }

/** 서버와 브라우저가 같은 글자를 내도록 소수 한 자리로 */
const round = (v: number) => Math.round(v * 10) / 10;

const place = (s: Stage, [x, y]: Point, grow: number, z: number): Point =>
  [round(s.cx + x * grow * s.scale), round(s.base - y * grow * s.scale - z)];

const line = (points: Point[]) => `M${points.map((p) => p.join(" ")).join("L")}`;

export const rightCorner = (s: Stage, grow: number, z: number) => place(s, RIGHT, grow, z);
export const faceCenter = (s: Stage, grow: number, z: number) => place(s, FACE, grow, z);
/** 보이는 벽 모서리 셋(왼쪽·앞·오른쪽) */
export const wallCorners = (s: Stage, grow: number, z: number) => [LEFT, FRONT, RIGHT].map((p) => place(s, p, grow, z));

/** 높이 z 의 수평면 — 지붕·바닥 그늘 */
export const plate = (s: Stage, grow: number, z: number) =>
  `${line([BACK, RIGHT, FRONT, LEFT].map((p) => place(s, p, grow, z)))}Z`;
/** 높이 z 에서 두 벽을 가로지르는 줄 */
export const seam = (s: Stage, grow: number, z: number) => line(wallCorners(s, grow, z));

/** 높이 low~high 의 벽 두 면 */
export function walls(s: Stage, grow: number, low: number, high: number): { left: string; right: string } {
  const face = (a: Point, b: Point) =>
    `${line([place(s, a, grow, low), place(s, b, grow, low), place(s, b, grow, high), place(s, a, grow, high)])}Z`;
  return { left: face(LEFT, FRONT), right: face(FRONT, RIGHT) };
}

const WHITE: Rgb = [255, 255, 255];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: Rgb) => `rgb(${c.map(Math.round).join(",")})`;

/** 빛은 왼쪽에서 — 왼쪽 벽은 조금 밝게, 오른쪽 벽은 어둡게, 윗면은 가장 밝게 */
export const shades = (c: Rgb) => ({
  left: css(mix(c, WHITE, 0.151)),
  right: css([c[0] * 0.8774, c[1] * 0.8774, c[2] * 0.8774]),
  top: css(mix(c, WHITE, 0.5)),
});

const RAMP: Rgb[] = [[255, 220, 188], [242, 154, 85], [168, 71, 10]];
/** 옅은 주황(0) → 진한 주황(1) */
export function rampColor(t: number): Rgb {
  const at = Math.min(1, Math.max(0, t)) * 2;
  return at < 1 ? mix(RAMP[0], RAMP[1], at) : mix(RAMP[1], RAMP[2], at - 1);
}
export const RAMP_CSS = `linear-gradient(90deg, ${RAMP.map(css).join(", ")})`;
/** 자료가 없는 덩어리 */
export const BLANK: Rgb = [213, 222, 234];
export const BLANK_CSS = css(BLANK);
/** 값이 하나뿐일 때의 층 색(눈금 가운데) */
export const SINGLE_CSS = css(rampColor(0.5));
