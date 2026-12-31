import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { OverviewSection, PresaleSection } from "@/components/mb/MbDetailSections";
import type { MbApartment, MbPrice } from "@/types";

// 테스트 데이터 팩토리 — 필요한 필드만 덮어쓴다
function makePrice(overrides: Partial<MbPrice> = {}): MbPrice {
  return {
    id: 1,
    apartment_id: "apt-1",
    area: 84.8,
    supply_area: 114.6,
    price: 72000,
    pp: 2100,
    house_type: "84A",
    supply_count: 240,
    ...overrides,
  };
}

function makeApartment(overrides: Partial<MbApartment> = {}): MbApartment {
  return {
    id: "apt-1",
    name: "테스트단지",
    region: "경기도",
    ...overrides,
  };
}

/** 이름표 옆 칸들의 글자 (값, 작은 글) — 줄이 없으면 null */
function rowOf(label: string): string[] | null {
  const dt = screen.queryByText(label, { selector: "dt" });
  return dt ? [...dt.parentElement!.querySelectorAll("dd")].map((dd) => dd.textContent ?? "") : null;
}

describe("PresaleSection 분양가 한 칸 (세션 602 — 미분양아파트와 같게)", () => {
  it("날마다 쌓인 줄을 표로 펼치지 않고 고른 한 줄의 값·전용면적·기준일만 보여 준다", () => {
    render(
      <PresaleSection
        apartment={makeApartment({
          prices: [
            makePrice({ id: 60, area: 84.91, price: 82100, house_type: "seed", recorded_at: "2026-03-14" }),
            makePrice({ id: 3022, area: 84.91, price: 82100, house_type: "seed", recorded_at: "2026-03-20" }),
            makePrice({ id: 7481, area: undefined, price: 72300, house_type: "presale_min", recorded_at: "2026-08-10" }),
          ],
        })}
      />,
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(rowOf("분양가")).toEqual(["8억 2,100만", "전용 84.91㎡ · 2026. 3. 20. 기준"]);
  });

  it("면적이 없으면 작은 글에서 면적만 뺀다", () => {
    render(
      <PresaleSection
        apartment={makeApartment({
          prices: [makePrice({ area: undefined, price: 72300, house_type: "presale_min", recorded_at: "2026-08-10" })],
        })}
      />,
    );
    expect(rowOf("분양가")).toEqual(["7억 2,300만", "2026. 8. 10. 기준"]);
  });

  it("면적이 0 이면 '전용 0㎡' 라고 적지 않고 면적만 뺀다", () => {
    render(<PresaleSection apartment={makeApartment({ prices: [makePrice({ area: 0, recorded_at: "2026-08-10" })] })} />);
    expect(rowOf("분양가")).toEqual(["7억 2,000만", "2026. 8. 10. 기준"]);
  });

  it("가장 새 줄의 가격이 비어 있으면 옛 줄로 넘어가지 않고 '-' 만 보인다 (미분양 VIEW 와 같게)", () => {
    render(
      <PresaleSection
        apartment={makeApartment({
          prices: [
            makePrice({ id: 1, price: 82100, recorded_at: "2026-03-14" }),
            makePrice({ id: 2, price: undefined, recorded_at: "2026-03-20" }),
          ],
        })}
      />,
    );
    expect(rowOf("분양가")).toEqual(["-"]);
  });

  it("가격 줄이 하나도 없으면 다른 칸처럼 '-' 만 보인다", () => {
    render(<PresaleSection apartment={makeApartment({ prices: [] })} />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(rowOf("분양가")).toEqual(["-"]);
  });
});

describe("OverviewSection 주변 단지 평균 건축연도 (세션 602)", () => {
  it("이 단지의 준공연도로 읽히지 않는 이름으로 보여 준다", () => {
    render(<OverviewSection apartment={makeApartment({ naver_build_year: 2011 })} />);
    expect(rowOf("주변 단지 평균 건축연도")).toEqual(["2011년"]);
    expect(screen.queryByText("준공연도(네이버)")).not.toBeInTheDocument();
  });

  it("값이 없으면 줄을 그리지 않는다", () => {
    render(<OverviewSection apartment={makeApartment()} />);
    expect(rowOf("주변 단지 평균 건축연도")).toBeNull();
    expect(rowOf("완공")).toEqual(["-"]); // 다른 칸은 그대로
  });
});
