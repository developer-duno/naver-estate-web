import Link from "next/link";
import { formatDateDot } from "@/lib/broker/upcoming-dates";
import NewsTitleLink from "@/components/news/NewsTitleLink";
import type { HomeNewsCard } from "@/lib/server/news";

/**
 * 홈 「부동산 새 소식」 카드 세 장(세션 582) — 대출 판 바로 아래. 서버(app/page.tsx)가 받아 넘긴다.
 * 못 받거나 0건이면 칸 전체를 그리지 않는다(가짜 빈 칸 금지).
 */
export default function HomeNews({ cards }: { cards: HomeNewsCard[] }) {
  if (cards.length === 0) return null;
  return (
    <section aria-labelledby="home-news">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="home-news" className="text-[22px] font-black tracking-tight text-brand-navy sm:text-[26px]">
          부동산 새 소식
        </h2>
        <Link href="/news" prefetch={false} className="-my-3 shrink-0 py-3 text-sm text-brand-muted hover:underline">
          전체 보기 →
        </Link>
      </div>
      <p className="mt-1 text-sm text-brand-muted">정부가 발표한 규제·대출·세금 소식을 공고문과 함께 봅니다.</p>
      <ul className="mt-4 grid gap-2.5 sm:grid-cols-3 sm:gap-4">
        {cards.map((n) => (
          <li key={n.id} className="relative flex min-w-0 flex-col gap-2 rounded-2xl bg-white p-[18px] sm:p-6">
            <span className="text-[13px] font-bold text-brand-orange-text">{n.kind}</span>
            {/* 링크 이름은 제목만 · 누르는 자리는 카드 전체(after) */}
            <h3 className="break-keep text-base font-bold leading-[1.4] text-brand-navy [overflow-wrap:anywhere] sm:text-lg sm:leading-[1.4]">
              <NewsTitleLink href={n.href} className="after:absolute after:inset-0 after:rounded-2xl hover:underline">
                {n.title}
              </NewsTitleLink>
            </h3>
            <span className="text-[13px] text-brand-muted">
              {n.agency} · <time dateTime={n.publishedOn}>{formatDateDot(n.publishedOn)}</time>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
