"""어린이집 수집 — cpmsapi030 시군구마다 1~2콜 + 받은 모든 목록을 합쳐 반경 1km 필터(구 경계 너머 포함)

세션 40 재작성:
- 기존 버그: params["stcode"] = "" 빈 문자열이 ERROR-100 유발 (4개월 silent failure)
- 수정: childcare_api.py에서 stcode 키 자체 제거 → arcode만으로 시군구 전체 상세 응답
- 시군구당 030 1회 호출(짝 코드가 있으면 2회 — 세션 542) → 응답 캐싱 → 같은 시군구 단지는 재사용
- 치명적 에러(쿼터 초과/인증 실패)는 ChildcareAPIError로 배치 중단
"""

import logging
import math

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


# 경계 너머 포함(세션 549) — 회차에 받은 모든 시군구 목록을 합친 전국 목록(약 2.4만 곳)을
# 단지마다 통째로 맞대지 않도록 위경도 0.01도 칸에 나눠 담고, 반경 1km 에 닿는 칸만 본다.
_CELL_DEG = 0.01


def _build_grid(gu_cache: dict[str, list[dict] | None]) -> dict[tuple[int, int], list[dict]]:
    """받은 시군구 목록을 (이름, 위도, 경도)로 겹침 없이 합쳐 칸에 담는다.

    겹침 열쇠는 `ChildcareAPI.get_sigungu_facilities` 와 같다 — 옛·새 시군구 코드(부천·수원·세종 등)가
    같은 시설을 함께 돌려줘도, 옆 시군구 목록에 같은 시설이 또 있어도 한 번만 센다.
    """
    grid: dict[tuple[int, int], list[dict]] = {}
    seen: set[tuple] = set()
    for facilities in gu_cache.values():
        for f in facilities or ():
            key = (f.get("name"), f.get("lat"), f.get("lng"))
            if key in seen:
                continue
            seen.add(key)
            lat, lng = f.get("lat"), f.get("lng")
            if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
                continue
            if not (math.isfinite(lat) and math.isfinite(lng)):
                continue
            cell = (math.floor(lat / _CELL_DEG), math.floor(lng / _CELL_DEG))
            grid.setdefault(cell, []).append(f)
    return grid


def _nearby(grid: dict[tuple[int, int], list[dict]], lat: float, lng: float,
            radius_m: float = 1000) -> list[dict]:
    """반경 안에 들 수 있는 칸의 시설만 모은다 (최종 판정은 find_nearest 의 거리 계산).

    칸 폭은 지구 반지름을 6,300km 로 작게 잡아(실제 6,371km) 넉넉히 계산한다 —
    경도 0.01도는 우리나라에서 약 0.9km 라 바로 옆 칸만 보면 1km 끝의 시설을 놓친다.
    """
    dlat = math.degrees(radius_m / 6_300_000)
    dlng = dlat / max(math.cos(math.radians(lat)), 0.01)
    out: list[dict] = []
    for i in range(math.floor((lat - dlat) / _CELL_DEG), math.floor((lat + dlat) / _CELL_DEG) + 1):
        for j in range(math.floor((lng - dlng) / _CELL_DEG), math.floor((lng + dlng) / _CELL_DEG) + 1):
            out.extend(grid.get((i, j), ()))
    return out


