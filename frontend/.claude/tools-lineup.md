# 도구 6종 라인업 + 매물 상세 모달 + 모바일 + 코드 구조

> 본 파일은 명시 참조 자료. 진입점 = `frontend/CLAUDE.md` §토픽 인덱스.

## /tools 도구 6종 라인업

| 도구 | 경로 | 핵심 |
|---|---|---|
| 후순위 대출 한도 (세션 508) | `/tools/second-mortgage` | 한도 = max(0, 시세 × 손님이 고른 비율 − 남은 대출) · 매달 이자 = 한도 × 연 이자율 ÷ 12. 비율·이자율 기본값 없음(금융위 등록 전 — 금리 예시 금지). 계산 `lib/second-mortgage.ts` · 화면 `components/SecondMortgageCalculator.tsx`(홈 대출 판과 같이 씀). 단지 화면의 규제 반영 계산 `lib/loan/secondLien.ts` 와는 다른 계산 |
| 중개수수료 | `/tools/brokerage-fee` | 시행규칙 별표1 4종 요율 + 월세환산 ×100→×70 + 부가세 |
| 취득세 | `/tools/acquisition-tax` | standard/multi-house/corporation/first-time/officetel/first-time-rejected 6분기 + 면적·가격 누진 · 집 수 = 이번에 사는 집 포함 1~4(4 = 4주택 이상, 지역 무관 12%) · 법인 주택 12%(집 수·지역 무관) · 유형 셋(주택·오피스텔·상가) · 생애최초 = `firstHome` 넷(없음·40세 미만·40세 이상·40세 이상 300만원), 2027-01-01 시행 지특법 제36조의3(오피스텔은 4% 취득세에서 감면, 상가는 없음) · 개정 띠·꼬리표·「바뀐 기록」 = `app/tools/acquisition-tax/law-changes.ts` + 공용 `components/tools/LawChangeNote.tsx`·`lib/law-change.ts`(날짜가 지나면 줄고 내려감, 세션 603) |
| 평·㎡ 변환 | `/tools/area-converter` | 단순 변환 |
| 양도소득세 | `/tools/transfer-tax` | 1주택 비과세·단기·중과·미등기 + 한시배제 |
| 보유세 | `/tools/property-tax` | 재산세 + 종부세 + 농특세 합산. 7 변종 (B-1 cap / B-2 합산배제 / B-3 공동명의 / B-4 법인 / B-5 부부공동 / 법인9종 / PDF #12 5종 / PDF #13 4종 세율 다운판정) + PDF #15 향교·종교단체 안내 (산식 무영향) + PDF #16 보유기간 특례 라디오 3상태 (자동 재계산, 세션 115) |

각 도구는 클라이언트 산식 (BE 호출 없음). 라이브러리 = `lib/<tool>*.ts` 분할 (100줄 룰 회피, 세션 94 답습).

- **새 틀 진행(B40 PR 3 · 세션 530~)**: 3a = 계산기 모음 `/tools`(띠 eyebrow 「로그인 없이 · 무료」 + 흰 카드 한 장 안에 6줄 · `<a>` 정확히 6개 — `tools/__tests__/page.test.tsx` 가 수를 고정) · 후순위 장(`ToolPage` + `BrandCard` · 계산기 안쪽 모양·글 그대로) · 머리 메뉴 「계산기 ▾」 6줄(맨 위 「후순위 대출 한도」). 세금·수수료·평㎡ 5장은 아직 옛 틀(3b~3d). 뼈대·부품 = `ui-patterns.md` §계산기 새 틀

## 매물 상세 모달 (관심 매물 `/search/favorites` 에서만 — 단지 화면에는 매물이 없다, 세션 583)

- 1열 스택 레이아웃 (max-w-4xl), 7개 하위 컴포넌트 (`components/article/`)
- 아코디언: 시세/경쟁매물/관리비 카드 3종 (접기 기본)
- 인쇄 최적화: @media print position:static, 아코디언 자동 펼침
- 즐겨찾기: ArticleFavoriteButton (헤더 통합, no-print)

## 모바일 반응형

- 검색 결과: ComplexCardMobile (md:hidden 카드뷰)
- 단지 상세: 카드 한 줄 쌓기(lg 부터 2열) — `ui-patterns.md` §단지 화면 새 틀
- 페이지네이션: px-2 py-1 md:px-3 md:py-1.5

## 코드 구조 (분리 완료, FE 부분)

- FE api.ts → `lib/api/` **9 모듈** (`admin`/`analytics`/`articles`/`complex`/`core`/`crawl`/`index` barrel/`mibunyang`/`verify`)
- ArticleDetail → 100줄 + 하위 7개 컴포넌트 (`components/article/`)
- 도구 라이브러리 분할 (세션 94 답습): `brokerage.ts` 등 100줄 룰 회피 시 3분할
