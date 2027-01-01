# Blog 라인업 — `/blog` MDX 박제 (단일 진실 공급원)

> 25편 발행 (draft 0편). posts.ts BlogCategory 5종 = 시세 분석 / 세금 / 도구 활용 / 미분양 / 대출.
> 세션 584 에 내린 글 3편 = `realtime-listing`·`agent-verification-guide`·`asking-price-trend`(그 화면이 없어짐 · 옛 주소는 `next.config.ts` 가 `/blog` 로 넘긴다).
> 새 글 발행 시 본 파일 표 1행 + 발행일 git log 실측 동시 갱신 의무.

## 발행 글 25편 (BlogCategory 5종)

### 시세 분석 (4편)

| slug | 제목 | 발행일 |
|---|---|---|
| `jeonse-ratio` | 전세가율 계산법과 활용 — 공인중개사 실무 가이드 | 2026-05-02 |
| `complex-price-analysis` | 단지 시세 보는 법 — 거래 범위, 전세, 2년 흐름을 차례로 | 2026-05-02 |
| `asking-vs-actual-price` | 호가와 실거래가 — 부르는 값과 신고된 값 견주는 법 | 2026-05-08 |
| `buy-timing-signals` | 매수 타이밍, 예측 대신 숫자로 — 거래 범위·건수·미분양 읽는 법 | 2026-05-13 |

### 세금 (7편)

| slug | 제목 | 발행일 |
|---|---|---|
| `realestate-calculators` | 부동산 세금·금융 계산기 모음 — 5종 출시 완료 | 2026-05-02 |
| `transfer-tax-guide` | 양도소득세 계산기 출시 — 13 필드·6 분기 자동 판정 | 2026-05-03 |
| `property-tax-guide` | 보유세 계산기 출시 — 재산세 + 종부세 5 필드 4 분기 자동 판정 | 2026-05-03 |
| `property-tax-exclusion-guide` | 종부세 합산배제 완전 가이드 — 임대주택 9종·사원용 19종 자격표 | 2026-05-17 |
| `transfer-tax-exemption-guide` | 1세대1주택 양도세 비과세 요건 가이드 — 거주요건·조정대상지역 판정 | 2026-05-17 |
| `hold-period-special-guide` | 1세대1주택 보유기간 계산 특례 가이드 — 재개발·배우자 상속 보유기간 승계 | 2026-05-17 |
| `first-home-acquisition-tax-2027` | 2027년 개정 생애최초 취득세 감면: 40세 미만 300만원, 오피스텔도 됩니다 | 2027-01-01 |

### 도구 활용 (7편)

| slug | 제목 | 발행일 |
|---|---|---|
| `compare-workflow` | 아파트 단지 비교하는 법 — 2~4곳을 17줄 표로 나란히 | 2026-05-07 |
| `acquisition-tax-tool-guide` | 취득세 계산기 사용법 — 손님 30초 응대 워크플로 | 2026-05-08 |
| `transfer-tax-tool-guide` | 양도세 계산기 사용법 — 손님 30초 응대 워크플로 | 2026-05-08 |
| `property-tax-tool-guide` | 보유세 계산기 사용법 — 손님 30초 응대 워크플로 | 2026-05-08 |
| `search-history-workflow` | 검색 히스토리 활용법 — 손님 재방문 5분 응대 | 2026-05-13 |
| `print-excel-workflow` | 인쇄·엑셀로 자료 남기기 — 인쇄 3곳, 엑셀 7곳 | 2026-05-13 |
| `brokerage-area-tool-guide` | 중개수수료·면적 변환 계산기 사용법 — 손님 30초 응대 워크플로 | 2026-05-17 |

### 미분양 (6편)

| slug | 제목 | 발행일 |
|---|---|---|
| `mibunyang-for-agents` | 공인중개사를 위한 미분양 단지 활용법 | 2026-05-02 |
| `mibunyang-radar-weights` | 미분양 레이더 가중치 활용법 — 손님 성향별 우위 단지 30초에 줄세우기 | 2026-05-08 |
| `mibunyang-detail-bars-guide` | 미분양 상세 진행바 14종 30초 독법 — 손님 응대 카드 | 2026-05-13 |
| `mibunyang-price-discount-guide` | 미분양 분양가·할인율·평당가 한눈에 비교하는 법 — 집 사려는 분의 첫 가이드 | 2026-05-16 |
| `mibunyang-detail-sections-guide` | 단지 상세 5 단원 30초 도해 — 손님 신뢰 응대 카드 | 2026-05-16 |
| `mibunyang-batch-compare-guide` | 미분양 즐겨찾기 일괄 비교 — 후보 200개에서 4단지 한 화면에 | 2026-05-17 |

