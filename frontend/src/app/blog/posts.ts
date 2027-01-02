import type { BlogPost } from "@/types/blog";

export type { BlogPost, BlogCategory } from "@/types/blog";

export const POSTS: BlogPost[] = [
  {
    slug: "first-home-acquisition-tax-2027",
    title: "2027년 개정 생애최초 취득세 감면: 40세 미만 300만원, 오피스텔 포함",
    description:
      "2027년 1월 1일 시행된 개정을 반영했습니다. 생애최초 취득세 감면 한도가 40세 미만은 300만원으로 오르고 오피스텔도 대상이 됩니다. 내가 대상인지, 얼마가 줄어드는지, 언제 도로 내는지 정리했습니다.",
    date: "2027-01-01",
    category: "세금",
    readingTime: 12,
  },
  {
    slug: "acquisition-tax-tool-guide",
    title: "취득세 계산기 사용법 — 손님 30초 응대 순서",
    description:
      "표준세율·다주택 중과·생애최초 감면(200만·300만원)·오피스텔 4%, 6가지 경우 자동 판정. 6~9억 사이 값 비율 계산·85m² 농특세 0원·12억 초과 거부까지 손님 상황별 사용법.",
    date: "2026-05-08",
    category: "도구 활용",
    readingTime: 6,
  },
  {
    slug: "mibunyang-radar-weights",
    title: "미분양 비교표 읽는 법 — 값과 공인 기준·출처",
    description:
      "미분양 단지 2~4곳을 16행 비교표로 값만 나란히 보고, 세대수·주차·최고층·용적률의 법정 기준과 국토교통부 미분양주택현황·실거래가 등 자료 출처를 함께 읽는 법. 큰 도로 거리(추정)·빈 칸 '-' 읽는 법 + 손님 응대 화법.",
    date: "2026-05-08",
    category: "미분양",
    readingTime: 5,
  },
  {
    slug: "mibunyang-detail-bars-guide",
    title: "미분양 상세 지표 13가지 — 값과 공인 기준·출처 읽는 법",
    description:
      "세대수·최고층·주차·건폐율·전세율·6개월 취소율 등 13가지 지표를 값 그대로 보고, 건축법·공동주택관리법·주택건설기준 규정 같은 법령 기준과 국토교통부 통계 출처를 한 줄로 함께 읽는 법 + 손님 응대 화법.",
    date: "2026-05-13",
    category: "미분양",
    readingTime: 7,
  },
  {
    slug: "mibunyang-detail-sections-guide",
    title: "단지 상세 5 단원 30초 도해 — 손님 신뢰 응대 카드",
    description:
      "개요·분양 정보·거래 통계·주변환경·위치 5 단원에 30+ 칸과 지표 13가지가 어떻게 분포되는지 한 글로 정리. 시공사·신용등급·HUG 보증 신뢰 지표부터 전세가율·취소율의 공인 기준·출처 줄까지 손님 앞에서 5분에 단지 신뢰성 답을 만드는 순서.",
    date: "2026-05-16",
    category: "미분양",
    readingTime: 7,
  },
  {
    slug: "transfer-tax-tool-guide",
    title: "양도세 계산기 사용법 — 손님 30초 응대 순서",
    description:
      "1주택 12억 비과세·12억 초과 안분·단기 70%·중과 vs 한시배제·미등기 70%까지 손님 상황별 사용법. 양도세 계산기의 6가지 경우 자동 판정을 1주택/다주택/단기/중과/미등기 5개 단원으로 나눠 설명.",
    date: "2026-05-08",
    category: "도구 활용",
    readingTime: 7,
  },
  {
    slug: "asking-vs-actual-price",
    title: "호가와 실거래가 — 부르는 값과 신고된 값 견주는 법",
    description:
      "호가는 집을 내놓은 사람이 부르는 값, 실거래가는 계약한 뒤 정부에 신고한 값입니다. 다른 곳에서 본 호가를 같은 면적의 최근 6개월 범위와 거래 목록에 견주는 순서, 두 값이 벌어지는 까닭을 정리했습니다.",
    date: "2026-05-08",
    category: "시세 분석",
    readingTime: 5,
  },
  {
    slug: "property-tax-tool-guide",
    title: "보유세 계산기 사용법 — 손님 30초 응대 순서",
    description:
      "공동명의 특례·합산배제·법인 단일세율·보유기간 특례 선택까지 손님 상황별 사용법. 보유세 계산기의 8가지 경우를 1주택/공동/임대/법인/고급옵션 6개 단원으로 나눠 설명.",
    date: "2026-05-08",
    category: "도구 활용",
    readingTime: 7,
  },
  {
    slug: "jeonse-ratio",
    title: "전세가율 계산법과 활용 — 공인중개사 실무 가이드",
    description:
      "전세가율(=전세가/매매가) 한 번에 이해. 안전선·위험선·갭투자 판단 기준과 손님 응대 화법까지.",
    date: "2026-05-02",
    category: "시세 분석",
    readingTime: 6,
  },
  {
    slug: "complex-price-analysis",
    title: "단지 시세 보는 법 — 거래 범위, 전세, 2년 흐름을 차례로",
    description:
      "아파트 값을 숫자 하나가 아니라 범위와 거래 목록으로 읽는 순서입니다. 한눈에 보기, 최근 거래, 전세, 2년 흐름, 관리비, 주변까지 단지 화면을 위에서 아래로 따라갑니다.",
    date: "2026-05-02",
    category: "시세 분석",
    readingTime: 6,
  },
  {
    slug: "mibunyang-for-agents",
    title: "공인중개사를 위한 미분양 단지 활용법",
    description:
      "미분양은 위험 신호인가 기회 신호인가. 정량 비교·즐겨찾기·미분양 추이로 매수 상담 자료 만드는 법. 탭 6개·정렬 8종·즐겨찾기 200개·16행 비교 순서 정리.",
    date: "2026-05-02",
    category: "미분양",
    readingTime: 8,
  },
  {
    slug: "mibunyang-batch-compare-guide",
    title: "미분양 즐겨찾기 일괄 비교 — 후보 200개에서 4단지 한 화면에",
    description:
      "미분양 후보 단지에 ★ 모으기(최대 200개) → 즐겨찾기 탭 정렬 3종(추가일/단지명/지역) → 체크박스로 2~4개 선택 → 선택 비교 버튼으로 16행 표·차트 2종·출처 단락 한 화면에. 다회차 상담 재방문 5분 응대 순서 + 비교 북마크 연결까지 클릭 동선 전체 가이드.",
    date: "2026-05-17",
    category: "미분양",
    readingTime: 7,
  },
  {
    slug: "mibunyang-price-discount-guide",
    title: "미분양 분양가·할인율·평당가 한눈에 비교하는 법 — 집 사려는 분의 첫 가이드",
    description:
      "분양가 / 할인율 / 평당가 3개념 입문 + 평형별 공급 현황 표 읽는 법 + 시공사 부채비율·신용등급·HUG 보증 + 미분양 화면 분양가 낮은순 정렬 → 즐겨찾기 → 4단지 16행 비교 순서. 부동산 처음 보는 일반 사용자도 한 글 읽고 미분양 단지 검토할 수 있도록 정리한 입문 가이드.",
    date: "2026-05-16",
    category: "미분양",
    readingTime: 7,
  },
  {
    slug: "realestate-calculators",
    title: "부동산 세금·금융 계산기 모음 — 5종 출시 완료",
    description:
      "부동산 세금·금융 계산기 5종 출시 완료. 매수·매도·보유 상담의 거의 모든 세금·면적 계산을 손님 앞에서 1분 안에 끝내는 사용 흐름과 핵심 함정을 정리합니다.",
    date: "2026-05-04",
    category: "세금",
    readingTime: 8,
  },
  {
    slug: "transfer-tax-guide",
    title: "양도소득세 계산기 출시 — 입력 13칸·6가지 경우 자동 판정",
    description:
      "1세대1주택 비과세·12억 초과 안분·다주택 중과(2026-05-09까지 양도분 한시배제 = 지난 양도분 신고용)·미등기 70%·장특공 표1/표2 모두 자동 계산. 9개 공식 출처로 서로 맞춰 확인.",
    date: "2026-05-03",
    category: "세금",
    readingTime: 7,
  },
  {
    slug: "transfer-tax-exemption-guide",
    title: "1세대1주택 양도세 비과세 요건 가이드 — 거주요건·조정대상지역 판정",
    description:
      "1세대1주택 비과세 4대 요건(1주택·보유 2년·거주요건·12억 이하)을 한 표로 정리. 취득 시점 조정대상지역 여부로 갈리는 거주요건 함정 + 비과세가 깨지는 흔한 경우 5가지 + 손님 응대 화법. 소득세법 제89조·시행령 제154조 기준.",
    date: "2026-05-17",
    category: "세금",
    readingTime: 7,
  },
  {
    slug: "property-tax-exclusion-guide",
    title: "종부세 합산배제 완전 가이드 — 임대주택 9종·사원용 19종 자격표",
    description:
      "합산배제 신청 주택은 종부세 산정에서 제외(재산세는 영향 없음). 임대주택 9종·사원용 주택 등 19종·주택신축용토지 자격 요건을 국세청 PDF 3장 기준으로 정리. 3주택 중 2채를 합산배제하면 세율은 1채 기준이고, 12억 공제는 따로 조건을 갖춰야 받습니다(임대주택을 뺐다면 남은 집에 실제 거주 등). 보유세 계산기는 9억 공제로 계산.",
    date: "2026-05-17",
    category: "세금",
    readingTime: 7,
  },
  {
    slug: "property-tax-guide",
    title: "보유세 계산법 — 재산세와 종부세, 언제 얼마나",
    description:
      "보유세는 재산세와 종합부동산세를 더한 세금입니다. 종부세는 1세대1주택이면 공시가격 12억원, 그 밖의 개인은 9억원을 넘을 때만 냅니다. 부부 공동명의와 두 채 이상, 법인까지 예시 금액으로 설명하고 2027년부터 바뀌는 점을 함께 적었습니다.",
    date: "2026-05-04",
    category: "세금",
    readingTime: 15,
  },
  {
    slug: "compare-workflow",
    title: "아파트 단지 비교하는 법 — 2~4곳을 17줄 표로 나란히",
    description:
      "단지를 2곳부터 4곳까지 담아 세대수·주차·용적률·실거래가 범위·전세가율을 한 표에서 봅니다. 담는 순서, 17줄 읽는 법, 최근 2년 그래프, 주소 복사·인쇄·엑셀까지 정리했습니다.",
    date: "2026-05-07",
    category: "도구 활용",
    readingTime: 5,
  },
  {
    slug: "search-history-workflow",
    title: "검색 기록 활용법 — 손님 재방문 5분 응대",
    description:
      "단지 검색 10개 + 미분양 검색 10개 + 미분양 비교 자동 10개 + 비교 북마크 수동 20개 = 이 브라우저 안 4곳에 50개 보관. 어제 손님이 본 단지를 30초 만에 복원해 시세 변동 + 비교 추가 순서로 재방문 응대를 5분에 끝내는 사용법.",
    date: "2026-05-13",
    category: "도구 활용",
    readingTime: 6,
  },
  {
    slug: "buy-timing-signals",
    title: "매수 타이밍, 예측 대신 숫자로 — 거래 범위·건수·미분양 읽는 법",
    description:
      "집값이 오를지 알려 주는 숫자는 없습니다. 대신 최근 거래가 2년 가운데 어디쯤인지, 거래 건수가 몇 건인지, 지역 미분양이 얼마나 되는지 확인하는 법과 그 숫자로 말할 수 없는 것을 정리했습니다.",
    date: "2026-05-13",
    category: "시세 분석",
    readingTime: 6,
  },
  {
    slug: "print-excel-workflow",
    title: "인쇄·엑셀로 자료 남기기 — 인쇄 3곳, 엑셀 7곳",
    description:
      "단지 화면·단지 비교·미분양 비교를 인쇄하고, 단지 비교와 미분양 화면에서 엑셀 파일을 받는 법입니다. 인쇄 전에 펼쳐 둘 칸, 파일마다 들어가는 내용, 한 쪽 50개씩 받는 점까지 정리했습니다.",
    date: "2026-05-13",
    category: "도구 활용",
    readingTime: 5,
  },
  {
    slug: "hold-period-special-guide",
    title: "1세대1주택 보유기간 계산 특례 가이드 — 재개발·배우자 상속 보유기간 승계",
    description:
      "재개발·재건축으로 멸실된 주택, 배우자에게 상속받은 주택은 원래 취득일로 보유기간을 인정받아 종부세 장기보유세액공제율(5년 20%·10년 40%·15년 50%)이 올라갑니다. 특례 대상 2종·9.16~9.30 신청 절차·흔히 하는 오해 정리. 국세청 1세대1주택자 보유기간 계산 특례 기준.",
    date: "2026-05-17",
    category: "세금",
    readingTime: 7,
  },
  {
    slug: "brokerage-area-tool-guide",
    title: "중개수수료·면적 변환 계산기 사용법 — 손님 30초 응대 순서",
    description:
      "중개수수료 4종 거래유형(매매·전세·월세·토지/상가)·3종 매물유형·부가세 자동 요율 + 면적 변환 평↔㎡ 양방향·바로 입력 버튼. 월세 환산보증금·오피스텔 주거용 판정·협의형 상한 함정과 매매/월세/오피스텔 손님 응대 예까지.",
    date: "2026-05-17",
    category: "도구 활용",
    readingTime: 6,
  },
  {
    slug: "illegal-loan-filter",
    title: "대출이 급할 때, 불법·고금리 대출 걸러 내는 법 — 연 20%·연 60% 선과 조회 3곳",
    description:
      "연 20%를 넘는 이자는 무효, 연 60%를 넘기로 한 대출은 계약 전체가 무효입니다. 수수료를 먼저 달라는 소개는 불법. 빌리기 전 등록 여부를 조회하는 3곳과 이미 당했을 때 할 일.",
    date: "2026-11-07",
    category: "대출",
    readingTime: 4,
  },
];

export function getPostBySlug(slug: string): BlogPost | undefined {
  return POSTS.find((p) => p.slug === slug);
}
