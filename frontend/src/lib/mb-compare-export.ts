import type { MbApartment } from "@/types";
import { buildCompareXlsx, safeCellValue } from "./compare-export";
import { compareCellText, compareRowsFor } from "./mb-compare-utils";
import { today } from "./mb-export";
import { unsoldNote } from "./mb-unsold-label";

export async function exportMbCompareToXlsx(apartments: MbApartment[]) {
  await buildCompareXlsx({
    sheetName: "미분양 비교",
    itemHeader: { label: "항목", width: 18 },
    columns: apartments.map((a) => ({
      header: safeCellValue(a.name),
      width: 22,
    })),
    rows: compareRowsFor(apartments).map((row) => [
      safeCellValue(row.label),
      ...apartments.map((a) =>
        safeCellValue([compareCellText(row, a), row.unsold && unsoldNote(a)].filter(Boolean).join(" ")),
      ),
    ]),
    filename: `미분양비교_${today()}.xlsx`,
  });
}
