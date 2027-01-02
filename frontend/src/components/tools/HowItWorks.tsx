import { formatKoreanDate } from "@/lib/law-change";

/** 「바뀐 기록」 한 줄 — 그 계산기의 법 개정 반영, 계산 고침, 안내 고침 이력 */
export interface ChangeLogEntry {
  /** 고쳐 올린 날 (YYYY-MM-DD) */
  date: string;
  kind: "법 개정 반영" | "계산 고침" | "안내 고침";
  text: string;
}

/** 「이렇게 계산해요」 글 한 장 몫 — 장마다 자기 폴더의 how-it-works.ts 에 둔다 */
export interface HowItWorksContent {
  /** 「계산 기준」 목록 — 한 줄이 한 항목 */
  basis: string[];
  /** 「예시」 문단 — 한 줄이 한 문단 */
  example: string[];
  /** 예시 뒤에 붙는 표(평·㎡ 장의 단추 값처럼) — 없으면 안 그린다 */
  table?: { title: string; head: string[]; rows: string[][] };
  /** 「자주 묻는 것」 질문과 답 */
  faq: { q: string; a: string }[];
  /** 「바뀐 기록」 — 없으면 제목도 안 그린다 */
  changes?: ChangeLogEntry[];
}

const H3_CLASS = "mt-[18px] mb-2 text-[15px] font-bold text-brand-navy";
const TEXT_CLASS = "text-[15px] leading-[1.7] text-brand-navy";

/**
 * 쉼표·소수점·「~」로 이어진 숫자와 뒤따르는 「%」·「)」까지 — 「5,000」「0.05~0.35%」「50%)」「3)%」, 그리고 「85㎡」.
 * 숫자만 있는 「7」은 안 잡는다(갈릴 데가 없다).
 */
const NUMBER_CHUNK = /(\d+(?:(?:%?[,.~]\d+)+%?\)?%?|%\)?|\)%?|㎡))/;

/** 숫자 덩어리를 한 줄에 — webkit 은 keep-all 이어도 쉼표·소수점 뒤와 괄호 앞에서 줄을 바꾼다(감싸는 쪽에 break-keep 을 같이 단다) */
export function keepNumbers(text: string) {
  return text.split(NUMBER_CHUNK).map((part, i) =>
    i % 2 === 1 ? <span key={i} className="whitespace-nowrap">{part}</span> : part,
  );
}

/**
 * 계산기 바로 아래 펼친 설명 글(세션 570 · 사장님 2026-12-20 결정 · 그림 「가」).
 * - 접지 않는다 — 훅이 없어 서버가 첫 HTML 에 글을 다 넣는다(사람과 검색엔진이 같은 글을 본다).
 * - 머리 구조: 장의 h1 은 그대로 · 이 글은 h2 「이렇게 계산해요」 아래 h3.
 * - 구조화 데이터(FAQPage)는 넣지 않는다(그룹 SEO 공책 결정).
 */
export default function HowItWorks({ content }: { content: HowItWorksContent }) {
  const { basis, example, table, faq, changes } = content;
  return (
    <section
      aria-labelledby="how-it-works-title"
      data-testid="how-it-works"
      className="mt-8 rounded-2xl border border-brand-line-soft bg-white px-[18px] py-5 break-keep sm:px-6"
    >
      <h2 id="how-it-works-title" className="mb-1.5 text-xl font-extrabold tracking-tight text-brand-navy">
        이렇게 계산해요
      </h2>

      <h3 className={H3_CLASS}>계산 기준</h3>
      <ul className="list-disc pl-[18px]">
        {basis.map((line) => (
          <li key={line} className={`mb-1.5 ${TEXT_CLASS}`}>
            {keepNumbers(line)}
          </li>
        ))}
      </ul>

      <h3 className={H3_CLASS}>예시</h3>
      <div className="rounded-[10px] bg-brand-bg px-3 py-3">
        {example.map((line) => (
          <p key={line} className={TEXT_CLASS}>
            {keepNumbers(line)}
          </p>
        ))}
      </div>

      {table && (
        <>
          <h3 className={H3_CLASS}>{table.title}</h3>
          <table className="w-full border-collapse text-sm text-brand-navy">
            <thead>
              <tr>
                {table.head.map((h) => (
                  <th key={h} className="border-t border-brand-line-soft bg-brand-bg px-1 py-1.5 font-semibold text-brand-muted">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((row) => (
                <tr key={row.join("|")}>
                  {row.map((cell, i) => (
                    <td key={i} className="border-t border-brand-line-soft px-1 py-1.5 text-center">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3 className={H3_CLASS}>자주 묻는 것</h3>
      <dl>
        {faq.map(({ q, a }) => (
          <div key={q} className="mt-3 first:mt-0">
            <dt className="text-[15px] font-bold leading-[1.7] text-brand-navy">{q}</dt>
            <dd className={TEXT_CLASS}>{keepNumbers(a)}</dd>
          </div>
        ))}
      </dl>

      {changes && changes.length > 0 && (
        <>
          <h3 className={H3_CLASS}>바뀐 기록</h3>
          <ul className="list-disc pl-[18px]">
            {changes.map(({ date, kind, text }) => (
              <li key={text} className={`mb-1.5 ${TEXT_CLASS}`}>
                {`${formatKoreanDate(date)} · ${kind} — `}
                {keepNumbers(text)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
