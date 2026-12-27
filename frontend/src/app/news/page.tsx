import type { Metadata } from "next";
import Link from "next/link";
import NewsRetryButton from "@/components/news/NewsRetryButton";
import NewsTitleLink from "@/components/news/NewsTitleLink";
import { formatDateDot } from "@/lib/broker/upcoming-dates";
import { getNewsDetail } from "@/lib/news/details";
import { fetchNews } from "@/lib/server/news";
import { NEWS_KINDS, type NewsItem, type NewsKind, type NewsResponse } from "@/types/news";

const DESCRIPTION =
  "정부가 발표한 규제·대출·세금·임대 소식을 한곳에. 제목을 누르면 국토교통부·금융위원회 같은 정부 원문으로 이어지고, 원문을 읽고 정리한 소식은 내용을 바로 볼 수 있습니다.";

export const metadata: Metadata = {
  title: "부동산 새 소식 — 정부 규제·대출·세금·임대 발표",
  description: DESCRIPTION,
  // 종류·쪽을 고른 주소(?kind=·?page=)도 대표 주소는 이 장 하나
  alternates: { canonical: "/news" },
  openGraph: {
    url: "/news",
    title: "부동산 새 소식 — 정부 규제·대출·세금·임대 발표 | 그집얼마",
    description: DESCRIPTION,
    type: "website",
    // openGraph 직접 지정 시 root opengraph-image 자동 상속이 끊겨 브랜드 PNG og 를 명시(seo-metadata 룰 2)
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마" }],
  },
};

const PAGE_SIZE = 50;

type Query = { kind?: string | string[]; page?: string | string[] };
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** 종류·쪽 → 주소(전체·1쪽은 붙이지 않는다) */
function newsHref(kind: NewsKind | undefined, page = 1): string {
  const q = new URLSearchParams({ ...(kind ? { kind } : {}), ...(page > 1 ? { page: String(page) } : {}) }).toString();
  return q ? `/news?${q}` : "/news";
}

async function loadList(kind: NewsKind | undefined, page: number): Promise<NewsResponse | null> {
  try {
    return await fetchNews({ kind, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  } catch (e) {
    console.error("[news] 목록을 받지 못했어요:", e);
    return null;
  }
}

/** 자료가 있는 종류만(지금 고른 종류는 0건이어도 남긴다) — 개수를 못 물어본 종류는 숨기지 않는다 */
async function kindsToShow(selected: NewsKind | undefined): Promise<NewsKind[]> {
  const shown = await Promise.all(
    NEWS_KINDS.map((k) => (k === selected ? true : fetchNews({ kind: k, limit: 1 }).then((r) => r.total > 0, () => true))),
  );
  return NEWS_KINDS.filter((_, i) => shown[i]);
}

function NewsRow({ item }: { item: NewsItem }) {
  const detail = getNewsDetail(item.id);
  const sub = [item.notice_no, item.area].filter(Boolean).join(" · ");
  return (
    <li className="py-5">
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-brand-muted">
        <b className="text-brand-orange-text">{item.kind}</b>
        <span>
          · {item.agency} · <time dateTime={item.published_on}>{formatDateDot(item.published_on)}</time>
        </span>
        {detail && (
          <span className="rounded-md bg-brand-orange-soft px-1.5 py-0.5 text-xs font-bold text-brand-orange-text">내용 정리</span>
        )}
      </p>
      <h2 className="mt-1.5 break-keep text-[17px] font-bold leading-[1.45] text-brand-navy [overflow-wrap:anywhere] sm:text-[19px] sm:leading-[1.45]">
        <NewsTitleLink href={detail ? `/news/${item.id}` : item.url} className="hover:underline">
          {detail?.title ?? item.title}
        </NewsTitleLink>
      </h2>
      {/* 제목이 같은 공고끼리 구별하는 줄 */}
      {sub && <p className="mt-1 break-keep text-[13px] leading-relaxed text-brand-muted [overflow-wrap:anywhere]">{sub}</p>}
    </li>
  );
}

const pillClass = "inline-flex min-h-10 items-center whitespace-nowrap rounded-full border px-4 text-sm font-bold";
const messageClass = "mt-5 rounded-2xl bg-white p-7 text-center text-base text-brand-navy";
const pageLinkClass =
  "inline-flex min-h-11 items-center rounded-lg border border-brand-line bg-white px-5 text-sm font-bold text-brand-navy hover:bg-brand-bg";

/**
 * 「부동산 새 소식」 목록(세션 582) — 서버가 받아 첫 HTML 에 싣는다. 종류·쪽은 주소에 남는다(뒤로 가기·새로고침).
 * 못 받음과 0건은 다른 글이다 — 못 받은 것을 빈 목록으로 보이지 않는다.
 */
export default async function NewsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const kind = NEWS_KINDS.find((k) => k === first(query.kind));
  const rawPage = first(query.page) ?? "";
  const page = /^[1-9]\d{0,2}$/.test(rawPage) ? Number(rawPage) : 1;
  const [data, kinds] = await Promise.all([loadList(kind, page), kindsToShow(kind)]);

  return (
    <div className="-mb-16 bg-brand-bg pb-16">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
        <h1 className="text-2xl font-black tracking-tight text-brand-navy sm:text-3xl">부동산 새 소식</h1>
        <p className="mt-2 text-sm leading-relaxed text-brand-muted sm:text-base">
          정부가 발표한 규제·대출·세금·임대 소식입니다. 제목을 누르면 정부 원문으로 이어지고, 원문을 읽고 정리한 소식은 내용을
          바로 볼 수 있습니다.
        </p>

        {!data ? (
          <div role="alert" className={messageClass}>
            <p className="font-bold">소식을 불러오지 못했습니다</p>
            <NewsRetryButton />
          </div>
        ) : (
          <>
            <nav aria-label="소식 종류" className="mt-5 flex flex-wrap gap-2">
              {[undefined, ...kinds].map((k) => (
                <Link
                  key={k ?? "전체"}
                  href={newsHref(k)}
                  prefetch={false}
                  aria-current={k === kind ? "page" : undefined}
                  className={`${pillClass} ${
                    k === kind
                      ? "border-brand-navy bg-brand-navy text-white"
                      : "border-brand-line bg-white text-brand-muted hover:text-brand-navy"
                  }`}
                >
                  {k ?? "전체"}
                </Link>
              ))}
            </nav>

            {data.items.length > 0 ? (
              <ul className="mt-3.5 divide-y divide-brand-line-soft rounded-2xl bg-white px-[18px] py-1 sm:px-7">
                {data.items.map((item) => (
                  <NewsRow key={item.id} item={item} />
                ))}
              </ul>
            ) : (
              <p className={messageClass}>{data.total > 0 ? "더 볼 소식이 없습니다" : "아직 실린 소식이 없습니다"}</p>
            )}

            {(page > 1 || page * PAGE_SIZE < data.total) && (
              <nav aria-label="쪽 넘기기" className="mt-5 flex justify-center gap-2">
                {page > 1 && (
                  <Link href={newsHref(kind, page - 1)} prefetch={false} className={pageLinkClass}>
                    ← 앞 소식
                  </Link>
                )}
                {page * PAGE_SIZE < data.total && (
                  <Link href={newsHref(kind, page + 1)} prefetch={false} className={pageLinkClass}>
                    더 보기 →
                  </Link>
                )}
              </nav>
            )}
          </>
        )}
      </div>
    </div>
  );
}
