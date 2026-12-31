"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import BrandCard from "@/components/brand/BrandCard";
import type { VisitGroup } from "@/lib/library/visit-note";
import {
  emptyVisit, HOME_INDEXES, NAME_MAX, pressMark, readVisit, setMemo, setName, VISIT_KEY, writeVisit, type VisitState,
} from "@/lib/library/visit-storage";
import { countSeen, countStatus, HOME_NAMES, homeName } from "@/lib/library/visit-summary";
import VisitCompare, { COMPARE_ID } from "./VisitCompare";
import VisitItem from "./VisitItem";

interface Props {
  /** 누르고 적는 여섯 가지 — 서버 장이 넘긴다(이 파일이 글 파일을 부르면 닫힌 동안에도 묶인 파일에 글이 남는다) */
  groups: readonly VisitGroup[];
  /** 제목만 보이는 스무 가지(서버가 그림) */
  locked: ReactNode;
  /** 맨 끝 — 우리 화면으로 가는 길과 출처(서버가 그림) */
  end: ReactNode;
}

/** 눌러 쓰는 수첩 — 집 셋 탭 · 별명 · 여섯 가지 · 견주는 표 · 휴대폰 아래 막대. 적은 것은 이 브라우저에만 저장한다 */
export default function VisitNote({ groups, locked, end }: Props) {
  const nameId = useId();
  const [state, setState] = useState<VisitState>(emptyVisit);
  const stateRef = useRef(state);
  const [notice, setNotice] = useState<"corrupt" | "blocked" | null>(null);

  useEffect(() => {
    // 서버는 빈 수첩을 그린다 — 마운트 뒤 읽고, 다른 탭이 같은 칸을 바꾸면 다시 읽는다
    const load = () => {
      const r = readVisit();
      stateRef.current = r.state;
      setState(r.state);
      setNotice(r.ok ? null : "corrupt");
    };
    load();
    const onStorage = (e: StorageEvent) => {
      if (e.key === VISIT_KEY || e.key === null) load();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  /** 화면에 먼저 반영하고 저장한다 — 저장이 막혀도 이 창에서는 계속 쓸 수 있다 */
  const commit = useCallback((next: VisitState) => {
    stateRef.current = next;
    setState(next);
    setNotice(writeVisit(next) ? null : "blocked");
  }, []);

  const items = groups.flatMap((g) => g.items);
  const home = state.active;
  const tally = (h: typeof home) => `${countSeen(state, h, items)}/${items.length}`;

  return (
    <div className="space-y-4">
      <div className="items-start gap-5 space-y-4 md:grid md:grid-cols-[minmax(0,1fr)_340px] md:space-y-0">
        <div className="space-y-4">
          <BrandCard className="p-[18px] sm:p-6">
            <div role="group" aria-label="지금 적는 집" className="grid grid-cols-3 gap-2">
              {HOME_INDEXES.map((h) => (
                <button
                  key={h}
                  type="button"
                  aria-pressed={h === home}
                  onClick={() => commit({ ...stateRef.current, active: h })}
                  className={`min-h-[52px] min-w-0 rounded-lg border px-1.5 py-1.5 text-sm font-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2 ${
                    h === home ? "border-brand-navy bg-brand-navy text-white" : "border-brand-line bg-white text-brand-navy hover:bg-brand-bg"
                  }`}
                >
                  <span className="block truncate">{homeName(state, h)}</span>{" "}
                  <span className="block text-xs font-medium">{tally(h)}</span>
                </button>
              ))}
            </div>
            <label htmlFor={nameId} className="mt-4 block text-sm font-bold text-brand-navy">이 집 별명</label>
            <input
              id={nameId}
              type="text"
              autoComplete="off"
              maxLength={NAME_MAX}
              placeholder={`${HOME_NAMES[home]} (예: 큰 창 집)`}
              value={state.homes[home].name}
              onChange={(e) => commit(setName(stateRef.current, home, e.target.value))}
              className="mt-1.5 block min-h-11 w-full rounded-lg border border-brand-line bg-white px-3 text-base text-brand-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy"
            />
            <p className="mt-3 text-sm leading-relaxed text-brand-muted">
              <b className="text-brand-navy">
                적은 글은 이 기기 이 브라우저에만 저장돼요. 가입하신 뒤 같은 브라우저에서 여시면 이어서 쓸 수 있어요.
              </b>{" "}
              별명에 주소나 동, 호수, 사는 분 이름은 적지 마세요.
            </p>
            <div role="status" aria-live="polite">
              {notice && (
                <p className="mt-3 rounded-lg bg-brand-orange-soft px-3 py-2 text-sm text-brand-orange-text">
                  {notice === "blocked"
                    ? "이 브라우저는 저장을 막아 두어, 창을 닫으면 적은 글이 사라집니다."
                    : "저장된 글을 읽지 못해 새로 시작합니다."}
                </p>
              )}
            </div>
          </BrandCard>

          {groups.map((g) => (
            <BrandCard key={g.name} as="section" aria-label={g.name} className="p-[18px] sm:p-6">
              <h2 className="text-lg font-black tracking-tight text-brand-navy">{g.name}</h2>
              <ul className="mt-4">
                {g.items.map((it) => (
                  <VisitItem
                    key={it.id}
                    item={it}
                    mark={state.homes[home].marks[it.id]}
                    onPress={(s) => commit(pressMark(stateRef.current, home, it.id, s))}
                    onMemo={(t) => commit(setMemo(stateRef.current, home, it.id, t))}
                  />
                ))}
              </ul>
            </BrandCard>
          ))}
          {locked}
        </div>
        <div className="md:sticky md:top-32">
          <VisitCompare state={state} items={items} onClear={() => commit(emptyVisit())} />
        </div>
      </div>
      {end}
      {/* 휴대폰 아래 막대 — sticky 라 바닥글(사업자 정보)을 가리지 않는다. 표식은 의견 단추·방문 통계 띠가 보고 비켜난다 */}
      <div
        data-floating-bar
        className="no-print sticky bottom-0 z-20 -mx-4 flex items-center justify-between gap-3 bg-brand-navy px-4 py-2 text-sm font-bold text-white md:hidden"
      >
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {homeName(state, home)} {tally(home)} · 걸림 {countStatus(state, home, items, "걸림")}
        </span>
        <a
          href={`#${COMPARE_ID}`}
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-white px-3.5 text-brand-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-orange"
        >
          나란히 보기
        </a>
      </div>
    </div>
  );
}
