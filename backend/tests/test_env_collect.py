"""환경 데이터 수집 오케스트레이션 테스트 — emergency / childcare
(air_quality 수집기는 세션604, 범죄 통계 수집기는 세션 473 에 폐지 — 그 시험도 함께 지웠다)

기존 test_env_service.py 는 유틸/API 클래스 단위(haversine, _build_population_map,
find_nearest 등)를 커버하지만, 수집 함수의 **전체 흐름**(외부 API 호출 -> 집계 ->
DB(Infra) 업데이트 -> CrawlJob 기록 -> 폴백)은 0건이었다.

분기별/월별 스케줄 잡이라 깨져도 한참 뒤에야 발견된다(과거 childcare silent failure
선례). 이 테스트는 외부 API 만 모킹하고 DB 업데이트·폴백 경로를 가드해 "조용히 데이터가
안 채워지는" 사고를 차단한다.

검증 메커니즘:
- collect_* 는 인자 없이 내부에서 SessionLocal() 을 호출한다. conftest 가
  sys.modules["db.database"] 를 통째 교체하므로 테스트에서 자동으로 TestSession 을 쓴다.
- collect_* 가 만든 세션은 commit 후 close 되므로, 검증은 db fixture 로 재조회한다
  (옛 test_env_service.py TestUpsertStationBatch 선례 — 세션604 에 대기질과 함께 삭제).
- 외부 API 정적 메서드는 원본 모듈 경로로 patch (함수 내부 lazy import 라도 적용됨).
"""

from datetime import datetime
from unittest.mock import patch

from db.mb_models import Apartment, Infra
from db.models import CrawlJob

# ── 픽스처 헬퍼 (하드코딩 대신 팩토리) ──


def _add_apartment(db, apt_id: str, region: str, gu: str | None = None,
                   lat: float | None = None, lng: float | None = None):
    """테스트용 아파트 단지 + 빈 Infra 행 생성 (collect 가 db.get(Infra) 로 채움)"""
    db.add(Apartment(id=apt_id, name=f"단지{apt_id}", region=region, gu=gu,
                     latitude=lat, longitude=lng))
    db.add(Infra(apartment_id=apt_id))
    db.commit()


# ── collect_emergency_data ──


class TestCollectEmergencyData:
    """응급의료 수집 전체 흐름 — 목록 1회 조회 -> 단지별 근접 매칭 -> Infra 업데이트"""

    def test_정상_수집_infra_업데이트(self, db):
        """목록+근접매칭 성공 시 Infra.emergency_* 채워지고 CrawlJob completed"""
        _add_apartment(db, "APT1", "서울특별시", "강남구", lat=37.5, lng=127.0)

        facilities = [{"name": "A병원", "lat": 37.5, "lng": 127.0, "beds": 10,
                       "level": "권역응급의료센터", "addr": "서울"}]
        nearest = {"count": 1, "nearest_dist": 50.5, "nearest_beds": 10,
                   "nearest_level": "권역응급의료센터"}
        with patch("crawler.emergency_api.EmergencyAPI.get_emergency_list",
                   return_value=facilities), \
             patch("crawler.emergency_api.EmergencyAPI.find_nearest",
                   return_value=nearest):
            from crawler.env_emergency import collect_emergency_data
            collect_emergency_data()

        infra = db.get(Infra, "APT1")
        assert infra.emergency_hospital == 1
        assert infra.emergency_hospital_dist == 50.5
        assert infra.emergency_beds == 10
        assert infra.emergency_level == "권역응급의료센터"

        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "completed"
        assert job.processed_items == 1

    def test_목록_조회_실패_failed_알림(self, db):
        """get_emergency_list -> [] 이면 CrawlJob failed (monitor 알림), Infra 안 건드림.

        전국 목록이 비면 단지 매칭 자체가 불가 = 명백한 장애. '완료(0,0)' 위장 금지
        (세션 280 — childcare silent 가드 패턴을 emergency 에 전파).
        """
        _add_apartment(db, "APT1", "서울특별시", "강남구", lat=37.5, lng=127.0)

        with patch("crawler.emergency_api.EmergencyAPI.get_emergency_list",
                   return_value=[]):
            from crawler.env_emergency import collect_emergency_data
            collect_emergency_data()

        infra = db.get(Infra, "APT1")
        assert infra.emergency_hospital is None  # 안 건드림

        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "failed"
        assert "목록 조회 실패" in job.error_message

    def test_단지별_오류_격리_배치_생존(self, db):
        """find_nearest 가 1단지 성공·1단지 raise -> 성공 1·실패 1 격리, 배치 안 죽음"""
        _add_apartment(db, "APT_OK", "서울특별시", "강남구", lat=37.5, lng=127.0)
        _add_apartment(db, "APT_ERR", "부산광역시", "해운대구", lat=35.1, lng=129.0)

        facilities = [{"name": "A병원", "lat": 37.5, "lng": 127.0, "beds": 10,
                       "level": "권역응급의료센터", "addr": "서울"}]
        ok = {"count": 1, "nearest_dist": 10.0, "nearest_beds": 10, "nearest_level": "x"}
        with patch("crawler.emergency_api.EmergencyAPI.get_emergency_list",
                   return_value=facilities), \
             patch("crawler.emergency_api.EmergencyAPI.find_nearest",
                   side_effect=[ok, RuntimeError("API 오류")]):
            from crawler.env_emergency import collect_emergency_data
            collect_emergency_data()

        # 한 단지 오류가 배치 전체를 죽이지 않고, CrawlJob 은 completed
        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "completed"
        # 성공 1 + 실패 1 = total 2, processed 1
        assert job.processed_items == 1
        assert job.total_items == 2

    def test_Infra_행_없으면_자동_생성(self, db):
        """mibunyang 미수집 단지(Infra 행 부재) → collect 가 Infra 신규 생성 후 emergency_* 채움.

        ⚠ 세션 394 동작 전환 — 이 테스트는 옛 '없으면 skip' 을 정답으로 단언하고
        있었다(세션 282 prefetch 정합 가드). 그 동작은 mibunyang 이 아직 안 훑은 단지를
        영영 못 채워, 같은 세션이 도입하는 전량 순환(전 단지 커버)의 취지를 정면으로
        깎는다. childcare 가 이미 검증한 자동 생성 패턴(env_childcare, 세션 41)으로
        통일하고, 본 테스트도 그에 맞춰 정정한다 (testing.md §결함 박제 테스트 정정).
        prefetch 정합 가드로서의 역할은 그대로 — 'infra_map 에 없을 때 어떻게 되는가'를
        여전히 지나가되, 기대 동작만 skip → 자동 생성으로 바뀐 것이다.
        """
        # Apartment 만 추가, Infra 행은 생성하지 않음 (_add_apartment 안 씀)
        db.add(Apartment(id="APT_NOINFRA", name="단지", region="서울특별시",
                         gu="강남구", latitude=37.5, longitude=127.0))
        db.commit()

        facilities = [{"name": "A병원", "lat": 37.5, "lng": 127.0, "beds": 10,
                       "level": "권역응급의료센터", "addr": "서울"}]
        nearest = {"count": 1, "nearest_dist": 50.5, "nearest_beds": 10,
                   "nearest_level": "권역응급의료센터"}
        with patch("crawler.emergency_api.EmergencyAPI.get_emergency_list",
                   return_value=facilities), \
             patch("crawler.emergency_api.EmergencyAPI.find_nearest",
                   return_value=nearest):
            from crawler.env_emergency import collect_emergency_data
            collect_emergency_data()

        # Infra 행이 없던 단지에 새로 INSERT 되어 값이 채워져야 한다
        infra = db.get(Infra, "APT_NOINFRA")
        assert infra is not None, "Infra 행 부재 단지가 자동 생성되지 않음"
        assert infra.emergency_hospital == 1
        assert infra.emergency_hospital_dist == 50.5

        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "completed"
        assert job.processed_items == 1


