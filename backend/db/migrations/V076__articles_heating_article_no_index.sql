-- V076: 난방 값이 있는 매물만 담는 article_no 부분 색인 (미분양 sync-naver 난방 조회 시간 초과 해소 — 세션 550)
--
-- 배경: 미분양(자매 레포) `scripts/collectors/sync-naver-complex.mjs` 1-b 단계가 난방 값을
--   `WHERE heating_type IS NOT NULL AND article_no < :cursor ORDER BY article_no DESC LIMIT 1000`
-- 커서로 읽는다(PostgREST · authenticator statement_timeout 8초 · is_active 조건 없음 — 비활성 매물의
-- 난방 값도 건물 성질이라 유효). 받쳐 주는 색인이 articles_pkey1(article_no) 뿐이라 힙에서
-- `Filter: heating_type IS NOT NULL` 로 거른다. V075(활성 부분 색인)는 is_active 조건이 없어 못 쓴다.
-- 2026-12-10 05:2x 실측(읽기 전용 EXPLAIN ANALYZE): articles 1,525,651행 · 활성 구간 안 한 쪽 31~102ms ·
-- **활성 구간이 끝난 직후(커서 2653862581) 마지막 쪽 13,071ms · Rows Removed by Filter 791,769 · 돌려준 행 877**
-- (옛 비활성 매물은 난방 값이 거의 비어 있다) → 2026-09-17 회차부터 매 회차(로그 24회) `articles heating 조회 실패:
-- canceling statement due to statement timeout`. 미분양 코드는 실패해도 그때까지 읽은 행으로 집계하므로
-- 비활성 매물에만 난방 값이 있는 네이버 단지 약 636곳 중 난방 행이 전부 그 커서 아래에 있던 410곳이
-- 출처에서 빠져 있었다(검사관 512쪽 걷기 실측 · 나머지 226~229곳은 시간 초과 전 구간에 있어 살아남음 —
-- 미분양 쿼리에 is_active 를 더하는 길이었다면 그 226곳까지 잃는다).
--
-- 처방: 난방 값이 있는 행만 담는 부분 색인(👤 12-10 「2u DB에 작은 색인 추가」 — 미분양 코드에
-- is_active 를 더하는 길은 위 226곳의 난방 정보를 버려서 고르지 않음). 위 쿼리의 `heating_type IS NOT NULL`
-- 은 색인 술어와 같고 파라미터가 끼지 않으므로 일반 계획(generic plan)에서도 술어 함의가 증명된다
-- (V075 의 `is_active = $1` 문제 없음 — 적용 뒤 PREPARE 로 확인).
--
-- 공유 DB 영향: articles = 공유 표(정본 미분양 `supabase/ownership.json`). 신규 색인이라 스키마 호환성
-- 영향 0. 기준선 재승인 대상 아님(infra.md: 인덱스는 권한 지문 밖). 쓰기 부담 = 난방 값이 있는 행의
-- 삽입·비-HOT UPDATE 마다 btree 1건. 늘어난 죽은 항목은 03:50 정기 VACUUM 이 정리.
--
-- prod 적용 = V075 선례대로 `CREATE INDEX CONCURRENTLY`(락 0 · 단일 문장 · autocommit)로 Claude 가 실행
-- (적용 스크립트 = D:/tmp/v076/apply_v076.py — 포트 5432 확인 · 1분 넘은 트랜잭션 0 · running 잡 기록 ·
--  statement_timeout 15min · lock_timeout 5s · 직후 indisvalid · 마지막 쪽 EXPLAIN ANALYZE · PREPARE 일반 계획).
-- 적용 전 스키마 덤프 = D:/db-backups/naver-estate/schema_20261210_062823_preV076.sql.
-- 본 파일은 멱등(IF NOT EXISTS) 비-CONCURRENTLY(문서·재현용 · CI SQLite 무관).
-- INVALID 면 `DROP INDEX CONCURRENTLY IF EXISTS ix_articles_heating_article_no;` 뒤 다시 만든다.
-- 적용 후 판정: 위 마지막 쪽 EXPLAIN = Index Scan Backward using ix_articles_heating_article_no(Filter 없음) ·
--   ms 급 + 다음 미분양 sync 회차(월·목 08:00) 로그에 「articles heating 조회 실패」 없음.

CREATE INDEX IF NOT EXISTS ix_articles_heating_article_no
ON articles (article_no)
WHERE heating_type IS NOT NULL;

-- 역방향 (롤백 — prod 은 CONCURRENTLY 로 락 0):
-- DROP INDEX CONCURRENTLY IF EXISTS ix_articles_heating_article_no;
