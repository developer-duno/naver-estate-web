/**
 * 「집 보러 가는 날 수첩」에 적은 것 — **이 기기 이 브라우저(localStorage)에만** 저장한다(세션 600).
 *
 * - 지금의 여섯 가지 판과 가입 뒤의 스물여섯 가지 판이 같은 이름·같은 모양을 읽고 쓴다. 모양을 바꾸면 `library_visit_v2` 새 이름과
 *   옮기는 함수를 만든다(같은 이름에 다른 모양을 덮어쓰지 않는다).
 * - 열쇠는 항목 이름표(v01 …)다(순번 금지). 차례가 바뀌어도 적은 글이 제 줄에 남는다.
 * - 이 판이 모르는 이름표의 칸도 읽은 그대로 marks 에 들고 있다가 그대로 쓴다. 화면은 아는 항목만 찾아 그리므로 저절로 숨는다 —
 *   열어 둔 옛 탭이 새 판에서 적은 글을 지우지 않게.
 * - 읽을 때 모양을 검사하고, 틀리면 통째로 버리고 ok=false 를 돌려 화면이 한 번 알린다. 쓰기가 막히면 false 를 돌린다.
 */
import { safeSetItem } from "@/lib/storage";

export const VISIT_KEY = "library_visit_v1";
export const NAME_MAX = 12;
export const MEMO_MAX = 500;

/** s = 괜찮아요/걸려요(풀면 칸을 없앤다) · t = 적은 글 */
export type Mark = { s?: "ok" | "no"; t?: string };
export type HomeIndex = 0 | 1 | 2;
export type VisitHome = { name: string; marks: Record<string, Mark> };
export type VisitState = { v: 1; active: HomeIndex; homes: VisitHome[] };
export type VisitRead = { ok: boolean; state: VisitState };

export const HOME_INDEXES: readonly HomeIndex[] = [0, 1, 2];

export function emptyVisit(): VisitState {
  return { v: 1, active: 0, homes: HOME_INDEXES.map(() => ({ name: "", marks: {} })) };
}

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function isMark(x: unknown): x is Mark {
  return (
    isPlainObject(x) &&
    (x.s === undefined || x.s === "ok" || x.s === "no") &&
    (x.t === undefined || typeof x.t === "string")
  );
}

function isHome(x: unknown): x is VisitHome {
  return isPlainObject(x) && typeof x.name === "string" && isPlainObject(x.marks) && Object.values(x.marks).every(isMark);
}

/** 저장된 글자 → 상태. 없으면 빈 상태, 모양이 틀리면 ok=false 와 빈 상태 */
export function parseVisit(raw: string | null): VisitRead {
  if (raw === null) return { ok: true, state: emptyVisit() };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, state: emptyVisit() };
  }
  if (
    !isPlainObject(data) ||
    data.v !== 1 ||
    !HOME_INDEXES.some((h) => h === data.active) ||
    !Array.isArray(data.homes) ||
    data.homes.length !== HOME_INDEXES.length ||
    !data.homes.every(isHome)
  ) {
    return { ok: false, state: emptyVisit() };
  }
  return { ok: true, state: { v: 1, active: data.active as HomeIndex, homes: data.homes } };
}

/** 이 브라우저에서 읽기(막힌 저장소면 빈 상태) */
export function readVisit(): VisitRead {
  let raw: string | null;
  try {
    raw = localStorage.getItem(VISIT_KEY);
  } catch {
    raw = null;
  }
  return parseVisit(raw);
}

/** 저장 — 막힌 브라우저면 false */
export function writeVisit(state: VisitState): boolean {
  return safeSetItem(VISIT_KEY, JSON.stringify(state), "library-visit");
}

function mapHome(state: VisitState, home: HomeIndex, fn: (h: VisitHome) => VisitHome): VisitState {
  return { ...state, homes: state.homes.map((h, i) => (i === home ? fn(h) : h)) };
}

/** 한 칸을 바꾼다 — 누른 것도 적은 글도 없으면 칸을 없앤다 */
function putMark(state: VisitState, home: HomeIndex, id: string, next: Mark): VisitState {
  return mapHome(state, home, (h) => {
    const mark = { ...next };
    if (!mark.s) delete mark.s;
    if (!mark.t) delete mark.t;
    const marks = { ...h.marks, [id]: mark };
    if (Object.keys(mark).length === 0) delete marks[id];
    return { ...h, marks };
  });
}

export function setName(state: VisitState, home: HomeIndex, name: string): VisitState {
  return mapHome(state, home, (h) => ({ ...h, name: name.slice(0, NAME_MAX) }));
}

/** 누르기 — 같은 단추를 다시 누르면 풀린다. 적은 글은 남긴다 */
export function pressMark(state: VisitState, home: HomeIndex, id: string, s: "ok" | "no"): VisitState {
  const mark = state.homes[home].marks[id];
  return putMark(state, home, id, { ...mark, s: mark?.s === s ? undefined : s });
}

export function setMemo(state: VisitState, home: HomeIndex, id: string, text: string): VisitState {
  return putMark(state, home, id, { ...state.homes[home].marks[id], t: text.slice(0, MEMO_MAX) });
}