# ── collect_emergency_data 목록 덜 받음 = 덮어쓰기 0 (세션 548 · B55) ──


class TestEmergencyPartialListNoOverwrite:
    """진짜 get_emergency_list 를 거쳐(창구 call_api 만 가짜) 덜 받은 회차가 infra 를 안 건드리는지."""

    _OLD = datetime(2026, 11, 2, 3, 0, 0)

    @classmethod
    def _add_with_existing(cls, db):
        db.add(Apartment(id="APT1", name="단지APT1", region="서울특별시", gu="강남구",
                         latitude=37.5, longitude=127.0))
        db.add(Infra(apartment_id="APT1", emergency_hospital=7, emergency_hospital_dist=321.0,
                     emergency_beds=12, emergency_level="지역응급의료센터",
                     emergency_updated_at=cls._OLD))
        db.commit()

    @staticmethod
    def _page(n, start, total):
        items = [{"dutyName": f"병원{i}", "hpid": f"H{i}", "dutyAddr": "서울", "dutyEmclsName": "x",
                  "wgs84Lat": 37.5, "wgs84Lon": 127.0} for i in range(start, start + n)]
        return {"response": {"header": {"resultCode": "00"},
                             "body": {"items": {"item": items}, "totalCount": total}}}

    @staticmethod
    def _run(pages):
        from crawler.emergency_api import EMERGENCY_LIST_URL, EmergencyAPI

        def _call(url, params):
            if url != EMERGENCY_LIST_URL:
                return None  # 병상 op 실패 — 목록은 계속(병상만 None)
            return pages.get(int(params["pageNo"]))

        with patch.object(EmergencyAPI, "call_api", side_effect=_call):
            from crawler.env_emergency import collect_emergency_data
            collect_emergency_data()

    def _assert_untouched(self, db):
        infra = db.get(Infra, "APT1")
        db.refresh(infra)
        assert (infra.emergency_hospital, infra.emergency_hospital_dist) == (7, 321.0)
        assert (infra.emergency_beds, infra.emergency_level) == (12, "지역응급의료센터")
        assert infra.emergency_updated_at == self._OLD

    def test_중간_쪽_실패면_failed_우리말_infra_그대로(self, db):
        self._add_with_existing(db)
        self._run({1: self._page(100, 0, 250), 2: self._page(100, 100, 250), 3: None})

        self._assert_untouched(db)
        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "failed"
        assert job.error_message == "응급의료기관 목록을 끝까지 못 받음 (받은 줄 200 / 전체 250) — 덮어쓰지 않음"

    def test_중간_쪽_오류_봉투도_failed_infra_그대로(self, db):
        self._add_with_existing(db)
        envelope = {"response": {"header": {"resultCode": "22", "resultMsg": "LIMITED"}, "body": {}}}
        self._run({1: self._page(100, 0, 250), 2: envelope})

        self._assert_untouched(db)
        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "failed"
        assert "끝까지 못 받음 (받은 줄 100 / 전체 250)" in job.error_message

    def test_2쪽_body_null_이어도_failed_infra_그대로(self, db):
        """검사관 🟠1 재현 꼴 — 2쪽이 resultCode 00 + body null 이면 옛 판은 total 이 0 으로 덮여 completed + 덮어씀."""
        self._add_with_existing(db)
        page2 = {"response": {"header": {"resultCode": "00"}, "body": None}}
        self._run({1: self._page(100, 0, 300), 2: page2})

        self._assert_untouched(db)
        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "failed"
        assert job.error_message == "응급의료기관 목록을 끝까지 못 받음 (받은 줄 100 / 전체 300) — 덮어쓰지 않음"

    def test_첫_쪽부터_실패면_목록_조회_실패_infra_그대로(self, db):
        self._add_with_existing(db)
        self._run({1: None})

        self._assert_untouched(db)
        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "failed"
        assert "목록 조회 실패" in job.error_message

    def test_다_받으면_평소대로_덮어씀(self, db):
        """양성 대조 — 같은 틀에서 끝까지 받으면 infra 가 새 값으로 바뀐다(가짜 틀이 장식이 아님)."""
        self._add_with_existing(db)
        self._run({1: self._page(100, 0, 150), 2: self._page(50, 100, 150)})

        infra = db.get(Infra, "APT1")
        db.refresh(infra)
        assert infra.emergency_updated_at != self._OLD
        assert infra.emergency_hospital != 7
        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "completed"

# ── collect_emergency_data 배치 순환 + 전량 (세션 394 결함 수정) ──


