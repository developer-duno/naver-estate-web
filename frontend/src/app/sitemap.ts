import type { MetadataRoute } from "next";
import { POSTS } from "./blog/posts";
import { SITE_URL } from "@/lib/constants";
import { getPublicUpdates } from "@/lib/api/opinions";
import { CHECKLISTS, BROKER_TYPES, PARTY_TYPES } from "@/lib/broker/checklists";
import { openLibrary } from "@/lib/library/registry";
import { NEWS_DETAILS } from "@/lib/news/details";
import { fetchNews } from "@/lib/server/news";

/**
 * 정적 페이지의 lastModified — 장마다 "화면 글자나 title·description 이 마지막으로 바뀐 날"(세션 507).
 * **손으로 갱신 · 빌드 시각(new Date()) 금지**: 빌드 시각을 쓰면 콘텐츠가 안 바뀐 페이지도 매 배포 "수정됨"으로 찍혀
 * 검색엔진이 lastmod 신뢰를 거둔다. 그 장의 화면 글자·제목·설명을 바꾸는 PR 에서 그 줄 날짜만 고친다
 * (모든 장이 함께 쓰는 머리·바닥글·클래스 이름·og 그림만 바뀐 것은 제외).
 * 근거 커밋(세션 507 `git log -p` 판정): / = 3e0bfe30(비로그인 '즐겨찾기 매물' 링크 숨김) · /tools = 9b0f2292(안내 문단) ·
 * 계산기 넷 = 30dcf3a6(바닥 안내 글) · 보유세 = 26af5c99(입력 칸 이름) · /help = c6d3b2c7('의견 보내기' 절) ·
 * /terms·/privacy = 9b0f2292(제목·설명 신설).
 * 세션 508: /(홈 개편) · /tools(6종으로 제목·설명) · /tools/second-mortgage(새 장) = 2026-11-15.
 * 세션 509: / = 2026-11-16(즐겨찾기 0개일 때의 안내 문장 삭제 · 즐겨찾기 줄을 검색 상자 안으로 — 푸터 문구·지역 단추 칸 수는 제외 대상).
 * 세션 511: /broker(중개 실무 · 새 장) = 2026-11-16.
 * 세션 513: /terms(제1·2·4조) = 2026-11-16 · /broker/<type> = checklists.ts checkedAt(이 표에 두지 않는다).
 * 세션 513: /privacy(10절·개정 예고) = 2026-11-16.
 * 세션 514: /checklist(계약 체크 목록 · 새 모음 장) = 2026-11-16 · /checklist/<type> = checklists.ts checkedAt(이 표에 두지 않는다) ·
 *   /privacy 는 10절에 계약 체크 목록을 더했으나 같은 날(2026-11-16)이라 그대로.
 * 세션 528: /privacy(시행일이 되어 개정 예고 문단 삭제) = 2026-11-23.
 * 세션 517: /checklist(월세 카드 2장·설명) · /broker(「월세」 단추) = 2026-11-17 · / 는 계산기 카드 설명 한 줄뿐이라 그대로(세션 509 제외 기준).
 * 세션 520: /broker/jeonse-guarantee(전세보증 한도 · 새 장) = 2026-11-17 · /broker(넓은 단추·설명) 는 이미 2026-11-17.
 * 세션 569: /terms(제1조 서비스 이름·부칙) · /privacy(이름 변경 개정 예고) = 2026-12-20 · 다른 장은 이름만 바뀌어 그대로 둔다.
 *   /tools/property-tax(집 여러 채를 집마다 한 줄씩) = 2026-12-20.
 * 세션 570: 계산기 6장(/tools/<장>) 아래 「이렇게 계산해요」 글 = 2026-12-22(/tools 모음 장은 그대로).
 * 세션 582: /privacy(시행일이 되어 개정 예고 문단 삭제) = 2026-12-27.
 *   /broker(토지거래허가구역 6개월 연장 날짜) = 2026-12-27.
 *   /(「부동산 새 소식」 칸) = 2026-12-27 · /news/<id> = details.ts checkedAt(이 표에 두지 않는다).
 *   /tools/transfer-tax(2027년 시행 소득세법 반영) = 2026-12-27.
 *   /tools/property-tax(2027년 종합부동산세 안내 상자) = 2026-12-27.
 * 세션 583: /help(지금 있는 화면만으로 새로 씀) · /terms(제2·4조 매물 자료) · /broker(중개사 인증 카드 뺌) · /tools/area-converter(평을 같은 값으로 세는 화면 이름) = 2026-12-27.
 * 세션 600: /help(「최근 거래」 상자에 층을 쌓은 건물) = 2027-01-01.
 * 세션 600: /library(자료실)와 열린 번호 = lib/library/registry.ts 의 lastmod(이 표에 두지 않는다 · 닫혀 있으면 줄 자체가 없다).
 * 세션 601: /broker/jeonse-guarantee(HUG 전월세전환율 6.5% → 6.7% · 2027-01-01 신청분부터) = 2027-01-01.
 * 세션 603: /tools/acquisition-tax(2027년 시행 생애최초 취득세 감면 반영) = 2027-01-01 · tools/acquisition-tax/law-changes.ts 의 고친 날과 같은 날.
 * 세션 604: /tools/property-tax(2027년 시행 특례주택 기한·신청 글 · 바뀐 티 · 함께 가진 특례주택의 집값과 재산세를 셈에 더함) = 2027-01-02 · tools/property-tax/law-changes.ts 의 고친 날과 같은 날.
 *   /tools/acquisition-tax(생애최초 감면 나이를 재는 날 안내 글) = 2027-01-02 · 법 반영이 아니라 안내 글이라 law-changes.ts 의 고친 날(2027-01-01)보다 하루 뒤다.
 *   /tools(계산기 · 자료실 · 집값 찾기를 한 화면으로) = 2027-01-02.
 * 세션 606: /tools/property-tax(재산세에서 집 수에 안 넣는 인구감소지역 집의 산 날 안내 · 검색 설명) = 2027-01-03 · 법 반영이 아니라 안내 글이라 law-changes.ts 의 고친 날(2027-01-02)보다 하루 뒤다.
 * 세션 607: /privacy(시행일이 되어 개정 예고 문단 삭제) = 2027-01-04.
 * /news 는 newsLastModified(), /blog 는 공개 글 중 가장 최근 발행일, /updates 는 updatesLastModified() 가 정한다(이 표에 없음).
 */
