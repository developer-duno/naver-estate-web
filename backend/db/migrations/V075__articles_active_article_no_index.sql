-- V075: 활성 매물만 담는 article_no 부분 색인 (미분양 sync-naver 전건 조회 시간 초과 해소 — 세션 540)
--
-- 배경: 미분양(자매 레포) `scripts/collectors/sync-naver-complex.mjs` 가 활성 매물 전건을
--   `WHERE is_active = true AND article_no < :cursor ORDER BY article_no DESC LIMIT 1000`
-- 커서로 읽는다(PostgREST · authenticator statement_timeout 8초). 받쳐 주는 색인이
-- articles_pkey1(article_no) 뿐이라 활성 여부를 힙에서 거른다(`Filter: is_active`).
-- 2026-12-03 실측: articles 1,521,116행(1,791MB) · 활성 40.6%(약 62만) · 비활성 59.4%.
-- 활성 행이 드문 오래된 번호 구간에서는 1,000행을 채우려고(마지막 페이지는 색인 끝까지)
-- 비활성 행을 계속 훑다가 8초를 넘긴다 → 10-05 부터 매 회차(16회 연속 · 12-03 은 607,000행에서)
-- `canceling statement due to statement timeout` → 그 수집기의 매물 수 갱신 단계(Phase 2)가 건너뜀.
--
-- 처방: 활성 행만 담는 부분 색인. 위 쿼리는 `is_active = true` 조건이 색인 술어를 함의하므로
-- 이 색인의 역방향 스캔으로 풀리고, 마지막 페이지도 색인 안에서 곧바로 끝난다.
--
-- 공유 DB 영향: articles = 공유 표(정본 미분양 `supabase/ownership.json` tables.articles.owner =
-- "shared", readers 2u·mibunyang). 신규 색인이라 스키마 호환성 영향 0(기존 쿼리는 색인 유무와
-- 무관하게 동작). 기준선 재승인 대상 아님(infra.md: 인덱스는 권한 지문 밖). 쓰기 부담 = 활성 행의
-- 삽입과 매 upsert(비-HOT UPDATE — V057 헤더 실측 HOT 0.1%)마다 btree 1건, 비활성 행은 술어
-- 평가 뒤 생략. 늘어난 죽은 항목은 03:50 정기 VACUUM 이 정리.
--
-- prod 적용 = V048·V050·V057 선례대로 `CREATE INDEX CONCURRENTLY`(락 0 · 단일 문장 · autocommit)로
-- Claude 가 실행. 본 파일은 멱등(IF NOT EXISTS) 비-CONCURRENTLY(문서·재현용 · CI SQLite 무관).
-- ⚠ 적용 연결은 db/database.py connect 이벤트가 statement_timeout=8000 을 거므로 CIC 직전 같은
--   연결에서 `SET statement_timeout = '15min'` 필수 · `SET lock_timeout = '5s'` 도 함께 ·
--   세션 모드(5432) 연결. 직전 확인: pg_stat_activity 1분 넘은 트랜잭션 0(V057 헤더 (b)) ·
--   crawl_jobs running 은 기록(V057 (a) — 12-03 적용은 사장님이 낮 수집과 겹치는 것을 알고 「지금」).
--   피하면 좋은 시각: crawl_articles 01:00·13:00 · backfill_detail 00:20·12:20 · popular
--   10:45/14:45/19:15 · crawl_details(30분마다) · 월·목 08:00~10:00 미분양 naver-collect ·
--   VACUUM 03:50(ShareUpdateExclusive 끼리 충돌).
--   직후 indisvalid 확인:
--   SELECT c.relname, i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
--    WHERE c.relname = 'ix_articles_active_article_no';
--   INVALID 면 `DROP INDEX CONCURRENTLY IF EXISTS ix_articles_active_article_no;` 뒤 다시 만든다
--   (IF NOT EXISTS 는 INVALID 를 못 고친다 — 이름만 보고 no-op).
-- 적용 후 판정: 리터럴 쿼리 EXPLAIN = Index Scan Backward using ix_articles_active_article_no
--   (Filter 없음) + `ORDER BY article_no ASC LIMIT 1` 이 ms 급. PostgREST 는 값을 파라미터로 보내므로
--   준비된 문장(PREPARE)으로도 확인 — 일반 계획(generic plan)은 `is_active = $1` 로 술어 함의를
--   증명 못 해 pkey 로 돌아간다. 자동 모드가 맞춤 계획을 계속 고르는지 + 다음 미분양 sync 회차의
--   「articles 통합 조회 실패」 소멸로 판정. 안 되면 술어 없는 (is_active, article_no) 복합 색인으로 바꾼다.
--   NOTIFY pgrst 불필요(V057 헤더).

CREATE INDEX IF NOT EXISTS ix_articles_active_article_no
ON articles (article_no)
WHERE is_active = TRUE;

-- 역방향 (롤백 — prod 은 CONCURRENTLY 로 락 0):
-- DROP INDEX CONCURRENTLY IF EXISTS ix_articles_active_article_no;