def collect_childcare_data(batch_size: int = 0):
    """어린이집 수집 — 시군구마다 1~2콜로 목록을 받고 → 받은 모든 목록을 합쳐 단지별 반경 1km 매칭

    batch_size=0(기본) = 전량. 이 수집기는 시군구당 1콜 + 런 내 캐시 재사용이라
    전 단지를 돌아도 호출 상한 = 단지가 걸친 (region,gu) 조합 수 = 248개
    (2026-09-05 prod 실측) 로, CPMS 일 1,000콜 공유 쿼터 안에서 여유롭다.
    옛 배치 100 은 전 단지 한 바퀴에 30개월이 걸려 실익이 없었다(사장님 결정 2026-09-05).
    세션 542(B55): 짝 코드가 있는 시군구(`childcare_api.CHILDCARE_ALT_CODES` 45곳)는 2콜이라
    상한 = 248 + 45 = 293콜. 창구가 0건을 준 시군구는 값을 덮지 않고 실패로 센다.
    세션 549: 반경 1km 는 회차에 받은 모든 시군구 목록을 합쳐 센다(구 경계 너머 포함 · 창구 호출 추가 0).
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
        # 첫 바퀴에서 시군구 코드를 푼 단지들: (apt_id, lat, lng, sigungu_code)
        targets: list[tuple] = []
        # 한도·인증 오류(세션 549) — 나면 더 받지 않고, 이미 받은 목록으로 셀 수 있는 단지는 저장한 뒤 회차 failed
        fatal: ChildcareAPIError | None = None

        # 첫 바퀴 — 시군구마다 목록을 한 번(짝 코드면 두 번)만 받는다. 옆 시군구를 따로 부르지 않는다.
        for apt_id, lat, lng, region, gu in apts:
            try:
                sigungu_code = resolve_sigungu_code(region, gu)
                if not sigungu_code:
                    logger.warning("[childcare] %s %s → 시군구 코드 매핑 없음", region, gu)
                    failed += 1
                    continue
                targets.append((apt_id, lat, lng, sigungu_code))

                if fatal is None and sigungu_code not in gu_cache:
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
            except ChildcareAPIError as exc:
                fatal = exc
            except Exception:
                logger.exception("[childcare] 단지 %s 처리 실패", apt_id)
                failed += 1

        # 경계 너머 포함(세션 549) — 받은 **모든** 시군구 목록을 합쳐 센다. 구 경계에 붙은 단지가
        # 옆 구 어린이집을 못 세던 것(과천 단지 287m 서초구 9곳 → 0곳)을 고친다.
        # 부분 배치(batch_size>0)면 그 배치가 받은 시군구 목록만 합쳐진다.
        grid = _build_grid(gu_cache)
        logger.info(
            "[childcare] 합친 목록 %d곳(겹침 뺀 수) · 칸 %d개 · 시군구 %d곳",
            sum(len(v) for v in grid.values()), len(grid),
            sum(1 for v in gu_cache.values() if v),
        )

        # 둘째 바퀴 — 단지마다 세어 저장 (창구 호출 없음)
        for apt_id, lat, lng, sigungu_code in targets:
            if sigungu_code not in gu_cache:
                continue  # 한도·인증 오류로 목록을 못 받은 시군구 — 세지 않는다
            try:
                facilities = gu_cache[sigungu_code]
                if facilities is None:
                    # 시군구 전체가 0곳인 곳은 현실에 없다 → 0건·조회 실패는 창구 문제로 본다.
                    # 옛 동작(빈 목록 → count=0 기록 + 갱신 시각)은 짝 코드를 몰라 0건을 받은
                    # 광주·전남·전북·제주 등 367단지를 「어린이집 0곳」으로 덮었다(세션 542 · B55).
                    # 그 시군구 단지는 childcare_* 칸도 갱신 시각도 안 건드리고 실패로 센다.
                    failed += 1
                    continue
                # 자기 시군구는 1건 이상인데 반경 1km 안에 0곳이면 find_nearest 가 count=0 → 정상 기록.
                # 셀 때는 자기 목록이 아니라 합친 전체 목록(옆 시군구 포함)에서 가까운 칸만 넘긴다.
                result = ChildcareAPI.find_nearest(lat, lng, _nearby(grid, lat, lng))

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

                # 중간 저장 (세션 393) — 둘째 바퀴만 500단지마다 남는다. 목록을 받는 첫 바퀴 중에
                # 프로세스가 죽으면 그 회차 저장은 0 이다(한도·인증 오류는 받은 만큼 세어 저장 — 세션 549).
                # 다음 회차는 ORDER BY(오래된 것 우선) 덕에 저장된 단지를 건너뛰고
                # 미수집분부터 이어받으므로, 부분 성과가 그대로 다음 달로 이어진다.
                if collected % _COMMIT_EVERY == 0:
                    db.commit()
            except Exception:
                logger.exception("[childcare] 단지 %s 처리 실패", apt_id)
                failed += 1

        if fatal is not None:
            job.processed_items = collected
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
        if fatal is not None:
            # 이미 받은 시군구 단지는 위에서 저장했고 처리 수도 적었다(_fail_job 의 rollback 앞에서 commit) —
            # 회차는 옛날처럼 failed + `CPMS 치명적 에러: …` 사유 글(아래 except), 끝에 저장한 단지 수를 붙인다.
            raise ChildcareAPIError(f"{fatal} (앞서 받은 {collected}단지 저장)") from fatal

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