### 대출 (1편)

| slug | 제목 | 발행일 |
|---|---|---|
| `illegal-loan-filter` | 대출이 급할 때, 불법·고금리 대출 걸러 내는 법 — 연 20%·연 60% 선과 조회 3곳 | 2026-11-07 |

## /blog 페이지 빌드 메커니즘

- **MDX dynamic import**: `@/content/blog/${slug}.mdx`
- **generateStaticParams** + **dynamicParams=false** (Next 16 정석)
- **mdx-components.tsx** 17종 매핑 (img→next/Image 강제, 외부 a→target=\_blank rel=noopener)
- **draft 미사용** = 25편 전부 발행 (영구 제외 박제: "draft N편" 표현 금지)

## 새 글 발행 4단 절차 (의무)

1. **mdx 본문 작성** — `frontend/src/content/blog/<slug>.mdx`
   - mdx-components.tsx 17종 답습 (img / h1~h6 / table / a / code 등)
   - 본문 길이 = 도구 활용 카테고리 ~120~140줄, 시세·세금 ~80~120줄 답습
2. **posts.ts 1행 추가** — `frontend/src/app/blog/posts.ts`
   - `slug` (kebab-case) / `title` / `category` (BlogCategory 4종 中 1) / `description` / `date` (YYYY-MM-DD) / `readingTime` (분 단위 추정)
   - publishedSlugs 알파벳 자동 정렬 (`.sort()` 호출)
3. **blog.test.tsx 회귀 가드** — `frontend/src/app/__tests__/blog.test.tsx`
   - 라벨 "현재 N편" 갱신 / publishedSlugs 카운트 +1 / Set size +1 / 신규 메타 it 블록 (slug + category + date 단언)
4. **BLOG.md 표 1행 + 발행일 git log 실측 동시 갱신**
   - 발행일 = `git log --format=%ad --date=short --diff-filter=A -- frontend/src/content/blog/<slug>.mdx | tail -1`
   - 카테고리 표 中 해당 카테고리에 alphabetic 또는 발행일 순으로 1행 삽입

## 카테고리별 다음 후보 (세션 125 박제 + 167 갱신)

- 시세 분석 5편째: (현재 4편 = 전세가율·단지 시세·호가와 실거래가·매수 타이밍) 추가 후보 협의 — 평당가 비교는 complex-price-analysis 중복으로 제외
- 세금 8편째: (현재 7편 = 계산기 우산 + 양도세·보유세·종부세 합산배제·비과세 요건·보유기간 특례·생애최초 취득세 2027 개정) 추가 후보 협의 — 부부 공동명의·임대주택은 기존 글 중복으로 제외
- 도구 활용 8편째: (현재 7편 = 도구 5종 사용법 + 비교/검색/인쇄 워크플로 커버, 세션 191 brokerage-area-tool-guide 로 도구 5종 전용 글 공백 해소) 추가 후보 협의
- 미분양 7편째: (현재 6편 = for-agents·radar-weights·detail-bars·price-discount·detail-sections·batch-compare, 세션 187 batch-compare-guide 로 즐겨찾기 일괄 비교 워크플로 커버) 추가 후보 협의 — 미분양 추이 차트 글은 unsold_history base_month 2개월치(202601·202602)뿐 + post_completion_unsold·change 0% 채움으로 사실상 보류 (185·186 세션 DB 실측)

## 회귀 가드 (영구 제외 박제 답습)

- "draft N편" 표현 금지 (25편 전부 발행, draft 미사용)
- 미분양 지도 뷰 / 비교 4→6~8 확장 = 영구 제외 (사용자 명시 제외)
- 6번째 도구 도입 = 영구 제외 (사용자 명시 요청 0)
