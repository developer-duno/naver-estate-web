/**
 * 「이 단지는」 상자(세션 583) — K-apt 기본정보 여섯 칸. 값이 없는 칸은 안 나오고, 새 다섯 칸이 모두 비면 상자가 없다.
 * 실행: npx vitest run src/components/complex/consumer/__tests__/AboutSection.test.tsx
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { KaptInfo } from "@/types";
import AboutSection, { hasAboutCard } from "../AboutSection";
import { cityRoadAddress, telText } from "../consumer-format";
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

describe("telText — 전화 모양", () => {
  it.each([
    ["0415314033", "041-531-4033"],
    ["0212345678", "02-1234-5678"],
    ["021234567", "02-123-4567"],
    ["0311234567", "031-123-4567"],
    ["03112345678", "031-1234-5678"],
    ["15881234", "1588-1234"],
    ["07000001234", "070-0000-1234"],
    ["01000001234", "010-0000-1234"],
    ["0800001234", "080-000-1234"],
    ["0440001234", "044-000-1234"],
    ["0540001234", "054-000-1234"],
    ["0640001234", "064-000-1234"],
    // 아는 꼴이 아니면 원문 그대로 — 이미 하이픈 · 국번 없음 · 0505(네 자리 앞번호) · 자릿수 넘침 · 두 번호
    ["041-531-4033", "041-531-4033"],
    ["5314033", "5314033"],
    ["05050001234", "05050001234"],
    ["021234567890", "021234567890"],
    ["0415314033, 4034", "0415314033, 4034"],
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
