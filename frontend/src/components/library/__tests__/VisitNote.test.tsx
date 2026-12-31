/**
 * 눌러 쓰는 수첩(VisitNote · VisitItem · VisitCompare) — 세션 600
 * 실행: npx vitest run src/components/library/__tests__/VisitNote.test.tsx
 */
import { StrictMode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VISIT_OPEN } from "@/lib/library/visit-note";
import { emptyVisit, setMemo, VISIT_KEY } from "@/lib/library/visit-storage";
import VisitNote from "../VisitNote";

const show = () => render(<VisitNote groups={VISIT_OPEN} locked={<p>잠긴 제목</p>} end={<p>맨 끝</p>} />);
const btn = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(btn(name));
const saved = () => JSON.parse(localStorage.getItem(VISIT_KEY)!);
const bar = () => document.querySelector("[data-floating-bar]")!;
/** 견주는 표의 줄들 — [첫 칸, 집마다의 값 …] */
const rows = () =>
  within(screen.getByRole("table")).getAllByRole("row").map((r) => Array.from(r.children).map((c) => c.textContent));

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("누르고 적기", () => {
  it("누르면 눌림 · 다시 누르면 풀림 · 다른 단추를 누르면 옮겨 간다 — 저장도 따라간다", () => {
    show();
    press("주차 괜찮아요");
    expect(btn("주차 괜찮아요")).toHaveAttribute("aria-pressed", "true");
    expect(saved().homes[0].marks).toEqual({ v04: { s: "ok" } });
    press("주차 걸려요");
    expect(btn("주차 괜찮아요")).toHaveAttribute("aria-pressed", "false");
    expect(btn("주차 걸려요")).toHaveAttribute("aria-pressed", "true");
    press("주차 걸려요");
    expect(btn("주차 걸려요")).toHaveAttribute("aria-pressed", "false");
    expect(saved().homes[0].marks).toEqual({});
  });

  it("적는 칸은 거래된 값·관리비만 처음부터 열려 있고, 나머지는 「걸려요」일 때만", () => {
    show();
    expect(screen.getAllByRole("textbox").map((x) => (x as HTMLInputElement).labels![0].textContent)).toEqual([
      "이 집 별명",
      "거래된 값 숫자나 들은 답을 적어요",
      "관리비 숫자나 들은 답을 적어요",
    ]);
    press("승강기 걸려요");
    fireEvent.change(screen.getByLabelText("승강기 무엇이 걸리나요?"), { target: { value: "한 대뿐" } });
    press("승강기 괜찮아요");
    expect(screen.queryByLabelText("승강기 무엇이 걸리나요?")).not.toBeInTheDocument();
    press("승강기 걸려요");
    expect(screen.getByLabelText("승강기 무엇이 걸리나요?")).toHaveValue("한 대뿐");
  });

  it("집 셋이 섞이지 않는다 — 집마다 다른 것을 누르고 적은 뒤 돌아와 본다", () => {
    show();
    press("첫째 집 0/6");
    fireEvent.change(screen.getByLabelText("이 집 별명"), { target: { value: "큰 창 집" } });
    press("걷는 길 괜찮아요");
    press("주차 걸려요");
    press("둘째 집 0/6");
    expect(screen.getByLabelText("이 집 별명")).toHaveValue("");
    expect(btn("주차 걸려요")).toHaveAttribute("aria-pressed", "false");
    fireEvent.change(screen.getByLabelText("거래된 값 숫자나 들은 답을 적어요"), { target: { value: "5층 3월" } });
    expect(bar()).toHaveTextContent("둘째 집 1/6 · 걸림 0");
    press("큰 창 집 2/6");
    expect(screen.getByLabelText("거래된 값 숫자나 들은 답을 적어요")).toHaveValue("");
    expect(btn("주차 걸려요")).toHaveAttribute("aria-pressed", "true");
    expect(bar()).toHaveTextContent("큰 창 집 2/6 · 걸림 1");
    expect(btn("셋째 집 0/6")).toBeInTheDocument();
    expect(saved().homes.map((h: { marks: object }) => Object.keys(h.marks))).toEqual([["v03", "v04"], ["v01"], []]);
  });

  it("단추는 모두 44px 이상(min-h-11 또는 52px)", () => {
    show();
    for (const b of screen.getAllByRole("button")) expect(b.className).toMatch(/min-h-(11|\[52px\])/);
  });
});

