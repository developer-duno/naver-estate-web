/**
 * 자료실 1번 「집 보러 가는 날 수첩」(/library/visit · 세션 600) — 닫혀 있으면 404(메타도 비운다).
 * 앞 여섯 가지와 뒤 스무 가지 제목은 서버가 첫 HTML 에 그리고, 누르고 적는 일만 VisitNote(브라우저 부품)가 한다.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BrandCard from "@/components/brand/BrandCard";
import BrandPage from "@/components/brand/BrandPage";
import PageBand from "@/components/brand/PageBand";
import LockedTitles from "@/components/library/LockedTitles";
import NextScreen from "@/components/library/NextScreen";
import NumberNav from "@/components/library/NumberNav";
import VisitNote from "@/components/library/VisitNote";
import { openLibrary } from "@/lib/library/registry";
import { VISIT_LEAD, VISIT_OPEN, VISIT_SOURCE, VISIT_TIPS } from "@/lib/library/visit-note";

const findVisit = () => openLibrary().find((x) => x.id === "visit");

export function generateMetadata(): Metadata {
  const visit = findVisit();
  if (!visit) return {};
  return {
    title: visit.title,
    description: visit.desc,
    alternates: { canonical: visit.path },
    openGraph: {
      url: visit.path,
      title: `${visit.title} | 그집얼마`,
      description: visit.desc,
      type: "website",
      // openGraph 를 직접 적으면 뿌리의 공유 그림이 끊겨 여기에 적는다(seo-metadata 룰 2)
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마" }],
    },
  };
}

export default function VisitPage() {
  const visit = findVisit();
  if (!visit) notFound();
  return (
    <BrandPage>
      <NumberNav current={visit.id} />
      <PageBand innerClassName="mx-auto max-w-5xl px-4" title={visit.title} description={VISIT_LEAD} />
      <div className="mx-auto max-w-5xl space-y-4 px-4 pt-5">
        <BrandCard className="p-[18px] sm:p-6">
          <dl className="space-y-3 text-sm leading-relaxed">
            {VISIT_TIPS.map((t) => (
              <div key={t.name}>
                <dt className="font-black text-brand-navy">{t.name}</dt>
                <dd className="text-brand-muted">{t.text}</dd>
              </div>
            ))}
          </dl>
        </BrandCard>
        <VisitNote
          groups={VISIT_OPEN}
          locked={<LockedTitles />}
          end={
            <>
              <BrandCard className="p-[18px] sm:p-6">
                <NextScreen next={visit.next} />
              </BrandCard>
              <p className="text-xs leading-relaxed text-brand-muted">{VISIT_SOURCE}</p>
            </>
          }
        />
      </div>
    </BrandPage>
  );
}
