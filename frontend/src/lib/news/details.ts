/**
 * 「부동산 새 소식」 가운데 원문을 읽고 내용을 정리한 것 — **손으로 관리한다**(세션 582).
 *
 * - 항목은 공식 원문(공고문)을 열어 제목·번호·날짜·내용을 확인한 뒤에만 더한다. 확인한 날을 checkedAt 에 적는다.
 * - 여기 있는 소식만 `/news/<id>` 장과 사이트맵 줄이 생긴다. 없는 소식은 목록에서 정부 원문으로 바로 이어진다.
 * - id 는 창구(`GET /api/news`)의 id 와 같아야 목록·홈에서 우리 제목으로 바뀐다.
 * - 시험 = `src/lib/news/__tests__/details.test.ts`.
 */
import type { NewsKind } from "@/types/news";

export type NewsFact = { label: string; text: string };

export type NewsDetail = {
  /** 창구의 id — `<판>-<글번호>` */
  id: string;
  /** 우리가 쉽게 고친 제목 */
  title: string;
  agency: string;
  /** 공고 번호 — 보도자료에는 없다(화면이 「보도자료」로 부른다) */
  noticeNo?: string;
  /** 게시일(YYYY-MM-DD) */
  publishedOn: string;
  kind: NewsKind;
  /** 공고문에 적힌 내용 */
  facts: NewsFact[];
  /** 원문을 볼 수 있는 공식 주소(https) */
  sourceUrl: string;
  /** 원문을 확인한 날(YYYY-MM-DD) */
  checkedAt: string;
  /** 이어지는 우리 화면 — 뜻이 닿는 것이 없으면 비운다(화면이 그 상자를 숨긴다) */
  related: { label: string; href: string }[];
};

const molitNoticeUrl = (idx: number) =>
  `https://www.molit.go.kr/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx=${idx}`;

const molitPressUrl = (id: number) => `https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=${id}`;

/** 국토교통부공고 제2026-1691호 — 「중개 실무」 다가오는 날짜(`lib/broker/upcoming-dates.ts`)도 이 글을 쓴다 */
export const PERMIT_ZONE_NOTICE_1691: { facts: NewsFact[]; sourceUrl: string } = {
  facts: [
    { label: "지정기간", text: "2027년 1월 1일 ~ 2027년 6월 30일" },
    {
      label: "지역",
      text: "서울 25개 구 · 경기 12곳(광명, 과천, 의왕, 하남, 수원 장안·팔달·영통, 성남 분당·수정·중원, 용인 수지, 안양 동안)",
    },
    { label: "허가 대상 주택", text: "아파트 · 공고 붙임 2에 적힌 16개 단지의 연립·다세대주택" },
    { label: "허가 대상 토지면적", text: "주거지역 6㎡ 초과 · 상업·공업지역 15㎡ 초과 · 녹지지역 20㎡ 초과" },
  ],
  sourceUrl: molitNoticeUrl(270963),
};

/** 토지거래허가구역 소식에서 이어지는 화면 — 「다가오는 날짜」는 그 날짜가 /broker 에 있는 소식에만 따로 붙인다 */
const PERMIT_ZONE_RELATED: NewsDetail["related"] = [
  { label: "매매 계약 전 체크 목록", href: "/checklist/sale-buyer" },
  { label: "추가 대출 한도 계산", href: "/tools/second-mortgage" },
];

/** 2027년 표준지공시지가(안)·표준단독주택가격(안) 공고 둘이 같이 쓰는 칸 */
const PRICE_OPINION_FACTS: NewsFact[] = [
  { label: "열람 기간", text: "2026년 12월 16일 ~ 2027년 1월 4일" },
  { label: "의견 제출", text: "2027년 1월 4일까지" },
  { label: "보는 곳", text: "부동산공시가격알리미(www.realtyprice.kr) · 소유자에게는 개별 통지" },
];

