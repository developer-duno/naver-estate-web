import "server-only";

/**
 * 「집 보러 가는 날 수첩」(/library/visit)의 글(세션 600).
 *
 * - 이름표(v01~v26)는 손님이 적은 것을 저장하는 열쇠다. 한 번 붙인 것은 바꾸지 않고, 뺀 것은 다시 쓰지 않고, 새 줄은 v27 부터 쓴다.
 * - 앞 여섯 가지만 글 전문이 있다. 뒤 스무 가지는 제목만 둔다 — 설명은 가입 뒤 판의 것이라 이 레포 어디에도 적지 않는다
 *   (화면에서 숨기기만 하면 소스에 남는다).
 * - 서버 장이 읽어 여섯 가지만 브라우저 부품(components/library/VisitNote)에 넘긴다.
 */
export type VisitItemText = {
  id: string;
  title: string;
  desc: string;
  /** 「먼저 볼 것」 표시 */
  first?: true;
  /** 적는 칸이 처음부터 열려 있다(없으면 「걸려요」를 누를 때만) */
  always?: true;
};
export type VisitGroup = { name: string; items: readonly VisitItemText[] };

export const VISIT_LEAD = "본 집마다 단추를 누르세요. 걸리는 것은 아래 칸에 적으세요.";

export const VISIT_TIPS = [
  { name: "챙길 것", text: "줄자, 손전등으로 쓸 휴대폰, 침대와 냉장고, 세탁기 크기를 적은 글, 편한 신발" },
  {
    name: "먼저 여쭤보기",
    text: "사는 분이 계신 집이에요. 옷장을 열거나 물을 틀거나 사진을 찍기 전에는 먼저 여쭤보세요.",
  },
] as const;

/** 누르고 적는 여섯 가지 */
export const VISIT_OPEN: readonly VisitGroup[] = [
  {
    name: "가기 전에",
    items: [
      {
        id: "v01",
        title: "거래된 값",
        desc: "같은 단지, 같은 전용면적끼리 봐요. 층과 거래한 달도 함께 적어요.",
        always: true,
      },
      { id: "v02", title: "관리비", desc: "한 달에 얼마였는지, 지난 1월 난방비는 얼마였는지 물어봐요.", always: true },
    ],
  },
  {
    name: "집 밖과 복도",
    items: [
      { id: "v03", title: "걷는 길", desc: "내린 곳에서 집 앞까지 직접 걸어요. 언덕과 밤길 불빛도 봐요." },
      {
        id: "v04",
        title: "주차",
        desc: "빈자리가 있나요? 한 집에 몇 대까지 되는지, 밤에도 자리가 있는지 물어봐요.",
        first: true,
      },
      { id: "v05", title: "승강기", desc: "몇 대인지 세고, 눌러서 올 때까지 기다려 봐요." },
      {
        id: "v06",
        title: "아래층과 둘레",
        desc: "아래에 음식점이 있나요? 쓰레기 두는 곳과 앞길의 냄새, 소리도 봐요.",
      },
    ],
  },
];

/** 제목만 보이는 스무 가지 */
export const VISIT_LOCKED = [
  {
    name: "거실과 방",
    items: [
      { id: "v07", title: "햇빛" },
      { id: "v08", title: "물 샌 자국" },
      { id: "v09", title: "곰팡이" },
      { id: "v10", title: "창문" },
      { id: "v11", title: "소리" },
      { id: "v12", title: "가구 자리와 콘센트" },
    ],
  },
  {
    name: "부엌과 욕실, 베란다",
    items: [
      { id: "v13", title: "물 세기" },
      { id: "v14", title: "따뜻한 물" },
      { id: "v15", title: "물 빠짐" },
      { id: "v16", title: "싱크대 아래" },
      { id: "v17", title: "베란다와 배수관" },
      { id: "v18", title: "난방" },
    ],
  },
  {
    name: "물어볼 것",
    items: [
      { id: "v19", title: "물이 샌 적" },
      { id: "v20", title: "고친 곳" },
      { id: "v21", title: "이사하는 까닭" },
      { id: "v22", title: "이웃 소리" },
      { id: "v23", title: "두고 가는 것" },
      { id: "v24", title: "들어갈 날" },
    ],
  },
  {
    name: "나온 뒤",
    items: [
      { id: "v25", title: "한 번 더 볼 때" },
      { id: "v26", title: "확인·설명서와 맞대기" },
    ],
  },
] as const;

/** 제목만 보이는 구역에 붙이는 글(사장님 결정 2026-12-31) */
export const VISIT_LOCKED_NOTE = "나머지는 카카오 가입이 열리면 보실 수 있어요";

/** 맨 아래 출처 */
export const VISIT_SOURCE =
  "볼 것은 대한법률구조공단의 임대차분쟁 조정사례집(2025년), 중개사가 쓰는 확인·설명서 서식, 공인중개사법 시행령, 집을 보고 이사한 분들의 댓글 1,585개를 견줘 골랐습니다. 「먼저 볼 것」 표시는 저희가 정했습니다.";
