/**
 * 「이 단지는」 상자(세션 583) — K-apt 기본정보 여섯 칸. 값이 없는 칸은 안 나오고, 새 다섯 칸이 모두 비면 상자가 없다.
 * 실행: npx vitest run src/components/complex/consumer/__tests__/AboutSection.test.tsx
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { KaptInfo } from "@/types";
import AboutSection, { hasAboutCard } from "../AboutSection";
import { cityRoadAddress, kaptFact, telText } from "../consumer-format";
import { ABOUT, KAPT } from "./fixtures";

const view = (o: Partial<KaptInfo> = {}) => render(<AboutSection kapt={{ ...KAPT, ...ABOUT, ...o }} />);
const cells = () => Array.from(screen.getByTestId("consumer-about-facts").children) as HTMLElement[];
const pairs = () => cells().map((c) => [c.querySelector("dt")?.textContent, c.querySelector("dd")?.textContent]);

describe("AboutSection", () => {
  it("여섯 칸이 정한 차례로 · 층·전화·주소는 읽기 좋은 모양 · 제목과 출처", () => {
    view();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("이 단지는");
    // KAPT 는 공용·개별·합계가 비어 있다 — 그런 단지엔 관리비 자세히 보기도, 한 세대 금액도 이 상자에 없다
    expect(KAPT.cost_per_household).toBe(190_000);
    expect(document.body.textContent).not.toMatch(/관리비|190,?000|19만/);
    expect(pairs()).toEqual([
      ["시공사", "가나건설"],
      ["난방", "개별난방"],
      ["복도", "계단식"],
      ["가장 높은 층", "27층"],
      ["관리사무소", "041-000-4033"],
      ["도로명 주소", "아산시 배방읍 가나로 1-2"],
    ]);
    expect(screen.getByText("출처: K-apt(공동주택관리정보시스템)")).toBeInTheDocument();
    expect(cells().at(-1)?.className).not.toContain("col-span-2"); // 짝수면 넓히지 않는다
  });

  it("값이 없는 칸은 안 나온다(null·칸 없음·빈칸 글자) · 홀수면 휴대폰에서 마지막 칸이 두 칸 폭", () => {
    view({ builder: null, heat_type: undefined, office_tel: " " });
    expect(pairs().map(([label]) => label)).toEqual(["복도", "가장 높은 층", "도로명 주소"]);
    expect(cells().map((c) => c.className.includes("col-span-2 sm:col-span-1"))).toEqual([false, false, true]);
  });

  it.each(Object.keys(ABOUT) as (keyof typeof ABOUT)[])("새 다섯 칸 가운데 %s 하나만 있어도 상자를 그린다", (key) => {
    const kapt = { ...KAPT, corridor_type: null, [key]: ABOUT[key] };
    expect(hasAboutCard(kapt)).toBe(true);
    render(<AboutSection kapt={kapt} />);
    expect(cells()).toHaveLength(1);
  });

  it.each([[29, "27층"], [25, "27층"], [30, null], [24, null], [null, "27층"], [undefined, "27층"], [0, "27층"]])(
    "우리 기록 최고층이 %s 이면 「가장 높은 층」은 %s — 2층 넘게 다르면 비운다",
    (highFloor, shown) => {
      render(<AboutSection kapt={{ ...KAPT, ...ABOUT }} highFloor={highFloor} />);
      expect(pairs().find(([label]) => label === "가장 높은 층")?.[1] ?? null).toBe(shown);
      expect(pairs()).toHaveLength(shown ? 6 : 5); // 다른 칸은 그대로
    },
  );

  it("층 하나뿐인데 그 층이 어긋나면 상자도 없다(부모의 행 수 판정과 같은 답)", () => {
    const kapt = { ...KAPT, corridor_type: null, top_floor: 50 };
    expect(hasAboutCard(kapt, 5)).toBe(false);
    expect(hasAboutCard(kapt, 50)).toBe(true);
    expect(render(<AboutSection kapt={kapt} highFloor={5} />).container).toBeEmptyDOMElement();
  });

  it("복도만 있거나(옛 서버 응답 포함) 자료가 없으면 상자를 안 그린다", () => {
    const empty = { builder: null, office_tel: null, heat_type: "", road_address: null, top_floor: null };
    for (const kapt of [KAPT, { ...KAPT, ...empty }, null, undefined]) {
      expect(hasAboutCard(kapt)).toBe(false);
      const { container } = render(<AboutSection kapt={kapt} />);
      expect(container).toBeEmptyDOMElement();
    }
  });
});

/**
 * 한 달 관리비 자세히 보기(세션 583) — 가짜 단지 200세대, 한 달 3,800만원(공용 1,500만 + 개별 2,300만) → 한 세대 19만원.
 * 「한눈에 보기」의 한 달 관리비는 서버가 준 cost_per_household 라, 그 값과 어긋나면 상자를 안 그린다.
 */
