/** 「시세가 아닌 공시가격」 안내 — 1주택 공시가격 칸과 집 여러 채 줄이 같이 쓴다 */
export default function PublishedPriceWarning() {
  return (
    <div className="rounded-md bg-yellow-50 border border-yellow-200 px-3 py-2 mb-2 text-xs text-yellow-900">
      ⚠️ <strong>시세가 아닌 공시가격</strong>입니다. 아파트는 평균 시세의 69% 수준이며{" "}
      <a
        href="https://www.realtyprice.kr/"
        target="_blank"
        rel="noopener noreferrer"
        className="underline hover:text-yellow-700"
      >
        부동산공시가격알리미
      </a>
      에서 확인 가능합니다.
    </div>
  );
}
