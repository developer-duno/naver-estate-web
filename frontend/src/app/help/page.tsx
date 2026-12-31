import type { Metadata } from "next";
import Link from "next/link";

const TITLE = "도움말 — 단지 찾기와 화면 읽는 법";
const DESCRIPTION = "단지 찾기, 단지 화면 읽는 법, 비교와 즐겨찾기, 계산기와 중개 실무, 자료 출처를 정리했습니다.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/help" },
  openGraph: {
    url: "/help",
    title: `${TITLE} | 그집얼마`,
    description: DESCRIPTION,
    type: "website",
    // openGraph 를 직접 쓰면 root opengraph-image 상속이 끊긴다 → images 를 꼭 적는다(seo-metadata.md 룰 2)
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "그집얼마" }],
  },
};

const listClass = "list-disc pl-5 space-y-1 text-sm text-gray-600";
const linkClass = "text-blue-600 hover:underline";

/** 단지 화면 상자 이름과 설명 — 이름은 화면 제목 글자 그대로(components/complex/consumer·public) */
const COMPLEX_BOXES: { name: string; desc: string }[] = [
  {
    name: "한눈에 보기",
    desc: "면적마다 최근 6개월 실거래가의 최저~최고와 건수를 보여 주고, 그동안 거래가 없으면 최근 2년 값을 적습니다(직거래는 뺍니다). 공시가격은 대표 면적 하나의 값이고, 한 달 관리비와 가까운 역은 단지에 하나씩 나옵니다.",
  },
  {
    name: "최근 거래",
    desc: "면적을 누르면 그 면적의 최근 2년 거래를 층을 쌓은 건물 그림과 날짜·층·가격 표로 보여 줍니다. 그림의 층을 누르거나 층 번호를 바꾸면 그 층과 위아래 3개 층의 거래가 나옵니다. 막대는 2년 최저~최고이고, 주황 띠가 최근 6개월 범위입니다. 「방식」 칸에서 중개인지 직거래인지 볼 수 있습니다.",
  },
  {
    name: "전세는 얼마인가",
    desc: "최근 6개월에 신고된 전세를 새 계약과 갱신 계약으로 나눠 보여 줍니다. 전세가율은 새 계약만으로 계산합니다. 신고된 전세가 없으면 지역 값만 보이거나 상자가 나오지 않습니다.",
  },
  {
    name: "2년 동안 어떻게 변했나",
    desc: "고른 면적의 달마다 거래 범위와, 같은 시군구의 매매가·전세가율 흐름입니다. 거래가 없는 달은 비워 둡니다.",
  },
  {
    name: "이 집을 담보로",
    desc: "실거래가와 지역 규칙으로 어림한 담보대출 참고 예시입니다. 「내 조건으로 계산하기」를 열어 이미 있는 대출이나 소득을 넣으면 다시 계산합니다. 실제 한도는 소득·신용·기존 대출에 따라 금융사가 정합니다. 넣은 값은 저장하지 않습니다.",
  },
  {
    name: "이 단지는",
    desc: "시공사, 난방, 복도 모양, 가장 높은 층, 관리사무소 전화, 도로명 주소입니다. 「한 달 관리비 자세히 보기」를 펼치면 공용 관리비와 개별 사용료로 나눠 보여 줍니다. K-apt 에 자료가 있는 단지에만 나옵니다.",
  },
  {
    name: "주변은 어떤가",
    desc: "가까운 지하철역과 동네 통계(사는 사람, 1인 가구, 아파트 비율)입니다. 그 아래에 「가까운 단지」가 이어집니다.",
  },
];

