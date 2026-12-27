import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDateDot } from "@/lib/broker/upcoming-dates";
import { NEWS_DETAILS, getNewsDetail, type NewsDetail } from "@/lib/news/details";

/**
 * 소식 하나(세션 582) — 원문을 읽고 정리한 것(lib/news/details.ts)만 장이 있다. 서버 정적 장, 없는 id 는 404.
 */
export const dynamicParams = false;

export function generateStaticParams() {
  return NEWS_DETAILS.map(({ id }) => ({ id }));
}

/** 공고 번호가 있으면 공고, 없으면 보도자료다 */
const sourceWords = (d: NewsDetail) =>
  d.noticeNo
    ? { name: d.noticeNo, facts: "공고 내용", doc: "공고문", to: "공고문으로" }
    : { name: `${d.agency} 보도자료`, facts: "발표 내용", doc: "보도자료", to: "보도자료로" };

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = getNewsDetail((await params).id);
  if (!detail) return {};
  const path = `/news/${detail.id}`;
  const words = sourceWords(detail);
  const description = `${words.name}(${formatDateDot(detail.publishedOn)}) 원문을 읽고 정리했습니다 — ${detail.facts
    .map((f) => f.label)
    .join(", ")}. ${detail.agency} ${words.to} 바로 이어집니다.`;
  return {
    title: detail.title,
    description,
    alternates: { canonical: path },
    openGraph: {
      url: path,
      title: `${detail.title} | 그집얼마`,
      description,
      type: "article",
      // openGraph 직접 지정 시 root opengraph-image 자동 상속이 끊겨 브랜드 PNG og 를 명시(seo-metadata 룰 2)
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마" }],
    },
  };
}

const boxClass = "mt-3.5 rounded-2xl bg-white p-[18px] sm:p-7";
const boxTitleClass = "text-[19px] font-black tracking-tight text-brand-navy";

export default async function NewsDetailPage({ params }: Props) {
  const detail = getNewsDetail((await params).id);
  if (!detail) notFound();
  const words = sourceWords(detail);

  return (
    <div className="-mb-16 bg-brand-bg pb-16">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
        {/* 누르는 높이 44px(글자 20 + 위아래 12씩) — 늘어난 만큼 음수 여백으로 되돌려 보이는 간격은 그대로 */}
        <nav aria-label="지금 위치" className="-mb-2.5 -mt-3 text-sm text-brand-muted">
          <Link href="/news" prefetch={false} className="inline-block py-3 hover:underline">
            새 소식
          </Link>
          {" › "}
          <Link href={`/news?kind=${encodeURIComponent(detail.kind)}`} prefetch={false} className="inline-block py-3 hover:underline">
            {detail.kind}
          </Link>
        </nav>
        <h1 className="mt-2.5 break-keep text-2xl font-black tracking-tight text-brand-navy sm:text-3xl">{detail.title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-brand-muted sm:text-base">
          {words.name} · <time dateTime={detail.publishedOn}>{formatDateDot(detail.publishedOn)}</time> · 원문 확인{" "}
          <time dateTime={detail.checkedAt}>{formatDateDot(detail.checkedAt)}</time>
        </p>

        <section aria-labelledby="news-facts" className={boxClass}>
          <h2 id="news-facts" className={boxTitleClass}>{words.facts}</h2>
          <dl className="mt-2 divide-y divide-brand-line-soft">
            {detail.facts.map((f) => (
              <div key={f.label} className="py-3 sm:flex sm:gap-5">
                <dt className="shrink-0 text-sm font-bold text-brand-orange-text sm:w-[150px] sm:pt-0.5">{f.label}</dt>
                <dd className="break-keep text-base leading-relaxed text-brand-navy">{f.text}</dd>
              </div>
            ))}
          </dl>
          <a
            href={detail.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3.5 inline-flex min-h-11 items-center rounded-xl bg-brand-navy px-5 py-3 text-[15px] font-bold text-white hover:bg-brand-navy/90"
          >
            {detail.agency} {words.doc} 보기 ↗
          </a>
        </section>

        {detail.related.length > 0 && (
          <section aria-labelledby="news-related" className={boxClass}>
            <h2 id="news-related" className={boxTitleClass}>이 소식과 이어지는 화면</h2>
            <ul className="mt-3 grid gap-2.5 sm:grid-cols-3">
              {detail.related.map((r) => (
                <li key={r.href}>
                  <Link
                    href={r.href}
                    className="flex h-full min-h-11 items-center rounded-xl border border-brand-line px-4 py-3.5 text-[15px] font-bold text-brand-navy hover:bg-brand-bg"
                  >
                    {r.label} →
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
