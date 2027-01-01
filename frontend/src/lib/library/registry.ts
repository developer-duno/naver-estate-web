import "server-only";

/**
 * 자료실(/library)의 번호 목록과 여는 스위치(세션 600).
 *
 * - 만들어졌고 사장님이 통과하신 자료만, 여는 차례대로 적는다. 아직 안 만든 번호의 이름은 여기에 적지 않는다(소스에 남는다).
 * - 번호는 늘 차례대로 열려서 스위치가 숫자 하나다 — 「1번은 닫혔는데 2번이 열린」 상태를 만들 수 없다.
 * - 닫힌 번호는 주소(404)·홈 카드·체크 목록 카드·사이트맵·번호 줄 어디에도 나오지 않는다. 모두 아래 함수로만 판정한다.
 * - 위 "server-only" 는 브라우저 부품이 이 파일을 부르면 빌드를 멈춘다. 닫힌 동안 자료 이름이 묶인 파일(.next/static)에
 *   남지 않게 하려는 것이라, 홈처럼 브라우저 부품인 화면에는 서버 장이 값을 넘긴다(homeLibraryCard).
 */
export const LIBRARY = [
  {
    id: "visit",
    /** 번호 줄에 쓰는 짧은 이름 */
    short: "집 보기",
    title: "집 보러 가는 날 수첩",
    path: "/library/visit",
    /** 사이트맵 날짜 — 화면 글을 바꾼 날을 손으로 적는다(빌드 시각 금지). 여는 PR 에서 여는 날로 고친다 */
    lastmod: "2026-12-31",
    /** 자료실 첫 화면 카드 글 */
    desc: "여섯 가지를 누르며 보고, 세 집까지 나란히 견줍니다.",
    note: "26가지 가운데 6가지 먼저",
    homeDesc: "집마다 눌러 보고 견주기",
    checklistDesc: "계약하기 전, 집을 볼 때 눌러 쓰는 수첩이에요. 세 집까지 나란히 견줍니다.",
    /** 자료 끝에 붙이는 우리 화면 */
    next: {
      title: "보러 가기 전에 동네 값부터",
      desc: "그 동네에서 실제로 얼마에 거래됐는지 보고 가세요.",
      label: "동네 실거래가 보기",
      href: "/region",
    },
  },
] as const;

/** video = 그 자료를 설명한 쇼츠. 올린 것만 위 목록의 자료에 적는다 — 적으면 계산기 모음의 자료 줄 아래에 쇼츠 줄이 생긴다(세션 604) */
export type LibraryEntry = (typeof LIBRARY)[number] & { video?: { title: string; url: string } };

/** 앞에서부터 몇 번까지 열었나. 0 = 자료실 전체가 닫힘(첫 화면도 404). 여는 날 1 로 바꾼다. */
export const LIBRARY_OPEN_COUNT: number = 0;

/** 열린 번호만, 차례대로(시험은 count 를 바꿔 끼운다) */
export function openLibrary(count = LIBRARY_OPEN_COUNT): readonly LibraryEntry[] {
  return LIBRARY.slice(0, count);
}

export function isLibraryOpen(id: string, count = LIBRARY_OPEN_COUNT): boolean {
  return openLibrary(count).some((x) => x.id === id);
}

/** 홈 「계산기 모음」 끝에 더할 칸 — 수첩이 닫혀 있으면 없음 */
export function homeLibraryCard(count = LIBRARY_OPEN_COUNT) {
  const visit = openLibrary(count).find((x) => x.id === "visit");
  return visit && { href: visit.path, title: visit.title, desc: visit.homeDesc };
}
