-- V077: 면적별 정부 전세 신고 표 complex_area_rent_stats (세션 581 4단계 ㉯)
--
-- 왜: 네이버 전세 시세가 2026-12-23 부터 새로 안 들어온다. 국토부 아파트 전월세 신고에서 전세만 골라 단지·면적별로 받아 둔다.
--   이번에는 받아 두기만 한다 — 화면·가치지표가 읽는 것은 다음 단계(㉰)다.
--
-- 무엇:
--   * complex_area_rent_stats — 국토부 아파트 전월세 신고 중 월세가 0 인 것(전세)을 단지 · 계약 달 · 전용면적 묶음(정수 ㎡,
--     소수점 버림 — complex_area_trade_stats 와 같은 규칙)으로 모은 값. 한 줄 = 신규·갱신·구분 없음 수 · 신규 보증금 목록(만원) ·
--     신고 하나하나 목록.
--     신규와 갱신을 따로 센다 — 갱신은 옛 보증금에서 조금만 올린 값이 섞여 지금 시세보다 낮게 나온다.
--     적재 = crawler/service_public_rent.py 주간 수집(일요일 05:00, 최근 6달).
--   * 창구에는 취소(해제) 표시가 없다. 모든 칸이 같은 신고(12-26 표본 5%)는 진짜 다른 집인지 겹친 신고인지 못 가려 지우지 않는다.
--
-- 보안: anon key 는 프런트 번들에 공개돼 있다 → RLS 켬 · 정책 0 · PUBLIC·anon·authenticated 권한 전부 회수(V073 모양).
--   backend 는 postgres 역할(표 소유자)이라 REVOKE 에 안 걸린다. service_role 에는 SELECT 를 명시해서 준다
--   (Supabase 가 2026-10-30 부터 새 public 표에 service_role 기본 권한을 주지 않음 — s454 확인).
--
-- 공유 DB(mibunyang) 영향: 새 표 1개뿐(기존 표·칸 변화 0). 새 표는 mibunyang 권한 지문에 들어간다 → 적용 뒤 기준선 재승인 요청 의무(아래).
--
-- 적용: SQL Editor 에서 아래 BEGIN~COMMIT 을 통째로 실행. 끝의 자체검사가 하나라도 어긋나면
--   RAISE EXCEPTION → 전부 취소된다. 적용 직전 스키마 덤프 1회(infra.md §DB 백업 — 추가만).
--
-- 적용 뒤 의무: mibunyang 권한 지문 기준선 재승인 요청(infra.md §권한·정책·뷰·함수를 바꾸는 마이그)
--   — 기대 차이 = 새 표 public.complex_area_rent_stats 1 · RLS 켬·정책 0 · PUBLIC·anon·authenticated REVOKE ALL ·
--   service_role SELECT 명시. (시퀀스 없음 — 자연키라 bigserial 을 안 쓴다)
--
-- 순서: 이 표를 읽는 화면·지표가 아직 없다. 서버 코드가 먼저 떠도 전세 받기 잡 하나만 쉬운 말 사유로 failed 이고
--   (창구를 부르기 전에 멈춤) 나머지는 그대로다. 그래도 일요일 05:00 첫 회차 전에 적용하는 것이 좋다.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.complex_area_rent_stats (
  complex_no     varchar(20)  NOT NULL,
  base_month     varchar(6)   NOT NULL,
  area_m2        integer      NOT NULL,
  new_count      integer      NOT NULL,
  renew_count    integer      NOT NULL,
  unknown_count  integer      NOT NULL,
  deposits_new   jsonb        NOT NULL DEFAULT '[]'::jsonb,
  deals          jsonb        NOT NULL DEFAULT '[]'::jsonb,
  recorded_at    timestamptz  NOT NULL DEFAULT now(),
  PRIMARY KEY (complex_no, base_month, area_m2)
);

COMMENT ON TABLE public.complex_area_rent_stats IS
  '면적별 정부 전세 신고(국토부 아파트 전월세 중 월세 0) — 단지·계약 달·전용면적 정수 ㎡ 묶음별 신규·갱신·구분 없음 수와 보증금(만원). 2u 적재(주간 수집). backend(postgres) 전용, RLS 켬·정책 0, PUBLIC·anon·authenticated 권한 0';
