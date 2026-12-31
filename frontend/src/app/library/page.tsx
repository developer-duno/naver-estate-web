/**
 * 자료실 첫 화면(/library · 세션 600) — 열린 번호만 번호 칸과 카드로 그린다. 하나도 안 열렸으면 404(메타도 비운다).
 * 번호를 여는 곳은 lib/library/registry.ts 의 LIBRARY_OPEN_COUNT 하나다.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import BrandCard from "@/components/brand/BrandCard";
import BrandPage from "@/components/brand/BrandPage";
import PageBand from "@/components/brand/PageBand";
import NextScreen from "@/components/library/NextScreen";
import { openLibrary } from "@/lib/library/registry";

const TITLE = "자료실";
const DESCRIPTION = "집을 보고 계약할 때, 휴대폰에서 눌러 쓰는 자료";

export function generateMetadata(): Metadata {
  if (openLibrary().length === 0) return {};
  return {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: "/library" },
    openGraph: {
      url: "/library",
      title: `${TITLE} | 그집얼마`,
      description: DESCRIPTION,
      type: "website",
      // openGraph 를 직접 적으면 뿌리의 공유 그림이 끊겨 여기에 적는다(seo-metadata 룰 2)
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마" }],
    },
  };
}

export default function LibraryPage() {
  const open = openLibrary();
  if (open.length === 0) notFound();
  return (
    <BrandPage>
      <PageBand innerClassName="mx-auto max-w-5xl px-4" eyebrow="무료" title={TITLE} description={DESCRIPTION} />
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-5 pb-6">
        <nav aria-label="자료 번호">
          <ul className="flex flex-wrap gap-2">
            {open.map((x, i) => (
              <li key={x.id}>
                <a
                  href={`#${x.id}`}
                  aria-label={`${i + 1}번 ${x.title}`}
                  className="flex size-14 items-center justify-center rounded-xl bg-brand-navy text-xl font-black text-white"
                >
                  {i + 1}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {open.map((x, i) => (
          <BrandCard key={x.id} as="section" id={x.id} aria-labelledby={`${x.id}-title`} className="scroll-mt-20">
            <div className="p-[18px] sm:p-6">
              <h2 id={`${x.id}-title`} className="text-xl font-black tracking-tight text-brand-navy">
                {i + 1}번 {x.title}
              </h2>
              <p className="mt-1 text-sm text-brand-muted">{x.desc}</p>
              <p className="mt-2 text-sm font-bold text-brand-orange-text">{x.note}</p>
              <Link
                href={x.path}
                aria-label={`${x.title} 열어 보기`}
                className="mt-4 flex min-h-11 items-center justify-center rounded-lg bg-brand-navy px-5 text-sm font-black text-white sm:inline-flex"
              >
                열어 보기
              </Link>
            </div>
            <div className="border-t border-brand-line-soft p-[18px] sm:p-6">
              <NextScreen next={x.next} />
            </div>
          </BrandCard>
        ))}
      </div>
    </BrandPage>
  );
}
