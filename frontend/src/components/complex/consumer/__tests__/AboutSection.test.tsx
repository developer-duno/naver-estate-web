/**
 * 「이 단지는」 상자(세션 583) — K-apt 기본정보 여섯 칸. 값이 없는 칸은 안 나오고, 새 다섯 칸이 모두 비면 상자가 없다.
 * 실행: npx vitest run src/components/complex/consumer/__tests__/AboutSection.test.tsx
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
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
    // 관리비 금액은 위 「한눈에 보기」 표 몫 — 이 상자에 다시 적지 않는다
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

  it("복도만 있거나(옛 서버 응답 포함) 자료가 없으면 상자를 안 그린다", () => {
    const empty = { builder: null, office_tel: null, heat_type: "", road_address: null, top_floor: null };
    for (const kapt of [KAPT, { ...KAPT, ...empty }, null, undefined]) {
      expect(hasAboutCard(kapt)).toBe(false);
      const { container } = render(<AboutSection kapt={kapt} />);
      expect(container).toBeEmptyDOMElement();
    }
  });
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