describe("한 달 관리비 자세히 보기", () => {
  const COST = {
    household_count: 200, total_cost: 38_000_000, common_cost: 15_000_000, individual_cost: 23_000_000, cost_per_household: 190_000,
  } satisfies Partial<KaptInfo>;
  const details = () => screen.queryByTestId("consumer-cost-details") as HTMLDetailsElement | null;

  it("접힌 채 시작 · 공용·개별·합계를 한 세대 몫으로 · 기준월과 평균 안내", () => {
    view(COST);
    const box = details()!;
    expect(box.open).toBe(false);
    expect(box.querySelector("summary")).toHaveTextContent("한 달 관리비 자세히 보기");
    expect(within(box).getAllByRole("definition", { hidden: true }).map((d) => d.textContent)).toEqual(["7.5만원", "11.5만원", "19만원"]);
    expect(box).toHaveTextContent("200세대 평균");
    expect(box).toHaveTextContent("2026년 7월분 · 한 세대 평균이라 집마다 다릅니다");
  });

  it("종이에는 접힌 상자를 빼고, 펼친 상자는 접힘 표시(세모) 없이", () => {
    view(COST);
    expect(details()!.className).toContain("print:[&:not([open])]:hidden");
    expect(details()!.querySelector("summary")!.className).toContain("print:list-none");
  });

  it.each([
    // 나머지 하나가 합계와 같아 「공용+개별이 합계와 어긋남」에는 안 걸리는 자료 — 빈 값 조건만으로 막혀야 한다
    ["공용이 없음(개별 = 합계)", { common_cost: null, individual_cost: 38_000_000 }],
    ["개별이 없음(공용 = 합계)", { individual_cost: null, common_cost: 38_000_000 }],
    ["공용이 0(개별 = 합계)", { common_cost: 0, individual_cost: 38_000_000 }],
    ["합계가 없음", { total_cost: null }],
    ["세대수가 0", { household_count: 0 }],
    ["세대수가 없음", { household_count: null }],
    ["기준월이 없음", { cost_month: null }],
    ["한 달 관리비(서버 값)가 없음", { cost_per_household: null }],
    ["합계가 한 달 관리비보다 1,001원 많음", { cost_per_household: 188_999 }],
    ["합계가 한 달 관리비보다 1,001원 적음", { cost_per_household: 191_001 }],
    ["공용+개별이 합계보다 1% 넘게 적음", { individual_cost: 22_619_999 }],
    ["공용+개별이 합계보다 1% 넘게 많음", { individual_cost: 23_380_001 }],
  ] as [string, Partial<KaptInfo>][])("%s → 안 그린다(여섯 칸은 그대로)", (_name, o) => {
    view({ ...COST, ...o });
    expect(details()).toBeNull();
    expect(cells()).toHaveLength(6);
  });

  // 한 세대 5만원 단지 — 1% 가 500원이라 「개별이 1천 원 넘게 다름」보다 먼저 걸린다
  const SMALL = { total_cost: 10_000_000, common_cost: 4_000_000, individual_cost: 6_000_000, cost_per_household: 50_000 };

  it.each([
    ["한 달 관리비와 딱 1천 원 차이", { cost_per_household: 189_000 }],
    ["공용+개별이 합계와 딱 1% 차이", { ...SMALL, individual_cost: 5_900_000 }],
    ["보이는 개별과 실제 개별이 딱 1천 원 차이", { individual_cost: 22_800_000 }],
  ] as [string, Partial<KaptInfo>][])("%s → 그린다(경계)", (_name, o) => {
    view({ ...COST, ...o });
    expect(details()).not.toBeNull();
  });

  it.each([
    ["공용+개별이 합계보다 1% 넘게 적음(한 세대로는 500원 차이)", { ...SMALL, individual_cost: 5_899_999 }],
    ["보이는 개별과 실제 개별이 1천 원 넘게 다름(합계와는 1% 안)", { individual_cost: 22_799_800 }],
    // 한 세대로 나누면 공용 −1만 · 개별 20만 — 더하면 합계와 딱 맞지만 음수가 찍힌다
    ["공용이 음수", { common_cost: -2_000_000, individual_cost: 40_000_000 }],
    ["개별이 음수", { common_cost: 40_000_000, individual_cost: -2_000_000 }],
    ["개별이 0", { common_cost: 38_000_000, individual_cost: 0 }],
    ["공용이 0.1만원도 안 됨(0만원으로 찍힘)", { common_cost: 80_000, individual_cost: 37_920_000 }],
  ] as [string, Partial<KaptInfo>][])("%s → 안 그린다", (_name, o) => {
    view({ ...COST, ...o });
    expect(details()).toBeNull();
  });

  /** 화면에 찍힌 세 숫자(천 원 단위 정수로) — 상자가 없으면 빈 배열 */
  const shown = (o: Partial<KaptInfo>) =>
    [...renderToStaticMarkup(<AboutSection kapt={{ ...KAPT, ...ABOUT, ...COST, ...o }} />).matchAll(/<dd[^>]*>([\d.,]+)만원<\/dd>/g)]
      .map((m) => Math.round(Number(m[1].replace(/,/g, "")) * 10));

  it("따로 반올림하면 안 맞는 단지도 두 줄의 합이 합계와 같다 — 11.9 + 15.1 = 27", () => {
    // 한 세대 공용 119,400원 + 개별 150,400원 = 269,800원(따로 반올림하면 11.9 + 15 = 26.9 ≠ 27)
    view({ ...COST, common_cost: 23_880_000, individual_cost: 30_080_000, total_cost: 53_960_000, cost_per_household: 269_800 });
    expect(within(details()!).getAllByRole("definition", { hidden: true }).map((d) => d.textContent)).toEqual(["11.9만원", "15.1만원", "27만원"]);
  });

  it("공용도 버림이 아니라 반올림 — 한 세대 75,600원 → 7.6만원", () => {
    expect(shown({ common_cost: 15_120_000, individual_cost: 22_880_000 })).toEqual([76, 114, 190]);
  });

  it("무작위 1,000단지(씨앗 고정) — 보이는 공용 + 보이는 개별 = 보이는 합계, 합계는 한 달 관리비와 같은 값", () => {
    let seed = 583;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let drawn = 0;
    let wouldMiss = 0;
    for (let i = 0; i < 1000; i++) {
      const n = 50 + Math.floor(rand() * 5000);
      const common = Math.floor(n * (30_000 + rand() * 200_000));
      const individual = Math.floor(n * (30_000 + rand() * 300_000));
      const perHome = Math.round((common + individual) / n);
      const got = shown({ household_count: n, common_cost: common, individual_cost: individual, total_cost: common + individual, cost_per_household: perHome });
      if (got.length === 0) continue;
      drawn += 1;
      expect(got[0] + got[1], `${n}세대 ${common}+${individual}`).toBe(got[2]);
      expect(Math.abs(got[2] * 1000 - perHome)).toBeLessThanOrEqual(500);
      if (Number((common / n / 1000).toFixed(0)) + Number((individual / n / 1000).toFixed(0)) !== got[2]) wouldMiss += 1;
    }
    expect(drawn).toBe(1000); // 셈이 맞는 자료는 하나도 숨기지 않는다
    expect(wouldMiss).toBeGreaterThan(150); // 옛 방식이면 어긋났을 단지가 실제로 섞여 있다
  }, 30_000); // 1,000번 그린다 — 전체 시험이 함께 돌면 기본 5초를 넘긴다
});