const STATIC_PAGE_LASTMOD = {
  "/": "2026-12-27",
  "/broker": "2026-12-27",
  "/broker/jeonse-guarantee": "2027-01-01",
  "/checklist": "2026-11-17",
  "/tools": "2027-01-02",
  "/tools/second-mortgage": "2026-12-22",
  "/tools/brokerage-fee": "2026-12-22",
  "/tools/acquisition-tax": "2027-01-02",
  "/tools/transfer-tax": "2026-12-27",
  "/tools/property-tax": "2027-01-03",
  "/tools/area-converter": "2026-12-27",
  "/help": "2027-01-01",
  "/terms": "2026-12-27",
  "/privacy": "2027-01-04",
} as const;

/** /updates 를 못 읽었거나 공개 글이 0편일 때의 고정 날짜(세션 437 PR C 부터 같은 값 — 빌드 시각을 쓰지 않는다). */
const FALLBACK_LASTMOD = new Date("2026-06-29");

/**
 * /updates("고쳤습니다")의 lastModified = 가장 최근에 공개한 항목의 published_at(목록이 공개 시각 내림차순).
 * 백엔드 주소가 없거나·실패·빈 목록·날짜를 못 읽으면 고정 날짜로 둔다(빌드 시각을 쓰지 않는다 — 위 주석과 같은 이유).
 */
async function updatesLastModified(): Promise<Date> {
  if (!process.env.NEXT_PUBLIC_API_URL) return FALLBACK_LASTMOD;
  try {
    const first = (await getPublicUpdates(1)).items[0];
    const d = first?.published_at ? new Date(first.published_at) : null;
    return d && !Number.isNaN(d.getTime()) ? d : FALLBACK_LASTMOD;
  } catch {
    return FALLBACK_LASTMOD;
  }
}

/**
 * /news 의 lastModified = 가장 최근 소식의 게시일과 우리가 정리한 날 중 늦은 쪽. 못 받으면 정리한 날만 쓴다(빌드 시각을 쓰지 않는다).
 */
