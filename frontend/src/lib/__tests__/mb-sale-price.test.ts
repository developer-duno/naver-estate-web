/**
 * 미분양 상세 「분양가」 한 칸에 쓸 줄 고르기 — 미분양 VIEW(latest_prices)와 같은 순서인지 본다.
 * 실행: npx vitest run src/lib/__tests__/mb-sale-price.test.ts
 */
import { describe, it, expect } from "vitest";
import type { MbPrice } from "@/types";
import { pickSalePrice } from "../mb-sale-price";

const row = (id: number, house_type: string | undefined, recorded_at: string): MbPrice => ({
  id, apartment_id: "A", house_type, recorded_at, price: id,
});

describe("pickSalePrice", () => {
  it("presale_ 줄이 더 새것이어도 presale_ 아닌 줄이 먼저다 (서수원 실제 꼴)", () => {
    const rows = [row(7481, "presale_min", "2026-08-10"), row(60, "seed", "2026-03-14"), row(3022, "seed", "2026-03-20")];
    expect(pickSalePrice(rows)?.id).toBe(3022);
  });

  it("날짜 순서가 뒤섞여 와도 가장 새 줄을 고른다", () => {
    const rows = [row(1, "084.98A", "2026-05-01"), row(2, "059.98A", "2026-07-02"), row(3, "084.98A", "2026-06-30")];
    expect(pickSalePrice(rows)?.id).toBe(2);
  });

  it("같은 날이면 응답 순서와 상관없이 id 큰 줄", () => {
    const rows = [row(5, "059.98A", "2026-07-02"), row(9, "084.98A", "2026-07-02"), row(7, "074.98A", "2026-07-02")];
    expect(pickSalePrice(rows)?.id).toBe(9);
    expect(pickSalePrice([...rows].reverse())?.id).toBe(9);
  });

  it("presale_ 줄뿐이면 presale_min 가운데 가장 새 줄 (presale_max 는 쓰지 않는다)", () => {
    const rows = [row(1, "presale_min", "2026-08-07"), row(2, "presale_min", "2026-08-10"), row(3, "presale_max", "2026-08-11")];
    expect(pickSalePrice(rows)?.id).toBe(2);
    expect(pickSalePrice([row(3, "presale_max", "2026-08-11")])).toBeNull();
  });

  it("house_type 이 비면 presale_ 아닌 줄로 친다", () => {
    expect(pickSalePrice([row(1, "presale_min", "2026-08-07"), row(2, undefined, "2026-01-01")])?.id).toBe(2);
  });

  it("줄이 없으면 null", () => {
    expect(pickSalePrice([])).toBeNull();
    expect(pickSalePrice(undefined)).toBeNull();
    expect(pickSalePrice(null)).toBeNull();
  });
});
