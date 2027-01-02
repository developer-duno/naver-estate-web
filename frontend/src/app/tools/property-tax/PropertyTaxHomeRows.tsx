"use client";

import { useState } from "react";
import Link from "next/link";
import PropertyTaxComplexPicker from "./PropertyTaxComplexPicker";
import PublishedPriceWarning from "./PublishedPriceWarning";
import { isPrevYearSingleRateVisible, MAX_HOMES, type HomeRow } from "./home-rows";

interface Props {
  rows: HomeRow[]; // 화면에 보이는 줄만 (2~10개)
  isCorporation: boolean;
  canAdd: boolean; // 「3주택 이상」일 때만 — 2주택에서 늘리는 길은 주택 수 고르기
  onRowChange: (index: number, patch: Partial<HomeRow>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}

const INPUT_CLASS =
  "w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-11 disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed";
const LABEL_CLASS = "block text-sm font-medium text-gray-700 mb-1.5";

/**
 * 집 여러 채 — 집마다 한 줄 (세션 569 사장님 결정). 2주택 이상일 때만 그린다.
 * 줄마다 같은 이름의 칸이 되풀이되므로 접근 이름에 「집 N」을 붙인다(보이는 이름표는 짧게).
 */
export default function PropertyTaxHomeRows({ rows, isCorporation, canAdd, onRowChange, onAdd, onRemove }: Props) {
  const [openPicker, setOpenPicker] = useState<number | null>(null); // 단지 불러오기는 한 번에 한 줄만
  // 3주택 → 2주택으로 숨은 줄의 불러오기는 닫는다 — 다시 3주택으로 늘렸을 때 열려 있지 않게
  if (openPicker !== null && openPicker >= rows.length) setOpenPicker(null);

  const handleRemove = (index: number) => {
    setOpenPicker(null); // 줄 번호가 당겨지므로 열린 불러오기가 다른 집 것이 되지 않게
    onRemove(index);
  };

  // 합산배제한 집을 빼고 한 채만 남으면 법으로는 12억 공제가 될 수 있다(시행령 §2의3②) — 계산은 9억 그대로라 알려만 준다
  const remaining = rows.flatMap((row, i) => (row.excluded ? [] : [i + 1]));
  const onlyOneLeft = !isCorporation && remaining.length === 1 && rows[remaining[0] - 1].publishedManwon > 0;

  return (
    <div className="space-y-3">
      <PublishedPriceWarning />
      <p className="text-xs text-gray-500">집마다 한 줄씩 넣으세요. 재산세는 집마다 따로 계산해 더하고, 종부세는 집값을 모두 더해 계산합니다.</p>

      {rows.map((row, i) => {
        const name = `집 ${i + 1}`;
        const id = `home${i + 1}`;
        const pickerOpen = openPicker === i;
        return (
          <div key={id} role="group" aria-labelledby={`${id}Title`} className="rounded-md border border-gray-200 px-3 pb-3 pt-1 space-y-2">
            <div className="flex items-center justify-between">
              <span id={`${id}Title`} className="text-sm font-semibold text-gray-900">{name}</span>
              <button
                type="button"
                onClick={() => handleRemove(i)}
                aria-label={`${name} 지우기`}
                className="min-h-11 min-w-11 px-2 text-sm text-gray-500 hover:text-gray-800"
              >
                지우기
              </button>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
              <div>
                <label htmlFor={`${id}Published`} className={LABEL_CLASS}>공시가격 (만원)</label>
                <input
                  id={`${id}Published`}
                  aria-label={`${name} 공시가격 (만원)`}
                  type="number"
                  inputMode="numeric"
                  autoComplete="off"
                  min={0}
                  value={row.publishedManwon || ""}
                  onChange={(e) => onRowChange(i, { publishedManwon: Number(e.target.value) || 0 })}
                  placeholder="예: 70000 (7억)"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label htmlFor={`${id}Ownership`} className={LABEL_CLASS}>내 지분 (%)</label>
                <input
                  id={`${id}Ownership`}
                  aria-label={`${name} 내 지분 (%)`}
                  type="number"
                  inputMode="decimal"
                  autoComplete="off"
                  min={1}
                  max={100}
                  step="any"
                  value={row.ownershipPercent || ""}
                  onChange={(e) => onRowChange(i, { ownershipPercent: Number(e.target.value) || 0 })}
                  disabled={isCorporation}
                  placeholder="100"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <button
              type="button"
              aria-expanded={pickerOpen}
              aria-label={pickerOpen ? `${name} 불러오기 닫기` : `${name} 단지에서 불러오기`}
              onClick={() => setOpenPicker(pickerOpen ? null : i)}
              className="min-h-11 text-sm text-blue-600 hover:underline"
            >
              {pickerOpen ? "불러오기 닫기" : "단지에서 불러오기"}
            </button>
            {pickerOpen && (
              <PropertyTaxComplexPicker
                homeName={name}
                ownershipPercent={isCorporation ? 0 : row.ownershipPercent}
                publishedManwon={row.publishedManwon}
                onFill={(publishedManwon) => onRowChange(i, { publishedManwon })}
              />
            )}

            <label className="flex items-center gap-2 min-h-11">
              <input
                type="checkbox"
                aria-label={`${name} 합산배제 신고한 집 (종부세에서 뺌)`}
                checked={row.excluded}
                onChange={(e) => onRowChange(i, { excluded: e.target.checked })}
              />
              <span className="text-sm text-gray-700">합산배제 신고한 집 (종부세에서 뺌)</span>
            </label>

            <div className="grid grid-cols-2 items-end gap-2">
              <div>
                <label htmlFor={`${id}PrevPublished`} className={LABEL_CLASS}>작년 공시가격 (만원, 선택)</label>
                <input
                  id={`${id}PrevPublished`}
                  aria-label={`${name} 작년 공시가격 (만원, 선택)`}
                  type="number"
                  inputMode="numeric"
                  autoComplete="off"
                  min={0}
                  value={row.prevYearPublishedManwon || ""}
                  onChange={(e) => onRowChange(i, { prevYearPublishedManwon: Number(e.target.value) || 0 })}
                  placeholder="예: 65000"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label htmlFor={`${id}PrevTax`} className={LABEL_CLASS}>작년 재산세액 (만원, 선택)</label>
                <input
                  id={`${id}PrevTax`}
                  aria-label={`${name} 작년 재산세액 (만원, 선택)`}
                  type="number"
                  inputMode="decimal"
                  step="any"
                  autoComplete="off"
                  min={0}
                  value={row.prevYearPropertyTaxManwon || ""}
                  onChange={(e) => onRowChange(i, { prevYearPropertyTaxManwon: Number(e.target.value) || 0 })}
                  placeholder="예: 80"
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            {isPrevYearSingleRateVisible(row, isCorporation) && (
              <label className="flex items-start gap-2 min-h-11">
                <input
                  type="checkbox"
                  className="mt-1"
                  aria-label={`${name} 작년엔 1주택 특례세율로 냈어요`}
                  checked={row.prevYearSingleRate}
                  onChange={(e) => onRowChange(i, { prevYearSingleRate: e.target.checked })}
                />
                <span className="text-sm text-gray-700">
                  작년엔 1주택 특례세율로 냈어요
                  <span className="block text-xs text-gray-500 mt-0.5">
                    작년엔 집이 이 한 채뿐이라 특례로 냈고(공시가격 9억 원 이하), 올해 집이 늘어 특례가 빠졌을 때만 체크하세요. 작년 세금을 일반세율로 다시 계산해 상한을 정합니다(지방세법 시행령 §118 3호 · 작년과 지분이 같을 때).
                  </span>
                </span>
              </label>
            )}
          </div>
        );
      })}

      {canAdd && rows.length < MAX_HOMES && (
        <button
          type="button"
          onClick={onAdd}
          className="w-full min-h-11 rounded-md border border-dashed border-gray-400 text-sm font-medium text-blue-600 hover:bg-gray-50"
        >
          + 집 추가
        </button>
      )}
      {rows.length >= MAX_HOMES && (
        <p className="text-xs text-gray-500">집은 {MAX_HOMES}채까지 넣을 수 있습니다.</p>
      )}

      {onlyOneLeft && (
        <p role="note" className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
          합산배제한 집을 빼면 집 {remaining[0]} 한 채만 남습니다. 세대에서 한 사람만 이 집을 가지고 있으면 법으로는 1세대 1주택자로 보아 12억 원을 공제받을 수 있습니다(종합부동산세법 시행령 §2의3②). 임대주택을 합산배제했다면 6월 1일에 이 집에 주민등록을 두고 실제로 살고 있어야 합니다. 이 계산기는 9억 원만 공제하므로, 이 집 공시가격이 9억 원을 넘으면 세금이 실제보다 많이 나올 수 있습니다.
        </p>
      )}

      <div className="space-y-1 text-xs text-gray-500">
        <p>
          <strong>내 지분</strong> — 비워 두면 전부 내 집으로 계산합니다. 공시가격은 지분이 있어도 집 한 채 전체 가격을 넣으세요{isCorporation && " (법인은 지분 칸을 쓰지 않습니다)"}.
        </p>
        <p>
          <strong>합산배제</strong> — 임대로 등록한 집이나 사원용 주택처럼 종부세에서 빼 달라고 신고한 집만 체크하세요. 신고는 처음에 9월 16~30일에 하고, 바뀐 것이 없으면 다음 해부터는 안 해도 됩니다. 재산세는 그대로 냅니다(종합부동산세법 §8②).
          {isCorporation
            ? " 법인은 조정대상지역의 매입임대주택(장기일반·단기)이면, 그 지역이 조정대상지역으로 공고된 날(이미 공고돼 있던 곳은 2020년 6월 17일) 뒤에 임대 등록을 신청한 집은 합산배제가 안 되니 체크하지 마세요(시행령 §3①8호·11호)."
            : " 집이 있는 세대가 조정대상지역에서 새로 산 매입임대주택과 2020년 7월 11일 이후 장기일반으로 등록을 신청한 매입임대 아파트는 합산배제가 안 될 수 있으니 먼저 확인하세요(시행령 §3①8호·11호)."}{" "}
          <Link href="/blog/property-tax-exclusion-guide" className="text-blue-600 hover:underline">합산배제가 안 되는 집 자세히 보기</Link>
        </p>
        <p>
          <strong>작년 공시가격</strong> — 부동산 공시가격 알리미에서 확인합니다. 넣은 집은 재산세 과세표준상한(지방세법 §110③)을 적용하고, 합산배제하지 않은 집 모두에 넣으면 재산세 + 종부세 1.5배 상한(종합부동산세법 §10)도 함께 적용합니다. 올해 새로 산 집도 작년 공시가격을 넣으세요. 작년에 없던 새 집(신축)만 비워 둡니다(그때는 1.5배 상한 없이 계산합니다).
        </p>
        <p>
          <strong>작년 재산세액</strong> — 2024년 1월 1일 전에 재산세가 과세된 집이고 작년에도 본인이 재산세를 낸 경우에만 넣으세요. 공동명의면 내 몫이고, 작년 7월·9월 두 고지서의 「재산세」 칸 합계입니다(도시지역분·지방교육세 제외 · 20만원 이하라 7월에 한 번에 냈으면 그 금액). 2028년까지 옛 세부담상한(작년 재산세의 105%·110%·130%)과 견주어 낮은 쪽을 씁니다(지방세법 부칙 제15조).
        </p>
      </div>
    </div>
  );
}