class TestEmergencyBatchRotation:
    """대상 선정이 "오래된 것 우선"으로 순환하는지 — 세션 394 결함 회귀 가드.

    결함: 선정 쿼리가 ORDER BY 없이 .limit(batch_size) 만 걸어, 매월 1회 배치가 DB 가
    돌려주는 임의(사실상 고정) 순서의 앞쪽 100개만 반복 재갱신했다. prod 실측
    2026-09-05 — 위경도 보유 2,938개 중 496개(16.9%)만 emergency_hospital 이 채워지고
    2,442개(83.1%)는 영구 방치. 이제 emergency_updated_at ASC NULLS FIRST 로
    ①미수집 ②최고령 순 순환한다 (세션 392 childcare/V053 선례와 동일 계열).
    """

    _FACILITIES = [{"name": "A병원", "lat": 37.5, "lng": 127.0, "beds": 10,
                    "level": "권역응급의료센터", "addr": "서울"}]
    _NEAREST = {"count": 1, "nearest_dist": 50.5, "nearest_beds": 10,
                "nearest_level": "권역응급의료센터"}

    @classmethod
    def _run(cls, batch_size, nearest=None):
        """외부 NEMC 를 절대 안 때리는 목킹 실행 (이 파일의 기존 emergency 테스트 답습)"""
        with patch("crawler.emergency_api.EmergencyAPI.get_emergency_list",
                   return_value=cls._FACILITIES), \
             patch("crawler.emergency_api.EmergencyAPI.find_nearest",
                   return_value=nearest if nearest is not None else cls._NEAREST):
            from crawler.env_emergency import collect_emergency_data
            collect_emergency_data(batch_size=batch_size)

    def test_오래된것_우선_선정_최신은_제외(self, db):
        """A(오래됨)·B(Infra 행 없음)·C(최신) 중 batch_size=2 면 B·A 만 선정되고 C 는 제외.

        ⚠ 픽스처는 "두 축이 다른 값"이 되게 설계 (testing.md 답습) — 세 단지의
        emergency_updated_at 을 각각 없음/오래됨/최신 세 갈래로 갈라, 순서를 안 지키면
        반드시 다른 단지가 뽑히도록 만든다. B 는 아예 Infra 행 자체를 안 만들어
        outerjoin 경로(행 부재 = NULL = 최우선)까지 함께 가드한다.

        ⚠⚠ **삽입 순서를 일부러 정답의 역순(C→A→B)으로 둔다.** ORDER BY 없는 SELECT 는
        SQLite 에서 사실상 삽입 순서를 돌려주므로, 정답 순서대로(A→B→C) 넣으면 결함
        코드도 우연히 A·B 를 뽑아 테스트가 통과해 버린다(세션 392 childcare 뮤테이션
        검증 1차에서 실제로 이 함정에 걸렸다). 최신 C 를 맨 앞에 넣어야
        "정렬 없음 = C 가 뽑힘" 으로 갈려 결함이 드러난다.
        """
        old = datetime(2026, 1, 1, 0, 0, 0)
        recent = datetime(2026, 9, 1, 0, 0, 0)

        # C: 방금 받은 단지 — 일부러 **맨 먼저** 삽입 (위 docstring ⚠⚠ 참조).
        # batch_size=2 에 밀려 이번 회차 제외되어야 정상.
        db.add(Apartment(id="APT_C_RECENT", name="최신단지", region="서울특별시",
                         gu="강남구", latitude=37.5, longitude=127.0))
        db.add(Infra(apartment_id="APT_C_RECENT", emergency_hospital=9,
                     emergency_updated_at=recent))
        db.commit()
        # A: 오래 전에 받은 단지 (두 번째 우선)
        db.add(Apartment(id="APT_A_OLD", name="오래된단지", region="서울특별시",
                         gu="강남구", latitude=37.5, longitude=127.0))
        db.add(Infra(apartment_id="APT_A_OLD", emergency_hospital=1,
                     emergency_updated_at=old))
        db.commit()
        # B: Infra 행 자체가 없는 단지 (NULL 취급 = 최우선, outerjoin 이라야 잡힌다)
        db.add(Apartment(id="APT_B_NEVER", name="미수집단지", region="서울특별시",
                         gu="강남구", latitude=37.5, longitude=127.0))
        db.commit()

        self._run(batch_size=2)

        # B(미수집)는 Infra 행이 새로 생기며 채워져야 한다
        infra_b = db.get(Infra, "APT_B_NEVER")
        assert infra_b is not None, "Infra 행 없는 단지가 선정에서 누락됨 (outerjoin 결함)"
        assert infra_b.emergency_hospital == 1
        assert infra_b.emergency_updated_at is not None

        # A(오래됨)도 갱신되어 시각이 앞으로 나아가야 한다
        infra_a = db.get(Infra, "APT_A_OLD")
        db.refresh(infra_a)
        assert infra_a.emergency_updated_at is not None
        assert infra_a.emergency_updated_at > old, "오래된 단지 시각이 안 갱신됨"

        # C(최신)는 batch_size=2 에 밀려 이번 회차엔 손대지 않아야 한다
        infra_c = db.get(Infra, "APT_C_RECENT")
        db.refresh(infra_c)
        assert infra_c.emergency_hospital == 9, "최신 단지가 재갱신됨 (순환 안 됨)"
        assert infra_c.emergency_updated_at == recent

        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "completed"
        assert job.processed_items == 2

    def test_수집시_순환키_갱신(self, db):
        """수집된 단지는 emergency_updated_at 이 찍혀야 한다 — 안 찍히면 순환 자체가 무효.

        이 시각이 NULL 로 남으면 다음 회차에도 같은 단지가 NULLS FIRST 최우선으로
        되돌아와 결함이 그대로 재현된다 (순서만 고치고 기록을 빠뜨리는 실수 가드).
        """
        _add_apartment(db, "APT1", "서울특별시", "강남구", lat=37.5, lng=127.0)

        self._run(batch_size=2)

        infra = db.get(Infra, "APT1")
        db.refresh(infra)
        assert infra.emergency_hospital == 1
        assert infra.emergency_updated_at is not None, "순환 키 미기록 — 순환 성립 안 함"

    def test_매칭0건도_순환키_갱신(self, db):
        """반경 내 응급의료기관 0개(외딴 단지)도 정상 수집이므로 시각을 찍는다.

        안 찍으면 그 단지가 매 회차 NULLS FIRST 최우선으로 되돌아와 배치가 그 자리에서
        막히고, 뒤 단지들이 영영 순번을 못 받는다 (결함의 국소 재현).
        """
        _add_apartment(db, "APT_ZERO", "서울특별시", "강남구", lat=37.5, lng=127.0)

        empty_nearest = {"count": 0, "nearest_dist": None, "nearest_beds": 0,
                         "nearest_level": ""}
        self._run(batch_size=2, nearest=empty_nearest)

        infra = db.get(Infra, "APT_ZERO")
        db.refresh(infra)
        assert infra.emergency_hospital == 0
        assert infra.emergency_updated_at is not None


class TestEmergencyFullBatch:
    """batch_size=0 = 전량(무제한) + 중간 저장 — 세션 394 전환 회귀 가드.

    배경: 배치 100 은 전 단지(위경도 보유 2,938개) 한 바퀴에 30개월이 걸려 실익이
    없었다. 이 수집기는 전국 기관목록을 **1회** 받고 단지별 처리는 find_nearest(순수
    로컬 거리계산)뿐이라, 배치 크기가 외부 API 호출 수와 전혀 무관하다 — 전량이어도
    NEMC 호출은 여전히 1회이므로 비용 증가 없이 커버리지만 100% 로 올라간다.
    """

    @staticmethod
    def _add_three_apartments(db):
        """단지 3개 — 시군구 2개로 갈라 둔다.

        ⚠ "단지 수(3)"와 "시군구 수(2)"를 다른 값으로 둔다 (testing.md 답습) —
        1:1 이면 두 축을 뒤바꿔 세도 숫자가 같아 결함이 안 드러난다.
        """
        _add_apartment(db, "APT_A", "서울특별시", "강남구", lat=37.5, lng=127.0)
        _add_apartment(db, "APT_B", "서울특별시", "강남구", lat=37.51, lng=127.01)
        _add_apartment(db, "APT_C", "서울특별시", "서초구", lat=37.49, lng=127.02)

    # 옛 고정 배치 크기 — 전량 가드의 픽스처 규모를 이 값 위로 잡아야 뮤테이션이 잡힌다.
    _OLD_FIXED_BATCH = 100

    @classmethod
    def _add_many_apartments(cls, db, n):
        """단지 n개 — 옛 배치 상한(100)보다 많이 만들어야 "전량"이 검증된다.

        ⚠ 픽스처 규모가 옛 상한 이하(예: 3개)면 limit(100) 을 되살리는 뮤테이션에서도
        3개가 그대로 다 잡혀 테스트가 통과해 버린다 — 실제로 1차 시도에서 이 함정에
        걸렸다(세션 394). 상한을 **넘는** 규모라야 "limit 이 걸렸는지"가 결과 수로 갈린다.
        """
        for i in range(n):
            _add_apartment(db, f"APT_{i:04d}", "서울특별시", "강남구",
                           lat=37.5 + i * 0.0001, lng=127.0)

    def test_batch_size_0_이면_전량_수집(self, db):
        """batch_size=0 = limit 미적용 → 옛 상한(100)을 넘는 단지도 전부 수집.

        같은 픽스처에 양수 batch_size 를 주면 그만큼만 잡히는 것과 대비된다
        (아래 test_batch_size_양수면_limit_유지) — 두 축의 값을 갈라
        "limit 이 정말 안 걸렸는지"를 결과 수로 판별한다.
        """
        total = self._OLD_FIXED_BATCH + 5
        self._add_many_apartments(db, total)

        TestEmergencyBatchRotation._run(batch_size=0)

        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.status == "completed"
        assert job.processed_items == total, (
            f"전량인데 {job.processed_items}건만 수집됨 (limit 이 걸렸다)"
        )

    def test_기본값이_전량(self, db):
        """인자 없이 호출(스케줄러 기본값 경로)해도 전량이어야 한다.

        scheduler 의 EMERGENCY_BATCH_SIZE 기본값과 함수 시그니처 기본값이 갈리면
        "코드는 전량인데 운영은 100" 같은 조용한 드리프트가 난다 — 시그니처 쪽 가드.
        """
        total = self._OLD_FIXED_BATCH + 5
        self._add_many_apartments(db, total)

        with patch("crawler.emergency_api.EmergencyAPI.get_emergency_list",
                   return_value=TestEmergencyBatchRotation._FACILITIES), \
             patch("crawler.emergency_api.EmergencyAPI.find_nearest",
                   return_value=TestEmergencyBatchRotation._NEAREST):
            from crawler.env_emergency import collect_emergency_data
            collect_emergency_data()  # 인자 없음 = 기본값

        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.processed_items == total, "기본값이 전량이 아님 (시그니처 드리프트)"

    def test_batch_size_양수면_limit_유지(self, db):
        """부분 배치로 되돌릴 수 있어야 한다 — 양수면 그 수만큼만 선정.

        운영 사정으로 배치를 다시 줄이는 길이 살아 있는지 가드(전량 전환이
        limit 코드 자체를 없앤 게 아님을 확인).
        """
        self._add_three_apartments(db)

        TestEmergencyBatchRotation._run(batch_size=2)

        job = db.query(CrawlJob).filter_by(job_type="emergency").one()
        assert job.processed_items == 2, "양수 batch_size 인데 limit 이 안 걸림"

    def test_중간_저장으로_부분_성과_보존(self, db):
        """루프 도중 배치가 통째로 죽어도, 중간 저장 시점까지의 성과는 남는다.

        전량 전환으로 1회 실행 길이가 30배 가까이 늘면서 유실 창도 그만큼 커졌다.
        마지막 단일 commit 만 두면 도중 사망(DB 다운·프로세스 종료) 시 그 달 성과가
        통째 증발한다(월 1회 잡이라 피해 = 한 달 지연).

        재현: 단지별 예외는 루프 안에서 격리되므로(failed+=1) 배치를 죽이지 못한다.
        실제 사망 경로는 outer except → _fail_job(db.rollback()) 이므로, 루프가 마지막
        단지를 처리하는 순간 세션을 통째로 죽여 그 경로를 지난다. 중간 저장이 없으면
        rollback 이 앞 단지들의 미저장 변경을 통째로 되돌린다.

        ⚠ 뮤테이션 검증 완료 (세션 394): env_emergency 의 루프 내 중간 commit 을
        제거하면 이 테스트가 실제로 FAIL 한다 (앞 두 단지가 미저장 상태로 rollback 돼
        emergency_hospital 이 None 으로 남는다).

        ⚠ 사망 트리거를 "commit 호출 N회째"로 잡으면 안 된다 — 중간 저장을 제거한
        뮤테이션에서는 commit 총 횟수 자체가 줄어 임계값에 도달하지 못하고, 예외가
        아예 안 나서 "정상 실행"으로 통과해 버린다(1차 시도에서 실제로 이 함정에
        걸렸다). 그래서 트리거를 **find_nearest 가 마지막 단지를 처리하는 시점**
        (중간 저장 유무와 무관하게 항상 도달)으로 잡고, 그 순간 세션을 깨뜨린다.
        """
        import crawler.env_emergency as mod

        self._add_three_apartments(db)
        # 단지 1개마다 저장 — 앞 단지 성과가 사망 전에 확정된다
        monkey_original = mod._COMMIT_EVERY
        mod._COMMIT_EVERY = 1
        try:
            captured = {}

            from db.database import SessionLocal as _SL

            def _patched_sessionlocal(*args, **kwargs):
                session = _SL(*args, **kwargs)
                captured["session"] = session
                return session

            seen = {"n": 0}

            def _find_nearest(lat, lng, facilities):
                seen["n"] += 1
                # 3번째(마지막) 단지 차례에 세션을 깨뜨려 배치를 통째로 죽인다.
                # 앞 두 단지는 이미 루프를 지났으므로, 중간 저장이 있으면 살아남고
                # 없으면 _fail_job 의 rollback 에 함께 쓸려간다 — 이 갈림이 곧 가드다.
                if seen["n"] == 3:
                    def _boom():
                        raise RuntimeError("DB 연결 끊김 (중간 저장 이후 사망 시뮬)")
                    captured["session"].commit = _boom
                return dict(TestEmergencyBatchRotation._NEAREST)

            with patch("crawler.env_emergency.SessionLocal",
                       side_effect=_patched_sessionlocal), \
                 patch("crawler.emergency_api.EmergencyAPI.get_emergency_list",
                       return_value=TestEmergencyBatchRotation._FACILITIES), \
                 patch("crawler.emergency_api.EmergencyAPI.find_nearest",
                       side_effect=_find_nearest):
                from crawler.env_emergency import collect_emergency_data
                collect_emergency_data(batch_size=0)
        finally:
            mod._COMMIT_EVERY = monkey_original

        # 죽기 전 중간 저장된 단지는 DB 에 남아 있어야 한다
        saved = []
        for apt_id in ("APT_A", "APT_B", "APT_C"):
            infra = db.get(Infra, apt_id)
            if infra is None:
                continue
            db.refresh(infra)
            if infra.emergency_hospital == 1:
                saved.append(apt_id)
        assert saved, "중간 저장 부재 — 도중 사망 시 그 달 성과가 통째로 증발한다"


