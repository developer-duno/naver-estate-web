-- V078: 정부 새 소식 표 policy_news (세션 582)
--
-- 왜: 부동산 정책·세금·대출 소식을 정부 게시판 일곱 곳에서 매일 찾아 텔레그램으로 알리고 화면 「새 소식」에 보여 준다.
--
-- 무엇:
--   * policy_news — 고른 글의 제목 · 게시일 · 기관 · 원문 주소 · 종류 · 큰 규제인가 · 국토부 공고 번호와 대상지역.
--     글 내용은 담지 않는다(내용 정리는 화면 코드 파일에서 사람이 확인한 것만).
--     적재 = crawler/service_policy_news.py(실행 scripts/run_policy_news.py — 스케줄러 밖). 읽기 = GET /api/news.
--   * id = <판>-<글번호>(예: molit-notice-270963) — 자연키라 시퀀스가 없다.
--   * alerted_at = 텔레그램으로 보낸 때. 비어 있으면 아직 안 보낸 글이다. hidden = 잘못 담긴 글을 손으로 숨기는 칸.
--   * 한 해 약 400줄이라 색인은 게시일 하나면 충분하다(종류 거르기는 색인 없이 읽어도 된다).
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
--   — 기대 차이 = 새 표 public.policy_news 1 · RLS 켬·정책 0 · PUBLIC·anon·authenticated REVOKE ALL ·
--   service_role SELECT 명시. (시퀀스 없음)
--
-- 순서: 이 표 → 첫 회차(run_policy_news.py --days 30, 알림 없음) → 화면. 서버 코드가 먼저 떠도
--   GET /api/news 만 503 이고 나머지는 그대로다.

BEGIN;

SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.policy_news (
  id            text         NOT NULL PRIMARY KEY,
  agency        text         NOT NULL,
  title         text         NOT NULL,
  published_on  date         NOT NULL,
  url           text         NOT NULL,
  kind          text         NOT NULL,
  is_big        boolean      NOT NULL DEFAULT false,
  notice_no     text,
  area          text,
  found_at      timestamptz  NOT NULL DEFAULT now(),
  alerted_at    timestamptz,
  hidden        boolean      NOT NULL DEFAULT false
);

COMMENT ON TABLE public.policy_news IS
  '정부 게시판 일곱 곳에서 고른 부동산 새 소식 — 제목·게시일·기관·원문 주소만. 2u 적재. backend(postgres) 전용, RLS 켬·정책 0, PUBLIC·anon·authenticated 권한 0';
COMMENT ON COLUMN public.policy_news.id IS '<판>-<글번호> — 판 = molit-press·molit-notice·fsc·nts·mois·mofe·fss';
COMMENT ON COLUMN public.policy_news.published_on IS '게시판에 적힌 게시일(한국 날짜)';
COMMENT ON COLUMN public.policy_news.kind IS '규제·대출·세금·임대·공급·거래·정책 중 하나';
COMMENT ON COLUMN public.policy_news.is_big IS '큰 규제 — 받은 회차에 바로 알린다';
COMMENT ON COLUMN public.policy_news.notice_no IS '국토교통부 공고·고시 번호 — 못 읽었거나 공지가 아니면 NULL';
COMMENT ON COLUMN public.policy_news.area IS '공고 대상지역 한 줄(60자 안) — 못 읽었으면 NULL';
COMMENT ON COLUMN public.policy_news.alerted_at IS '텔레그램으로 보낸 때 — NULL 이면 아직 안 보냄. 첫 회차 글은 보내지 않고 찍기만 한다';
COMMENT ON COLUMN public.policy_news.hidden IS '잘못 담긴 글 숨김 — 화면과 알림에서 뺀다';

-- 최신 게시일 먼저 읽는다
CREATE INDEX IF NOT EXISTS policy_news_published_idx
  ON public.policy_news (published_on);

-- RLS 켬 + 정책 0 → anon/authenticated 는 0행.
ALTER TABLE public.policy_news ENABLE ROW LEVEL SECURITY;

-- Supabase 는 public 새 표에 기본 권한을 준다 → 전부 회수(service_role 도 한 번 걷어야 아래 「읽기만」이 사실이 된다).
REVOKE ALL ON public.policy_news FROM PUBLIC, anon, authenticated, service_role;
-- service_role 은 읽기만 — 자체검사 ③ 이 통과하도록 명시(머리 주석).
GRANT SELECT ON public.policy_news TO service_role;

-- 자체검사 — 하나라도 어긋나면 전부 취소('public' = PUBLIC 의사 역할)
DO $$
DECLARE
  t   text := 'public.policy_news';
  r   text;
  pv  text;
BEGIN
  -- ① 3역할은 표 권한·칸 SELECT 권한 0
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated'] LOOP
    FOREACH pv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF pg_catalog.has_table_privilege(r, t, pv) THEN
        RAISE EXCEPTION 'policy_news self-check: % has % on %', r, pv, t;
      END IF;
    END LOOP;
    IF pg_catalog.has_any_column_privilege(r, t, 'SELECT') THEN
      RAISE EXCEPTION 'policy_news self-check: % has column SELECT on %', r, t;
    END IF;
  END LOOP;
  -- ② RLS 켬 + 정책 0
  IF NOT (SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = t::pg_catalog.regclass) THEN
    RAISE EXCEPTION 'policy_news self-check: RLS off on %', t;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policy po WHERE po.polrelid = t::pg_catalog.regclass) THEN
    RAISE EXCEPTION 'policy_news self-check: policy exists on %', t;
  END IF;
  -- ③ 반대 방향 실수 방지 — service_role 은 읽을 수 있어야 한다
  IF NOT pg_catalog.has_table_privilege('service_role', t, 'SELECT') THEN
    RAISE EXCEPTION 'policy_news self-check: service_role lacks SELECT on %', t;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

-- 역방향 (롤백):
-- 이 표를 읽는 코드(GET /api/news·수집 스크립트)를 먼저 되돌린다. 표를 지우면 보낸 표시·숨김도 사라진다
--   (다시 만들고 첫 회차를 돌리면 최근 30일 글은 채워진다).
-- DROP TABLE IF EXISTS public.policy_news;
-- (그 뒤 mibunyang 권한 지문 기준선 재승인 — 표 1개 사라짐)