describe("kaptFact — 채우려고 적은 글은 비우기", () => {
  it.each([
    ["모름", null], [" 없음 ", null], ["미상", null], ["기타", null], ["해당 없음", null], ["해당없음", null], ["확인불가", null],
    ["1212121212", null], ["147", null], ["-", null], [".", null], ["", null], [null, null], [undefined, null],
    ["우인건설주식회사 115911-0014060", "우인건설주식회사"],
    ["115911-0014060", null],
    ["만  45년 되어 알수 없음", null], ["확인안됨", null], ["폐업", null], ["미정", null], ["(주)김", null], ["김", null], ["알수없음", null], ["(주)", null], ["**", null],
    ["41780117260 문수코아루수아파트입주자대표회의", null],
    ["(주세창)", "(주세창)"],
    ["대책위원회장 가나다(부도때문)", null], ["시공사 망해서 모르겠습니다", null], ["불명", null], ["건축물대장미표기", null],
    // 사람 이름이 회사 이름 앞뒤에 붙은 글(이름은 지어낸 것) — 낱말마다 하나씩
    ["김가나 주식회사 다라이앤씨", null], ["이가나(주)다라종합건설", null], ["다라주택 박가나", null], ["다라건설(주) 최가나", null], ["정가나 다라건설 (주)", null],
    ["김가나㈜다라건설", null], ["김가나(유)다라건설", null], ["다라건설(주)최가나", null], ["(주)신가나", "(주)신가나"],
    ["(주)다라 현장대리인", null], ["대책위원회", null], ["다라건설 부도", null], ["다라구역 정비사업소장", null], ["다라종합관리(주)", null], ["다라주택관리(주)", null],
    // 성씨로 시작해도 회사 이름은 그대로
    ["신동아 건설(주)", "신동아 건설(주)"], ["DL 이앤씨", "DL 이앤씨"], ["태송 이엔씨", "태송 이엔씨"], ["(주)원건설", "(주)원건설"], ["한신공영(주)", "한신공영(주)"],
    ["우미건설 외 1", "우미건설 외 1"], ["현대건설, 대우건설", "현대건설, 대우건설"], ["삼환기업(주)", "삼환기업(주)"],
    ["미확인", null], ["미기재", null], ["자체", null], ["전체", null], ["추후 확인 후 입력 예정", null], ["확인불과", null], ["개인 사업자", null],
    ["다라아파트관리사무소", null], ["다라아파트(다라맨션)", null], ["다라군 시골 집(한옥)", null], ["다라건https://example.com/a.do?menu=1설", null], ["다라건설000-000-1060", null],
    ["김가 다라건설 주식회사", null], ["우미 건설", "우미 건설"], ["두산 주택건설(주)", "두산 주택건설(주)"], ["현진 종합건설(주)", "현진 종합건설(주)"], ["현대 성우건설", "현대 성우건설"],
    ["신세계 E&C", "신세계 E&C"],
    ["(주)산내들 하우징", "(주)산내들 하우징"], ["이테크 건설(주)", "이테크 건설(주)"], ["중앙 하이츠", "중앙 하이츠"], ["하우리 다라건설", null],
    ["SKT", null], ["LG U+", null], ["알뜰폰", null], ["성원연립재건축", null], ["석수주공아파트 재건축 조함", null], ["KT", "KT"],
    ["재건축조합", null], ["한성주택조합", null], ["세창짜임주상복합아파트", null], ["6개 시공사", null],
    ["대성연합건축조합(주)동신", "대성연합건축조합(주)동신"], ["부산도시공사", "부산도시공사"],
    // 진짜 값은 글자 그대로 — 숫자나 「기타」가 섞여 있어도 지우지 않는다
    ["우성건설(1,2동), 현대산업개발(3,4동)", "우성건설(1,2동), 현대산업개발(3,4동)"],
    ["개별난방+기타", "개별난방+기타"],
    ["롯데건설 외", "롯데건설 외"],
    ["kcc", "kcc"],
    [" 대우 ", "대우"],
  ])("%s → %s", (raw, shown) => expect(kaptFact(raw)).toBe(shown));
});