# ── collect_childcare_data ──


class TestCollectChildcareData:
    """어린이집 수집 전체 흐름 — 시군구 코드 해석 -> 030 1회 -> 반경 매칭 -> Infra 업데이트.

    과거 4개월 silent failure(stcode 빈 문자열 ERROR-100) 선례가 있어, "조용히 매칭
    0건"을 잡는 가드(collected_with_matches == 0 and gu_cache > 0)를 핵심으로 검증한다.
    """

    def test_정상_수집_infra_업데이트(self, db):
        """030 성공 + 반경 매칭 >0 시 Infra.childcare_* 채워지고 CrawlJob completed"""
        _add_apartment(db, "APT1", "서울특별시", "강남구", lat=37.5, lng=127.0)

        facilities = [{"name": "행복어린이집", "lat": 37.5, "lng": 127.0}]
        nearest = {"count": 2, "nearest_dist": 120.0, "nearest_name": "행복어린이집",
                   "nearest_capacity": 50, "nearest_type": "국공립",
                   "nearest_teachers": 8}
        with patch("crawler.childcare_api.resolve_sigungu_code", return_value="11680"), \
             patch("crawler.childcare_api.ChildcareAPI.get_childcare_list",
                   return_value=facilities), \
             patch("crawler.childcare_api.ChildcareAPI.find_nearest",
                   return_value=nearest):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data()

        infra = db.get(Infra, "APT1")
        assert infra.childcare_count == 2
        assert infra.childcare_nearest_dist == 120.0
        assert infra.childcare_nearest_name == "행복어린이집"
        assert infra.childcare_nearest_capacity == 50

        job = db.query(CrawlJob).filter_by(job_type="childcare").one()
        assert job.status == "completed"
        assert job.processed_items == 1

    def test_매칭_0건_silent_failure_감지(self, db):
        """시군구 조회는 1건 이상인데 반경 1km 안 매칭이 전무하면 CrawlJob failed 로 알린다"""
        _add_apartment(db, "APT1", "서울특별시", "강남구", lat=37.5, lng=127.0)

        # 시설 1곳(부산 근처 — 반경 밖) -> find_nearest(진짜)가 count=0 -> collected=1, with_matches=0
        far = [{"name": "먼곳", "lat": 35.0, "lng": 129.0, "capacity": 10, "current": 5,
                "type_name": "민간", "teachers": 2, "status": "정상"}]
        with patch("crawler.childcare_api.resolve_sigungu_code", return_value="11680"), \
             patch("crawler.childcare_api.ChildcareAPI.get_childcare_list",
                   return_value=far):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data()

        # silent failure 가드: with_matches==0 and gu_cache>0 -> failed (collected==0 으로 좁히면 completed 로 샌다)
        job = db.query(CrawlJob).filter_by(job_type="childcare").one()
        assert job.status == "failed"
        assert "매칭 0건" in job.error_message
        assert "collected=1" in job.error_message

    def test_창구_전부_0건이면_failed(self, db):
        """시군구 조회가 0건(창구 빈 응답)뿐이면 값을 덮지 않고 CrawlJob failed 로 알린다"""
        _add_apartment(db, "APT1", "서울특별시", "강남구", lat=37.5, lng=127.0)

        with patch("crawler.childcare_api.resolve_sigungu_code", return_value="11680"), \
             patch("crawler.childcare_api.ChildcareAPI.get_childcare_list",
                   return_value=[]):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data()

        job = db.query(CrawlJob).filter_by(job_type="childcare").one()
        assert job.status == "failed"
        assert "매칭 0건" in job.error_message
        assert "API empty 1개" in job.error_message
        assert "collected=0" in job.error_message

    def test_시군구_코드_매핑_없으면_실패_카운트(self, db):
        """resolve_sigungu_code -> None 이면 그 단지는 failed, API 호출 안 함"""
        _add_apartment(db, "APT1", "서울특별시", "강남구", lat=37.5, lng=127.0)

        with patch("crawler.childcare_api.resolve_sigungu_code", return_value=None), \
             patch("crawler.childcare_api.ChildcareAPI.get_childcare_list") as mock_list:
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data()

        # 코드 매핑 실패 -> get_childcare_list 호출 0 (gu_cache 비어 있음)
        mock_list.assert_not_called()
        infra = db.get(Infra, "APT1")
        assert infra.childcare_count is None  # 안 건드림

    def test_CPMS_치명적_에러_배치_중단(self, db):
        """get_childcare_list 가 ChildcareAPIError(쿼터/인증) -> 배치 중단 + CrawlJob failed.

        이 파일 재작성의 핵심 안전장치(치명적 에러는 silent 폴백 없이 즉시 알림). 안쪽 raise +
        per-apt raise + 바깥 except _fail_job 사슬을 한 번에 가드한다.
        """
        from crawler.childcare_api import ChildcareAPIError
        _add_apartment(db, "APT1", "서울특별시", "강남구", lat=37.5, lng=127.0)

        with patch("crawler.childcare_api.resolve_sigungu_code", return_value="11680"), \
             patch("crawler.childcare_api.ChildcareAPI.get_childcare_list",
                   side_effect=ChildcareAPIError("CPMS 일일 쿼터 초과")):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data()

        # 치명적 에러는 CSV 폴백 없이 job failed 로 알린다
        job = db.query(CrawlJob).filter_by(job_type="childcare").one()
        assert job.status == "failed"
        assert "CPMS 치명적 에러" in job.error_message

    def test_Infra_행_없으면_자동_생성(self, db):
        """mibunyang 미수집 단지(Infra 행 부재) → collect 가 Infra 신규 생성 후 childcare_* 채움"""
        # _add_apartment 와 달리 Infra 행을 만들지 않음 (자동 생성 경로 트리거)
        db.add(Apartment(id="APT_NEW", name="신규단지", region="서울특별시", gu="강남구",
                         latitude=37.5, longitude=127.0))
        db.commit()

        nearest = {"count": 1, "nearest_dist": 80.0, "nearest_name": "새싹어린이집",
                   "nearest_capacity": 30, "nearest_type": "민간",
                   "nearest_teachers": 5}
        with patch("crawler.childcare_api.resolve_sigungu_code", return_value="11680"), \
             patch("crawler.childcare_api.ChildcareAPI.get_childcare_list",
                   return_value=[{"name": "새싹어린이집"}]), \
             patch("crawler.childcare_api.ChildcareAPI.find_nearest",
                   return_value=nearest):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data()

        # Infra 행이 없던 단지에 새로 INSERT 되어 값이 채워져야 한다
        infra = db.get(Infra, "APT_NEW")
        assert infra is not None
        assert infra.childcare_count == 1
        assert infra.childcare_nearest_name == "새싹어린이집"