/** 화면에서 확인한 것만 적는다 — 화면이 바뀌면 이 글도 같은 PR 에서 고친다(세션 583 에 새로 씀) */
export default function HelpPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-10">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">도움말</h1>
        <p className="text-gray-500 text-sm">단지를 찾고, 실거래가와 전세를 읽고, 계산기를 쓰는 방법입니다. 로그인하지 않아도 모두 쓸 수 있습니다.</p>
      </div>

      <Section num={1} title="단지 찾기">
        <p>홈 검색창에 아파트 이름이나 동네를 넣고 「검색」을 누르세요. 「지역으로 찾기」를 누르면 시도 → 시군구 → 읍면동 차례로 고를 수 있습니다.</p>
        <ul className={listClass}>
          <li>처음에는 아파트만 보입니다. 오피스텔·재건축·분양권은 검색창 아래 유형 단추에서 더 고릅니다.</li>
          <li>결과는 이름, 세대수, 준공 순서로 바꿔 볼 수 있고, 「지도」를 누르면 위치로 봅니다.</li>
          <li>단지 이름을 누르면 그 단지 화면으로 갑니다.</li>
        </ul>
      </Section>

      <Section num={2} title="단지 화면 읽는 법">
        <p>위에서부터 이 차례로 나옵니다. 넓은 화면에서는 「이 집을 담보로」가 오른쪽에 있습니다. 자료가 없는 상자는 나오지 않습니다.</p>
        <dl className="space-y-3">
          {COMPLEX_BOXES.map((b) => (
            <div key={b.name}>
              <dt className="font-semibold text-gray-800">{b.name}</dt>
              <dd className="text-gray-600">{b.desc}</dd>
            </div>
          ))}
        </dl>
        <Tip>오피스텔은 정부 실거래 자료를 아직 받지 않아 거래와 대출 어림이 나오지 않습니다.</Tip>
        <p>단지 화면 위쪽의 「인쇄」를 누르면 위 상자들을 종이나 PDF 로 남길 수 있습니다. 접어 둔 칸은 종이에 나오지 않으니 필요하면 먼저 펼치세요.</p>
      </Section>

      <Section num={3} title="단지 비교와 즐겨찾기">
        <H3>비교</H3>
        <p>검색 결과의 「+」나 단지 화면의 「+ 비교」로 단지를 담고, 화면 아래에 뜨는 「비교하기」를 누르세요. 둘부터 넷까지 나란히 볼 수 있습니다.</p>
        <p>비교표는 인쇄하거나 엑셀 파일로 받을 수 있습니다.</p>
        <H3>즐겨찾기</H3>
        <p>단지 화면의 「즐겨찾기」를 누르면 홈 검색창 아래에 그 단지 단추가 생깁니다. 지금 쓰는 브라우저에만 저장되므로 다른 기기에서는 보이지 않습니다.</p>
      </Section>

      <Section num={4} title="계산기">
        <p>
          <Link href="/tools" className={linkClass}>부동산 계산기</Link>에 여섯 가지가 있습니다. 계산에 쓴 법령과 기준일은 각 화면에 적혀 있습니다.
        </p>
        <ul className={listClass}>
          <li><Link href="/tools/second-mortgage" className={linkClass}>후순위 대출 한도</Link> · <Link href="/tools/brokerage-fee" className={linkClass}>중개수수료</Link> · <Link href="/tools/area-converter" className={linkClass}>평·㎡ 변환</Link></li>
          <li><Link href="/tools/acquisition-tax" className={linkClass}>취득세</Link> · <Link href="/tools/transfer-tax" className={linkClass}>양도소득세</Link> · <Link href="/tools/property-tax" className={linkClass}>보유세</Link></li>
        </ul>
      </Section>

      <Section num={5} title="중개 실무와 계약 체크 목록">
        <p><Link href="/broker" className={linkClass}>중개 실무</Link>에는 다가오는 제도 날짜, 거래 유형별 체크 목록, 자주 쓰는 계산, 서식 원문이 있습니다.</p>
        <p>세입자·집주인·사는 사람·파는 사람이 볼 목록은 <Link href="/checklist" className={linkClass}>계약 체크 목록</Link>에 따로 있습니다.</p>
      </Section>

      <Section num={6} title="자료 출처와 한계">
        <ul className={listClass}>
          <li>실거래가·전월세·공시가격: 국토교통부</li>
          <li>관리비와 「이 단지는」: K-apt(공동주택관리정보시스템)</li>
          <li>지역 매매가·전세가율: 한국부동산원</li>
          <li>동네 통계: 국가데이터처</li>
          <li>단지 이름·세대수·주차 같은 기본 정보: 네이버 부동산에서 받아 둔 값(2026.12.23까지)</li>
        </ul>
        <p>실거래가는 계약하고 30일 안에 신고하게 되어 있어, 며칠 전 계약은 아직 보이지 않을 수 있습니다.</p>
        <p>지금 팔려고 내놓은 집(매물)과 부르는 값(호가)은 보여 주지 않습니다. 계약 전에는 등기부등본과 공인중개사를 통해 한 번 더 확인하세요.</p>
      </Section>

      <Section num={7} title="의견 보내기 · 고쳤습니다">
        <p>화면 오른쪽 아래의 「의견 보내기」(휴대폰은 「의견」) 버튼으로 버그·틀린 정보·건의를 보낼 수 있습니다.</p>
        <p>
          로그인한 채로 보내면 답장이 가입한 이메일로 갑니다. 로그인하지 않아도 보낼 수 있지만 답장은 받을 수 없습니다. 비밀번호를 잊었으면 로그인 화면의 「비밀번호 찾기」로 새로 정할 수 있습니다.
        </p>
        <p>답하거나 고친 의견 가운데 공개한 것은 <Link href="/updates" className={linkClass}>고쳤습니다</Link> 페이지에 모아 둡니다.</p>
      </Section>

      <div className="text-center pt-6 border-t">
        <Link href="/" className="text-blue-600 hover:underline text-sm">홈으로 돌아가기</Link>
      </div>
    </div>
  );
}

function Section({ num, title, children }: { num: number; title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-bold text-gray-900 mb-3 flex items-center gap-2">
        <span className="inline-flex items-center justify-center w-7 h-7 shrink-0 rounded-full bg-blue-600 text-white text-sm font-bold">{num}</span>
        {title}
      </h2>
      <div className="space-y-2 text-sm text-gray-700 leading-relaxed">{children}</div>
    </section>
  );
}

function H3({ children }: { children: React.ReactNode }) {
  return <h3 className="font-semibold text-gray-800 mt-4 mb-1">{children}</h3>;
}

function Tip({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-blue-50 border border-blue-200 text-blue-700 text-sm rounded-md px-4 py-2 mb-2">
      {children}
    </div>
  );
}
