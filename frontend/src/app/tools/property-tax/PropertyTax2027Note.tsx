/**
 * 「2027년부터 종합부동산세가 바뀝니다」 안내 — 계산은 2026년 기준 그대로 두고 확정된 법 내용만 적는다(세션 582).
 *
 * - 숫자의 출처 = 종합부동산세법 제8조·제9조와 부칙 제2조(법률 제22153호 · 2026-12-22 공포 · 2027-01-01 시행) 원문.
 * - 법의 산식에는 「거주주택 가액 ÷ 주택가액 합계액」이라고만 적혀 있어 「공시가격」으로 바꿔 부르지 않는다.
 * - 시행령(공정시장가액비율 · 거주 요건)이 나와 계산기에 2027년을 넣으면 이 상자를 고치거나 지운다.
 */
const CHANGES: { label: string; text: string }[] = [
  {
    label: "1세대 1주택 공제",
    text: "그 집에 살면 12억원에서 14억원으로 늘어납니다. 살지 않으면 12억원 그대로입니다.",
  },
  {
    label: "부부가 함께 가진 1주택",
    text: "각자 세금을 낼 때 한 사람 공제는 그 집에 살면 9억원 그대로이고, 살지 않으면 6억원으로 줄어듭니다.",
  },
  {
    label: "그 밖의 개인 공제",
    text:
      "9억원에서 「4억원 + 5억원 × 사는 집 가액 ÷ 가진 집 가액 합계」로 바뀝니다. 사는 집과 다른 집이 10억원씩이면 6억 5천만원, 가진 집에 살지 않으면 4억원입니다.",
  },
  {
    label: "1세대 1주택 장기보유 세액공제",
    text:
      "가진 기간 대신 그 집에 산 기간을 봅니다. 5년 이상이면 20%, 10년 이상이면 40%, 15년 이상이면 50% 공제로 비율은 2026년과 같습니다. 2027년에는 가진 기간으로 셈한 10%, 20%, 25% 가운데 하나와 견주어 큰 쪽을 빼고, 2028년부터는 산 기간만 봅니다.",
  },
  {
    label: "세액공제 한도",
    text: "나이 공제와 합쳐 80%까지인 것은 같습니다. 여기에 금액 한도가 생겨 2027년에는 800만원, 2028년부터는 600만원까지만 뺍니다.",
  },
  {
    label: "2027년 세율",
    text:
      "과세표준 6억원 이하 구간은 2026년과 같습니다. 6억원을 넘는 구간은 2주택 이하가 1.0~2.7%에서 1.3~3.5%로, 3주택 이상이 1.0~5.0%에서 1.3~5.0%로 바뀝니다.",
  },
];

export default function PropertyTax2027Note() {
  return (
    <div
      role="note"
      aria-labelledby="property-tax-2027"
      className="mt-2 p-3 sm:p-4 bg-gray-50 border border-gray-200 rounded-lg text-left text-xs sm:text-sm text-gray-600 break-keep"
    >
      <p id="property-tax-2027">
        <strong>2027년부터 종합부동산세가 바뀝니다</strong>
      </p>
      <p className="mt-1">
        이 계산기는 2026년 기준입니다. 과세기준일이 2027년 6월 1일인 세금부터 공제와 세율이 바뀌는데, 아직 정해지지 않은 것이 있어 2027년 금액은 계산해 드리지 않습니다.
      </p>
      {/* 접는 줄 모양은 ToolNotesFold 와 같다(누르는 높이 44px) — 상자 안이라 카드 테두리만 뺐다 */}
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-bold text-gray-700 [&::-webkit-details-marker]:hidden">
          <span>무엇이 바뀌나 보기</span>
          <span aria-hidden className="transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <p>개인에게 바뀌는 점입니다.</p>
        <ul className="mt-1 list-disc pl-5">
          {CHANGES.map((c) => (
            <li key={c.label}>
              <strong>{c.label}:</strong> {c.text}
            </li>
          ))}
        </ul>
        <p className="mt-1">
          아직 정해지지 않은 것은 시행령에 맡긴 부분입니다. 공정시장가액비율은 2026년에 60%이고, 새 법에는 70~100%라는 범위만 있습니다. 「그 집에 산다」고 보는 기준도 시행령이 정합니다. 2026년 12월 27일 현재 그 시행령은 나오지 않았습니다.
        </p>
        <p className="mt-1 text-xs text-gray-500">
          근거: 종합부동산세법 제3조·제8조·제9조, 부칙 제2조(법률 제22153호, 2026년 12월 22일 공포, 2027년 1월 1일 시행)
        </p>
      </details>
    </div>
  );
}