# ── collect_childcare_data 배치 순환 (세션 392 결함 수정) ──


class TestChildcareBatchRotation:
    """대상 선정이 "오래된 것 우선"으로 순환하는지 — 세션 392 결함 회귀 가드.

    결함: 선정 쿼리가 ORDER BY 없이 .limit(batch_size) 만 걸어, 매월 1회 배치가 DB 가
    돌려주는 임의(사실상 고정) 순서의 앞쪽만 반복 재갱신했다. prod 실측 2026-09-05 —
    위경도 보유 2,938개 중 901개(30.7%)가 childcare_count 를 한 번도 못 받고 5개월간
    NULL 방치. 이제 childcare_updated_at ASC NULLS FIRST 로 ①미수집 ②최고령 순 순환.
    """

    @staticmethod
    def _run_collect():
        """외부 CPMS 를 절대 안 때리는 목킹 실행 (이 파일의 기존 childcare 테스트 답습).

        resolve_sigungu_code·get_childcare_list·find_nearest 3개를 원본 모듈 경로로
        patch — 함수 내부 lazy import 라도 적용된다(파일 상단 docstring 참조).
        """
        nearest = {"count": 1, "nearest_dist": 100.0, "nearest_name": "테스트어린이집",
                   "nearest_capacity": 40, "nearest_type": "민간", "nearest_teachers": 6}
        with patch("crawler.childcare_api.resolve_sigungu_code", return_value="11680"), \
             patch("crawler.childcare_api.ChildcareAPI.get_childcare_list",
                   return_value=[{"name": "테스트어린이집"}]), \
             patch("crawler.childcare_api.ChildcareAPI.find_nearest",
                   return_value=nearest):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data(batch_size=2)

    def test_오래된것_우선_선정_최신은_제외(self, db):
        """A(오래됨)·B(Infra 행 없음)·C(최신) 중 batch_size=2 면 B·A 만 선정되고 C 는 제외.

        ⚠ 픽스처는 "두 축이 다른 값"이 되게 설계 (testing.md 답습) — 세 단지의
        childcare_updated_at 을 각각 없음/오래됨/최신 세 갈래로 갈라, 순서를 안 지키면
        반드시 다른 단지가 뽑히도록 만든다. B 는 아예 Infra 행 자체를 안 만들어
        outerjoin 경로(행 부재 = NULL = 최우선)까지 함께 가드한다.

        ⚠⚠ **삽입 순서를 일부러 정답의 역순(C→A→B)으로 둔다.** ORDER BY 없는 SELECT 는
        SQLite 에서 사실상 삽입 순서를 돌려주므로, 정답 순서대로(A→B→C) 넣으면 결함
        코드도 우연히 A·B 를 뽑아 테스트가 통과해 버린다(뮤테이션 검증 1차에서 실제로
        이 함정에 걸렸다 — 세션 392). 최신 C 를 맨 앞에 넣어야 "정렬 없음 = C 가 뽑힘"
        으로 갈려 결함이 드러난다.
        """
        old = datetime(2026, 1, 1, 0, 0, 0)
        recent = datetime(2026, 9, 1, 0, 0, 0)

        # C: 방금 받은 단지 — 일부러 **맨 먼저** 삽입 (위 docstring ⚠⚠ 참조).
        # batch_size=2 에 밀려 이번 회차 제외되어야 정상.
        db.add(Apartment(id="APT_C_RECENT", name="최신단지", region="서울특별시",
                         gu="강남구", latitude=37.5, longitude=127.0))
        db.add(Infra(apartment_id="APT_C_RECENT", childcare_count=9,
                     childcare_updated_at=recent))
        db.commit()
        # A: 오래 전에 받은 단지 (두 번째 우선)
        db.add(Apartment(id="APT_A_OLD", name="오래된단지", region="서울특별시",
                         gu="강남구", latitude=37.5, longitude=127.0))
        db.add(Infra(apartment_id="APT_A_OLD", childcare_count=1,
                     childcare_updated_at=old))
        db.commit()
        # B: Infra 행 자체가 없는 단지 (NULL 취급 = 최우선, outerjoin 이라야 잡힌다)
        db.add(Apartment(id="APT_B_NEVER", name="미수집단지", region="서울특별시",
                         gu="강남구", latitude=37.5, longitude=127.0))
        db.commit()

        self._run_collect()

        # B(미수집)는 Infra 행이 새로 생기며 채워져야 한다
        infra_b = db.get(Infra, "APT_B_NEVER")
        assert infra_b is not None, "Infra 행 없는 단지가 선정에서 누락됨 (outerjoin 결함)"
        assert infra_b.childcare_count == 1
        assert infra_b.childcare_updated_at is not None

        # A(오래됨)도 갱신되어 시각이 앞으로 나아가야 한다
        infra_a = db.get(Infra, "APT_A_OLD")
        db.refresh(infra_a)
        assert infra_a.childcare_updated_at is not None
        assert infra_a.childcare_updated_at > old, "오래된 단지 시각이 안 갱신됨"

        # C(최신)는 batch_size=2 에 밀려 이번 회차엔 손대지 않아야 한다
        infra_c = db.get(Infra, "APT_C_RECENT")
        db.refresh(infra_c)
        assert infra_c.childcare_count == 9, "최신 단지가 재갱신됨 (순환 안 됨)"
        assert infra_c.childcare_updated_at == recent

        job = db.query(CrawlJob).filter_by(job_type="childcare").one()
        assert job.status == "completed"
        assert job.processed_items == 2

    def test_수집시_순환키_갱신(self, db):
        """수집된 단지는 childcare_updated_at 이 찍혀야 한다 — 안 찍히면 순환 자체가 무효.

        이 시각이 NULL 로 남으면 다음 회차에도 같은 단지가 NULLS FIRST 최우선으로
        되돌아와 결함이 그대로 재현된다 (순서만 고치고 기록을 빠뜨리는 실수 가드).
        """
        _add_apartment(db, "APT1", "서울특별시", "강남구", lat=37.5, lng=127.0)

        self._run_collect()

        infra = db.get(Infra, "APT1")
        db.refresh(infra)
        assert infra.childcare_count == 1
        assert infra.childcare_updated_at is not None, "순환 키 미기록 — 순환 성립 안 함"

    def test_매칭0건도_순환키_갱신(self, db):
        """반경 내 어린이집 0개(시골 단지)도 정상 수집이므로 시각을 찍는다.

        안 찍으면 그 단지가 매 회차 NULLS FIRST 최우선으로 되돌아와 배치가 그 자리에서
        막히고, 뒤 단지들이 영영 순번을 못 받는다 (결함의 국소 재현).
        """
        _add_apartment(db, "APT_ZERO", "서울특별시", "강남구", lat=37.5, lng=127.0)

        empty_nearest = {"count": 0, "nearest_dist": None, "nearest_name": "",
                         "nearest_capacity": 0, "nearest_type": "", "nearest_teachers": 0}
        with patch("crawler.childcare_api.resolve_sigungu_code", return_value="11680"), \
             patch("crawler.childcare_api.ChildcareAPI.get_childcare_list",
                   return_value=[{"name": "멀리있는집"}]), \
             patch("crawler.childcare_api.ChildcareAPI.find_nearest",
                   return_value=empty_nearest):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data(batch_size=2)

        infra = db.get(Infra, "APT_ZERO")
        db.refresh(infra)
        assert infra.childcare_count == 0
        assert infra.childcare_updated_at is not None


