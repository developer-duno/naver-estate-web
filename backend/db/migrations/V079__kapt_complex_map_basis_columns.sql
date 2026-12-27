-- V079: kapt_complex_map 에 K-apt 기본정보 다섯 칸 추가 (세션 583, 2026-12-27)
--
-- 왜: 매달 21일 단지 매칭(crawler/service_kapt.py match_kapt_complexes)은 짝마다 정부 K-apt
-- 기본정보(getAphusBassInfoV5)를 이미 부르면서 복도유형·세대수만 저장하고 나머지를 버렸다.
-- 네이버 옛 주소가 닫혀(2026-12-23) 단지 상세가 새로 안 들어오므로, 같은 응답에 있는 정부 자료를
-- 저장한다. 추가 호출 0.
--
-- 칸 ← 응답 칸:
--   builder ← kaptBcompany(시공사) · office_tel ← kaptTel(관리사무소 전화, 원문 그대로)
--   heat_type ← codeHeatNm(난방 방식) · road_address ← doroJuso(도로명 주소)
--   top_floor ← kaptTopFloor(최고층, 1~200 정수만)
--   빈 글자·"-"·"0" 은 NULL 로 저장한다(서비스 함수 basis_extra_columns).
-- 적용 직후에는 전부 NULL 이고, 다음 매칭 회차가 짝마다 채운다. 인덱스는 만들지 않는다(조건으로 안 쓴다).
--
-- 공유 DB(mibunyang) 영향 0:
--   * nullable 칸 추가라 기존 행·기존 쿼리 동작 변화 0.
--   * kapt_complex_map 의 주인은 2u 이고 mibunyang 코드는 이 표를 읽거나 쓰지 않는다.
--   * 표·정책·GRANT 를 바꾸지 않으므로 mibunyang 권한 지문 기준선 재승인 대상이 아니다.
--
-- ⚠ 코드보다 운영 선행 적용 필수 (V034·V058·V068 관례):
-- ORM(db.models.KaptComplexMap)에 매핑된 칸은 KaptComplexMap 을 SELECT 하는 모든 경로의
-- 칸 목록에 들어간다. 운영 DB 에 칸이 없는 채로 새 코드가 뜨면 /kapt 와 공개 단지 화면 재료
-- /public-summary 가 UndefinedColumn 500 이 되고, 짝짓기 회차는 failed 로 끝난다. SQLite CI 는 create_all() 이 칸을 자동으로 만들어 이 누락을 못 잡는다.
-- 배포 순서: ① 본 파일 운영 적용 → ② 코드 머지·재시작.
-- ADD COLUMN IF NOT EXISTS 라 멱등·재실행 안전.
-- 적용: 아래 BEGIN~COMMIT 을 통째로 실행. 다른 거래가 이 표를 오래 쥐고 있으면 5초 뒤 스스로 멈춘다
-- (상한이 없으면 줄을 선 ALTER 뒤로 손님 조회까지 막힌다) — 멈추면 바뀐 것은 0 이니 잠시 뒤 다시.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE kapt_complex_map
  ADD COLUMN IF NOT EXISTS builder TEXT,
  ADD COLUMN IF NOT EXISTS office_tel TEXT,
  ADD COLUMN IF NOT EXISTS heat_type TEXT,
  ADD COLUMN IF NOT EXISTS road_address TEXT,
  ADD COLUMN IF NOT EXISTS top_floor INTEGER;
COMMENT ON COLUMN kapt_complex_map.builder IS 'K-apt 기본정보 시공사(kaptBcompany) — 세션 583';
COMMENT ON COLUMN kapt_complex_map.office_tel IS 'K-apt 기본정보 관리사무소 전화(kaptTel, 원문 그대로) — 세션 583';
COMMENT ON COLUMN kapt_complex_map.heat_type IS 'K-apt 기본정보 난방 방식(codeHeatNm) — 세션 583';
COMMENT ON COLUMN kapt_complex_map.road_address IS 'K-apt 기본정보 도로명 주소(doroJuso) — 세션 583';
COMMENT ON COLUMN kapt_complex_map.top_floor IS 'K-apt 기본정보 최고층(kaptTopFloor, 1~200만) — 세션 583';
NOTIFY pgrst, 'reload schema';
COMMIT;

-- 역방향 (롤백):
-- 순서: 코드 되돌림·재시작 확인 → (필요하면) DROP. 새 코드가 떠 있는 채 칸을 지우면 단지 화면
-- 관리비 조회가 500 이 된다. 칸은 남겨 둬도 옛 코드에 무해하다(옛 코드는 이 칸들을 읽지 않는다).
-- 단 옛 코드가 도는 동안 짝이 바뀌면 다섯 칸에 옛 단지 값이 남는다 → 새 코드를 다시 올리기 전에 비운다:
-- UPDATE kapt_complex_map SET builder=NULL, office_tel=NULL, heat_type=NULL, road_address=NULL, top_floor=NULL;
-- ALTER TABLE kapt_complex_map
--   DROP COLUMN IF EXISTS builder,
--   DROP COLUMN IF EXISTS office_tel,
--   DROP COLUMN IF EXISTS heat_type,
--   DROP COLUMN IF EXISTS road_address,
--   DROP COLUMN IF EXISTS top_floor;
