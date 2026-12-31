import type { MbApartment } from "@/types";
import { unsoldNote } from "@/lib/mb-unsold-label";

interface Props {
  apartment: MbApartment;
  /** true = 숫자 밑 줄(표 칸), false = 숫자 옆(휴대폰 카드) — MbBundleUnitsTag 와 같은 자리 */
  below?: boolean;
}

/** 청약홈 수일 때 숫자에 붙는 작은 글씨 「추가 모집」 (세션 596). 아니면 아무것도 안 그린다 */
export function MbUnsoldNote({ apartment, below = false }: Props) {
  const note = unsoldNote(apartment);
  if (!note) return null;
  return <span className={`${below ? "block" : "ml-1"} text-[10px] font-normal text-gray-400`}>{note}</span>;
}
