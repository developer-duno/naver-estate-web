import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import HelpPage from "../page";

// 도움말 첫째 매물 안내 — 30일 넘은 매물을 숨긴다는 것을 알린다(사장님 결정 2026-12-24)
describe("도움말", () => {
  it("매물 검색 안내에 30일 숨김 기준을 한 번만 적는다", () => {
    const { container } = render(<HelpPage />);
    const tip = screen.getByText(/그 뒤에 나온 매물이나 처음 찾는 단지의/);
    expect(tip).toHaveTextContent(
      "매물은 보이지 않을 수 있습니다. 마지막으로 확인한 지 30일이 넘은 매물은 목록에서 뺍니다.",
    );
    expect(container.textContent?.match(/30일이 넘은/g)).toHaveLength(1);
  });
});