describe("저장된 것 읽기", () => {
  it("StrictMode(두 번 마운트)에서도 읽고, 누르면 저장된다", () => {
    localStorage.setItem(VISIT_KEY, JSON.stringify(setMemo(emptyVisit(), 0, "v02", "20만")));
    render(
      <StrictMode>
        <VisitNote groups={VISIT_OPEN} locked={null} end={null} />
      </StrictMode>,
    );
    expect(screen.getByLabelText("관리비 숫자나 들은 답을 적어요")).toHaveValue("20만");
    press("관리비 괜찮아요");
    expect(saved().homes[0].marks.v02).toEqual({ s: "ok", t: "20만" });
  });

  it("다른 탭이 저장하면 따라 바뀌고, 남의 저장 이름에는 움직이지 않는다", () => {
    show();
    localStorage.setItem(VISIT_KEY, JSON.stringify(setMemo(emptyVisit(), 0, "v01", "다른 탭")));
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "zz" })));
    expect(screen.getByLabelText("거래된 값 숫자나 들은 답을 적어요")).toHaveValue("");
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: VISIT_KEY })));
    expect(screen.getByLabelText("거래된 값 숫자나 들은 답을 적어요")).toHaveValue("다른 탭");
  });

  it("모양이 틀리면 빈 수첩과 알림 하나 · 적기 시작하면 알림이 사라진다", () => {
    localStorage.setItem(VISIT_KEY, "{");
    show();
    expect(screen.getByText("저장된 글을 읽지 못해 새로 시작합니다.")).toBeInTheDocument();
    press("주차 괜찮아요");
    expect(screen.queryByText("저장된 글을 읽지 못해 새로 시작합니다.")).not.toBeInTheDocument();
  });

  it("저장이 막히면 알리고, 화면에서는 계속 쓸 수 있다", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    show();
    press("주차 걸려요");
    expect(screen.getByText("이 브라우저는 저장을 막아 두어, 창을 닫으면 적은 글이 사라집니다.")).toBeInTheDocument();
    expect(btn("주차 걸려요")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("나란히 보기 · 복사 · 지우기", () => {
  it("본 집만 줄을 세우고 괜찮음·걸림·적음·안 봄을 적는다 · 맨 아래는 걸린 수", () => {
    show();
    expect(screen.getByText("아직 본 집이 없어요.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    press("주차 걸려요");
    press("승강기 걸려요");
    press("걷는 길 괜찮아요");
    press("셋째 집 0/6");
    fireEvent.change(screen.getByLabelText("거래된 값 숫자나 들은 답을 적어요"), { target: { value: "5층" } });
    expect(rows()).toEqual([
      ["볼 것", "첫째 집", "셋째 집"],
      ["거래된 값", "안 봄", "적음"],
      ["관리비", "안 봄", "안 봄"],
      ["걷는 길", "괜찮음", "안 봄"],
      ["주차", "걸림", "안 봄"],
      ["승강기", "걸림", "안 봄"],
      ["아래층과 둘레", "안 봄", "안 봄"],
      ["모두 걸리는 것", "2", "0"],
    ]);
    expect(within(bar() as HTMLElement).getByRole("link", { name: "나란히 보기" })).toHaveAttribute("href", "#visit-compare");
    expect(document.getElementById("visit-compare")).toBeInTheDocument();
  });

  it("글만 복사하기 — 되면 알림만", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    show();
    press("주차 걸려요");
    await act(async () => press("글만 복사하기"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("[첫째 집] 괜찮은 것 0, 걸리는 것 1\n- 주차 (걸림): 적은 글 없음"));
    expect(screen.getByText("복사했어요. 문자나 메모장에 붙여 넣으세요.")).toBeInTheDocument();
    expect(document.querySelector("pre")).toBeNull();
  });

  it("글만 복사하기 — 막힌 브라우저면 글을 펴고 통째로 골라 둔다", async () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: vi.fn().mockRejectedValue(new DOMException("no", "NotAllowedError")) } });
    show();
    press("주차 걸려요");
    await act(async () => press("글만 복사하기"));
    expect(screen.getByText("글을 골라 두었어요. 길게 눌러 복사하세요.")).toBeInTheDocument();
    expect(window.getSelection()!.toString()).toContain("- 주차 (걸림): 적은 글 없음");
  });

  it("모두 지우기는 두 번 눌러야 하고, 4초가 지나면 처음으로 돌아간다 · 모르는 이름표까지 지운다", () => {
    vi.useFakeTimers();
    localStorage.setItem(VISIT_KEY, JSON.stringify(setMemo(emptyVisit(), 1, "v07", "가입 뒤 판의 글")));
    show();
    press("주차 걸려요");
    press("모두 지우기");
    expect(saved().homes[0].marks).toHaveProperty("v04");
    act(() => void vi.advanceTimersByTime(4000));
    press("모두 지우기"); // 다시 첫 번째 누름
    expect(saved().homes[1].marks).toHaveProperty("v07");
    press("정말 지울까요? 한 번 더");
    expect(saved()).toEqual(emptyVisit());
    expect(btn("모두 지우기")).toBeInTheDocument();
    expect(btn("주차 걸려요")).toHaveAttribute("aria-pressed", "false");
  });
});
