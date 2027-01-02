import type { Metadata } from "next";
import Link from "next/link";
import HubCard, { HubLibraryCard } from "@/components/tools/HubCard";
import ToolPage from "@/components/tools/ToolPage";
import { openLibrary } from "@/lib/library/registry";

export const metadata: Metadata = {
  title: "부동산 계산기 6종",
  description:
    "후순위 대출 한도·취득세·양도소득세·보유세·중개수수료·평㎡ 변환을 한곳에서. 부동산 계산기 모음.",
  alternates: { canonical: "/tools" },
  openGraph: {
    url: "/tools",
    title: "부동산 계산기 6종 | 그집얼마",
    description: "후순위 대출 한도·취득세·양도소득세·보유세·중개수수료·평㎡ 변환 — 부동산 계산기 모음",
    // openGraph 직접 지정 시 root opengraph-image 자동 상속이 끊겨 브랜드 PNG og 를 명시(빌드 실측 확인)
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마" }],
  },
};

type CalcCard = {
  href: string;
  title: string;
  desc: string;
};

const CALCS: CalcCard[] = [
  { href: "/tools/acquisition-tax", title: "취득세", desc: "살 때 내는 세금" },
  { href: "/tools/property-tax", title: "보유세", desc: "해마다 내는 세금" },
  { href: "/tools/transfer-tax", title: "양도소득세", desc: "팔 때 내는 세금" },
  { href: "/tools/brokerage-fee", title: "중개수수료", desc: "법정 한도" },
  { href: "/tools/second-mortgage", title: "후순위 대출 한도", desc: "한도 · 매달 이자" },
  { href: "/tools/area-converter", title: "평·㎡ 변환", desc: "면적 바꾸기" },
];

/**
 * 계산기 · 자료실 · 집값 찾기를 한 화면에(세션 604 — 바탕화면 아이콘을 누르면 여기가 열린다). 링크 수는 시험이 고정한다.
 * 자료실은 열린 자료가 없으면 카드째 없다. 집값 찾기는 홈 첫 HTML 의 검색창과 같은 GET 검색(/?q=)이다 — 홈의 움직이는
 * 검색창은 결과 화면과 한 몸(SearchExperience)이고 남색 바탕용이라 그대로 못 가져온다.
 */
export default function ToolsHubPage() {
  const library = openLibrary();
  return (
    <ToolPage
      eyebrow="로그인 없이 · 무료"
      title={library.length > 0 ? "계산기와 자료실" : "부동산 계산기 6종"}
      description="대출 한도, 세금, 수수료, 면적을 한곳에서"
    >
      <div className="space-y-3">
        <HubCard id="tools-calcs" title="계산기" note={`${CALCS.length}가지`}>
          <div className="grid grid-cols-2 gap-2">
            {CALCS.map(({ href, title, desc }) => (
              <Link
                key={href}
                href={href}
                aria-label={`${title} — ${desc}`}
                className="min-h-16 break-keep rounded-xl bg-brand-bg px-3 py-[11px] transition-colors hover:bg-brand-line-soft"
              >
                <span className="block text-[15px] font-bold text-brand-navy">{title}</span>
                <span className="mt-0.5 block text-[13px] text-brand-muted">{desc}</span>
              </Link>
            ))}
          </div>
        </HubCard>
        {library.length > 0 && <HubLibraryCard items={library} />}
        <HubCard id="tools-search" title="집값 찾기">
          <form action="/" method="get" role="search" className="flex gap-2">
            <input
              type="text"
              name="q"
              aria-label="단지 또는 지역 검색"
              placeholder="아파트 이름이나 동네를 입력하세요"
              maxLength={100}
              className="h-12 min-w-0 flex-1 rounded-xl border border-brand-line bg-white px-3 text-base text-brand-navy placeholder:text-brand-muted focus:outline-none focus:ring-2 focus:ring-brand-orange"
            />
            <button type="submit" className="h-12 shrink-0 rounded-xl bg-brand-navy px-4 text-[15px] font-bold text-white">
              검색
            </button>
          </form>
        </HubCard>
      </div>
      <p className="mt-4 text-center text-xs text-brand-muted">
        세금·수수료 결과는 참고용입니다. 최종 금액은 관할 기관에서 확인하세요.
      </p>
    </ToolPage>
  );
}