COMMENT ON COLUMN public.complex_area_rent_stats.base_month IS '계약 달 YYYYMM';
COMMENT ON COLUMN public.complex_area_rent_stats.area_m2 IS '전용면적 묶음 — 국토부 excluUseAr 의 소수점을 버린 정수 ㎡(84.94 → 84)';
COMMENT ON COLUMN public.complex_area_rent_stats.new_count IS '계약 구분이 「신규」인 전세 신고 수';
COMMENT ON COLUMN public.complex_area_rent_stats.renew_count IS '계약 구분이 「갱신」인 전세 신고 수';
COMMENT ON COLUMN public.complex_area_rent_stats.unknown_count IS '계약 구분이 비어 있는 전세 신고 수 — 신규로 치지 않는다';
COMMENT ON COLUMN public.complex_area_rent_stats.deposits_new IS '신규 전세 보증금 목록(만원, 오름차순) — 여러 달 중위를 신고 단위로 다시 셀 때 쓴다';
COMMENT ON COLUMN public.complex_area_rent_stats.deals IS
  '전세 신고 하나하나 [{"p": 보증금 만원, "d": "YYYY-MM-DD"|null, "f": 층|null, "t": "신규"|"갱신"|null}] 계약일 오름차순';

-- 최근 몇 달을 한 번에 읽는다(base_month ≥ 기준 달)
CREATE INDEX IF NOT EXISTS complex_area_rent_stats_month_idx
  ON public.complex_area_rent_stats (base_month);

-- RLS 켬 + 정책 0 → anon/authenticated 는 0행.
ALTER TABLE public.complex_area_rent_stats ENABLE ROW LEVEL SECURITY;

-- Supabase 는 public 새 표에 기본 권한을 준다 → 전부 회수(service_role 도 한 번 걷어야 아래 「읽기만」이 사실이 된다).
REVOKE ALL ON public.complex_area_rent_stats FROM PUBLIC, anon, authenticated, service_role;
-- service_role 은 읽기만 — 자체검사 ③ 이 통과하도록 명시(머리 주석).
GRANT SELECT ON public.complex_area_rent_stats TO service_role;

-- 자체검사 — 하나라도 어긋나면 전부 취소('public' = PUBLIC 의사 역할)
DO $$
DECLARE
  t   text := 'public.complex_area_rent_stats';
  r   text;
  pv  text;
BEGIN
  -- ① 3역할은 표 권한·칸 SELECT 권한 0
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated'] LOOP
    FOREACH pv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF pg_catalog.has_table_privilege(r, t, pv) THEN
        RAISE EXCEPTION 'complex_area_rent_stats self-check: % has % on %', r, pv, t;
      END IF;
    END LOOP;
    IF pg_catalog.has_any_column_privilege(r, t, 'SELECT') THEN
      RAISE EXCEPTION 'complex_area_rent_stats self-check: % has column SELECT on %', r, t;
    END IF;
  END LOOP;
  -- ② RLS 켬 + 정책 0
  IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = t::pg_catalog.regclass) THEN
    RAISE EXCEPTION 'complex_area_rent_stats self-check: RLS off on %', t;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policy po WHERE po.polrelid = t::pg_catalog.regclass) THEN
    RAISE EXCEPTION 'complex_area_rent_stats self-check: policy exists on %', t;
  END IF;
  -- ③ 반대 방향 실수 방지 — service_role 은 읽을 수 있어야 한다
  IF NOT pg_catalog.has_table_privilege('service_role', t, 'SELECT') THEN
    RAISE EXCEPTION 'complex_area_rent_stats self-check: service_role lacks SELECT on %', t;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- 역방향 (롤백):
-- 이 표를 읽는 코드가 생긴 뒤라면 코드를 먼저 되돌린다. 표를 지우면 값도 사라진다(주간 수집은 최근 6달만 다시 채운다).
-- DROP TABLE IF EXISTS public.complex_area_rent_stats;
-- (그 뒤 mibunyang 권한 지문 기준선 재승인 — 표 1개 사라짐)