describe("쓸모없는 값이 온 단지", () => {
  it("그 칸만 빠지고 나머지는 그대로", () => {
    view({ builder: "모름", heat_type: "기타", corridor_type: "기타", top_floor: 1 });
    expect(pairs().map(([label]) => label)).toEqual(["관리사무소", "도로명 주소"]);
  });

  it("2층부터는 그린다", () => {
    view({ top_floor: 2 });
    expect(pairs()).toContainEqual(["가장 높은 층", "2층"]);
  });

  it.each([[100, true], [101, false], [170, false]])("%s층 → 그리나 %s", (top_floor, shown) => {
    view({ top_floor });
    expect(pairs().some(([label]) => label === "가장 높은 층")).toBe(shown);
  });

  it("전화가 번호로 안 읽히면 그 칸만 빠진다", () => {
    view({ office_tel: "055......" });
    expect(pairs().map(([label]) => label)).not.toContain("관리사무소");
  });

  it("새 다섯 칸이 모두 쓸모없으면 상자를 안 그린다", () => {
    const { container } = view({ builder: "없음", heat_type: "기타", top_floor: 1, office_tel: null, road_address: null });
    expect(container).toBeEmptyDOMElement();
  });
});

describe("telText — 전화 모양", () => {
  it.each([
    ["0415314033", "041-531-4033"],
    ["0212345678", "02-1234-5678"],
    ["021234567", "02-123-4567"],
    ["0311234567", "031-123-4567"],
    ["03112345678", "031-1234-5678"],
    ["15881234", "1588-1234"],
    ["07000001234", "070-0000-1234"],
    ["01000001234", null],
    ["055......", null],
    ["0310000000", null],
    ["041-531-4033~4", null], ["041-531-4033,4", null], ["0415314033 (내선 1)", null], ["02-123-4567~8", null], ["02-1234-567(1)", null],
    ["15881111", "1588-1111"], ["031-222-2222", "031-222-2222"], ["041)531-4033", "041-531-4033"],
    ["0800001234", "080-000-1234"],
    ["0440001234", "044-000-1234"],
    ["0540001234", "054-000-1234"],
    ["0640001234", "064-000-1234"],
    // 이미 하이픈 · 0505 는 그대로 읽고, 국번 없음 · 자릿수 넘침 · 두 번호는 틀린 번호로 걸게 하니 비운다
    ["041-531-4033", "041-531-4033"],
    ["5314033", null],
    ["05050001234", "0505-000-1234"],
    ["021234567890", null],
    ["0415314033, 4034", null],
  ])("%s → %s", (raw, shown) => expect(telText(raw)).toBe(shown));
});

describe("cityRoadAddress — 맨 앞 시·도 빼기", () => {
  it.each([
    ["충청남도 아산시 배방읍 배방로 58-44", "아산시 배방읍 배방로 58-44"],
    ["서울특별시 강남구 가나로 1", "강남구 가나로 1"],
    ["부산광역시 기장군 가나로 1", "기장군 가나로 1"],
    ["경기 수원시 영통구 가나로 1", "수원시 영통구 가나로 1"],
    ["충남 아산시 가나로 1", "아산시 가나로 1"],
    // 세종은 둘째 낱말이 시·군·구가 아니다 · 시·도 없이 온 주소는 첫 낱말(시)을 지우지 않는다
    ["세종특별자치시 한누리대로 1", "세종특별자치시 한누리대로 1"],
    ["수원시 영통구 가나로 1", "수원시 영통구 가나로 1"],
    ["충청남도", "충청남도"],
  ])("%s → %s", (raw, shown) => expect(cityRoadAddress(raw)).toBe(shown));
});
