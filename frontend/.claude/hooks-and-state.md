# 커스텀 훅

> 본 파일은 명시 참조 자료. 진입점 = `frontend/CLAUDE.md` §토픽 인덱스.

## 커스텀 훅

| 훅 | 역할 |
|---|------|
| `useCrawlProgress` | 매물 크롤링 진행률 — useQuery(crawlStatus, refetchInterval) + invalidateQueries |
| `useAdminQuery` | 관리자 쿼리 유틸 — token 비동기 해소 + useQuery/useMutation 래핑 |
| `useFilterParams` | URL searchParams ↔ ArticleFilters 양방향 변환 (필터 URL 공유) |
| `useSmartBack` | 뒤로가기 (이전 페이지 or 홈) |
| `useAdminToken` | 관리자 토큰 접근자 |
| `useSearchHistory` | 검색 히스토리 (localStorage, 최근 10개, 중복 제거) |
| `useFavorites` | 즐겨찾기 단지 (localStorage, 토글 방식) |
| `useCompare` | 단지 비교 목록 (localStorage, 최대 4개) |
| `useMbFavorites` | 미분양 즐겨찾기 (localStorage, 최대 200개, useMbFavoriteStatus 포함) |
| `useMbCompare` | 미분양 비교 목록 (localStorage, 최대 4개) |
| `useMbSearchHistory` | 미분양 검색 히스토리 (localStorage, 최근 10개, 중복 제거) |
| `useMbCompareHistory` | 미분양 비교 히스토리 (localStorage, 최대 10개, 자동 저장, ids 정렬 중복 제거) |
| `useMbCompareBookmarks` | 미분양 비교 북마크 (localStorage, 최대 20개, 수동 저장, 이름 지정, isBookmarked) |
| ~~`useMbRadarSettings`~~ | **폐지(세션 472 PR 3)** — 레이더·가중치 삭제와 함께 지움 |
| `useArticleFavorites` | 매물 즐겨찾기 (localStorage, useArticleFavoriteStatus 포함, 무제한 토글) — 모아 보는 화면(`/search/favorites`)은 세션 583 부터 잠긴 길 |
| `useAdminUserMap` | 관리자 사용자 id ↔ 이메일 매핑 (jobs/logs 표 출력용) |
| `useComplexPrefetch` | 단지 hover 200ms 후 단지 정보(`publicComplex` 칸 — 단지 화면과 같은 칸)만 prefetch (검색 결과 성능 · 매물은 부르지 않는다) |
| `useSessionToken` | Supabase 세션 토큰 + `tokenReady` — `getSession()` 1회 + **`onAuthStateChange` 구독**으로 1시간 주기 토큰 갱신을 반영(구독 먼저 등록, 늦게 끝난 getSession 의 stale 토큰은 무시 — 세션 395 후속 PR). 로그인 전용 API(`getArticles`·`getPriceStats`·`getPyeongDetails` 등 — 새로 받기·수집·엑셀만 승인, 2026-10-26 공개 전환) 호출부는 **반드시** 이 토큰을 넘기고 `enabled: tokenReady && !!sessionToken` 으로 게이트(비로그인이면 요청 없이 잠금 카드). 단지 화면은 토큰을 쓰지 않는다(`getPublicComplex` · 세션 583). `ArticleDetail`(모달, 자식 MarketPosition·CompetingListings·MaintenanceCost 까지 props 전달 — #467 세션 395: 모달만 누락돼 B2 게이트 이후 항상 401 이던 결함) |
| `useLocalStorageFavorites` / `useLocalStorageList` | 즐겨찾기·리스트 제네릭 훅 (위 useFavorites·useSearchHistory 등의 베이스) |
| `useMbViewMode` | 미분양 탭 목록↔지도 보기 (localStorage mb_view_mode, MAP_ENABLED=false 시 list 강제 — 세션 315) |
| `useGeolocation` | 브라우저 현재 위치(GPS) 1회 조회 (enabled 게이트, SSR·타임아웃·거부 안전, status 4종 — 미분양 지도 "내 위치" 줌, 세션 316) |