async function newsLastModified(): Promise<Date> {
  const checked = NEWS_DETAILS.map((d) => d.checkedAt);
  try {
    const { items } = await fetchNews({ limit: 1 });
    return new Date([...checked, ...items.map((n) => n.published_on)].sort().at(-1)!);
  } catch {
    return new Date([...checked].sort().at(-1)!);
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastmod = (path: keyof typeof STATIC_PAGE_LASTMOD) => new Date(STATIC_PAGE_LASTMOD[path]);
  const updatesLastmod = await updatesLastModified();
  const newsLastmod = await newsLastModified();

  // 정적·공개 페이지만 여기. 단지(/complex)·지역(/region)은 /sitemaps/complexes.xml·regions.xml 에 따로(세션 485 PR 3c-2).
  // /search·/mibunyang 은 noindex(각 layout)·robots 차단 장이라 넣지 않는다.
  // /blog/[slug]: draft:true 글은 본문 채워질 때까지 sitemap 제외 (빈 글 색인 방지).
  const publishedPosts = POSTS.filter((p) => !p.draft).map((p) => ({
    url: `${SITE_URL}/blog/${p.slug}`,
    lastModified: new Date(p.date),
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));

  // /blog = 공개 글 중 가장 최근 발행일(글이 하나도 없으면 1970 이 아니라 고정 날짜)
  const blogLastmod = publishedPosts.reduce<Date>(
    (latest, p) => (p.lastModified > latest ? p.lastModified : latest),
    FALLBACK_LASTMOD,
  );

  // 자료실 — 열린 번호만. 첫 화면은 열린 번호 가운데 가장 늦게 바뀐 날(하나도 안 열렸으면 0줄)
  const libraryPages = openLibrary().map((x) => ({
    url: `${SITE_URL}${x.path}`,
    lastModified: new Date(x.lastmod),
    changeFrequency: "monthly" as const,
    priority: 0.7,
  }));
  const libraryDay = openLibrary().map((x) => x.lastmod).sort().at(-1);
  if (libraryDay) {
    libraryPages.unshift({
      url: `${SITE_URL}/library`,
      lastModified: new Date(libraryDay),
      changeFrequency: "monthly",
      priority: 0.7,
    });
  }

  return [
    { url: SITE_URL, lastModified: lastmod("/"), changeFrequency: "weekly", priority: 1.0 },
    // 세션 400: /pricing 은 무료 전환으로 잠긴 페이지라 sitemap 제외 (lib/locked-paths.ts)
    { url: `${SITE_URL}/broker`, lastModified: lastmod("/broker"), changeFrequency: "monthly", priority: 0.8 },
    // 거래 유형별 체크 목록 — 장·허브 버튼과 같은 한 목록(checklists.ts), lastmod = 그 목록의 법령 기준일
    ...BROKER_TYPES.map((t) => ({
      url: `${SITE_URL}/broker/${t}`,
      lastModified: new Date(CHECKLISTS[t].checkedAt),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    // 전세보증 한도 계산(세션 520 — 정적 폴더, /broker/[type] 목록 밖)
    {
      url: `${SITE_URL}/broker/jeonse-guarantee`,
      lastModified: lastmod("/broker/jeonse-guarantee"),
      changeFrequency: "monthly",
      priority: 0.7,
    },
    // 계약 체크 목록(세입자·집주인 — 세션 514) — 모음 장 + 당사자용 목록(PARTY_TYPES), lastmod = 그 목록의 법령 기준일
    { url: `${SITE_URL}/checklist`, lastModified: lastmod("/checklist"), changeFrequency: "monthly", priority: 0.8 },
    ...PARTY_TYPES.map((t) => ({
      url: `${SITE_URL}/checklist/${t}`,
      lastModified: new Date(CHECKLISTS[t].checkedAt),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    ...libraryPages,
    { url: `${SITE_URL}/tools`, lastModified: lastmod("/tools"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/tools/second-mortgage`, lastModified: lastmod("/tools/second-mortgage"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/tools/brokerage-fee`, lastModified: lastmod("/tools/brokerage-fee"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/tools/acquisition-tax`, lastModified: lastmod("/tools/acquisition-tax"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/tools/transfer-tax`, lastModified: lastmod("/tools/transfer-tax"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/tools/property-tax`, lastModified: lastmod("/tools/property-tax"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/tools/area-converter`, lastModified: lastmod("/tools/area-converter"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/news`, lastModified: newsLastmod, changeFrequency: "daily", priority: 0.8 },
    // 원문을 읽고 정리한 소식만 장이 있다(lib/news/details.ts)
    ...NEWS_DETAILS.map((d) => ({
      url: `${SITE_URL}/news/${d.id}`,
      lastModified: new Date(d.checkedAt),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    { url: `${SITE_URL}/blog`, lastModified: blogLastmod, changeFrequency: "weekly", priority: 0.8 },
    ...publishedPosts,
    { url: `${SITE_URL}/updates`, lastModified: updatesLastmod, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE_URL}/help`, lastModified: lastmod("/help"), changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/terms`, lastModified: lastmod("/terms"), changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/privacy`, lastModified: lastmod("/privacy"), changeFrequency: "yearly", priority: 0.3 },
  ];
}