# ── collect_childcare_data 전량 배치 (세션 393) ──


class TestChildcareFullBatch:
    """batch_size=0 = 전량(무제한) + 중간 저장 — 세션 393 전환 회귀 가드.

    배경: 배치 100 은 전 단지(위경도 보유 2,938개) 한 바퀴에 30개월이 걸려 실익이
    없었다. 이 수집기는 시군구당 1콜 + 런 내 캐시 재사용이라 전량이어도 호출 상한이
    (region,gu) 조합 수 = 248콜(2026-09-05 prod 실측)뿐이라, CPMS 일 1,000콜 공유
    쿼터 안에서 전량 전환이 가능했다(사장님 결정 2026-09-05).
    """

    @staticmethod
    def _add_three_apartments(db):
        """단지 3개 — 시군구 2개로 갈라 캐시 재사용 경로까지 함께 지난다.

        ⚠ "단지 수(3)"와 "시군구 수(2)"를 다른 값으로 둔다 (testing.md 답습) —
        1:1 이면 두 축을 뒤바꿔 세도 숫자가 같아 결함이 안 드러난다.
        """
        _add_apartment(db, "APT_A", "서울특별시", "강남구", lat=37.5, lng=127.0)
        _add_apartment(db, "APT_B", "서울특별시", "강남구", lat=37.51, lng=127.01)
        _add_apartment(db, "APT_C", "서울특별시", "서초구", lat=37.49, lng=127.02)

    @staticmethod
    def _run(batch_size):
        nearest = {"count": 1, "nearest_dist": 100.0, "nearest_name": "테스트어린이집",
                   "nearest_capacity": 40, "nearest_type": "민간", "nearest_teachers": 6}
        with patch("crawler.childcare_api.resolve_sigungu_code",
                   side_effect=lambda region, gu: "11680" if gu == "강남구" else "11650"), \
             patch("crawler.childcare_api.ChildcareAPI.get_childcare_list",
                   return_value=[{"name": "테스트어린이집"}]), \
             patch("crawler.childcare_api.ChildcareAPI.find_nearest",
                   return_value=nearest):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data(batch_size=batch_size)

    def test_batch_size_0_이면_전량_수집(self, db):
        """batch_size=0 = limit 미적용 → 단지 3개 전부 수집.

        같은 픽스처에 batch_size=2 를 주면 2개만 잡히는 것과 대비된다
        (아래 test_batch_size_양수면_limit_유지) — 두 축의 값을 갈라
        "limit 이 정말 안 걸렸는지"를 결과 수로 판별한다.
        """
        self._add_three_apartments(db)

        self._run(batch_size=0)

        job = db.query(CrawlJob).filter_by(job_type="childcare").one()
        assert job.status == "completed"
        assert job.processed_items == 3, "전량인데 일부만 수집됨 (limit 이 걸렸다)"
        for apt_id in ("APT_A", "APT_B", "APT_C"):
            infra = db.get(Infra, apt_id)
            db.refresh(infra)
            assert infra.childcare_count == 1, f"{apt_id} 미수집"

    def test_batch_size_양수면_limit_유지(self, db):
        """부분 배치로 되돌릴 수 있어야 한다 — 양수면 그 수만큼만 선정.

        쿼터 사정으로 배치를 다시 줄이는 길이 살아 있는지 가드(전량 전환이
        limit 코드 자체를 없앤 게 아님을 확인).
        """
        self._add_three_apartments(db)

        self._run(batch_size=2)

        job = db.query(CrawlJob).filter_by(job_type="childcare").one()
        assert job.processed_items == 2, "양수 batch_size 인데 limit 이 안 걸림"

    def test_중간_저장으로_부분_성과_보존(self, db):
        """루프 도중 ChildcareAPIError 로 죽어도, 중간 저장 시점까지의 성과는 남는다.

        전량 전환으로 1회 실행이 2분 → 15~30분이 되면서 유실 창이 15배 커졌다.
        마지막 단일 commit 만 두면 도중 사망 시 그 달 성과가 통째 증발한다
        (월 1회 잡이라 피해 = 한 달 지연).

        ⚠ 뮤테이션 검증 완료 (세션 393): env_childcare 의 루프 내 중간 commit 을
        제거하면 이 테스트가 실제로 FAIL 한다 (_fail_job 의 db.rollback() 이 미저장
        변경을 통째로 되돌려 APT_A 의 childcare_count 가 None 으로 남는다).
        """
        import crawler.env_childcare as mod
        from crawler.childcare_api import ChildcareAPIError

        self._add_three_apartments(db)
        # 단지 1개마다 저장 — 첫 단지 성과가 두 번째 단지의 사망 전에 확정된다
        monkey_original = mod._COMMIT_EVERY
        mod._COMMIT_EVERY = 1
        try:
            nearest = {"count": 1, "nearest_dist": 100.0, "nearest_name": "테스트어린이집",
                       "nearest_capacity": 40, "nearest_type": "민간", "nearest_teachers": 6}
            # 강남구(첫 시군구)는 정상 응답, 서초구 조회에서 치명적 에러 → 배치 중단
            def _list_side_effect(code):
                if code == "11650":
                    raise ChildcareAPIError("CPMS 일일 쿼터 초과")
                return [{"name": "테스트어린이집"}]

            with patch("crawler.childcare_api.resolve_sigungu_code",
                       side_effect=lambda region, gu: "11680" if gu == "강남구" else "11650"), \
                 patch("crawler.childcare_api.ChildcareAPI.get_childcare_list",
                       side_effect=_list_side_effect), \
                 patch("crawler.childcare_api.ChildcareAPI.find_nearest",
                       return_value=nearest):
                from crawler.env_childcare import collect_childcare_data
                collect_childcare_data(batch_size=0)
        finally:
            mod._COMMIT_EVERY = monkey_original

        # 잡 자체는 실패로 알린다 (치명적 에러는 조용히 삼키지 않는다)
        job = db.query(CrawlJob).filter_by(job_type="childcare").one()
        assert job.status == "failed"
        assert "CPMS 치명적 에러" in job.error_message

        # 그러나 죽기 전 저장된 강남구 단지는 DB 에 남아 있어야 한다
        saved = []
        for apt_id in ("APT_A", "APT_B"):
            infra = db.get(Infra, apt_id)
            db.refresh(infra)
            if infra.childcare_count == 1:
                saved.append(apt_id)
        assert saved, "중간 저장 부재 — 도중 사망 시 그 달 성과가 통째로 증발한다"
        # 서초구 단지는 조회 자체가 실패했으므로 미수집이 정상
        infra_c = db.get(Infra, "APT_C")
        db.refresh(infra_c)
        assert infra_c.childcare_count is None


