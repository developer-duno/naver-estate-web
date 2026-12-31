/**
 * MbScheduleTimeline / MbUnitSupplyTable 테스트 (세션 314 PR E).
 * 실행: npx vitest run src/components/mb/__tests__/MbScheduleTimeline.test.tsx
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { MbPresaleSchedule, MbUnitSupply, MbPresaleSummary } from "@/types";
import MbScheduleTimeline from "../MbScheduleTimeline";
import MbUnitSupplyTable from "../MbUnitSupplyTable";

function makeSchedule(o: Partial<MbPresaleSchedule> & { id: number; house_manage_no: string }): MbPresaleSchedule {
  return { apartment_id: "A", ...o };
}

function makeUnit(o: Partial<MbUnitSupply> & { id: number; model_no: string }): MbUnitSupply {
  return { apartment_id: "A", house_manage_no: "H", special_supply_breakdown: [], ...o };
}

describe("MbScheduleTimeline — 청약 일정 타임라인", () => {
  it("일정 날짜가 YYYY.MM.DD 로 표시된다", () => {
    render(<MbScheduleTimeline schedules={[makeSchedule({ id: 1, house_manage_no: "H1", recruit_date: "2026-06-05", winner_announce_date: "2026-06-20" })]} />);
    expect(screen.getByText("모집공고일")).toBeInTheDocument();
    expect(screen.getByText("2026.06.05")).toBeInTheDocument();
    expect(screen.getByText("당첨자 발표")).toBeInTheDocument();
    expect(screen.getByText("2026.06.20")).toBeInTheDocument();
  });

  it("특별공급 접수 기간이 '~' 로 표시된다", () => {
    render(<MbScheduleTimeline schedules={[makeSchedule({ id: 1, house_manage_no: "H1", special_receipt_bgnde: "2026-06-08", special_receipt_endde: "2026-06-10" })]} />);
    expect(screen.getByText("2026.06.08 ~ 2026.06.10")).toBeInTheDocument();
  });

  it("값 없는 일정 행은 렌더되지 않는다 (recruit_date 만 있으면 계약기간 미표시)", () => {
    render(<MbScheduleTimeline schedules={[makeSchedule({ id: 1, house_manage_no: "H1", recruit_date: "2026-06-05" })]} />);
    expect(screen.queryByText("계약 기간")).not.toBeInTheDocument();
  });

  it("차수 2개면 공고번호로 분리된다", () => {
    render(
      <MbScheduleTimeline
        schedules={[
          makeSchedule({ id: 1, house_manage_no: "H1", pblanc_no: "2026000001", recruit_date: "2026-05-01" }),
          makeSchedule({ id: 2, house_manage_no: "H2", pblanc_no: "2026000002", recruit_date: "2026-06-01" }),
        ]}
      />,
    );
    expect(screen.getByText("공고 2026000001")).toBeInTheDocument();
    expect(screen.getByText("공고 2026000002")).toBeInTheDocument();
  });

  it("청약홈 공고 URL 링크가 있으면 표시된다", () => {
    render(<MbScheduleTimeline schedules={[makeSchedule({ id: 1, house_manage_no: "H1", pblanc_url: "https://applyhome.example/notice" })]} />);
    const link = screen.getByText("청약홈 공고 보기 →");
    expect(link).toHaveAttribute("href", "https://applyhome.example/notice");
  });

  it("빈 일정이면 안내 문구", () => {
    render(<MbScheduleTimeline schedules={[]} />);
    expect(screen.getByText("등록된 청약 일정이 없습니다.")).toBeInTheDocument();
  });
});

describe("MbUnitSupplyTable — 평형별 공급", () => {
  const summary: MbPresaleSummary = {
    total_general_supply: 80,
    total_special_supply: 30,
    total_supply: 110,
    special_by_type_total: [
      { key: "dazanyeo", label: "다자녀", count: 10 },
      { key: "sinhon", label: "신혼부부", count: 20 },
    ],
    max_top_amount: 120000,
    min_top_amount: 80000,
    unit_type_count: 2,
    schedule_count: 1,
  };
  // makeUnit 기본 공고번호 "H" 가 일정에 있는 = 본 청약 하나뿐인 단지
  const main = [makeSchedule({ id: 1, house_manage_no: "H" })];

  it("house_ty 가 주택형으로 표시된다 ('051.0000A' → '51A')", () => {
    render(<MbUnitSupplyTable schedules={main} units={[makeUnit({ id: 1, model_no: "1", house_ty: "051.0000A", general_supply: 50, special_supply: 10 })]} />);
    expect(screen.getByText("51A")).toBeInTheDocument();
    expect(screen.getByText("주택형(전용㎡)")).toBeInTheDocument();
  });

  it("특공 세부가 한글 라벨로 표시된다", () => {
    render(
      <MbUnitSupplyTable
        schedules={main}
        units={[
          makeUnit({
            id: 1, model_no: "1", house_ty: "084.0000",
            special_supply_breakdown: [
              { key: "dazanyeo", label: "다자녀", count: 5 },
              { key: "sinhon", label: "신혼부부", count: 3 },
            ],
          }),
        ]}
      />,
    );
    expect(screen.getByText("다자녀 5")).toBeInTheDocument();
    expect(screen.getByText("신혼부부 3")).toBeInTheDocument();
  });

  it("요약 집계(총 공급/일반/특별)가 표시된다", () => {
    render(<MbUnitSupplyTable schedules={main} units={[makeUnit({ id: 1, model_no: "1" })]} summary={summary} />);
    expect(screen.getByText("110세대")).toBeInTheDocument(); // 총 공급
    expect(screen.getByText("80세대")).toBeInTheDocument(); // 일반
    expect(screen.getByText("30세대")).toBeInTheDocument(); // 특별
  });

  it("특공 유형별 합산(전 평형)이 표시된다", () => {
    render(<MbUnitSupplyTable schedules={main} units={[makeUnit({ id: 1, model_no: "1" })]} summary={summary} />);
    expect(screen.getByText("다자녀 10세대")).toBeInTheDocument();
    expect(screen.getByText("신혼부부 20세대")).toBeInTheDocument();
  });

  it("빈 공급이면 안내 문구", () => {
    render(<MbUnitSupplyTable units={[]} schedules={[]} />);
    expect(screen.getByText("등록된 평형별 공급정보가 없습니다.")).toBeInTheDocument();
  });
});

// 세션 602: 추가 모집은 본 청약에서 남은 집을 다시 모집한 것이라 한 표에 섞어 더하면 같은 집을 두 번 센다
describe("MbUnitSupplyTable — 공고별로 가르기", () => {
  const summary: MbPresaleSummary = {
    total_general_supply: 150, total_special_supply: 88, total_supply: 238,
    special_by_type_total: [{ key: "dazanyeo", label: "다자녀", count: 10 }],
    max_top_amount: 93600, min_top_amount: 74300, unit_type_count: 4, schedule_count: 1,
  };
  // 서수원 M1BL 실제 응답(2027-01-01)에서 옮긴 공고번호·주택형·세대수
  const MAIN = "2025000554";
  const EXTRA = "2025910280";
  const mainSchedule = makeSchedule({ id: 1, house_manage_no: MAIN, recruit_date: "2025-11-28", tot_supply: 190 });
  const extraUnit = makeUnit({ id: 9, house_manage_no: EXTRA, model_no: "01", house_ty: "084.9100A", general_supply: 48, special_supply: 0 });
  const mainUnit = makeUnit({ id: 2, house_manage_no: MAIN, model_no: "01", house_ty: "074.9800 ", general_supply: 40, special_supply: 54 });
  const titles = () => screen.queryAllByRole("heading").map((h) => h.textContent);

  it("본 청약 + 추가 모집: 본 청약이 먼저 오고 표가 따로이며 합계 칸은 없다", () => {
    render(<MbUnitSupplyTable units={[extraUnit, mainUnit]} schedules={[mainSchedule]} summary={summary} />);
    expect(titles()).toEqual(["본 청약 · 2025년 11월 공고 · 190세대", "추가 모집 공고"]);
    expect(screen.getByText(`공고번호 ${EXTRA}`)).toBeInTheDocument();
    expect(screen.queryByText(`공고번호 ${MAIN}`)).not.toBeInTheDocument();
    const [mainTable, extraTable] = screen.getAllByRole("table");
    expect(within(mainTable).getByText("74")).toBeInTheDocument();
    expect(within(mainTable).queryByText("84A")).not.toBeInTheDocument();
    expect(within(extraTable).getByText("48")).toBeInTheDocument();
    expect(screen.queryByText("총 공급")).not.toBeInTheDocument();
    expect(screen.queryByText("238세대")).not.toBeInTheDocument();
    expect(screen.queryByText(/전 평형 합산/)).not.toBeInTheDocument();
  });

  it("추가 모집 하나뿐: 제목과 표만 있고 요약 네 칸은 없다", () => {
    render(<MbUnitSupplyTable units={[extraUnit]} schedules={[]} summary={summary} />);
    expect(titles()).toEqual(["추가 모집 공고"]);
    expect(screen.getByText(`공고번호 ${EXTRA}`)).toBeInTheDocument();
    expect(screen.queryByText("총 공급")).not.toBeInTheDocument();
    expect(screen.queryByText(/전 평형 합산/)).not.toBeInTheDocument();
  });

  it("본 청약 하나뿐: 제목 없이 지금의 요약 칸 그대로", () => {
    render(<MbUnitSupplyTable units={[mainUnit]} schedules={[mainSchedule]} summary={summary} />);
    expect(titles()).toEqual([]);
    expect(screen.getByText("238세대")).toBeInTheDocument();
  });

  it("본 청약 둘: 새 공고부터 놓고, 세대수나 공고일이 없으면 그 토막만 뺀다", () => {
    render(
      <MbUnitSupplyTable
        units={[mainUnit, makeUnit({ id: 3, house_manage_no: "2026000100", model_no: "01" }), makeUnit({ id: 4, house_manage_no: "2026000200", model_no: "01" })]}
        schedules={[
          mainSchedule,
          makeSchedule({ id: 2, house_manage_no: "2026000100", recruit_date: "2026-04-03" }),
          makeSchedule({ id: 3, house_manage_no: "2026000200", tot_supply: 1200 }),
        ]}
        summary={summary}
      />,
    );
    expect(titles()).toEqual(["본 청약 · 1,200세대", "본 청약 · 2026년 4월 공고", "본 청약 · 2025년 11월 공고 · 190세대"]);
    expect(screen.queryByText("총 공급")).not.toBeInTheDocument();
  });

  it("추가 모집 여럿도 공고번호 큰 것부터 (자릿수가 달라도 수로 견준다)", () => {
    render(
      <MbUnitSupplyTable
        units={[makeUnit({ id: 11, house_manage_no: "900000001", model_no: "01" }), extraUnit, makeUnit({ id: 10, house_manage_no: "2026930011", model_no: "01" }), mainUnit]}
        schedules={[mainSchedule]}
      />,
    );
    expect(screen.getAllByText(/^공고번호 /).map((e) => e.textContent)).toEqual(["공고번호 2026930011", `공고번호 ${EXTRA}`, "공고번호 900000001"]);
  });

  // 390px 실측(세션 602): 줄바꿈을 막지 않으면 머리글이 「일반공/급」, 값이 「8억 2,100/만」으로 꺾인다
  it("표 글자가 꺾이지 않고, 넘치면 바깥 상자가 가로로 밀린다", () => {
    render(<MbUnitSupplyTable units={[mainUnit]} schedules={[mainSchedule]} />);
    const table = screen.getByRole("table");
    expect(table).toHaveClass("whitespace-nowrap");
    expect(table.parentElement).toHaveClass("overflow-x-auto");
  });
});
