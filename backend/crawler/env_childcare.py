"""어린이집 수집 — cpmsapi030 1회 호출 + 시군구 캐시 + 반경 1km 필터

세션 40 재작성:
- 기존 버그: params["stcode"] = "" 빈 문자열이 ERROR-100 유발 (4개월 silent failure)
- 수정: childcare_api.py에서 stcode 키 자체 제거 → arcode만으로 시군구 전체 상세 응답
- 시군구당 030 1회 호출(짝 코드가 있으면 2회 — 세션 542) → 응답 캐싱 → 같은 시군구 단지는 재사용
- 치명적 에러(쿼터 초과/인증 실패)는 ChildcareAPIError로 배치 중단
"""

import logging

from crawler.env_common import (
    _complete_job,
    _fail_job,
    _prefetch_infra_map,
    _record_job,
)
from db.database import SessionLocal
from db.mb_models import Apartment, Infra
from utils import utcnow

logger = logging.getLogger(__name__)

# 중간 저장 주기 (단지 수). 전량 전환(세션 393)으로 1회 실행이 100단지 ≈ 2분에서
# 2,938단지 ≈ 15~30분으로 길어져, 마지막 단일 commit 만 두면 도중 사망(DB 다운·
# 프로세스 종료) 시 그 달 성과가 통째로 증발한다(월 1회 잡이라 피해 = 한 달 지연).
#
# ⚠ commit 은 세션의 다른 인스턴스(infra_map 의 나머지 Infra)를 expire 시키지만,
#   이 루프의 각 순회는 자기 infra 에 **대입만** 하고 읽지 않으므로 lazy-load SELECT
#   유발 0 이다 (세션 342 lazy-load 폭풍은 "commit 후 속성을 읽는" 다른 조건).
_COMMIT_EVERY = 500


def batch_label(batch_size: int) -> str:
    """로그용 배치 표시 — 0 은 전량(무제한)을 뜻한다 (scheduler 등록 로그도 공유)"""
    return "전량" if batch_size <= 0 else str(batch_size)