# ── 날짜 건너뛰기 재도입 소스 가드 (세션 422) ──
# 옛 TestCollectAirQuality 안에 있던 소스 검사를 대기질 수집기 삭제(세션604) 뒤에도 남긴다 —
# 어린이집·공통 헬퍼에 요일·날짜로 건너뛰는 분기가 다시 들어오면 여기서 잡힌다.


def test_환경수집_모듈에_날짜_건너뛰기_흔적_없음():
    """env_childcare·env_common 소스에 요일 판정(_is_skip_day·weekday(·date.today()) 이 없다"""
    import inspect

    import crawler.env_childcare as env_childcare
    import crawler.env_common as env_common

    for mod in (env_childcare, env_common):
        src = inspect.getsource(mod)
        for needle in ("_is_skip_day", "weekday(", "date.today("):
            assert needle not in src, f"{mod.__name__} 에 날짜 건너뛰기 흔적: {needle}"


# ── 창구 0건 시군구는 값을 덮지 않는다 + 짝 코드 합치기 (세션 542 · B55) ──

_OLD_CC_TIME = datetime(2026, 11, 1, 0, 0, 0)


def _add_apt_with_childcare(db, apt_id, region, gu, lat, lng, count=5):
    """옛 어린이집 값이 이미 들어 있는 단지 (팩토리) — 덮였는지 가르는 기준값"""
    db.add(Apartment(id=apt_id, name=f"단지{apt_id}", region=region, gu=gu, latitude=lat, longitude=lng))
    db.add(Infra(apartment_id=apt_id, childcare_count=count, childcare_nearest_name="옛어린이집",
                 childcare_updated_at=_OLD_CC_TIME))
    db.commit()


def _cc(name, lat, lng):
    return {"name": name, "lat": lat, "lng": lng, "capacity": 30, "type_name": "민간", "teachers": 4}


class TestChildcareZeroGuard:
    """광주 서구(29140 → 짝 12240)·서울 강남(11680, 짝 없음) 두 단지로 흐름 전체를 본다.

    resolve·find_nearest·짝 표는 진짜, 창구(get_childcare_list)만 코드별 가짜.
    강남은 늘 정상이라 잡이 silent failure 가드로 빠지지 않고, 실패 수 =
    total_items - processed_items 로 「덮지 않은 단지」를 센다.
    """

    SEOUL_OK = {"11680": [_cc("강남어린이집", 37.5005, 127.0005)]}

    def _run(self, db, data, errors=None):
        _add_apt_with_childcare(db, "APT_GJ", "광주", "서구", 35.152, 126.89)
        _add_apt_with_childcare(db, "APT_SEOUL", "서울", "강남구", 37.5, 127.0, count=1)
        called = []

        def _list(code):
            called.append(code)
            if errors and code in errors:
                raise errors[code]
            return data.get(code, [])

        with patch("crawler.childcare_api.ChildcareAPI.get_childcare_list", side_effect=_list):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data()
        infra = db.get(Infra, "APT_GJ")
        db.refresh(infra)
        job = db.query(CrawlJob).filter_by(job_type="childcare").one()
        return infra, job, called

    def test_둘_다_0건이면_옛_값과_갱신시각_그대로_실패로_센다(self, db, caplog):
        """③ 29140·12240 둘 다 0건 → 광주 단지 childcare_* · 갱신 시각 그대로 + 실패 1"""
        with caplog.at_level("WARNING"):
            infra, job, called = self._run(db, self.SEOUL_OK)
        assert sorted(called) == ["11680", "12240", "29140"], f"짝 코드까지 1번씩 불러야 한다: {called}"
        assert infra.childcare_count == 5, "창구 0건인데 옛 값을 0 으로 덮었다"
        assert infra.childcare_nearest_name == "옛어린이집"
        assert infra.childcare_updated_at == _OLD_CC_TIME, "덮지 않았는데 갱신 시각이 찍혔다"
        assert (job.status, job.processed_items, job.total_items) == ("completed", 1, 2)
        assert "창구가 0건을 준 시군구 1곳 — 값을 덮지 않음: 29140" in caplog.text

    def test_조회_예외면_덮지_않는다(self, db, caplog):
        """④ 조회 예외(치명 오류 아님) → 그 시군구 단지는 옛 값 그대로 + 실패 1"""
        with caplog.at_level("WARNING"):
            infra, job, _ = self._run(db, self.SEOUL_OK, errors={"12240": RuntimeError("응답 깨짐")})
        assert infra.childcare_count == 5
        assert infra.childcare_updated_at == _OLD_CC_TIME
        assert job.total_items - job.processed_items == 1
        assert "조회가 실패한 시군구 1곳 — 값을 덮지 않음: 29140" in caplog.text

    def test_단독_짝_코드만_값이면_그_값으로_기록(self, db):
        """② 29140 = 0건 · 12240 = 반경 안 1곳 → 광주 단지 count=1 · 갱신 시각 새로"""
        data = {**self.SEOUL_OK, "12240": [_cc("서구어린이집", 35.1525, 126.8905)]}
        infra, _, _ = self._run(db, data)
        assert (infra.childcare_count, infra.childcare_nearest_name) == (1, "서구어린이집")
        assert infra.childcare_updated_at > _OLD_CC_TIME

    def test_공존_두_코드에_같은_시설이_있으면_한_번만_센다(self, db):
        """① 두 코드가 같은 시설을 함께 돌려줘도 반경 개수는 부풀지 않는다 (2곳 → 2, 3 아님)"""
        same = _cc("같은어린이집", 35.1521, 126.8901)
        data = {**self.SEOUL_OK, "29140": [same], "12240": [dict(same), _cc("다른", 35.1529, 126.8909)]}
        infra, _, _ = self._run(db, data)
        assert infra.childcare_count == 2

    def test_시군구는_있는데_반경_안_0곳이면_count_0_기록(self, db):
        """시군구 1건 이상 + 반경 1km 안 0곳 = 확정된 참값 → count=0 + 갱신 시각 (옛 동작 유지)"""
        infra, _, _ = self._run(db, {**self.SEOUL_OK, "12240": [_cc("먼어린이집", 35.30, 127.10)]})
        assert infra.childcare_count == 0
        assert infra.childcare_updated_at > _OLD_CC_TIME


# ── 시군구 경계 너머 어린이집도 센다 (세션 549) ──