export const NEWS_DETAILS: NewsDetail[] = [
  {
    id: "molit-notice-270963",
    title: "서울 25개 구·경기 12곳 토지거래허가구역, 2027년 6월 30일까지 연장",
    agency: "국토교통부",
    noticeNo: "국토교통부공고 제2026-1691호",
    publishedOn: "2026-12-24",
    kind: "규제",
    facts: PERMIT_ZONE_NOTICE_1691.facts.map((f) =>
      f.label === "지정기간" ? { ...f, text: `${f.text}(6개월 연장)` } : f,
    ),
    sourceUrl: PERMIT_ZONE_NOTICE_1691.sourceUrl,
    checkedAt: "2026-12-27",
    related: [...PERMIT_ZONE_RELATED, { label: "다가오는 날짜 모아 보기", href: "/broker" }],
  },
  {
    id: "molit-notice-270859",
    title: "용산정비창 일대 토지거래허가구역, 2027년 12월 31일까지 연장",
    agency: "국토교통부",
    noticeNo: "국토교통부공고 제2026-1670호",
    publishedOn: "2026-12-24",
    kind: "규제",
    facts: [
      { label: "지정기간", text: "2027년 1월 1일 ~ 2027년 12월 31일" },
      {
        label: "지역",
        text: "서울 용산구 이촌동, 한강로1가·2가·3가, 용산동3가, 원효로4가(0.72㎢ · 용산정비창 및 그 인근지역)",
      },
      { label: "허가 대상 토지면적", text: "주거지역 6㎡ 초과 · 상업·공업지역 15㎡ 초과 · 녹지지역 20㎡ 초과" },
    ],
    sourceUrl: molitNoticeUrl(270859),
    checkedAt: "2026-12-27",
    related: PERMIT_ZONE_RELATED,
  },
  {
    id: "molit-notice-270858",
    title: "광주 국가산업단지 후보지 토지거래허가구역 조정",
    agency: "국토교통부",
    noticeNo: "국토교통부공고 제2026-1669호",
    publishedOn: "2026-12-24",
    kind: "규제",
    facts: [
      { label: "지정기간", text: "2026년 12월 29일 ~ 2028년 12월 28일" },
      {
        label: "지역",
        text: "전남광주통합특별시 광산구(송정동·도산동·신촌동·우산동·황룡동·송대동), 서구(서창동·세하동·용두동·벽진동), 남구(압촌동·화장동·석정동) — 20.64㎢",
      },
      { label: "허가 대상 토지면적", text: "주거지역 60㎡ 초과 · 상업·공업지역 150㎡ 초과 · 녹지지역 200㎡ 초과" },
    ],
    sourceUrl: molitNoticeUrl(270858),
    checkedAt: "2026-12-27",
    related: PERMIT_ZONE_RELATED,
  },
  {
    id: "molit-press-95092786",
    title: "3개월 넘게 빈 공적임대주택, 소득·자산 기준 없이 무주택자에게 공급 추진",
    agency: "국토교통부",
    publishedOn: "2026-12-23",
    kind: "임대",
    facts: [
      { label: "확인한 때의 단계", text: "지침 개정안 행정예고(2026년 12월 24일 ~ 2027년 1월 4일) · 2026년 12월 27일 기준 확정 전" },
      {
        label: "바뀌는 내용",
        text: "3개월 이상 빈 집은 소득·자산 기준을 적용하지 않고 무주택자에게 공급 · 통합공공임대주택도 대상에 추가",
      },
      { label: "모집 시기", text: "LH 는 지침이 확정되면 이르면 2027년 1월부터 모집할 계획" },
      { label: "거주 기간", text: "기본 4년 · 본래 입주자격을 갖춘 대기자가 없으면 2년씩 한 번 연장" },
      {
        label: "신청이 많을 때",
        text: "소득이 낮은 순으로 뽑는 것이 원칙 · 5개월 이상 빈 집은 추첨 등으로도 뽑을 수 있게 함",
      },
    ],
    sourceUrl: molitPressUrl(95092786),
    checkedAt: "2026-12-27",
    related: [],
  },
  {
    id: "molit-press-95092772",
    title: "2027년 1기 신도시 특별정비구역, 약 9만 9천 호까지 지정 가능",
    agency: "국토교통부",
    publishedOn: "2026-12-21",
    kind: "공급",
    facts: [
      { label: "전체", text: "99,017호(기본계획 22,486호보다 76,531호 늘어남)" },
      {
        label: "신도시별",
        text: "성남 분당 15,420호 · 고양 일산 31,012호 · 안양 평촌 13,762호 · 부천 중동 23,568호 · 군포 산본 15,255호",
      },
      {
        label: "뜻",
        text: "2027년에 특별정비구역으로 지정할 수 있는 물량의 상한이며, 단지별 지정이 정해진 것은 아님",
      },
    ],
    sourceUrl: molitPressUrl(95092772),
    checkedAt: "2026-12-27",
    related: [],
  },
  {
    id: "molit-press-95092753",
    title: "전월세 안심신탁과 주택연금, 2027년 1월 1일부터 함께 받을 수 있음",
    agency: "국토교통부",
    publishedOn: "2026-12-17",
    kind: "임대",
    facts: [
      { label: "시행일", text: "2027년 1월 1일" },
      {
        label: "대상",
        text: "수도권 주택연금 가입자가 전월세 안심신탁으로 집을 임대하고 부부 모두 비수도권으로 이주하는 경우",
      },
      {
        label: "요건",
        text: "주택연금 먼저 가입 뒤 안심신탁 임대차 계약 · 저당권 방식 주택연금(신탁 방식은 전환 뒤 참여) · 담보주택이 서울·인천·경기에 있고 2년 이상 실거주 · 한국주택금융공사 승인",
      },
    ],
    sourceUrl: molitPressUrl(95092753),
    checkedAt: "2026-12-27",
    related: [],
  },
  {
    id: "molit-press-95092739",
    title: "재개발·재건축 규정 담은 도시정비법 시행령 개정안 입법예고",
    agency: "국토교통부",
    publishedOn: "2026-12-15",
    kind: "공급",
    facts: [
      { label: "확인한 때의 단계", text: "입법예고(2026년 12월 16일 ~ 2027년 1월 25일) · 2026년 12월 27일 기준 확정 전" },
      {
        label: "공원·녹지",
        text: "1천 세대 이상이라도 전용 60㎡ 이하를 세대수의 3분의 2 이상 공급하면 세대당 3㎡ → 2㎡",
      },
      { label: "방재시설", text: "방화·방풍·방수·사방설비를 정비기반시설에 포함" },
      { label: "조합설립 동의 철회 통지", text: "조합설립인가 신청일 60일 전까지 → 30일 전까지" },
    ],
    sourceUrl: molitPressUrl(95092739),
    checkedAt: "2026-12-27",
    related: [],
  },
  {
    id: "molit-notice-270717",
    title: "2027년 표준지공시지가(안) 의견 제출, 2027년 1월 4일까지",
    agency: "국토교통부",
    noticeNo: "국토교통부공고 제2026-1604호",
    publishedOn: "2026-12-16",
    kind: "세금",
    facts: [{ label: "대상", text: "표준지 600,000필지의 소유자" }, ...PRICE_OPINION_FACTS],
    sourceUrl: molitNoticeUrl(270717),
    checkedAt: "2026-12-27",
    related: [],
  },
  {
    id: "molit-notice-270718",
    title: "2027년 표준단독주택가격(안) 의견 제출, 2027년 1월 4일까지",
    agency: "국토교통부",
    noticeNo: "국토교통부공고 제2026-1605호",
    publishedOn: "2026-12-16",
    kind: "세금",
    facts: [{ label: "대상", text: "표준주택 250,000호의 소유자" }, ...PRICE_OPINION_FACTS],
    sourceUrl: molitNoticeUrl(270718),
    checkedAt: "2026-12-27",
    related: [{ label: "보유세 계산", href: "/tools/property-tax" }],
  },
  {
    id: "mois-131825",
    title: "경남은행 아파트담보대출, 전입세대확인서 따로 안 내도 됨",
    agency: "행정안전부",
    publishedOn: "2026-12-17",
    kind: "대출",
    facts: [
      { label: "시행일", text: "2026년 12월 18일부터 경남은행에 전입세대정보 온라인 제공" },
      {
        label: "달라지는 점",
        text: "아파트담보대출 심사 때 은행이 전입세대정보를 실시간으로 확인 · 행정복지센터 방문과 서류 제출 부담 줄어듦",
      },
      {
        label: "전입세대정보",
        text: "그 집에 주민등록이 된 세대주·동거인의 성명과 전입일자 · 은행이 점유와 임차 관계를 볼 때 씀",
      },
    ],
    sourceUrl:
      "https://www.mois.go.kr/frt/bbs/type010/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000008&nttId=131825",
    checkedAt: "2026-12-27",
    related: [{ label: "추가 대출 한도 계산", href: "/tools/second-mortgage" }],
  },
];

export function getNewsDetail(id: string): NewsDetail | undefined {
  return NEWS_DETAILS.find((d) => d.id === id);
}