def collect_childcare_data(batch_size: int = 0):
    """어린이집 수집 — 시군구별 1회 API 호출 + 단지별 반경 1km 매칭

    batch_size=0(기본) = 전량. 이 수집기는 시군구당 1콜 + 런 내 캐시 재사용이라
    전 단지를 돌아도 호출 상한 = 단지가 걸친 (region,gu) 조합 수 = 248개
    (2026-09-05 prod 실측) 로, CPMS 일 1,000콜 공유 쿼터 안에서 여유롭다.
    옛 배치 100 은 전 단지 한 바퀴에 30개월이 걸려 실익이 없었다(사장님 결정 2026-09-05).
    세션 542(B55): 짝 코드가 있는 시군구(`childcare_api.CHILDCARE_ALT_CODES` 45곳)는 2콜이라
    상한 = 248 + 45 = 293콜. 창구가 0건을 준 시군구는 값을 덮지 않고 실패로 센다.
    """
    db = SessionLocal()
    from crawler.childcare_api import (
        ChildcareAPI,
        ChildcareAPIError,
        childcare_query_codes,
        resolve_sigungu_code,
    )

    job = _record_job(db, "childcare", "collect_childcare")
    try:
        # "오래된 것 우선" 순환 (세션 392 결함 수정).
        # 이전: ORDER BY 없이 limit(batch_size) → DB 가 돌려주는 임의(사실상 고정)
        # 순서의 앞쪽 100개만 매월 재갱신 → prod 실측 901/2,938(30.7%)가 5개월간
        # childcare_count NULL 방치. 이제 ①한 번도 안 받은 것(NULL) ②가장 오래된 것
        # 순으로 돌아 전 단지가 한 바퀴씩 채워진다.
        # outerjoin 필수 — Infra 행 자체가 없는 단지도 NULL 로 잡혀 최우선이 된다
        # (inner join 이면 그 단지들이 영영 선정 대상에서 빠진다).
        #
        # ⚠ 전량(batch_size=0)으로 전환된 뒤에도 ORDER BY 는 유지한다 (세션 393):
        #   ① 쿼터 사정으로 부분 배치로 되돌릴 때의 폴백 ② 전량 실행이 도중에 끊겨도
        #   다음 회차가 미수집분부터 이어받는 안전망. 정렬을 빼면 그 두 경우에 곧바로
        #   세션 392 결함(앞쪽만 반복 갱신)이 재현된다.
        query = db.query(
            Apartment.id, Apartment.latitude, Apartment.longitude,
            Apartment.region, Apartment.gu,
        ).outerjoin(
            Infra, Infra.apartment_id == Apartment.id,
        ).filter(
            Apartment.latitude.isnot(None),
            Apartment.longitude.isnot(None),
        ).order_by(
            Infra.childcare_updated_at.asc().nullsfirst(),
        )
        if batch_size > 0:
            query = query.limit(batch_size)
        apts = query.all()

        # Infra 일괄 prefetch — 루프 내 db.get() 라운드트립 제거 (env_common._prefetch_infra_map 공통 답습)
        apt_ids = [row[0] for row in apts]
        infra_map = _prefetch_infra_map(db, apt_ids)

        # 시군구별 어린이집 캐시: {sigungu_code: [facilities]} — None = 창구 0건·조회 실패(덮지 않음)
        gu_cache: dict[str, list[dict] | None] = {}
        # 값을 덮지 않은 시군구 코드 (세션 542 · B55 — 회차 끝 로그 한 줄)
        zero_codes: list[str] = []
        error_codes: list[str] = []
        # collected=전체 기록 수, collected_with_matches=반경 1km 내 매칭 >0인 수
        # (세션 41: empty 시군구를 count=0으로 기록해도 silent failure 감지가 무력화되지 않도록 분리)
        collected, collected_with_matches, failed = 0, 0, 0

        for apt_id, lat, lng, region, gu in apts:
            try:
                sigungu_code = resolve_sigungu_code(region, gu)
                if not sigungu_code:
                    logger.warning("[childcare] %s %s → 시군구 코드 매핑 없음", region, gu)
                    failed += 1
                    continue

                if sigungu_code not in gu_cache:
                    codes = "+".join(childcare_query_codes(sigungu_code))
                    try:
                        found = ChildcareAPI.get_sigungu_facilities(sigungu_code)
                        logger.info(
                            "[childcare] %s %s (code=%s) → %d건",
                            region, gu, codes, len(found),
                        )
                        if not found:
                            zero_codes.append(sigungu_code)
                    except ChildcareAPIError:
                        raise
                    except Exception:
                        logger.exception("[childcare] %s API 조회 실패", codes)
                        found = []
                        error_codes.append(sigungu_code)
                    gu_cache[sigungu_code] = found or None

                facilities = gu_cache[sigungu_code]
                if facilities is None:
                    # 시군구 전체가 0곳인 곳은 현실에 없다 → 0건·조회 실패는 창구 문제로 본다.
                    # 옛 동작(빈 목록 → count=0 기록 + 갱신 시각)은 짝 코드를 몰라 0건을 받은
                    # 광주·전남·전북·제주 등 367단지를 「어린이집 0곳」으로 덮었다(세션 542 · B55).
                    # 그 시군구 단지는 childcare_* 칸도 갱신 시각도 안 건드리고 실패로 센다.
                    failed += 1
                    continue
                # 시군구는 1건 이상인데 반경 1km 안에 0곳이면 find_nearest 가 count=0 → 정상 기록
                result = ChildcareAPI.find_nearest(lat, lng, facilities)

                infra = infra_map.get(apt_id)
                if not infra:
                    # Infra 행 자동 생성 — mibunyang 전 collectors가 upsert(onConflict=apartment_id)
                    # 이므로 PK 충돌 없음. 검증: /f/mibunyang/scripts/collectors/*.mjs (세션 41)
                    infra = Infra(apartment_id=apt_id)
                    db.add(infra)
                    infra_map[apt_id] = infra

                infra.childcare_count = result["count"]
                infra.childcare_nearest_dist = result["nearest_dist"]
                infra.childcare_nearest_name = result["nearest_name"]
                infra.childcare_nearest_capacity = result["nearest_capacity"]
                infra.childcare_nearest_type = result.get("nearest_type", "")
                infra.childcare_nearest_teachers = result.get("nearest_teachers", 0)
                # 순환 키 갱신 (세션 392) — 이 시각이 안 찍히면 위 order_by 가 영원히
                # 같은 단지를 최우선으로 되돌려 순환 자체가 성립하지 않는다.
                # count=0(반경 내 어린이집 없음)도 정상 수집 결과이므로 함께 찍는다
                # — 안 찍으면 시골 단지가 매 회차 재조회돼 순환이 그 자리에서 막힌다.
                # (air_updated_at 의 "측정값 있을 때만" 보류 규칙과 다른 이유: air 는
                #  값이 전부 None 이면 화면이 빈값이라 신선도 green 이 거짓말이 되지만,
                #  childcare count=0 은 "주변에 없음"이라는 확정된 참값이다.)
                infra.childcare_updated_at = utcnow()
                collected += 1
                if result["count"] > 0:
                    collected_with_matches += 1

                # 중간 저장 — 전량 실행이 도중에 죽어도 여기까지는 남는다 (세션 393).
                # 다음 회차는 ORDER BY(오래된 것 우선) 덕에 저장된 단지를 건너뛰고
                # 미수집분부터 이어받으므로, 부분 성과가 그대로 다음 달로 이어진다.
                if collected % _COMMIT_EVERY == 0:
                    db.commit()
            except ChildcareAPIError:
                raise
            except Exception:
                logger.exception("[childcare] 단지 %s 처리 실패", apt_id)
                failed += 1

        db.commit()

        if zero_codes:
            logger.warning(
                "[childcare] 창구가 0건을 준 시군구 %d곳 — 값을 덮지 않음: %s",
                len(zero_codes), ", ".join(zero_codes),
            )
        if error_codes:
            logger.warning(
                "[childcare] 조회가 실패한 시군구 %d곳 — 값을 덮지 않음: %s",
                len(error_codes), ", ".join(error_codes),
            )

        # silent success 가드 (세션 39 + 41 재설계)
        # 매칭 >0인 단지가 0이고, 적어도 하나의 시군구를 조회한 경우 → 전역 장애
        if collected_with_matches == 0 and len(gu_cache) > 0:
            empty_gus = sum(1 for v in gu_cache.values() if not v)
            total_gus = len(gu_cache)
            job.status = "failed"
            job.processed_items = 0
            job.total_items = failed
            job.error_message = (
                f"매칭 0건 — 시군구 {total_gus}개 중 API empty {empty_gus}개, "
                f"collected={collected}"
            )[:500]
            job.completed_at = utcnow()
            db.commit()
            logger.error(
                "[childcare] silent failure 감지: 시군구 %d개 중 empty %d개, "
                "collected=%d with_matches=0 (배치 %s)",
                total_gus, empty_gus, collected, batch_label(batch_size),
            )
        else:
            _complete_job(db, job, collected, failed)
            logger.info(
                "[childcare] 완료: %d 수집 (매칭 %d), %d 실패 (배치 %s)",
                collected, collected_with_matches, failed, batch_label(batch_size),
            )
    except ChildcareAPIError as exc:
        _fail_job(db, job, f"CPMS 치명적 에러: {exc}")
        logger.error("[childcare] CPMS 쿼터/인증 에러 — 배치 중단: %s", exc)
    except Exception as exc:
        _fail_job(db, job, str(exc))
        logger.exception("[childcare] 수집 실패")
    finally:
        db.close()