class TestChildcareAcrossBorder:
    """서울 강남(11680)·서초(11650) 시군구 2곳 · 단지 3곳 — 두 축을 다른 값으로 둔다.

    resolve·find_nearest 는 진짜, 창구(get_childcare_list)만 코드별 가짜. 단지 순서는
    childcare_updated_at 으로 고정한다(GN1 → SC → GN2 — 오래된 것 우선).
    GN1 은 강남 단지지만 강남 목록의 시설은 4km 밖이고, 서초 목록에 222m·988m 시설이 있다.
    """

    GN_FAR = _cc("강남먼곳", 37.5400, 127.0500)

    def _run(self, db, data, errors=None, extra=()):
        apts = [("GN1", "강남구", 37.5000, 127.0095, datetime(2026, 1, 1)),
                ("SC", "서초구", 37.4800, 127.0100, datetime(2026, 2, 1)),
                ("GN2", "강남구", 37.5400, 127.0505, datetime(2026, 3, 1)), *extra]
        for apt_id, gu, lat, lng, when in apts:
            db.add(Apartment(id=apt_id, name=apt_id, region="서울", gu=gu, latitude=lat, longitude=lng))
            db.add(Infra(apartment_id=apt_id, childcare_count=7, childcare_nearest_name="옛어린이집",
                         childcare_updated_at=when))
        db.commit()
        called = []

        def _list(code):
            called.append(code)
            if errors and code in errors:
                raise errors[code]
            return [dict(f) for f in data.get(code, [])]

        with patch("crawler.childcare_api.ChildcareAPI.get_childcare_list", side_effect=_list):
            from crawler.env_childcare import collect_childcare_data
            collect_childcare_data()
        out = {}
        for apt_id, *_ in apts:
            infra = db.get(Infra, apt_id)
            db.refresh(infra)
            out[apt_id] = infra
        return out, db.query(CrawlJob).filter_by(job_type="childcare").one(), called

    def test_옆_시군구_시설도_세고_가장_가까운_곳도_옆_시설(self, db):
        """항목 2: 강남 단지 GN1 의 자기 목록은 반경 밖뿐 → 서초 목록의 222m·988m 두 곳을 센다"""
        sc = [_cc("서초경계", 37.5020, 127.0095), _cc("서초동쪽끝", 37.5000, 127.0207),
              _cc("서초안", 37.4805, 127.0105)]
        infra, job, _ = self._run(db, {"11680": [self.GN_FAR], "11650": sc})
        assert infra["GN1"].childcare_count == 2, "옆 시군구 어린이집을 못 셌다 (자기 목록만 봄)"
        assert infra["GN1"].childcare_nearest_name == "서초경계"
        assert infra["GN1"].childcare_nearest_dist == 222.4
        assert (infra["SC"].childcare_count, infra["GN2"].childcare_count) == (1, 1)
        assert (job.status, job.processed_items) == ("completed", 3)

    def test_두_시군구에_같은_시설이_오면_한_번만_센다(self, db):
        """항목 2-겹침: 강남·서초 목록이 같은 시설(이름·위경도 같음)을 함께 줘도 1번 (3 이 아니라 2)"""
        same = _cc("같은어린이집", 37.5010, 127.0095)
        data = {"11680": [same, self.GN_FAR], "11650": [same, _cc("서초경계", 37.5020, 127.0095)]}
        infra, _, _ = self._run(db, data)
        assert infra["GN1"].childcare_count == 2

    def test_자기_시군구가_0건이면_옆_목록이_있어도_덮지_않는다(self, db):
        """항목 3: 서초 창구 0건 + 강남 목록에 SC 옆 110m 시설 → SC 는 옛 값 그대로 · 실패 1"""
        data = {"11680": [self.GN_FAR, _cc("강남경계", 37.4810, 127.0100)]}
        infra, job, _ = self._run(db, data)
        assert infra["SC"].childcare_count == 7, "자기 시군구 0건인데 옆 목록으로 덮었다 (틀린 0 방지 깨짐)"
        assert infra["SC"].childcare_updated_at == datetime(2026, 2, 1)
        assert job.total_items - job.processed_items == 1

    def test_창구는_시군구마다_한_번만_부른다(self, db):
        """항목 4: 단지 3곳 · 시군구 2곳 → 창구 호출 2번 (옆 시군구를 따로 부르지 않는다)"""
        _, _, called = self._run(db, {"11680": [self.GN_FAR], "11650": [_cc("서초안", 37.4805, 127.0105)]})
        assert sorted(called) == ["11650", "11680"]

    def test_한도_오류면_앞서_받은_시군구_단지는_저장하고_회차는_failed(self, db):
        """항목 5: 둘째 시군구(서초)에서 한도 오류 → 강남 단지 GN1·GN2 는 저장 · SC 는 그대로 · 잡 failed"""
        from crawler.childcare_api import ChildcareAPIError
        data = {"11680": [self.GN_FAR, _cc("강남안", 37.5005, 127.0095)]}
        infra, job, called = self._run(db, data, errors={"11650": ChildcareAPIError("INFO-300 한도 초과")})
        assert called == ["11680", "11650"], f"오류 뒤에는 더 부르지 않는다: {called}"
        assert (infra["GN1"].childcare_count, infra["GN2"].childcare_count) == (1, 1), "앞 시군구 단지가 저장 안 됨"
        assert infra["SC"].childcare_count == 7
        assert job.status == "failed"
        assert "CPMS 치명적 에러" in job.error_message

    def test_한도_오류_회차는_저장한_단지_수를_처리_수와_사유_글에_남긴다(self, db):
        """보완(맹점 D): 서초 한도 오류 → 강남 2단지 저장 · processed_items 2 · 사유 글 끝에 「앞서 받은 2단지 저장」"""
        from crawler.childcare_api import ChildcareAPIError
        data = {"11680": [self.GN_FAR, _cc("강남안", 37.5005, 127.0095)]}
        _, job, _ = self._run(db, data, errors={"11650": ChildcareAPIError("INFO-300 한도 초과")})
        assert job.processed_items == 2
        assert job.error_message == "CPMS 치명적 에러: INFO-300 한도 초과 (앞서 받은 2단지 저장)"

    def test_한도_오류_뒤에는_셋째_시군구를_부르지_않는다(self, db):
        """보완(적대 Y1): 단지 순서 GN1(강남) → SC(서초 · 한도 오류) → GN2 → SP(송파) — 송파는 안 부르고 SP 는 그대로"""
        from crawler.childcare_api import ChildcareAPIError
        sp = [("SP", "송파구", 37.5100, 127.1000, datetime(2026, 4, 1))]
        infra, _, called = self._run(db, {"11680": [self.GN_FAR], "11710": [_cc("송파안", 37.5101, 127.1)]},
                                     errors={"11650": ChildcareAPIError("INFO-300")}, extra=sp)
        assert called == ["11680", "11650"], f"한도 오류 뒤에 또 불렀다: {called}"
        assert infra["SP"].childcare_count == 7

    def test_이름이_같아도_좌표가_다르면_두_곳으로_센다(self, db, caplog):
        """보완(적대 Y2): 강남·서초 목록에 이름만 같고 좌표가 다른 두 시설 → GN1 은 2곳 (겹침 열쇠 = 이름+위경도)"""
        data = {"11680": [_cc("같은이름", 37.5010, 127.0095), self.GN_FAR],
                "11650": [_cc("같은이름", 37.5012, 127.0095)]}
        with caplog.at_level("INFO"):
            infra, _, _ = self._run(db, data)
        assert infra["GN1"].childcare_count == 2
        assert "합친 목록 3곳(겹침 뺀 수)" in caplog.text and "시군구 2곳" in caplog.text

    def test_좌표가_NaN_인_시설이_와도_회차는_살고_그_시설은_안_센다(self, db):
        """보완(적대 Y3): 서초 목록에 lat=NaN 시설 + 정상 시설 → 회차 completed · SC 는 정상 1곳만"""
        nan_row = {**_cc("좌표깨짐", 37.4800, 127.0100), "lat": float("nan")}
        data = {"11680": [self.GN_FAR], "11650": [nan_row, _cc("서초안", 37.4805, 127.0105)]}
        infra, job, _ = self._run(db, data)
        assert job.status == "completed"
        assert (infra["SC"].childcare_count, infra["SC"].childcare_nearest_name) == (1, "서초안")
