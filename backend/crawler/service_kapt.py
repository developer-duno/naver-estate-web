"""K-apt 관리비 수집 — 단지 매칭(월 1회) + 월별 관리비 수집(매일).

잡 2개:
  match_kapt_complexes()  전국 K-apt 목록 ↔ 우리 단지 매칭 → kapt_complex_map
  collect_kapt_costs()    매칭된 단지의 월별 관리비 수집 → kapt_management_costs

매칭 3중 게이트 (보수 원칙 — 오매칭은 "남의 단지 관리비"를 보여주는 치명적 결함):
  ① 법정동 일치   kapt bjdCode == complexes.cortar_no (읍·면은 리 두 자리를 빼고 — `_town_key`)
  ② 이름 유사도   분류 꼬리표(주상복합·도시형·민간임대…) 제거 후 difflib ratio,
                  같은 법정동 최고점 1개만, 최고점 동률이 둘 이상이면 탈락
  ③ 세대수 근사   양쪽 세대수 보유 시 |차이|/max <= 0.15 (임계 0.6),
                  **끝내** 대조 불가면 임계를 0.85 로 강화(한쪽이 다른 쪽을 통째로
                  품는 포함 관계면 0.6) + 차수 정보가 한쪽에 치우치면 모호로 탈락
                  ⚠ 세대수 게이트도, 그 "대조 불가 강화 규칙"도 실제 발동 지점은
                  pick_best_match 가 아니라 **basis(getAphusBassInfoV5) 수신 직후**다
                  — 목록 API(getTotalAptList4)는 kaptdaCnt 를 안 주므로 후보 선별
                  단계에선 **모든 단지**가 "아직 모름"이고, 거기서 강화 규칙을 걸면
                  basis 를 받으면 통과했을 정답까지 잘려나간다(2026-08-31 prod 실측
                  746건 오탈락). 세대수를 실제로 아는 건 확정분에 basis 를 부른
                  뒤뿐이다(라이브 실측: 목록 응답 키 = kaptCode/kaptName/bjdCode/as1~as4).
  ④ 차수 모순     양쪽 차수(N차·N단지·N블록)가 서로 부분집합이 아니면 점수·세대수
                  불문 탈락 — 형제 단지는 세대수까지 비슷해 ③으로는 못 거른다.
                  부분집합({2} ⊂ {2,7})은 "한쪽이 시공 차수를 더 적은 것"이라
                  모순이 아니므로 ③의 세대수 게이트가 결정한다.

세 게이트 모두 "애매하면 버린다"는 방향으로 설계했다 — 놓친 단지는 관리비가
안 보일 뿐이지만, 잘못 붙인 단지는 틀린 금액을 사실처럼 보여준다.
"""

import logging
import re
import time
from datetime import date, datetime, timedelta, timezone
from difflib import SequenceMatcher

from sqlalchemy import func, update

from crawler.env_common import _complete_job, _fail_job, _record_job
from crawler.kapt_api import (
    INDIVIDUAL_COST_OPS,
    KaptApiError,
    _is_blank_item,
    cost_calls_made,
    fetch_apt_basis_info,
    fetch_apt_list_page,
    fetch_common_cost,
    fetch_common_cost_probe,
    fetch_individual_cost,
    retry_calls_made,
)
from db.database import SessionLocal
from db.models import Complex, CrawlJob, KaptComplexMap, KaptManagementCost
from services.upsert import _do_upsert
from utils import utcnow

logger = logging.getLogger(__name__)

# ── 매칭 게이트 임계 ──
_NAME_RATIO_MIN = 0.6
# 세대수를 대조할 수 없을 때(한쪽이 NULL) 쓰는 강화 임계 — 이름만으로 판단해야
# 하므로 더 엄격하게 본다.
#
# ⚠ 0.75 → 0.85 상향(2026-08-29). prod 실측에서 K-apt 세대수가 0/NULL 이라 이름만으로
# 붙은 533건 중 점수 0.9 미만 165건에 오매칭이 다수 섞여 있었다("엠시티(주상복합)" ↔
# "포시티주상복합" 0.857, "성신2차" ↔ "신한2차아파트" 0.75, "우아효성" ↔ "우아우성" 0.75).
# 0.75~0.85 구간은 "글자 몇 개만 다른 남남"이 사는 구간이라 이름만으로는 못 가른다.
_NAME_RATIO_MIN_NO_HOUSEHOLD = 0.85
# 대조 불가 + 임계 미달이어도, **한쪽이 다른 쪽을 통째로 품으면** 이 완화 임계를 쓴다.
# 지역·동명 접두어가 붙은 같은 단지("강릉송정신원아침도시" ↔ "신원아침도시")는 글자 수
# 차이 때문에 difflib 점수가 0.75 언저리로 낮게 나오는데, 포함 관계 자체가 강한 증거다.
# 포함이라는 구조적 조건이 이미 서 있으므로 점수 문턱은 기본값(0.6)까지 내린다.
_NAME_RATIO_MIN_SUBSTRING = _NAME_RATIO_MIN
# 부분포함 최소 길이 — 짧은 쪽이 이보다 짧으면 아무 이름에나 걸려 폭발한다
# (자매 수집기 service_official_price._PARTIAL_MIN_LEN 과 같은 취지·같은 값).
_SUBSTRING_MIN_LEN = 3
_HOUSEHOLD_TOLERANCE = 0.15

# 대량 삭제 멈춤 — 잃을 연결이 이 건수 이상**이면서** 회차 시작 때 연결 수의 이 비율을 넘으면 하나도
# 지우지 않고 failed 로 끝낸다. 2026-12-21 회차가 K-apt 의 부푼 세대수 때문에 맞는 연결 8,443건을
# 지우고도 completed 로 끝난 사고의 재발 방지다(세션 572). 두 곳이 같은 기준을 쓴다 — 기본정보를
# 부르기 전(번호가 한꺼번에 바뀐 목록)과 회차 끝 정리 직전.
_PURGE_BRAKE_MIN_COUNT = 100
_PURGE_BRAKE_MAX_RATIO = 0.10

# 차수 신호 — "2차 / 2단지 / 2블록 / 2BL". 형제 단지를 가르는 결정적 축이라
# 이름 유사도와 별개로 본다(`ordinal_tokens`).
_ORDINAL_RE = re.compile(r"(\d+)\s*(?:차|단지|블록|블럭|bl)", re.IGNORECASE)

_LIST_PAGE_SIZE = 1000
# 페이지네이션 폭주 방지 상한. 전국 22,288단지 / 1000 = 23페이지라 넉넉하다
# (API 가 totalCount 를 잘못 주거나 items 가 끝없이 반복될 때의 안전핀).
_MAX_LIST_PAGES = 100

# 관리비 공개까지의 지연(개월). 2026-08-27 라이브 실측 = 202605 가 최신
# (당월-3). 스펙 초안의 "2개월"보다 한 달 더 늦어, 여유를 둬 3개월 전부터
# 거꾸로 훑는다.
_COST_LAG_MONTHS = 3
# 최신 공개월을 못 찾을 때 거슬러 올라가며 시도할 개월 수.
_COST_MONTH_TRIES = 3

# 매칭 진행 로그 주기(단지 수). 매칭 확정분마다 basis 1콜(K-apt 1.5초 간격, 세션 425)이
# 나가 전체(약 1.8만 건)가 약 7.5시간 돈다. 저장은 단지마다 커밋한다(세션 456 — 200건 묶음 커밋은
# 그 사이 basis 호출 동안 트랜잭션을 쥐었다). upsert 라 재실행이 안전해 부분 저장에 부작용이 없다.
_MATCH_PROGRESS_EVERY = 200

# "대상 전량이 빈 응답" 을 API 장애로 판정하기 위한 최소 표본 수.
# 이보다 적으면 개별 단지의 정상적인 미공개와 구분되지 않아 판정을 보류한다
# (정상 배치는 500 이라 실제 장애는 이 임계를 여유 있게 넘는다).
_ALL_EMPTY_MIN_TARGETS = 10

# 한 회차에서 훑을 "미공개 단지" 상한 — 슬롯(batch_size)은 수집·실패만 소모하므로,
# 미공개가 줄줄이 이어지면 루프가 매칭 전량(1.4만)까지 흘러갈 수 있다. 그 상한.
#
# 최악 산식(이 값을 바꾸면 함께 다시 계산할 것):
#   공개 500단지 × (폴백 첫 op 2콜 + 22콜) + 미공개 2,000단지 × 3콜 = 18,000콜
#   ≈ 90분 (throttle 0.3초 시절, 2026-09-19 실측 0.303초/콜)
#   → 세션 425 부터 K-apt 1.5초 간격이라 같은 콜 수면 약 7.5시간 — 실제로는 회차 시간
#     예산(_RUN_TIME_BUDGET_SEC 120분 ≈ 4,800콜)이 먼저 끊으므로 스윕 임계 3h 를 넘지 않는다.
# → kapt 버킷 일 60,000 의 절반 이하다.
_EMPTY_SCAN_CAP = 2000

# 미공개로 확인한 단지를 다시 확인하기까지 쉬는 날 수(사장님 결정 2026-10-01, 세션 426).
# 옛 코드는 미공개 확인을 어디에도 남기지 않아, 같은 미공개 단지를 매 회차(하루 2번)
# 대기열 맨 앞에서 다시 훑었다(10-01 12:40 회차: 미공개 283단지가 4,818콜 중 849콜).
# 확인 시각은 `KaptComplexMap.cost_blank_checked_at`(V068). 달이 바뀌면 후보월이 바뀌므로
# 7일 안이어도 다시 확인한다.
_BLANK_RECHECK_DAYS = 7

# 미공개 기록 반영 UPDATE 한 번에 넣는 단지 수 — 21일 매칭과 행 잠금이 겹쳐도 짧게 끝나게.
_BLANK_MARK_CHUNK = 500


def _recently_blank(checked: datetime | None, now: datetime) -> bool:
    """최근 `_BLANK_RECHECK_DAYS` 일 안·같은 달(UTC 연·월)에 미공개로 확인한 단지인가.

    달이 바뀌면 후보월(candidate_cost_months)이 바뀌므로 7일 안이어도 다시 본다.
    SQLite 시험 DB 는 시간대 없는 값을 돌려줄 수 있어 UTC 로 붙이고(monitor.py 선례),
    PostgreSQL 은 세션 시간대로 돌려줄 수 있어 UTC 로 바꾼 뒤 연·월을 본다.
    미래 시각으로 찍힌 값(시계 어긋남 등)은 건너뛰지 않고 다시 확인한다.
    """
    if checked is None:
        return False
    if checked.tzinfo is None:
        checked = checked.replace(tzinfo=timezone.utc)
    checked = checked.astimezone(timezone.utc)
    return (
        timedelta(0) <= now - checked < timedelta(days=_BLANK_RECHECK_DAYS)
        and (checked.year, checked.month) == (now.year, now.month)
    )


def _persist_blank_marks(db, blank_nos: list[str], collected_nos: list[str], now: datetime) -> None:
    """이번 회차의 미공개 기록을 **관리비 커밋 뒤 별도 트랜잭션**으로 반영한다.

    미공개 단지는 `now` 로 찍고, 수집한 단지는 지운다. 회차 결과(전량 빈 응답 실패 여부)가
    정해진 뒤에만 부른다 — 루프 안에서 매핑 행을 고치면 관리비 커밋에 같이 실려,
    ① 전량 빈 응답 실패 회차에도 기록이 남아 다음 회차 대기열이 비고 장애가 숨으며
    ② 21일 매칭과 행 잠금이 겹치면 그 회차 관리비 수집분까지 되돌려질 수 있다(세션 426 검사관 A·C).
    청크마다 커밋한다. 이미 지워진 매핑 행은 0행 갱신으로 지나간다.
    """
    table = KaptComplexMap.__table__
    for nos, value in ((blank_nos, now), (collected_nos, None)):
        for i in range(0, len(nos), _BLANK_MARK_CHUNK):
            chunk = nos[i:i + _BLANK_MARK_CHUNK]
            db.execute(
                update(table)
                .where(table.c.complex_no.in_(chunk))
                .values(cost_blank_checked_at=value)
            )
            db.commit()

# 카나리 표본 수 — "전량 미공개" 회차에서 API 생사를 확인할 때 찔러볼 저장행 개수.
_CANARY_SAMPLE_SIZE = 3

# "연속 N단지 전 op 실패" 조기 중단 임계.
# 쿼터 초과(22)는 `is_quota` 로 즉시 중단되지만, data.go.kr 은 **에러를 XML 로 주는
# 엔드포인트가 있어** 그 경우 `resp.json()` 이 터져 call_api 가 None → 코드 미상 실패로
# 도착한다(kapt_api._body_or_raise docstring). 즉 진짜 한도 초과·서비스 전면 장애인데도
# is_quota 가 안 서서, 남은 단지(최대 250)에 22콜씩 헛호출을 끝까지 하게 된다.
# 무결성은 유지되지만(실패는 저장 안 함) 시간·재시도 예산이 통째로 낭비된다.
# 개별 단지의 일시적 실패와 구분하려고 "연속" 으로 세고, 한 건이라도 성공하면 리셋한다.
_CONSECUTIVE_FAILURE_LIMIT = 5

# 연속 실패 임계에 닿았는데 카나리도 "죽음" 일 때, 곧바로 포기하지 않고 쉬었다가 다시
# 카나리를 찔러 보는 대기(초) 순서. 전부 죽어 있어야 api_down 으로 중단한다.
# 2026-09-25 06:20 실사고: 연속 5실패를 1.2초 만에 판정해 그날 회차를 통째로 포기했다
# (대기·재확인 0 — 몇 초짜리 장애도 하루 손실). 최악 추가 대기 = 합 210초.
# 스케줄러는 BackgroundScheduler 기본 ThreadPoolExecutor(max_workers=10, APScheduler 3.11.3
# 실측)라 이 잡의 time.sleep 은 자기 스레드 하나만 붙잡는다 — 다른 잡은 안 막힌다.
_API_DOWN_BACKOFF_SEC: tuple[int, ...] = (30, 60, 120)

# 연속 실패 뒤 카나리가 "살아있음" 이라 계속 가는 것을, **수집이 아직 0건인 동안** 몇 번까지
# 허용하나. 이 횟수를 넘겨 또 살아있음이 나오면 `partial_outage` 로 회차를 마감한다.
# 2026-09-25 14:47~17:21 수동 회차(잡 58219) 실사고: 포털이 공개 단지 첫 op 에 04 를 계속
# 주는데 표본(보유월)은 정상이라 "살아있음 — 계속" 이 15번 반복돼 150분 예산을 **수집 0** 으로
# 다 태웠다(실패 75·미공개 162·1,276콜). 그동안 재시작 금지·재수집 스크립트 거부가 이어진다.
# 수집이 1건이라도 있으면 이 상한은 보지 않는다 — 부분 성공은 정상이다. 테스트가 patch 한다.
_ALIVE_CONTINUE_CAP_WHILE_EMPTY = 2

# 회차 시간 예산(초). 일시 오류 재시도(호출당 최악 43초)·카나리 대기가 겹치면 회차가
# 9시간 넘게 늘어날 수 있다(카나리 살아있음 + 전 단지 첫 op 실패 시 산출 약 9.6h).
# monitor 는 kapt_costs 를 3h 에 cancelled 로 찍지만 스레드는 계속 돌아 다음날 06:20
# 회차와 겹칠 수 있다 — 그래서 120분에서 스스로 멈춘다. 예산은 단지 사이에서만 검사하므로
# 최악 = 예산 120 + 마지막 단지 약 19.4분(22콜 × 43초 재시도 + throttle — 0.3초 시절 17.6분에
# 세션 425 의 K-apt 1.5초 간격 증가분 22콜 × 4번 시도 × 1.2초 ≈ 1.8분을 더한 값) + 카나리 대기 15분
# ≈ 154분 < 스윕 임계 3h. (옛 150분은 2026-09-25 오후 실측 154.6분 = 예산 150 + 4.6분으로,
# 최악 겹침이면 3h 를 넘을 수 있었다 — 세션 417 최종 검사관 A.)
# 남은 단지는 행이 안 생기므로 다음 회차에 그대로 대상이 된다. 테스트가 monkeypatch 한다.
_RUN_TIME_BUDGET_SEC = 120 * 60

_MATCH_JOB_TYPE = "kapt_match"
_COST_JOB_TYPE = "kapt_costs"

# 관리비 단지 연결(kapt_match)이 관리비 받기(kapt_costs) 회차가 끝나기를 기다리는 간격·최대 시간(초).
# 매월 21일 12:40 관리비 회차가 길어지면(최악 15:12 안팎) 14:50 매칭과 겹친다 — 매칭은 짝이 바뀐
# 단지의 관리비 행을 지우므로, 그 사이 받은 행이 지워지거나 행 잠금으로 서로 기다린다(세션 427).
# 최대 시간을 넘기면 시작하지 않고 failed 로 알린다(월 1회 잡이라 조용히 건너뛰지 않는다).
# 기다린 시간은 잠든 횟수 × 간격으로 센다(시계를 읽지 않는다 — 시험이 잠드는 함수만 바꿔 끼우면 된다).
_MATCH_WAIT_POLL_SEC = 60
_MATCH_WAIT_MAX_SEC = 45 * 60
_MATCH_COSTS_RUNNING_WORDS = (
    "관리비 받기가 끝나지 않아 시작하지 못했어요 — 끝난 뒤 관리자 화면에서 다시 눌러 주세요"
)

# 이름 정규화에서 제거할 것들 — 괄호 기호, 공백, 흔한 접미사.
# ⚠ 괄호 "안의 내용"을 통째로 지우면 안 된다 — K-apt 가 "경희궁의아침(4단지)" 처럼
# 차수를 괄호 안에 넣어 표기해서, 내용을 지우면 1단지·4단지가 같은 정규형이 되어
# 형제 단지 오매칭이 난다(구현 중 테스트로 발견). 괄호 기호만 떼고 안의 글자는 남긴다.
_PAREN_RE = re.compile(r"[()（）\[\]]")
_NON_NAME_RE = re.compile(r"[\s\-·,.]")
_APT_SUFFIX_RE = re.compile(r"(아파트|APT)$", re.IGNORECASE)

# ── 분류 꼬리표(내용째 제거) ──
# 우리 DB 이름에만 붙는 **건물 종류 분류**다. K-apt 이름엔 없어서, 남겨두면 같은
# 단지인데도 유사도가 통째로 깎인다(실측: "빌리브라디체(주상복합)" ↔ "빌리브라디체"
# = 0.75 로 경계까지 추락, "보령더포레젠(민간임대)" ↔ "보령 더포레젠" 도 0.75).
# 그 낮은 점수대에 진짜 오매칭("공간라움(주상복합)" ↔ "더라움엠주상복합아파트" 0.75)이
# 섞여 있어 임계만으로는 정답과 오답을 가를 수 없었다 — 꼬리표를 걷어내야 정답이
# 0.9+ 로 올라가고 바닥에 오답만 남는다.
#
# 목록은 **prod 실측으로 확정한 닫힌 집합**이다(2026-08-29):
#   우리 이름(complexes APT·JGC 48,202건) — 전부 괄호 안에만 등장한다
#     주상복합 6,341 / 도시형 6,020 / 민간임대 479 / 주거복합 15 / 실버주택 10
#   K-apt 이름(kapt_complex_map 11,803건) — 전부 **괄호 없이** 본문에 붙어 온다
#     주상복합 52 / 도시형생활주택 13 / 도시형 14
# ⚠ 그래서 "괄호 안만" 지우면 안 된다 — 우리 쪽만 지워지고 K-apt 쪽은 남아 오히려
# 격차가 벌어진다(드라이런 실측: "대산(주상복합)" ↔ "대산주상복합아파트" 가 1.000
# → 0.500 으로 추락. 세대수 130/131 로 같은 단지인데 오탈락). **괄호 유무와 무관하게
# 분류어 자체를 양쪽에서 제거**해야 두 표기가 같은 축에 놓인다.
#
# 나머지 괄호 내용(동 101동·A동, 차수 2차, 번지 69-1)은 그대로 **보존**한다 —
# 지우면 형제 단지가 같은 정규형이 된다(위 경고 참조).
# 긴 것부터 지운다 — "도시형생활주택" 을 "도시형" 이 먼저 먹으면 "생활주택" 이 남는다.
_CATEGORY_TAGS = (
    "도시형생활주택",
    "주상복합",
    "주거복합",
    "실버주택",
    "민간임대",
    "도시형",
)
_CATEGORY_TAG_RE = re.compile("|".join(_CATEGORY_TAGS))


def _strip_category_tags(name: str) -> str:
    """분류 꼬리표를 괄호 유무와 무관하게 제거 — 동·차수 등 나머지는 보존.

    "빌리브라디체(주상복합)"      → "빌리브라디체()"        (뒤이어 괄호 기호가 제거됨)
    "대산주상복합아파트"           → "대산아파트"            (K-apt 무괄호 표기)
    "루체스타 도시형생활주택"       → "루체스타 "
    "래미안(101동,주상복합)"      → "래미안(101동,)"        (동은 남는다)
    "경희궁의아침(4단지)"         → "경희궁의아침(4단지)"   (무변경)

    빈 괄호·잔여 콤마는 뒤따르는 `_PAREN_RE`·`_NON_NAME_RE` 가 정리하므로
    여기서 따로 다듬지 않는다(정규화 단계 하나가 한 가지 일만 하게 둔다).
    """
    return _CATEGORY_TAG_RE.sub("", name)


def normalize_complex_name(name: str | None) -> str:
    """단지명 비교용 정규형 — 분류 꼬리표·괄호 기호·공백·'아파트' 접미사 제거.

    K-apt 와 네이버가 같은 단지를 "경희궁의아침4단지" / "경희궁의아침(4단지)"
    처럼 다르게 표기하므로, 표기 차이를 걷어낸 뒤 유사도를 잰다.

    두 가지를 **다르게** 다룬다:
      · 분류 꼬리표(주상복합·도시형생활주택·민간임대…)는 **괄호 유무와 무관하게
        제거** — 우리는 "(주상복합)", K-apt 는 "주상복합" 으로 같은 뜻을 다르게
        표기해서, 한쪽만 지우면 격차가 오히려 벌어진다.
      · 그 외 괄호 내용(차수 "(4단지)", 동 "(101동)")은 기호만 떼고 **내용 보존** —
        차수 숫자는 형제 단지를 가르는 결정적 신호라 지우면 1단지와 4단지가
        100% 일치해버린다.
    """
    if not name:
        return ""
    text = _strip_category_tags(name)
    text = _PAREN_RE.sub("", text)
    text = _NON_NAME_RE.sub("", text)
    text = _APT_SUFFIX_RE.sub("", text)
    return text.strip().lower()


def name_similarity(a: str | None, b: str | None) -> float:
    """정규화 후 difflib 유사도 0~1. 한쪽이 비면 0."""
    na, nb = normalize_complex_name(a), normalize_complex_name(b)
    if not na or not nb:
        return 0.0
    return SequenceMatcher(None, na, nb).ratio()


def ordinal_tokens(name: str | None) -> set[str]:
    """이름에서 차수 신호를 뽑는다 — {"1","2"} 같은 숫자 집합. 없으면 빈 집합.

    차수 = "N차 / N단지 / N블록 / NBL". 형제 단지를 가르는 결정적 신호라
    이름 유사도와 **별개의 축**으로 본다(자매 수집기 service_official_price 의
    "형제 단지 신호(잉여 숫자) 배제"와 같은 취지지만, 거기가 부분포함 잉여
    문자열의 숫자 유무를 보는 휴리스틱인 데 반해 여기선 차수 토큰을 명시적으로
    뽑아 값끼리 비교한다 — 이 수집기는 양쪽 이름 전체를 늘 갖고 있어 더 정확한
    판정이 가능하다).

    정규화된 문자열에서 뽑는다 — 원문 "제 2 차"·"(2단지)" 의 공백·괄호를 이미
    걷어낸 뒤라야 같은 패턴 하나로 잡힌다.
    """
    text = normalize_complex_name(name)
    if not text:
        return set()
    return {m.group(1).lstrip("0") or "0" for m in _ORDINAL_RE.finditer(text)}


def ordinal_conflict(a: str | None, b: str | None) -> bool:
    """양쪽 차수가 **서로 모순**이면 True(= 형제 단지라 탈락).

    "모순"은 값이 다른 것과 다르다 — 한쪽이 다른 쪽의 부분집합이면 모순이 아니라
    **한쪽이 차수를 더 적어놓은 것**이다:

      {1} vs {3}      → 충돌   1단지와 3단지는 양립 불가한 형제 단지
      {2} vs {2,7}    → 무충돌 "분성마을2단지부영" ↔ "…부영(북부부영7차)" — 단지
                              차수 2 는 일치하고, 7 은 시공 차수라는 별개 축이다
      {6,1} vs {1}    → 무충돌 "현대아이파크홈타운6차1단지" ↔ "…1단지" — 같은 이유
      {} vs {1}       → 무충돌 정보 부족 (`ordinal_ambiguous` 소관)

    부분집합 관계는 "차수가 다르다"가 아니라 "한쪽이 정보를 더 갖고 있다"이므로,
    충돌로 단정하지 않고 `ordinal_ambiguous` 를 거쳐 **세대수 게이트가 결정**하게
    넘긴다(대조 가능·±15% 통과면 채택, 대조 불가면 탈락).

    ⚠ 모순인 경우엔 세대수가 일치해도 탈락시킨다 — 같은 브랜드 1단지/2단지가
    비슷한 세대수로 지어지는 게 흔해서, 세대수 게이트가 형제 단지를 못 거른다
    (실측: "방주기픈샘2차" ↔ "방주기픈샘1차아파트" ratio 0.857 로 통과했었다).
    """
    ta, tb = ordinal_tokens(a), ordinal_tokens(b)
    if not ta or not tb:
        return False
    # 부분집합(같은 집합 포함)이면 모순이 아니다.
    return not (ta <= tb or tb <= ta)


def ordinal_ambiguous(a: str | None, b: str | None) -> bool:
    """차수 정보가 한쪽에 치우쳐 있으면 True — 세대수 없이는 못 가르는 모호 신호.

    두 경우를 함께 잡는다:
      · 한쪽에만 차수가 있음    "동익파크" vs "동익파크1차"
      · 한쪽이 차수를 더 가짐   "분성마을2단지부영" vs "…부영(북부부영7차)"({2} ⊂ {2,7})

    둘 다 "이름만으로는 같은 단지인지 형제인지 알 수 없다"는 같은 상태다. 호출부는
    세대수를 대조할 수 있으면 그 판정에 맡기고, 대조 불가면 보수적으로 버린다.
    양쪽 차수가 완전히 같으면(예: {2} vs {2}) 모호하지 않다 — False.
    """
    ta, tb = ordinal_tokens(a), ordinal_tokens(b)
    return ta != tb and (ta <= tb or tb <= ta)


def _substring_related(a: str | None, b: str | None) -> bool:
    """정규화 후 한쪽이 다른 쪽을 통째로 품는가 — 지역·동명 프리픽스 회수용.

    실측 패턴: 우리 "강릉송정신원아침도시" ↔ K-apt "신원아침도시아파트"(지역
    접두어), 우리 "현대4차" ↔ K-apt "상계현대4차아파트". 글자 수 차이가 커서
    difflib 점수는 0.75~0.8 로 낮지만 포함 관계가 명확한 같은 단지다.

    ⚠ 짧은 쪽이 _SUBSTRING_MIN_LEN 미만이면 포함으로 치지 않는다 — "한신아파트"는
    접미사 제거 후 "한신"(2글자)이라 "한신더휴"·"한신休"·"한신플러스" 아무 데나
    걸려 완화 임계가 폭발한다(자매 수집기 service_official_price._PARTIAL_MIN_LEN
    과 같은 취지·같은 값). 브랜드명 두 글자는 서로 다른 단지의 공통 접두어일 뿐
    같은 단지라는 증거가 못 된다.
    """
    na, nb = normalize_complex_name(a), normalize_complex_name(b)
    if not na or not nb:
        return False
    if min(len(na), len(nb)) < _SUBSTRING_MIN_LEN:
        return False
    return na in nb or nb in na


def _count_over_one(raw) -> int | None:
    """기본정보의 숫자 칸 하나 — 1보다 큰 정수로 읽히면 그 값, 아니면(빈칸·0·1·글자·무한대) None."""
    try:
        count = int(float(raw))
    except (TypeError, ValueError, OverflowError):
        return None
    return count if count > 1 else None


def household_from_basis(basis: dict) -> int | None:
    """기본정보 응답에서 세대수를 뽑는다 — `kaptdaCnt` 가 비면 None, `hoCnt` 도 있으면 둘 중 작은 쪽.

    `kaptdaCnt` 는 면적 구간 칸(kaptMparea60·85·135·136)의 합으로 오는데 구간이 서로 겹쳐 부푼다
    (2026-12-23 실측 단지 109805: 0+1153+1153+0 = 2306.0, hoCnt 와 실제는 1,153). 겹쳐 더하면 커지기만 하므로
    `hoCnt` 는 **상한을 낮추는 데만** 쓴다. 혼자서는 안 믿는다 — kaptdaCnt 가 0 인 주상복합은 hoCnt 가 세대가
    아닌 호까지 센다(실측 단지 151197 서면4차: 우리 607 · hoCnt 741 · kaptdaCnt 0.0, 이름·동이 같은 맞는 짝).
    """
    household = _count_over_one(basis.get("kaptdaCnt"))
    if household is None:
        return None
    ho_count = _count_over_one(basis.get("hoCnt"))
    return household if ho_count is None else min(household, ho_count)


# kapt_complex_map 칸 ← 기본정보(getAphusBassInfoV5) 글자 칸 (V079)
_BASIS_TEXT_COLUMNS = {
    "builder": "kaptBcompany",
    "office_tel": "kaptTel",
    "heat_type": "codeHeatNm",
    "road_address": "doroJuso",
}


def _basis_text(raw) -> str | None:
    """글자 칸 하나 — 앞뒤 공백을 뺀 원문. 빈 글자·"-"·"0"·글자가 아닌 값은 None."""
    text = raw.strip() if isinstance(raw, str) else ""
    return None if text in ("", "-", "0") else text


def _basis_floor(raw) -> int | None:
    """층수 칸 — 1~200 정수(글자 "27"·27.0 포함)만, 아니면 None(국내 가장 높은 건물이 123층)."""
    try:
        floor = float(raw)
    except (TypeError, ValueError, OverflowError):
        return None
    return int(floor) if 1 <= floor <= 200 and floor.is_integer() else None


def basis_extra_columns(basis: dict | None) -> dict:
    """기본정보 응답에서 시공사·관리사무소 전화·난방·도로명 주소·최고층을 뽑는다 (V079, 세션 583).

    값이 없어도 다섯 칸을 **늘 전부** 돌려준다 — 저장(upsert)이 넘긴 칸만 덮으므로, 칸을 빼면
    짝이 바뀐 단지에 옛 단지의 값이 남는다.
    """
    basis = basis or {}
    columns = {col: _basis_text(basis.get(key)) for col, key in _BASIS_TEXT_COLUMNS.items()}
    columns["top_floor"] = _basis_floor(basis.get("kaptTopFloor"))
    return columns


def household_within_tolerance(ours: int | None, theirs: int | None) -> bool | None:
    """세대수 게이트. 통과 True / 탈락 False / 대조 불가(한쪽 없음) None.

    None 을 별도로 돌려주는 이유: 호출부가 "대조 불가"일 때 이름 임계를
    강화하는 보완 규칙을 적용해야 하는데, False 와 뭉뚱그리면 그 분기를
    만들 수 없다.
    """
    if not ours or not theirs or ours <= 0 or theirs <= 0:
        return None
    return abs(ours - theirs) / max(ours, theirs) <= _HOUSEHOLD_TOLERANCE


def approve_year_conflicts(ours: str | None, theirs: str | None, ratio: float) -> bool:
    """이름이 덜 닮은 짝(0.85 미만)의 준공 연도가 2년 이상 다르면 True — 남의 단지다.

    한쪽이라도 연도를 모르면("00000000" 같은 채움값 포함) False(판단하지 않는다). 세대수가 우연히 비슷한 남의 단지를 잡는다:
    당진송산청광(299세대·2016) ↔ 당진 송산 세안(290세대·1993)이 앞 게이트를 다 지났다(2026-12-27 실측).
    같은 날 기존 연결 표본 33곳(0.85 미만)은 연도 차이가 모두 0 이었다.
    """
    a, b = str(ours or "").strip()[:4], str(theirs or "").strip()[:4]
    if ratio >= _NAME_RATIO_MIN_NO_HOUSEHOLD or not (a.isdigit() and b.isdigit()):
        return False
    return all(1930 <= int(y) <= 2100 for y in (a, b)) and abs(int(a) - int(b)) > 1


def strict_name_gate_passes(ours: str | None, theirs: str | None, ratio: float) -> bool:
    """세대수를 **끝내 모를 때** 쓰는 엄격 이름 게이트 — 통과 True.

    두 규칙을 함께 본다(PR #433):
      · 차수 정보가 한쪽에 치우침(모호) → 탈락. "동익파크" 가 무차수 단지인지
        "동익파크1차" 의 축약인지 가릴 근거가 없다.
      · 이름 임계 0.85(한쪽이 다른 쪽을 통째로 품는 포함관계면 0.6).

    ⚠ 이 게이트는 "세대수를 **아직** 모르는" pass 1 이 아니라 "세대수를 **알 수
    없음이 확정된**" pass 2(basis 수신 후)에서만 발동해야 한다 — 아래
    `pick_best_match(strict_when_unknown=...)` 주석 참조.
    """
    if ordinal_ambiguous(ours, theirs):
        return False
    threshold = (
        _NAME_RATIO_MIN_SUBSTRING
        if _substring_related(ours, theirs)
        else _NAME_RATIO_MIN_NO_HOUSEHOLD
    )
    return ratio >= threshold


def pick_best_match(
    cpx, candidates: list[dict], *, strict_when_unknown: bool = True
) -> tuple[dict, float] | None:
    """같은 법정동 후보들 중 최적 1건. 게이트 미통과·동률이면 None.

    candidates 는 {"kaptCode","kaptName","kaptdaCnt"(선택)} 형태의 dict 목록.

    ⚠ **`strict_when_unknown` 이 이 함수의 핵심 구분**이다. 세대수가 없는 상태에는
    성격이 다른 두 가지가 있는데, 이걸 한 덩어리로 다루면 정답을 잘라낸다:

      · **아직 모름**(pass 1, `strict_when_unknown=False`) — 목록 API
        (getTotalAptList4)는 kaptdaCnt 를 아예 안 준다. 즉 후보 선별 단계에서는
        **모든 단지**가 예외 없이 "세대수 없음"이다. 여기서 엄격 규칙을 걸면
        basis 를 받으면 세대수가 일치했을 정답까지 전멸한다(2026-08-31 prod 실측:
        전국 재매칭에서 746건 오탈락 — 예: "분성마을2단지부영" ↔ "…(북부부영7차)"
        952/952). 그래서 pass 1 은 **느슨하게** 본다: 차수 **모순**만 탈락시키고
        이름 임계는 기본값 0.6.
      · **알 수 없음 확정**(pass 2, `strict_when_unknown=True`) — basis 를 부르고도
        세대수가 0/NULL 이면 이름 말고는 근거가 없다. 이때 비로소
        `strict_name_gate_passes` 의 엄격 규칙(0.85 / 차수 모호 탈락)이 정당하다.

    후보 하나가 통과하려면:
      (a) **차수 모순 탈락** — 양쪽 차수가 서로 부분집합이 아니면 점수·세대수 불문
          탈락({1} vs {3}). 세대수와 무관한 규칙이라 pass 1 에서 즉시 적용한다
          (형제 단지에 basis 쿼터를 태우지 않는 이득도 있다). 부분집합
          ({2} vs {2,7})은 모순이 아니라 모호라 (c) 로 넘긴다.
      (b) **세대수 게이트** — 대조 가능하고 ±15% 밖이면 탈락.
      (c) **이름 임계** — 대조 가능하면 0.6. 대조 불가면 `strict_when_unknown` 에
          따라 갈린다(True 면 엄격 게이트, False 면 기본 0.6).
    """
    scored: list[tuple[float, dict]] = []
    for cand in candidates:
        kapt_name = cand.get("kaptName")
        ratio = name_similarity(cpx.complex_name, kapt_name)
        household_ok = household_within_tolerance(
            cpx.total_household_count, cand.get("kaptdaCnt")
        )

        # (a) 차수 모순 — 항상 탈락. 세대수가 일치해도 예외 없다(형제 단지는
        #     세대수가 비슷하게 지어져 세대수 게이트로는 못 거른다).
        #     부분집합은 모순이 아니라 모호이므로 아래 (c) 로 흘려보낸다.
        if ordinal_conflict(cpx.complex_name, kapt_name):
            continue

        # (b) 세대수가 명백히 다르면 이름이 아무리 비슷해도 다른 단지다.
        if household_ok is False:
            continue

        # (c) 이름 임계
        if household_ok is None and strict_when_unknown:
            # 세대수를 알 수 없음이 **확정**된 상태 — 엄격 게이트.
            if not strict_name_gate_passes(cpx.complex_name, kapt_name, ratio):
                continue
        elif ratio < _NAME_RATIO_MIN:
            # 세대수 대조 통과, 또는 "아직 모름"(pass 1) — 기본 임계만 본다.
            continue
        scored.append((ratio, cand))

    if not scored:
        return None

    best_ratio = max(score for score, _ in scored)
    top = [cand for score, cand in scored if score == best_ratio]
    if len(top) > 1:
        # 동점이 여럿이면 어느 쪽인지 알 수 없다 — 찍지 않고 버린다.
        logger.info(
            "[kapt_match] 단지 %s(%s) 최고점 동률 %d건 — 탈락",
            cpx.complex_no, cpx.complex_name, len(top),
        )
        return None
    return top[0], best_ratio


def _fetch_all_kapt(limit_pages: int = _MAX_LIST_PAGES) -> tuple[list[dict], bool]:
    """전국 K-apt 목록 전량 페이지네이션. 반환 (rows, is_complete).

    is_complete=False 는 "중간에 끊긴 부분 목록"이라는 뜻이다. 부분 목록으로도
    매칭 자체는 안전하다(upsert 라 기존 매칭을 지우지 않는다) — 다만 그 회차의
    낮은 매칭 수가 '정상 완료'로 보고되면 조용한 퇴행이 되므로, 호출자가 이
    플래그로 job 에 경고를 남길 수 있게 분리해 돌려준다.
    """
    collected: list[dict] = []
    total_count = 0
    page = 1
    while page <= limit_pages:
        items, total = fetch_apt_list_page(page, _LIST_PAGE_SIZE)
        if total:
            total_count = total
        if not items:
            break
        collected.extend(items)
        if total_count and len(collected) >= total_count:
            break
        page += 1

    is_complete = bool(total_count) and len(collected) >= total_count
    if not is_complete:
        logger.warning(
            "[kapt_match] 목록 조기 종료 의심: %d/%s건만 수집",
            len(collected), total_count or "?",
        )
    return collected, is_complete


def _resolve_reverse_conflicts(proposals: list[tuple]) -> tuple[list[tuple], int]:
    """역방향 충돌 해소 — 한 kaptCode 를 노리는 우리 단지가 여럿이면 최고점 1개만.

    반환 (생존 목록, 탈락 수).

    ⚠ `pick_best_match` 는 **정방향**("우리 단지 1 vs kapt 후보 N")만 막는다.
    반대 방향("우리 단지 N vs kapt 후보 1")은 무방어였고, 라이브 스모크에서
    10그룹·21단지가 같은 kaptCode 에 중복 배정됐다(전부 1차/2차 형제 단지).
    complex_no 가 PK 라 upsert 로는 이 중복을 막을 수 없다 — 서로 다른 행이므로.

    동률이면 **전원 탈락**시킨다. `pick_best_match` 의 정방향 동률 규칙과 대칭인
    보수 원칙 — 오매칭(남의 단지 관리비를 사실처럼 표시)은 미매칭보다 훨씬 나쁘다.
    """
    by_code: dict[str, list[tuple]] = {}
    for item in proposals:
        by_code.setdefault(item[1]["kaptCode"], []).append(item)

    survivors: list[tuple] = []
    dropped = 0
    for kapt_code, group in by_code.items():
        if len(group) == 1:
            survivors.append(group[0])
            continue

        best_ratio = max(ratio for _, _, ratio in group)
        top = [item for item in group if item[2] == best_ratio]
        if len(top) > 1:
            logger.info(
                "[kapt_match] kaptCode %s 역방향 동률 %d단지(%s) — 전원 탈락",
                kapt_code, len(top), ", ".join(c.complex_no for c, _, _ in top),
            )
            dropped += len(group)
            continue

        logger.info(
            "[kapt_match] kaptCode %s 를 %d단지가 경합 — %s(%.4f) 채택, %d단지 탈락",
            kapt_code, len(group), top[0][0].complex_no, best_ratio, len(group) - 1,
        )
        survivors.append(top[0])
        dropped += len(group) - 1

    return survivors, dropped


def _clear_conflicting_mappings(db, complex_no: str, kapt_code: str) -> None:
    """이번 배정과 충돌하는 옛 매칭 정리 + 무효해진 관리비 삭제.

    두 가지 cross-run 오염을 함께 막는다:

    1. **다른 단지가 쥔 같은 kapt_code** (#1 cross-run) — 이번 실행이 kaptCode X 를
       단지 B 에 붙이는데 옛 실행이 X 를 단지 A 에 붙여뒀다면 두 행이 공존해 두
       단지가 같은 관리비를 보여준다. 이번 배정과 **충돌하는 행만** 지우므로 부분
       목록 실행에서도 안전하다(무관한 매칭은 건드리지 않는다).
    2. **이 단지의 kapt_code 가 바뀐 경우** (#3) — kapt_management_costs 는
       complex_no 로만 조인되므로(price_queries.get_latest_kapt_cost), 매칭만
       갈아끼우면 옛 K-apt 단지의 금액이 새 이름과 나란히 표시된다. 재수집될
       때까지 틀린 값이 사실처럼 보이므로 옛 코드 수집분을 무효화한다.
       (같은 kapt_code 재확인이면 지우지 않는다 — 매달 전량 재수집은 단지당
       22콜이라 쿼터가 터진다.)

    호출자의 upsert 와 같은 트랜잭션에서 돌아 중간 상태가 노출되지 않는다.
    """
    # 1. 다른 단지가 쥔 같은 kapt_code
    stale = (
        db.query(KaptComplexMap)
        .filter(
            KaptComplexMap.kapt_code == kapt_code,
            KaptComplexMap.complex_no != complex_no,
        )
        .all()
    )
    for row in stale:
        logger.info(
            "[kapt_match] 중복 배정 정리: kaptCode %s 를 쥐고 있던 단지 %s 매칭 삭제",
            kapt_code, row.complex_no,
        )
        db.query(KaptManagementCost).filter(
            KaptManagementCost.complex_no == row.complex_no
        ).delete(synchronize_session=False)
        db.delete(row)

    # 2. 이 단지의 kapt_code 가 바뀌었으면 옛 코드로 모은 관리비 무효화
    current = db.query(KaptComplexMap).filter(
        KaptComplexMap.complex_no == complex_no
    ).one_or_none()
    if current is not None and current.kapt_code != kapt_code:
        logger.info(
            "[kapt_match] 단지 %s 재매칭 %s → %s — 옛 코드 관리비 무효화",
            complex_no, current.kapt_code, kapt_code,
        )
        db.query(KaptManagementCost).filter(
            KaptManagementCost.complex_no == complex_no
        ).delete(synchronize_session=False)
        # 옛 짝의 미공개 기록(V068)도 지운다 — 매칭 upsert 는 넘긴 칸만 갱신하므로 그대로
        # 두면 새 짝이 최대 7일 건너뛰어진다(세션 426 검사관 A·C).
        current.cost_blank_checked_at = None


def _find_unconfirmed_mappings(
    db,
    run_started_at: datetime,
    keep: set[str] | frozenset[str] = frozenset(),
    keep_codes: set[str] | frozenset[str] = frozenset(),
) -> list[KaptComplexMap]:
    """이번 전량 실행이 재확인하지 않은 옛 매칭(정리 대상)을 고른다 — 지우지는 않는다.

    `keep` — 이번 회차에 기본정보 받기가 **실패해** 재확인을 못 한 단지(complex_no).
    "규칙에서 탈락" 이 아니라 "확인 못 함" 이므로 지우지 않는다(세션 426 — 예전엔 실패가
    None 으로 와 엄격 이름 게이트에서 떨어진 단지의 매칭·관리비가 여기서 지워졌다).
    `keep_codes` — 그 실패한 시도의 K-apt 코드. 역방향 경합에서 진 기존 짝(W→K)은 이긴 쪽
    (X→K)의 기본정보가 실패하면 아무도 K 를 재확인하지 못한 것이므로 함께 남긴다(세션 426 검사관).

    ⚠ **전량 목록(list_complete=True) 실행에서만** 부른다. 전국 K-apt 목록을 다 받아
    전 단지를 다시 심사한 회차라면, 여기서 살아남지 못한 옛 행은 "새 규칙에서 통과하지
    못하는 짝"이라는 뜻이다. upsert 는 갱신만 하므로 그런 행은 손대지 않으면 옛
    (느슨한) 규칙 시절의 오매칭이 그대로 남아 남의 단지 관리비를 계속 보여준다.

    부분 목록(list_complete=False)에서는 절대 부르지 않는다 — 그 회차가 못 본 단지와
    "규칙에서 탈락한 단지"를 구분할 수 없어서, 전량 삭제 사고가 난다.

    판정 기준은 `matched_at < 실행 시작 시각` 이다. 이번 실행이 재확인한 행은 upsert 가
    matched_at 을 갱신하므로 반드시 실행 시작 이후 값을 갖는다.
    """
    # keep 은 수천 건일 수 있어 SQL NOT IN 대신 파이썬에서 거른다(파라미터 수 한도 회피).
    return [
        row
        for row in db.query(KaptComplexMap)
        .filter(KaptComplexMap.matched_at < run_started_at)
        .all()
        if row.complex_no not in keep and row.kapt_code not in keep_codes
    ]


def _find_code_changed_links(links: list, survivors: list[tuple]) -> list:
    """회차 시작 때 연결 중 이번 배정이 관리비를 지우게 될 것 — 연결 하나는 한 번만 센다.

    `_clear_conflicting_mappings` 의 두 갈래와 같다: ⓐ 그 단지의 새 K-apt 코드가 지금 코드와 다름 ·
    ⓑ 지금 코드를 다른 단지가 가져감. 이 길은 matched_at 을 새로 찍거나 행을 바로 지워 회차 끝 정리의
    멈춤이 못 세므로, 번호가 한꺼번에 바뀐 목록이 오면 여기서 먼저 멈춰야 한다.
    """
    new_code = {cpx.complex_no: cand["kaptCode"] for cpx, cand, _ in survivors}
    new_owner = {cand["kaptCode"]: cpx.complex_no for cpx, cand, _ in survivors}
    return [
        link
        for link in links
        if new_code.get(link.complex_no, link.kapt_code) != link.kapt_code
        or new_owner.get(link.kapt_code, link.complex_no) != link.complex_no
    ]


def _purge_brake_trips(stale_count: int, linked_before: int) -> bool:
    """잃을 연결이 비정상으로 많은가 — 100건 이상**이면서** 회차 시작 때 연결 수의 10% 초과."""
    return (
        stale_count >= _PURGE_BRAKE_MIN_COUNT
        and stale_count > linked_before * _PURGE_BRAKE_MAX_RATIO
    )


def _log_brake_targets(rows: list) -> None:
    """멈춘 회차가 지우지 않고 남긴 연결 목록 — 사람이 보고 판단할 재료(절차 = details.md)."""
    for row in rows:
        logger.info(
            "[kapt_match] 멈춤 대상: 단지 %s ↔ %s(%s)", row.complex_no, row.kapt_code, row.kapt_name,
        )


def _purge_unconfirmed_mappings(db, stale: list[KaptComplexMap]) -> int:
    """`_find_unconfirmed_mappings` 가 고른 옛 매칭 + 그 관리비 삭제. 반환 = 삭제 건수.

    관리비도 함께 지운다 — kapt_management_costs 는 complex_no 로만 조인돼서
    (price_queries.get_latest_kapt_cost) 매칭만 지우면 금액이 고아로 남아, 다음
    매칭이 붙는 순간 옛 K-apt 단지의 금액이 새 이름과 나란히 표시된다.
    """
    for row in stale:
        logger.info(
            "[kapt_match] 정리: 단지 %s ↔ %s(%s) 이 새 규칙에서 재확인 안 됨 — 매칭·관리비 삭제",
            row.complex_no, row.kapt_code, row.kapt_name,
        )
        db.query(KaptManagementCost).filter(
            KaptManagementCost.complex_no == row.complex_no
        ).delete(synchronize_session=False)
        # 표를 직접 적는다 — `db.delete(row)` 면 공유 DB 가드가 row 의 표를 못 풀어 complexes 삭제로 본다.
        db.query(KaptComplexMap).filter(
            KaptComplexMap.complex_no == row.complex_no
        ).delete(synchronize_session=False)
    return len(stale)


def _costs_round_running() -> bool:
    """관리비 받기(kapt_costs) 회차가 running 인가 — 조회만 하고 바로 닫는다.

    기다리는 동안 트랜잭션·연결을 쥐고 있지 않으려고 부를 때마다 짧은 세션을 따로 연다
    (연결 창고 최대 20 + Supabase 세션 모드 연결 한도 30). 죽은 채 남은 running 행도 센다 — 서버 일감 점검이 3시간 뒤
    정리하므로, 그 드문 경우 매칭은 최대 시간 뒤 failed 로 끝나고 알림이 간다(받아들이는 동작).
    """
    with SessionLocal() as probe:
        return (
            probe.query(CrawlJob.id)
            .filter(CrawlJob.job_type == _COST_JOB_TYPE, CrawlJob.status == "running")
            .first()
            is not None
        )


def _wait_for_costs_round() -> bool:
    """관리비 받기 회차가 끝나기를 기다린다. 반환 = 시작해도 되는가(False 면 최대 시간을 넘김)."""
    waited = 0
    while _costs_round_running():
        if waited >= _MATCH_WAIT_MAX_SEC:
            return False
        logger.info(
            "[kapt_match] 관리비 받기가 도는 중 — 끝나기를 기다림 (%d분째, 최대 %d분)",
            waited // 60, _MATCH_WAIT_MAX_SEC // 60,
        )
        time.sleep(_MATCH_WAIT_POLL_SEC)
        waited += _MATCH_WAIT_POLL_SEC
    return True


def _town_key(code: str | None) -> str:
    """법정동코드를 동·읍·면까지만 남긴다 — 끝 두 자리(리)를 00 으로.

    K-apt 는 읍·면 단지에 리 코드까지 적는데(천상리 …25) 우리 `cortar_no` 는 읍·면(…00)까지만 있다.
    열 자리를 그대로 견주면 읍·면 단지가 하나도 안 붙는다(2026-12-27 실측 0/3,343). 도시의 동은
    원래 00 이라 달라지지 않는다. 리가 다른 남의 단지는 이름·세대수 게이트가 거른다.
    """
    return (code or "").strip()[:8] + "00"


def match_kapt_complexes(scheduler_job_id: str = "kapt_match") -> dict:
    """K-apt 단지 목록 ↔ 우리 단지 매칭 (월 1회).

    법정동(cortar_no)으로 후보를 좁힌 뒤 이름 유사도·세대수로 거른다.
    매칭 확정분만 getAphusBassInfoV5 를 한 번 더 호출해 복도유형·세대수를 채운다
    (확정 전에 부르면 후보 전량에 API 를 태워 쿼터가 터진다).

    관리비 받기(kapt_costs) 회차가 돌고 있으면 목록을 받기 전에 최대 45분 기다린다(세션 427).
    그 뒤에도 돌고 있으면 시작하지 않고 failed(`costs_running`) — 관리자 버튼은
    routers/admin/collect.py 가 기다리지 않고 409 를 돌려준다.
    """
    db = SessionLocal()
    # 잡 행(running)을 기다리기 **전에** 만든다 — 재시작 게이트·관리비 회차(match_running)·재수집
    # 스크립트가 "매칭이 시작됐다" 를 봐야, 기다리는 사이 새 관리비 회차가 끼어들지 않는다.
    # commit 뒤라 이 세션은 기다리는 동안 트랜잭션을 쥐고 있지 않다.
    job = _record_job(db, _MATCH_JOB_TYPE, scheduler_job_id)
    try:
        if not _wait_for_costs_round():
            _fail_job(db, job, _MATCH_COSTS_RUNNING_WORDS)
            logger.error(
                "[kapt_match] 관리비 받기가 %d분 뒤에도 돌고 있어 시작하지 않음",
                _MATCH_WAIT_MAX_SEC // 60,
            )
            return {"matched": 0, "error": "costs_running"}
        # 정리(reconciliation) 기준선 — 이 시각보다 오래된 matched_at 은 "이번 실행이
        # 재확인하지 않은 옛 행"이다. 목록 조회 전에 찍어야 실행 도중 갱신분을 안 놓친다.
        # 기다림이 끝난 **뒤** 찍는다 — 기준선은 잡 행을 만든 시각이 아니라 심사를 시작한 시각이다.
        run_started_at = utcnow()
        kapt_rows, list_complete = _fetch_all_kapt()
        if not kapt_rows:
            _fail_job(db, job, "K-apt 목록 조회 실패 (0건)")
            logger.error("[kapt_match] 목록 0건 — API 실패로 판단")
            return {"matched": 0, "error": "kapt_list_empty"}

        # 법정동 → K-apt 후보 목록
        by_bjd: dict[str, list[dict]] = {}
        for row in kapt_rows:
            bjd = (row.get("bjdCode") or "").strip()[:10]
            if len(bjd) != 10:
                continue
            by_bjd.setdefault(_town_key(bjd), []).append(row)

        # ⚠ ORM 객체가 아니라 **열 값 묶음(Row)** 으로 받는다 — 아래에서 단지마다 커밋하는데,
        # 세션이 expire_on_commit 이라 ORM 객체면 커밋 뒤 첫 속성 접근이 SELECT 를 다시 날려
        # 기본정보 호출 동안 트랜잭션(complexes 잠금)이 또 열린다. Row 는 만료되지 않는다.
        targets = (
            db.query(
                Complex.complex_no,
                Complex.complex_name,
                Complex.cortar_no,
                Complex.total_household_count,
                Complex.use_approve_ymd,
            )
            .filter(
                Complex.real_estate_type_code.in_(("APT", "JGC")),
                Complex.cortar_no.isnot(None),
            )
            .all()
        )
        # 대량 삭제 멈춤 판정의 재료 — 이번 회차가 연결을 하나도 쓰기 전 모습(위와 같은 이유로 Row).
        links_before = db.query(
            KaptComplexMap.complex_no, KaptComplexMap.kapt_code, KaptComplexMap.kapt_name
        ).all()
        linked_before = len(links_before)
        code_before = {link.complex_no: link.kapt_code for link in links_before}
        # 대상 조회의 트랜잭션을 여기서 닫는다 — 이 뒤로는 기본정보 호출 동안 트랜잭션을 쥐지 않고,
        # 단지 하나를 저장할 때마다 짧게 열고 닫는다(세션 456: 회차 내내 complexes 잠금이 이어졌다).
        db.commit()

        # ── pass 1: 후보 선별만 (API 호출 0) ──
        # 여기서 kaptCode 별로 모아 "한 K-apt 단지를 여러 우리 단지가 노리는"
        # 역방향 충돌을 먼저 해소한다. pass 2 에서야 생존자에만 basis 를 부른다.
        proposals: list[tuple] = []   # (cpx, cand, ratio)
        skipped = 0
        for cpx in targets:
            candidates = by_bjd.get(_town_key(cpx.cortar_no))
            if not candidates:
                skipped += 1
                continue
            # 목록 API 에는 kaptdaCnt 가 없어 여기선 세대수가 **아직 모름**이다
            # (알 수 없음 확정이 아니다) → 엄격 규칙은 pass 2 로 미룬다.
            best = pick_best_match(cpx, candidates, strict_when_unknown=False)
            if best is None:
                skipped += 1
                continue
            cand, ratio = best
            proposals.append((cpx, cand, ratio))

        survivors, dropped = _resolve_reverse_conflicts(proposals)
        skipped += dropped

        # 번호 대량 변경 멈춤 — 기본정보를 부르기 **전에**, 아직 아무것도 쓰지 않았을 때 판정한다.
        code_changed = _find_code_changed_links(links_before, survivors)
        if _purge_brake_trips(len(code_changed), linked_before):
            _log_brake_targets(code_changed)
            _fail_job(
                db, job,
                f"관리비 단지 번호 {len(code_changed):,}건이 한꺼번에 바뀌어 멈췄어요 — "
                "기존 연결은 그대로 두었어요",
            )
            logger.error(
                "[kapt_match] 번호 대량 변경 멈춤 — 바뀔 연결 %d건 / 회차 시작 때 연결 %d건, 아무것도 쓰지 않음",
                len(code_changed), linked_before,
            )
            return {
                "matched": 0,
                "skipped": skipped,
                "code_change_blocked": len(code_changed),
                "error": "codes_mass_changed",
            }

        # ── pass 2: 생존자만 basis 보강 → 세대수 재게이트 → 저장 ──
        matched = 0
        # 기본정보 받기가 실패한 단지 — 기존 행을 덮어쓰지도, 새로 저장하지도, 정리로
        # 지우지도 않는다(세션 426). "응답은 왔는데 빈 답"은 같은 짝일 때만 든다(세션 583).
        basis_failed: set[str] = set()
        # 실패한 시도의 K-apt 코드 — 역방향 경합에서 진 기존 짝(W→K)도 정리에서 지킨다.
        basis_failed_codes: set[str] = set()
        # 저장 중 DB 오류로 되돌린 단지(와 그 K-apt 코드) — 기존 연결을 재확인하지 못했으므로
        # 기본정보 실패와 같은 이유로 회차 끝 정리에서 지킨다.
        save_failed: set[str] = set()
        save_failed_codes: set[str] = set()
        for index, (cpx, cand, ratio) in enumerate(survivors):
            # 확정분만 기본정보 보강. 새 짝인데 응답이 비면(None) 매칭 자체는 저장한다.
            corridor, household = None, None
            try:
                basis = fetch_apt_basis_info(cand["kaptCode"])
            except KaptApiError as exc:
                # 실패를 "세대수 모름" 으로 다루면 기존 행의 복도유형·세대수를 None 으로
                # 덮거나, 엄격 이름 게이트 탈락 → 회차 끝 정리가 매칭·관리비를 지운다.
                if exc.is_quota:
                    # 한도 초과(22)는 기다려도 안 풀린다 — 남은 단지를 1.5초씩 헛호출(약 4시간)
                    # 하지 않고, 이 단지와 남은 생존 단지 전부를 실패로 세어 끊는다.
                    for rest_cpx, rest_cand, _ in survivors[index:]:
                        basis_failed.add(rest_cpx.complex_no)
                        basis_failed_codes.add(rest_cand["kaptCode"])
                    logger.warning(
                        "[kapt_match] 기본정보 한도 초과 — 남은 %d단지는 이번 회차에 건드리지 않고 멈춤 (%s)",
                        len(survivors) - index, exc,
                    )
                    break
                basis_failed.add(cpx.complex_no)
                basis_failed_codes.add(cand["kaptCode"])
                logger.info(
                    "[kapt_match] 기본정보 받기 실패 — 단지 %s kaptCode=%s 기존 연결 유지 (%s)",
                    cpx.complex_no, cand["kaptCode"], exc,
                )
                continue
            if (not basis or _is_blank_item(basis)) and code_before.get(cpx.complex_no) == cand["kaptCode"]:
                # 같은 짝인데 답이 통째로 비었다 — 단지가 바뀐 게 아니라 정부 답이 빈 것이다.
                # 받기 실패처럼 기존 행을 그대로 둔다(덮으면 멀쩡한 전화·시공사·복도유형이 지워진다 · 세션 583).
                # 코드(basis_failed_codes)는 넣지 않는다 — 같은 코드를 쥔 옛 중복 행까지 지켜져 두 단지가 한 전화를 보인다.
                basis_failed.add(cpx.complex_no)
                logger.info("[kapt_match] 기본정보가 빈 답 — 단지 %s kaptCode=%s 기존 값 유지", cpx.complex_no, cand["kaptCode"])
                continue
            if basis:
                corridor = basis.get("codeHallNm")
                household = household_from_basis(basis)

            # ⚠ 세대수 게이트 재판정 — 여기가 게이트 ③이 실제로 발동하는 유일한 지점이다.
            # pick_best_match 는 **목록 API 후보**로 호출되는데 getTotalAptList4 응답에는
            # kaptdaCnt 가 없다 → 그 안의 household_within_tolerance 는 항상 None(대조 불가)
            # 이라 이름 임계 0.85(포함관계 시 0.6) 강화만 걸린다. 세대수를 실제로 아는
            # 시점은 방금 getAphusBassInfoV5 를 부른 지금뿐이므로, 여기서 다시 대조하지
            # 않으면 "법정동 같고 이름 0.85 이상이면 세대수가 3배 달라도 확정"이 되어
            # 3중 게이트가 사실상 2중으로 퇴화한다.
            # ⚠ 차수 **모순**(a)은 세대수와 무관한 규칙이라 pass 1 에서 이미 걸렀다
            # (basis 쿼터 절약). 여기서 재판정하지 않는다.
            household_ok = household_within_tolerance(
                cpx.total_household_count, household
            )
            if household_ok is False:
                logger.info(
                    "[kapt_match] 세대수 게이트 탈락: %s(%s) 우리 %s vs kapt %s(%s)",
                    cpx.complex_no, cpx.complex_name,
                    cpx.total_household_count, household, cand.get("kaptName"),
                )
                skipped += 1
                continue

            used = (basis or {}).get("kaptUsedate")
            if approve_year_conflicts(cpx.use_approve_ymd, used, ratio):
                logger.info(
                    "[kapt_match] 준공 연도 게이트 탈락: %s(%s) 우리 %s vs kapt %s(%s)",
                    cpx.complex_no, cpx.complex_name, cpx.use_approve_ymd, used, cand.get("kaptName"),
                )
                skipped += 1
                continue

            # basis 를 부르고도 세대수를 모르면(0/NULL, 또는 우리 쪽 세대수 없음)
            # 그때가 "알 수 없음 **확정**" 이다 — 이름 말고 근거가 없으므로 여기서
            # 비로소 엄격 게이트(0.85 / 차수 모호 탈락)를 적용한다. pass 1 에서
            # 걸면 목록 API 에 세대수가 없다는 이유만으로 전 단지가 엄격 규칙을
            # 맞아 정답까지 잘려나간다(2026-08-31 prod 실측 746건 오탈락).
            if household_ok is None and not strict_name_gate_passes(
                cpx.complex_name, cand.get("kaptName"), ratio
            ):
                logger.info(
                    "[kapt_match] 대조 불가 확정 — 엄격 이름 게이트 탈락: %s(%s) vs %s (%.4f)",
                    cpx.complex_no, cpx.complex_name, cand.get("kaptName"), ratio,
                )
                skipped += 1
                continue

            # 단지 하나 = 트랜잭션 하나. 다음 단지의 기본정보 호출 전에 닫는다 — 정리·저장 사이에
            # 외부 호출이 끼지 않으므로 트랜잭션은 이 몇 줄 동안만 열린다.
            try:
                _clear_conflicting_mappings(db, cpx.complex_no, cand["kaptCode"])

                _do_upsert(
                    db,
                    KaptComplexMap,
                    {
                        "complex_no": cpx.complex_no,
                        "kapt_code": cand["kaptCode"],
                        "kapt_name": cand.get("kaptName"),
                        "match_score": round(ratio, 4),
                        "corridor_type": corridor,
                        "kapt_household_count": household,
                        **basis_extra_columns(basis),
                        "matched_at": utcnow(),
                    },
                    "complex_no",
                )
                db.commit()
            except Exception:
                logger.exception("[kapt_match] 단지 %s 저장 실패", cpx.complex_no)
                save_failed.add(cpx.complex_no)
                save_failed_codes.add(cand["kaptCode"])
                # 이 단지만 되돌린다 — 앞 단지들은 이미 커밋됐고, 다음 단지는 깨끗한 세션에서 간다.
                try:
                    db.rollback()
                except Exception:
                    logger.warning("[kapt_match] 단지 %s 되돌리기도 실패", cpx.complex_no, exc_info=True)
                continue
            matched += 1

            if matched % _MATCH_PROGRESS_EVERY == 0:
                logger.info("[kapt_match] 진행: %d건 매칭 저장", matched)

        db.commit()

        # 실패 판정(기본정보 실패 + 저장 실패) — matched==0 가드보다 **먼저** 본다. 그래야 전부
        # 실패한 회차가 "매칭 실패" 가 아니라 그 원인으로 기록된다. 실패 합 > 연결이면 정리도 건너뛴다
        # (저장 실패가 쌓이는 장면 = 회차 도중 DB 가 멈춤 — completed 로 끝나면 알림이 안 간다).
        failure_notes: list[str] = []
        if basis_failed:
            failure_notes.append(
                f"단지 기본정보 {len(basis_failed)}건 받기 실패 — "
                "그 단지들은 기존 연결을 그대로 두었어요(다음 달 다시 시도)"
            )
        if save_failed:
            failure_notes.append(
                f"단지 {len(save_failed)}건 저장 실패 — "
                "그 단지들은 기존 연결을 그대로 두었어요(다음 달 다시 시도)"
            )
        if len(basis_failed) + len(save_failed) > matched:
            _fail_job(db, job, " · ".join([*failure_notes, f"연결 {matched}건"]))
            logger.error(
                "[kapt_match] 기본정보 실패 %d건 + 저장 실패 %d건 > 연결 %d건 — 정리 건너뜀",
                len(basis_failed), len(save_failed), matched,
            )
            return {
                "matched": matched,
                "skipped": skipped,
                "basis_failed": len(basis_failed),
                "save_failed": len(save_failed),
                "error": (
                    "basis_mostly_failed"
                    if len(basis_failed) >= len(save_failed)
                    else "save_mostly_failed"
                ),
            }

        # silent failure 가드 (env_air.py 세션 280 패턴 답습): 대상 단지가 있는데
        # 한 건도 못 붙였으면 '완료(0)' 위장 대신 failed 로 알린다.
        # (여기 오면 실패 합이 0 이다 — 위 판정이 0 < 실패 합인 경우를 먼저 받는다.)
        if matched == 0 and targets:
            _fail_job(db, job, f"대상 단지 {len(targets)}개 전부 매칭 실패 (매칭 0건)")
            logger.error("[kapt_match] silent failure 감지: 대상 %d개 전부 실패", len(targets))
            return {"matched": 0, "skipped": skipped, "save_failed": 0, "error": "no_match"}

        # 전량 실행 정리 — 이번에 재확인되지 않은 옛 매칭은 새 규칙 탈락분이므로 지운다.
        # 부분 목록 회차에서는 "못 본 단지"와 구분이 안 되므로 절대 지우지 않는다.
        # 위 silent failure 가드를 통과한 뒤라야 안전하다(매칭 0건 회차가 전량을
        # 쓸어버리는 사고 차단).
        purged = 0
        if list_complete:
            stale = _find_unconfirmed_mappings(
                db, run_started_at,
                keep=basis_failed | save_failed,
                keep_codes=basis_failed_codes | save_failed_codes,
            )
            # 멈춤 판정은 삭제 **전에** — 이번에 확인한 연결은 단지마다 이미 커밋돼 그대로 남는다.
            if _purge_brake_trips(len(stale), linked_before):
                _log_brake_targets(stale)   # _fail_job 의 되돌리기가 행을 만료시키기 전에
                words = (
                    f"관리비 단지 연결 {len(stale):,}건이 한꺼번에 지워질 뻔해 멈췄어요 — "
                    "기존 연결은 그대로 두었어요"
                )
                _fail_job(db, job, " · ".join([words, *failure_notes, f"연결 {matched}건"]))
                logger.error(
                    "[kapt_match] 대량 삭제 멈춤 — 정리 대상 %d건 / 회차 시작 때 연결 %d건, 하나도 지우지 않음",
                    len(stale), linked_before,
                )
                return {
                    "matched": matched,
                    "skipped": skipped,
                    "purge_blocked": len(stale),
                    "basis_failed": len(basis_failed),
                    "save_failed": len(save_failed),
                    "error": "purge_too_many",
                }
            purged = _purge_unconfirmed_mappings(db, stale)
            db.commit()
            if purged:
                logger.warning("[kapt_match] 새 규칙 미통과 옛 매칭 %d건 정리 완료", purged)

        # ⚠ 2번째 인자는 _complete_job 규약상 **failed** 다(total = processed + failed).
        # 미매칭(skipped)은 실패가 아니라 정상적인 '해당 없음'이므로 0 을 넘긴다 —
        # skipped 를 넘기면 total 이 46,373건만큼 부풀어(라이브 실측 47,606) 실패율
        # 지표가 통째로 망가진다. skipped 는 아래 로그·error_message 로만 관찰한다.
        # 저장 중 DB 오류로 되돌린 단지는 진짜 실패라 여기 센다(평소엔 0).
        _complete_job(db, job, matched, len(save_failed))
        notes: list[str] = []
        if not list_complete:
            # 부분 목록으로 돈 회차임을 job 에 남긴다 — 매칭 수가 평소보다 낮아도
            # '정상 완료'로만 보이면 조용한 퇴행이 된다(관측 가능성 확보).
            notes.append(
                f"부분 목록으로 매칭 (K-apt {len(kapt_rows)}건만 수집) — 다음 회차 재시도 필요"
            )
        # 부분 목록 문구와 이어 붙인다 — 하나가 다른 하나를 덮지 않게.
        notes.extend(failure_notes)
        if notes:
            job.error_message = " · ".join(notes)[:500]
            db.commit()
        logger.info(
            "[kapt_match] 완료: %d 매칭, %d 미매칭, %d 정리, 기본정보 실패 %d, 저장 실패 %d "
            "(대상 %d, K-apt %d건, 목록완전=%s)",
            matched, skipped, purged, len(basis_failed), len(save_failed),
            len(targets), len(kapt_rows), list_complete,
        )
        return {
            "matched": matched,
            "skipped": skipped,
            "purged": purged,
            "basis_failed": len(basis_failed),
            "save_failed": len(save_failed),
            "list_complete": list_complete,
        }
    except Exception as exc:
        _fail_job(db, job, str(exc))
        logger.exception("[kapt_match] 매칭 실패")
        return {"matched": 0, "error": str(exc)}
    finally:
        db.close()


def candidate_cost_months(today: date | None = None) -> list[str]:
    """수집 시도할 YYYYMM 후보 — 최신(당월-3)부터 거꾸로 _COST_MONTH_TRIES 개.

    K-apt 는 약 3개월 지연 공개라(2026-08-27 실측: 202605 가 최신), 당월-3 을
    먼저 시도하고 없으면 더 과거로 물러난다.
    """
    base = today or datetime.now(timezone.utc).date()
    months = []
    year, month = base.year, base.month
    for offset in range(_COST_LAG_MONTHS, _COST_LAG_MONTHS + _COST_MONTH_TRIES):
        total = (year * 12 + (month - 1)) - offset
        months.append(f"{total // 12:04d}{total % 12 + 1:02d}")
    return months


def _fetch_costs_for_month(kapt_code: str, month: str) -> dict[str, int]:
    """한 달치 22개 오퍼레이션 호출 → {op: 금액} 병합. 전부 미공개면 빈 dict.

    ⚠ 호출 실패(`KaptApiError`)는 잡지 않고 그대로 올린다. 여기서 삼키면 공용
    17콜이 통째로 실패하고 개별 5콜만 성공한 회차에 "공용관리비 0원" 인 반쪽
    breakdown 이 만들어지고, 호출자가 그걸 진짜 값으로 저장해버린다.

    ⚠ 공용이 비면(= 그 달 미공개) **개별을 아예 부르지 않는다.** 저장된 7,757행
    전수 실측(2026-09-19, 전 행이 공용 17 + 개별 5 = 22키)에서 "개별은 있는데 공용이 없는" 행은 0건이라 잃는 값이
    없고, 설령 그런 응답이 오더라도 개별만 저장하면 "공용관리비 0원" 인 반쪽 총액이
    되어 위 문단이 금지하는 것과 같은 결함이 된다. 미공개 단지가 한 달에 무는 비용이
    22콜 → 1콜(공용 첫 op)로 줄어든다(`_collect_ops` 의 첫 op 조기 이탈과 짝).
    """
    breakdown = dict(fetch_common_cost(kapt_code, month))
    if not breakdown:
        return {}
    breakdown.update(fetch_individual_cost(kapt_code, month))
    return breakdown


def _summarize(breakdown: dict[str, int], household: int | None) -> dict:
    """항목별 원값 → 공용/개별/총액/세대당 요약.

    공용·개별 구분은 **오퍼레이션 이름이 어느 op 목록에 속하는지**로 판정한다.
    ⚠ 옛 구현은 접미사(V3=공용, V2=개별)로 갈랐는데, 이는 두 서비스의 버전이
    우연히 달랐던 동안만 맞는 판정이었다 — 개별사용료가 V2→V3 로 올라가자
    22개 op 이 전부 "V3" 로 끝나 개별 금액이 통째로 공용에 합산됐다.
    op 목록은 버전이 또 올라가도 함께 갱신되므로 그런 결합이 생기지 않는다.
    """
    individual_ops = frozenset(INDIVIDUAL_COST_OPS)
    common = sum(v for k, v in breakdown.items() if k not in individual_ops)
    individual = sum(v for k, v in breakdown.items() if k in individual_ops)
    total = common + individual
    per_household = (
        int(round(total / household)) if household and household > 0 else None
    )
    return {
        "common_cost": common,
        "individual_cost": individual,
        "total_cost": total,
        "cost_per_household": per_household,
    }


def _probe_api_alive(
    db, months: list[str], include_older_month: bool = False,
) -> tuple[bool, int]:
    """카나리 — "전량 미공개" 회차에서 K-apt 관리비 API 가 살아있나 직접 확인.

    반환 (살아있음, 찔러본 표본 수). 표본이 0건이면 (False, 0).

    표본 = 후보월 창 안에 **이미 저장된** 관리비 행 중 최신 3건. 이 달들은 과거에 실제로
    응답이 왔던 (단지, 달) 조합이라, 지금도 응답하면 API 는 살아있고 이번 회차의 전량
    미공개는 "그 달이 아직 안 열렸다"는 정상 상태다.

    ⚠ 표본을 `months[0]` 행으로 **제한하지 않는다.** 매월 갱신 체제에서는 달이 막 바뀐
    날 months[0] 행이 0건인 게 정상이라, 제한하면 "표본 없음 → failed" 거짓 경보가
    매월 초 울린다. 창 안의 아무 달이나 쓰되 최신 달 우선으로 고른다.

    ⚠ 현재 매핑(kapt_complex_map)과 inner join 한다 — 재매칭·중복 배정 정리는 옛 코드로
    모은 관리비 행을 함께 지우므로(`_clear_conflicting_mappings`), 살아남은 행의
    complex_no 에 붙은 kapt_code 는 그 행을 받아온 바로 그 코드다.

    ⚠ 한 표본당 **첫 op 1콜만** 쓴다(`fetch_common_cost_probe`). 17콜을 다 태우면
    확인 비용이 수집 비용과 같아진다. `KaptApiError` 는 삼키지 않고 올린다 — 호출이
    실패했다면 그건 "살아있다"의 반대 증거라, 호출자의 예외 처리가 받아야 한다.
    단 **남은 표본을 다 찔러 본 뒤에** 올린다(마지막 실패 사유). 한 표본의 실패로
    곧장 올리면 아래 "다른 달 표본"에 닿지 못한다. 쿼터(22)만은 즉시 올린다 —
    남은 표본에 헛호출해도 결과가 같다.

    ⚠ **다른 달 표본 1건 추가**(세션 417 후속, 09-25 실사고): 위 3건은 `cost_month DESC`
    라 저장이 많은 최신 달에 몰린다 — 09-25 엔 3건 전부 202606 이었고, 마침 그 달
    조합만 제공기관 오류(04)를 돌려줘 "API 는 살아있는데 한 달만 고장" 을 못 가렸다.
    그래서 **표본들의 가장 옛 달보다 이전 달 중 최신 저장행 1건**을 더 찌른다(최대 4콜).
    ⚠ 이 1건도 **후보월 창 안**에서만 고른다 — 창 밖 옛 행을 생존 증거로 쓰지 않는다는
    기존 계약(`test_collect_costs_canary_sample_stays_within_candidate_window`: 창 밖 행
    하나뿐이면 표본 0 → failed)은 그대로다. 창 밖 행의 응답은 "엔드포인트가 답한다"
    까지만 증명하고 "지금 창의 달들을 준다" 는 증명하지 못하기 때문이다. 창 안 표본이
    0건이면 추가 표본도 없다(창 안 행이 있었다면 위 3건에 먼저 뽑혔다) → (False, 0).
    ⚠ 이 추가 표본은 `include_older_month=True` 일 때만 — **연속 실패 재확인 경로
    (`_recheck_api_after_failures`) 전용**이다. 전량 빈 응답 가드는 옛 동작(최신 3건)
    그대로다: 거기서 이전 달이 응답해 "살아있음" 이 되면, 저장된 최신 달 조합이 전부
    빈 응답으로 바뀐 상황("자료가 빠졌다")이 completed 로 묻힌다(세션 417 검사관 실측).
    연속 실패 경로의 질문은 "서버가 아예 죽었나" 라 이전 달 응답이 정확한 답이다.
    """
    base = (
        db.query(KaptManagementCost.cost_month, KaptComplexMap.kapt_code)
        .join(KaptComplexMap, KaptComplexMap.complex_no == KaptManagementCost.complex_no)
        .order_by(
            KaptManagementCost.cost_month.desc(),
            KaptManagementCost.fetched_at.desc(),
        )
    )
    samples = list(
        base.filter(KaptManagementCost.cost_month.in_(months))
        .limit(_CANARY_SAMPLE_SIZE)
        .all()
    )
    if include_older_month and samples:
        oldest_sampled = min(month for month, _ in samples)
        older_in_window = [m for m in months if m < oldest_sampled]
        if older_in_window:
            extra = base.filter(KaptManagementCost.cost_month.in_(older_in_window)).first()
            if extra is not None:
                samples.append(extra)
    # 표본 조회의 트랜잭션을 HTTP·재확인 대기(`_recheck_api_after_failures` 의 sleep) 전에 닫는다.
    # 호출자는 단지마다 커밋하므로 여기 남은 쓰기는 없다 — 표본은 Row 라 커밋 뒤에도 읽힌다.
    db.commit()
    last_error: KaptApiError | None = None
    for cost_month, kapt_code in samples:
        try:
            if fetch_common_cost_probe(kapt_code, cost_month):
                return True, len(samples)
        except KaptApiError as exc:
            if exc.is_quota:
                raise
            last_error = exc
    if last_error is not None:
        raise last_error
    return False, len(samples)


def _recheck_api_after_failures(db, months: list[str]) -> tuple[bool, int, KaptApiError | None]:
    """연속 실패 임계 도달 시 — 카나리로 확인하고, 죽어 있으면 쉬었다가 다시 확인.

    반환 (살아있음, 마지막 확인의 표본 수, 마지막 카나리 실패 사유).
    ⚠ 카나리의 `KaptApiError` 는 "죽어 있음" 으로 친다(삼키지 않고 사유를 돌려준다 —
    호출자가 api_down 메시지에 싣는다). 쿼터(22)는 기다려도 안 풀리므로 그대로 올린다.
    ⚠ 표본이 0건이고 오류도 없으면 **대기 없이** 바로 (False, 0, None) — 쉬어도 표본은
    생기지 않는다(210초를 헛되이 붙잡을 이유가 없다). 이 경우 옛 동작(즉시 중단)과 같다.
    """
    probed, error = 0, None
    for delay in (0, *_API_DOWN_BACKOFF_SEC):
        if delay:
            logger.warning(
                "[kapt_costs] 카나리 응답 없음 — %d초 쉬고 다시 확인 (마지막 사유: %s)",
                delay, error,
            )
            time.sleep(delay)
        try:
            alive, probed = _probe_api_alive(db, months, include_older_month=True)
            error = None
        except KaptApiError as exc:
            if exc.is_quota:
                raise
            alive, error = False, exc
        if alive:
            return True, probed, None
        if probed == 0 and error is None:
            return False, 0, None
    return False, probed, error


def collect_kapt_costs(batch_size: int = 500, scheduler_job_id: str = "kapt_costs") -> dict:
    """매칭된 단지의 월별 관리비 수집 (매일) — **매월 최신 공개월로 갱신**.

    대상 선정 계약(2026-09-19 사장님 결정으로 "단지별 3개월에 1회" → "매월 갱신"):
      newest = {단지: 보유한 가장 최신 cost_month}   (후보월 창 밖의 옛 달도 포함)
      to_try = [m for m in months if 그 단지에 행이 없거나 m > newest[단지]]
      to_try 가 비면 → 이번 달치를 이미 가진 단지 → **0콜로 건너뛴다**(훑은 수에도 안 센다)
      아니면 to_try 를 최신 달부터 시도하고, 처음으로 비어있지 않은 달에 저장한다.

    ⚠ **보유월 이하의 달은 절대 다시 부르지 않는다.** 옛 구현은 "후보월 중 아무 달이나
    가지고 있으면 제외(done 셋)" 였는데, 그 규칙의 존재 이유였던 경고 — "target_month
    행만 보면 폴백으로 과거 달을 받은 단지가 매일 22콜×3개월을 무한 재조회한다" — 는
    월 비교로 더 강하게 유지된다. months[1] 보유 단지는 months[0] 첫 op **1콜**(미공개면
    거기서 끝), months[0] 보유 단지는 **0콜**이다.

    저장은 (complex_no, cost_month) upsert 그대로라 달마다 행이 쌓이고, 조회 API 는
    `cost_month DESC` 최신 1건을 주므로 화면은 자동으로 최신 달을 본다 — **DB 스키마 변경 0.**

    처리 순서: **관리비 행이 아예 없는 단지 먼저**, 그다음 `matched_at` 오래된 순.
    화면에 관리비가 아예 안 뜨는 단지가 "한 달 낡은 단지" 보다 급하다(추가 호출 0).

    미공개 건너뛰기(V068, 세션 426): 후보월이 전부 미공개면 `cost_blank_checked_at` 에 회차
    시작 시각을 찍고, 그 시각이 `_BLANK_RECHECK_DAYS`(7)일 안·같은 달(UTC)이면 대기열에서
    뺀다. 수집에 성공하면 지우고, 호출 실패는 건드리지 않는다.

    ⚠ **공개** 단지 하나에 22콜이 나가므로 batch_size 가 곧 쿼터 소모량(×22)이다.
    미공개 단지는 후보월마다 공용 첫 op 1콜에서 끊겨 **3콜**로 끝난다
    (옛 22콜×3개월=66콜 — `_fetch_costs_for_month` 의 근거 참조).
    관리비 두 서비스도 운영계정(10만/일) 전환이 끝나 기본 500 으로 돈다
    (2026-08-31 첫 정기 실행 실측: 하루 kapt 32,035콜, 실패 0·쿼터 에러 0).
    개발계정 시절엔 서비스당 5,000/일(오퍼레이션 합산)이라 배치 500 이면 공용
    17콜만 8,500 으로 넘겨 `KAPT_COST_BATCH_SIZE=250` 으로 낮춰 돌렸었다.

    슬롯 회계: 큐를 순회하며 `collected + failed >= batch_size` 에서 멈춘다.
    **미공개(empty)는 슬롯을 소모하지 않는다** — 3콜로 끝나 쿼터 부담이 공개 단지의
    1/8 이라, 미공개가 앞줄에 몰린 날 배치가 수집 없이 끝나면 안 되기 때문이다.
    대신 `_EMPTY_SCAN_CAP`(2,000) 에 닿으면 루프를 멈춘다(그 상한의 최악 산식은 상수 주석).

    실패 처리 계약:
      · (b) 정상 미공개 → 행을 만들지 않고 `empty` 계수, 잡은 completed (정상)
      · (c) 호출 실패   → **저장하지 않고** `failed` 계수. 그 달 행이 없으므로
                          다음 회차에 자동 재시도된다(to_try 가 그대로 남는다).
      · (c) 중 쿼터 초과(22) → 남은 대상 호출 없이 즉시 중단 + 잡 failed
      · (c) 가 **연속 5단지** → 카나리로 확인. 살아있으면 개별 조합 오류로 보고 계속,
                          죽어 있으면 30/60/120초 쉬며 재확인한 뒤에만 중단 + 잡 failed
      · 카나리 "살아있음" 으로 계속 갔는데 수집 0·실패 ≥1 → 잡 failed(사유 코드 포함).
                          수집 0 인 채로 "살아있음 — 계속" 은 `_ALIVE_CONTINUE_CAP_WHILE_EMPTY`(2)회
                          까지 — 그다음 살아있음이면 그 자리에서 `partial_outage` 로 마감
      · 수집 ≥1 이고 실패 > 수집 → 잡 failed("대부분 오류"). 실패 ≤ 수집이면 부분 성공이라
                          completed + error_message
      · 이미 running 인 kapt_costs 가 있으면 잡 행을 만들지 않고 바로 반환(`already_running`)
      · running 인 kapt_match 가 있어도 잡 행을 만들지 않고 바로 반환(`match_running`)
    부분 저장을 절대 하지 않는 것이 핵심이다 — 공용 실패 + 개별 성공으로
    "공용 0원" 총액을 저장하면 틀린 값이 사실처럼 화면에 뜨고, 그 달 행이 생겨
    다음 달까지 고쳐지지도 않는다.

    ⚠ 조기 중단 2종의 관계 (둘 다 "남은 단지에 헛호출하지 않기" 가 목적):
      ① `is_quota` 즉시 중단 — 한도 초과(22)가 **JSON 으로 와서** 코드가 잡힌 경우.
         원인이 확정적이라 1건만으로 바로 멈춘다.
      ② 연속 실패 중단(본 PR) — 같은 한도 초과라도 **에러가 XML 로 오면** call_api 가
         `resp.json()` 에서 터져 코드 미상 실패로 도착해 ①이 안 선다. 그 사각을
         "연속 N건" 이라는 정황으로 메운다. 개별 단지의 일시 실패와 구분하려고
         연속으로 세고, 성공·정상 미공개가 한 건이라도 끼면 리셋한다.
         ⚠ 정황 판단이라 **바로 멈추지 않는다**(2026-09-25 실사고: 제공기관이 일부
         (단지, 달) 조합에만 04 오류를 줬는데 1.2초 만에 그날 회차를 포기했다). 카나리
         (`_recheck_api_after_failures`)가 살아있다고 하면 계속 가고, 죽어 있어도 대기·
         재확인 뒤에만 멈춘다.
    """
    db = SessionLocal()
    # 이미 도는 회차가 있으면 잡 행을 만들지 않고 바로 돌아간다 — 관리자 버튼 이중 실행·
    # 수동 회차 중 06:20 정기 발화가 같은 단지를 두 스레드로 부르는 것을 막는다.
    # 죽은 채 남은 running 행은 monitor 가 3h(`_STALE_HOURS_BY_TYPE`)에 정리하므로 영구히 막히지 않는다.
    if (
        db.query(CrawlJob.id)
        .filter(CrawlJob.job_type == _COST_JOB_TYPE, CrawlJob.status == "running")
        .first()
        is not None
    ):
        db.close()
        logger.warning("[kapt_costs] 이미 도는 회차 있음 — 이번 실행은 건너뜀")
        return {"collected": 0, "error": "already_running", "message": "이미 도는 회차 있음"}
    # 관리비 단지 연결(kapt_match)이 돌고 있으면 이번 회차는 건너뛴다(세션 426) — 모든 관리비
    # 회차·관리자 버튼에 똑같이. 이유: ① 같은 프로세스가 K-apt 호출 간격(1.5초)을 나눠 써서
    # 둘 다 느려지고 ② 매칭은 짝이 바뀐 단지의 관리비 행을 정리(삭제)하므로, 그 사이 받은 행이
    # 지워지거나 행 잠금으로 서로 기다린다. 매월 21일 14:50 매칭(약 7.5시간 + 꼬리)이 21:00 회차와
    # 겹치는 자리라 21일 저녁 회차는 대개 건너뛴다(매칭이 21:00 전에 끝난 날만 평소대로 돈다).
    # 관리자 버튼은 routers/admin/collect.py 가 같은 조건으로 먼저 409 를 돌려준다.
    if (
        db.query(CrawlJob.id)
        .filter(CrawlJob.job_type == _MATCH_JOB_TYPE, CrawlJob.status == "running")
        .first()
        is not None
    ):
        db.close()
        logger.warning("[kapt_costs] 관리비 단지 연결이 도는 중 — 이번 실행은 건너뜀")
        return {"collected": 0, "error": "match_running", "message": "관리비 단지 연결이 도는 중"}
    job = _record_job(db, _COST_JOB_TYPE, scheduler_job_id)
    # 미공개 기록(V068) — 루프는 단지 번호만 모으고, 관리비 커밋 뒤 `finally` 에서 별도
    # 트랜잭션으로 반영한다. `marks_ready` 는 관리비 커밋 직후 켜고, 전량 빈 응답 실패 분기·
    # api_down 인데 카나리 표본도 빈 응답인 경우·바깥 예외 경로에서 끈다(그 회차의
    # "미공개" 를 믿을 수 없을 때는 기록하지 않는다).
    blank_nos: list[str] = []
    collected_nos: list[str] = []
    marks_ready = False
    skipped_recent_blank = 0
    try:
        # "지금"은 회차 시작 때 한 번만 구한다 — 후보월·미공개 건너뛰기 판정·미공개 기록이
        # 같은 시각을 봐야 회차 도중 자정·월말을 넘겨도 서로 어긋나지 않는다.
        now = utcnow()
        months = candidate_cost_months(now.date())
        target_month = months[0]

        # 단지별 **보유한 가장 최신 수집월** — GROUP BY 1쿼리. 후보월 창 밖의 옛 달도
        # 함께 봐야 "그 단지가 어디까지 받았나"를 알 수 있어 필터를 걸지 않는다.
        # ⚠ 옛 구현은 "후보월 중 아무 달이나 있으면 제외"(done 셋)였다. 그 규칙이 막던
        # 결함 — target_month 행만 보면 폴백으로 과거 달을 받은 단지를 매일 22콜×3개월
        # 무한 재조회 — 은 아래 `m > newest` 월 비교로 더 강하게 유지된다(보유월 이하는
        # 어떤 경우에도 다시 부르지 않는다).
        newest = {
            row[0]: row[1]
            for row in db.query(
                KaptManagementCost.complex_no,
                func.max(KaptManagementCost.cost_month),
            ).group_by(KaptManagementCost.complex_no).all()
        }

        def _to_try(complex_no: str) -> list[str]:
            """이 단지에 아직 시도할 만한 후보월 — 최신 달부터. YYYYMM 문자열 비교."""
            have = newest.get(complex_no)
            if have is None:
                return list(months)
            return [m for m in months if m > have]

        # ⚠ ORM 객체가 아니라 **열 값 묶음(Row)** 으로 받는다 — 아래에서 단지마다 커밋하는데,
        # 세션이 expire_on_commit 이라 ORM 객체면 커밋 뒤 첫 속성 접근이 SELECT 를 다시 날려
        # K-apt 호출 동안 트랜잭션이 또 열린다. Row 는 만료되지 않는다.
        rows = (
            db.query(
                KaptComplexMap.complex_no,
                KaptComplexMap.kapt_code,
                KaptComplexMap.kapt_household_count,
                KaptComplexMap.cost_blank_checked_at,
            )
            .order_by(KaptComplexMap.matched_at.asc())
            .all()
        )
        # 행이 아예 없는 단지 먼저(관리비가 화면에 통째로 안 뜨는 쪽이 급하다), 그다음
        # matched_at 순. sorted 는 안정 정렬이라 같은 그룹 안에서 위 order_by 가 보존된다.
        pending = [r for r in rows if _to_try(r.complex_no)]
        queue = [r for r in pending if not _recently_blank(r.cost_blank_checked_at, now)]
        skipped_recent_blank = len(pending) - len(queue)
        logger.info(
            "[kapt_costs] 최근 %d일 안에 미공개로 확인돼 건너뛴 단지 %d곳",
            _BLANK_RECHECK_DAYS, skipped_recent_blank,
        )
        queue.sort(key=lambda r: r.complex_no in newest)
        # 시작 조회의 트랜잭션을 여기서 닫는다 — 이 뒤로는 K-apt 호출·대기 동안 트랜잭션을
        # 쥐지 않고, 단지 하나를 저장할 때마다 짧게 열고 닫는다(세션 454 실사고: 회차 연결이
        # idle in transaction 5,437초 → complexes 구조 변경 V071 이 잠금 대기로 취소됐다).
        db.commit()

        collected, failed, empty = 0, 0, 0
        quota_exhausted: KaptApiError | None = None
        # 연속 전 op 실패 카운터 — 한 단지라도 성공(또는 정상 미공개)하면 리셋한다.
        consecutive_failures = 0
        api_down: KaptApiError | None = None
        api_down_canary: KaptApiError | None = None  # 중단 직전 카나리의 실패 사유
        api_down_probed = 0
        # 연속 실패 뒤 카나리가 "살아있음" 이라 계속 간 적이 있나 — 회차 마감 규칙(아래)용.
        canary_kept_going = False
        # 수집 0 인 동안 "살아있음 — 계속" 을 몇 번 했나 / 그 상한에 걸려 멈췄나.
        alive_continues_while_empty = 0
        alive_cap_hit = False
        last_failure: KaptApiError | None = None
        scan_capped = False
        # 호출 계측 — 미공개 단지가 **실제로** 쓴 콜 수(설계값 월당 1콜이 지켜지나)와
        # 이번 회차 관리비 호출 총수. 세션 417 전에는 조기 이탈이 한 번도 안 섰는데
        # 로그에 콜 수가 없어 쿼터 카운터를 역산해야만 알 수 있었다.
        run_calls_start = cost_calls_made()
        run_retries_start = retry_calls_made()
        empty_calls = 0
        run_started = time.monotonic()
        budget_exhausted = False
        for mapping in queue:
            # 슬롯: 수집·실패만 센다. 미공개는 3콜뿐이라 슬롯을 먹이면 미공개가 앞줄에
            # 몰린 날 수집이 0건으로 끝난다.
            if collected + failed >= batch_size:
                break
            # 시간 예산 — 최소 1단지는 처리한 뒤부터 본다(예산이 아무리 작아도 회차가
            # 빈손으로 끝나지 않게). 카나리 대기·일시 오류 재시도 sleep 도 경과에 들어간다.
            if (collected + failed + empty) and time.monotonic() - run_started >= _RUN_TIME_BUDGET_SEC:
                budget_exhausted = True
                logger.warning(
                    "[kapt_costs] 시간 예산 %d분 소진 — 수집 %d·실패 %d·미공개 %d 에서 중단, "
                    "남은 단지는 다음 회차",
                    _RUN_TIME_BUDGET_SEC // 60, collected, failed, empty,
                )
                break
            if empty >= _EMPTY_SCAN_CAP:
                scan_capped = True
                logger.warning(
                    "[kapt_costs] 미공개 %d단지 누적 — 스캔 상한(%d) 도달로 중단",
                    empty, _EMPTY_SCAN_CAP,
                )
                break
            calls_before = cost_calls_made()
            try:
                breakdown, used_month = {}, None
                for month in _to_try(mapping.complex_no):
                    # ⚠ 월 폴백은 (b) "그 달은 아직 미공개" 일 때만 의미가 있다.
                    # (c) 호출 실패 때 이전 달로 내려가면, 이미 죽은 API 에 22콜을
                    # 한 번 더 태워 쿼터만 갉아먹고 결과도 같다 → 예외는 즉시 전파.
                    breakdown = _fetch_costs_for_month(mapping.kapt_code, month)
                    if breakdown:
                        used_month = month
                        break
                if not breakdown or used_month is None:
                    # 미공개 단지 — 실패가 아니라 정상적인 '데이터 없음'.
                    # ⚠ 호출 자체는 성공했으므로(200 + 빈 body) API 는 살아있다 →
                    #   연속 실패 카운터를 리셋한다. 여기서 리셋을 빠뜨리면
                    #   "미공개가 드문드문 섞인 정상 회차" 가 조기 중단될 수 있다.
                    consecutive_failures = 0
                    empty += 1
                    empty_calls += cost_calls_made() - calls_before
                    # 미공개 확인 기록 — 7일 안·같은 달이면 다음 회차들이 이 단지를 건너뛴다.
                    # 매핑 행은 여기서 고치지 않고, 회차 결과가 정해진 뒤 따로 반영한다.
                    blank_nos.append(mapping.complex_no)
                    continue

                household = mapping.kapt_household_count
                summary = _summarize(breakdown, household)
                _do_upsert(
                    db,
                    KaptManagementCost,
                    {
                        "complex_no": mapping.complex_no,
                        "cost_month": used_month,
                        "household_count": household,
                        "breakdown": breakdown,
                        "fetched_at": utcnow(),
                        **summary,
                    },
                    ["complex_no", "cost_month"],
                )
                # 단지 하나 = 트랜잭션 하나. 다음 단지의 K-apt 호출 전에 닫는다 — 관리비 행은
                # complexes 를 참조(FK)해 열려 있는 동안 complexes 행 잠금도 같이 쥔다.
                db.commit()
                # 받았으니 미공개 기록은 지운다(다음 달엔 평소처럼 대상이 된다) — 반영은 회차 뒤.
                collected_nos.append(mapping.complex_no)
                collected += 1
                consecutive_failures = 0
            except KaptApiError as exc:
                # (c) 호출 실패 — 이 단지는 **저장하지 않는다**. 그 달 행이 안 생기므로
                # 다음 회차(내일)에 자동으로 다시 대상이 된다(to_try 가 그대로 남는다).
                logger.warning(
                    "[kapt_costs] 단지 %s 호출 실패 — 저장 건너뜀 (%s)",
                    mapping.complex_no, exc,
                )
                failed += 1
                consecutive_failures += 1
                last_failure = exc
                if exc.is_quota:
                    # 일일 한도 초과 — 남은 대상에 호출해봐야 전부 같은 에러다.
                    # 헛호출로 다음 날 쿼터까지 태우지 않도록 배치를 즉시 중단한다.
                    quota_exhausted = exc
                    break
                if consecutive_failures >= _CONSECUTIVE_FAILURE_LIMIT:
                    # 실패가 연달아 N건 — API 장애·한도 초과(XML 에러라 is_quota 가 안 선
                    # 경우)일 수도, 제공기관이 **일부 (단지, 달) 조합에만** 오류를 주는
                    # 부분 장애일 수도 있다(09-25 실사고: 04 봉투). 곧장 포기하지 않고
                    # 카나리로 가린다 — 살아있으면 개별 조합 오류로 보고 계속, 죽어 있으면
                    # `_API_DOWN_BACKOFF_SEC` 만큼 쉬며 재확인한 뒤에만 중단한다.
                    try:
                        alive, probed, canary_error = _recheck_api_after_failures(db, months)
                    except KaptApiError as quota_exc:
                        quota_exhausted = quota_exc  # 카나리가 한도 초과(22) — 즉시 중단
                        break
                    if alive and collected == 0:
                        # 수집 0 인 채로 "살아있음 — 계속" 을 상한만큼 했으면 여기서 마감한다
                        # (표본은 응답하지만 수집 대상은 계속 오류 — 09-25 오후 실사고).
                        if alive_continues_while_empty >= _ALIVE_CONTINUE_CAP_WHILE_EMPTY:
                            canary_kept_going = True
                            alive_cap_hit = True
                            break
                        alive_continues_while_empty += 1
                    if alive:
                        logger.warning(
                            "[kapt_costs] 연속 %d단지 오류(마지막: %s)지만 표본 %d건 중 응답 정상"
                            " — 개별 조합 오류로 보고 계속",
                            consecutive_failures, exc, probed,
                        )
                        canary_kept_going = True
                        consecutive_failures = 0
                        continue
                    api_down = exc
                    api_down_canary = canary_error
                    api_down_probed = probed
                    break
            except Exception:
                logger.exception("[kapt_costs] 단지 %s 처리 실패", mapping.complex_no)
                failed += 1
                # 이 단지만 되돌린다 — 앞 단지들은 이미 커밋됐고, 다음 단지는 깨끗한 세션에서 간다.
                try:
                    db.rollback()
                except Exception:
                    logger.warning("[kapt_costs] 단지 %s 되돌리기도 실패", mapping.complex_no, exc_info=True)
                # ⚠ 여기(예상 못 한 예외)는 연속 카운터를 올리지 않는다 — API 생사
                #   신호가 아니라 우리 쪽 처리 버그일 수 있어, 조기 중단의 근거로는
                #   약하다. 이 경우는 아래 `failed > 0` silent failure 가드가 잡는다.

        # 중단 여부와 무관하게 **여기까지 저장한 정상 단지는 지킨다** — 아래 _fail_job
        # 은 별도 트랜잭션이 아니라 같은 세션이라, 먼저 commit 해두지 않으면 쿼터 중단
        # 시 그날 수집분이 통째로 롤백될 수 있다. (단지마다 이미 커밋하므로 안전망이다.)
        db.commit()
        # 이 회차의 미공개는 실제 200 응답이었다(시간 예산·스캔 상한·쿼터·api_down·카나리
        # 상한 중단 포함) — 아래 전량 빈 응답 실패 분기와, api_down 인데 카나리 표본도 빈
        # 응답인 경우만 다시 끈다.
        marks_ready = True

        # 호출 집계 한 줄 — 중단·완료 어느 경로든 남도록 분기 전에 찍는다.
        # 정상이면 미공개 단지당 평균 ≈ 후보월 수(3) 이하, 17 근처면 조기 이탈이 또 안 선 것.
        logger.info(
            "[kapt_costs] 호출 집계: 미공개 %d단지가 %d콜 사용(단지당 평균 %.1f콜), "
            "이번 회차 관리비 호출 총 %d콜, 일시 오류 재시도 %d콜",
            empty, empty_calls, (empty_calls / empty) if empty else 0.0,
            cost_calls_made() - run_calls_start,
            retry_calls_made() - run_retries_start,
        )

        # 훑은 단지 수 = 수집 + 실패 + 미공개. 선자르기(`targets[:batch_size]`)가 없어져
        # `len(targets)` 를 대신한다. 잔여는 "아직 안 훑은 후보" = 큐 길이 - 훑은 수.
        scanned = collected + failed + empty
        budget_note = (
            f" — 시간 예산 {_RUN_TIME_BUDGET_SEC // 60}분 소진으로 중단" if budget_exhausted else ""
        )

        # 쿼터 초과로 조기 중단 — monitor 가 알아채도록 잡을 failed 로 마감한다.
        # (completed 로 두면 "오늘도 정상 수집" 으로 위장돼 며칠씩 방치된다.)
        if quota_exhausted is not None:
            remaining = len(queue) - scanned
            message = (
                f"쿼터 초과(22) — {scanned}단지 처리 후 중단, 잔여 {remaining} "
                f"(수집 {collected}, 실패 {failed}, 미공개 {empty})"
            )
            _fail_job(db, job, message)
            logger.error("[kapt_costs] %s", message)
            return {
                "collected": collected, "failed": failed, "empty": empty,
                "remaining": remaining, "error": "quota_exceeded",
                "skipped_recent_blank": skipped_recent_blank,
            }

        # 연속 전 op 실패로 조기 중단 — 쿼터 중단과 같은 이유로 잡을 failed 로 마감한다.
        # (쿼터 중단과 별개 분기인 이유: 원인이 확정된 22 와 달리 이쪽은 "코드 미상 실패가
        #  연달아 났다"는 정황 판단이라, 사람이 로그를 보고 원인을 가려야 한다.)
        if api_down is not None:
            if api_down_probed and api_down_canary is None:
                # 저장행이 있는 단지(예전에 자료가 왔던 조합)까지 빈 응답 — 이번 회차의
                # "미공개" 는 믿을 수 없으니 기록하지 않는다(세션 426 재검사 🟡1).
                marks_ready = False
            remaining = len(queue) - scanned
            message = (
                f"연속 {_CONSECUTIVE_FAILURE_LIMIT}단지 호출 실패 — API 장애/한도 의심, "
                f"잔여 {remaining} (수집 {collected}, 실패 {failed}, 미공개 {empty}, "
                f"마지막 오류: {api_down}; "
                + (
                    f"생존 확인 호출도 실패 — {sum(_API_DOWN_BACKOFF_SEC)}초 대기 뒤 중단: "
                    f"{api_down_canary})"
                    if api_down_canary else
                    f"생존 확인 {api_down_probed}건도 빈 응답 — "
                    f"{sum(_API_DOWN_BACKOFF_SEC)}초 대기 뒤 중단)"
                    if api_down_probed else
                    "생존 확인 표본 없음)"
                )
            )
            _fail_job(db, job, message)
            logger.error("[kapt_costs] %s", message)
            return {
                "collected": collected, "failed": failed, "empty": empty,
                "remaining": remaining, "error": "api_down",
                "skipped_recent_blank": skipped_recent_blank,
            }

        # 연속 실패 뒤 카나리가 "서버는 살아있다" 고 해서 끝까지 갔는데 한 건도 못 모은
        # 회차 — 아래 ① 가드도 잡지만, 그 문구("대상 N개 중 수집 0건")로는 "우리 쪽이
        # 아니라 제공기관이 조합마다 오류를 준다" 는 사실과 사유 코드가 안 보인다.
        # 수집이 1건이라도 있으면 부분 성공이라 정상(completed) — 이 분기에 안 온다.
        # 그중 "살아있음 — 계속" 을 수집 0 인 채로 상한만큼 하고 또 살아있음이 나와 멈춘
        # 회차는 사유를 따로 적는다 — 끝까지 간 것이 아니라 도중에 스스로 멈췄다(잔여 포함).
        if alive_cap_hit:
            remaining = len(queue) - scanned
            message = (
                f"표본은 응답하지만 수집 0인 채 실패 {failed}·미공개 {empty} — 회차 중단"
                f"(카나리 '살아있음' {_ALIVE_CONTINUE_CAP_WHILE_EMPTY}회 뒤), 잔여 {remaining} "
                f"(마지막 오류: {last_failure})"
            )
            _fail_job(db, job, message)
            logger.error("[kapt_costs] %s", message)
            return {
                "collected": 0, "failed": failed, "empty": empty,
                "remaining": remaining, "error": "partial_outage",
                "skipped_recent_blank": skipped_recent_blank,
            }
        if canary_kept_going and collected == 0 and failed > 0:
            message = (
                f"공공데이터 서버는 응답하지만 {failed}단지 전부 오류 — 수집 0 "
                f"(미공개 {empty}, 마지막 오류: {last_failure})"
                + budget_note
            )
            _fail_job(db, job, message)
            logger.error("[kapt_costs] %s", message)
            return {
                "collected": 0, "failed": failed, "empty": empty,
                "error": "partial_outage",
                "skipped_recent_blank": skipped_recent_blank,
            }

        # ── silent failure 가드 2종의 관계 ──
        # 아래 두 가드는 "수집 0건" 을 서로 다른 원인으로 잡는다. 이 PR 로 (c) 호출
        # 실패가 예외 → `failed` 로 잡히게 되면서, 1번 가드가 담당하는 범위가 넓어졌다:
        #   ① 아래 `failed > 0` 가드  — 예외로 죽은 회차. 이제 API 호출 실패(쿼터·키·
        #      점검·파싱)가 전부 여기 잡힌다. 예전엔 이것들이 조용한 None → 빈 dict →
        #      `empty` 로 새어 ②에만 의존했다.
        #   ② 전량 빈 응답 가드 — 예외는 없는데 훑은 단지가 전부 미공개. 이제는
        #      "진짜로 전부 미공개" 이거나, API 가 200 + 빈 body 로 무응답화한 경우다.
        #      표본이 작으면(임계 미만) 정상 미공개와 구분이 안 돼 판정을 보류하고,
        #      표본이 충분하면 **카나리**(아래)로 API 생사를 직접 확인한다.
        # 즉 ①이 1차 방어선이고 ②는 ①을 빠져나가는 무증상 장애용 그물이다.
        # (세션 417 후속) ① 의 조건을 만족하는 회차 중 "연속 실패 뒤 카나리가 살아있다고
        # 해서 계속 간" 회차는 바로 위 `partial_outage` 분기가 먼저 받는다 — 결과(failed)는
        # 같고 문구만 사유 코드가 보이게 바뀐다. 카나리를 한 번도 안 거친 회차는 ① 그대로다.
        #
        # silent failure 가드: 대상이 있는데 한 건도 저장 못 했고 그 원인이
        # '미공개'가 아니라 실패라면 '완료(0)' 위장 대신 failed 로 알린다.
        # (일부만 미공개인 경우는 정상이므로 completed 로 둔다 — 오탐 방지)
        if collected == 0 and scanned and failed > 0:
            _fail_job(
                db, job,
                f"대상 {scanned}개 중 수집 0건 (실패 {failed}, 미공개 {empty})"
                + budget_note,
            )
            logger.error(
                "[kapt_costs] silent failure 감지: 대상 %d개 수집 0건 (실패 %d)",
                scanned, failed,
            )
            return {
                "collected": 0, "failed": failed, "empty": empty, "error": "no_collect",
                "skipped_recent_blank": skipped_recent_blank,
            }

        # ⚠ 전량 빈 응답도 silent failure 다 — 위 가드만으로는 안 잡힌다.
        # (예전엔 `_body` 가 호출 실패·비정상 resultCode 에도 None 을 줘서 breakdown 이
        # 빈 dict 가 되어 `empty` 로 새어들었고, 그 경로가 이 가드의 주 표적이었다.
        # 지금은 그것들이 `KaptApiError` → `failed` 로 잡히므로 위 ① 가드가 먼저 발동한다.)
        # 그래도 이 가드는 남는다 — API 가 HTTP 200 + 정상 구조 + 빈 body 로 무응답화하는
        # 경우는 여전히 예외 없이 `empty` 로만 나타나기 때문이다.
        #
        # 단 "전량 빈 응답"만으로는 부족하고 **표본이 충분할 때만** 판정한다.
        # 개별 단지의 미공개는 흔한 정상 상태라, 대상이 1~2개뿐인 회차(수집이
        # 거의 끝나 잔여분만 남은 날·수동 소량 트리거)에서는 "전량 미공개"가
        # 정상적으로 자주 발생한다 — 그걸 failed 로 올리면 official_price 오탐
        # sweep(세션 369)과 같은 종류의 가짜 경보가 매일 울린다. 임계 미만이면
        # 판정을 보류하고 completed 로 두되, 아래 로그로 관찰은 남긴다.
        #
        # ⚠ 매월 갱신으로 바뀐 뒤로는 "전량 미공개" 가 **장애가 아닌 정상 회차**로도
        # 흔해졌다. 월이 막 바뀌어 K-apt 가 아직 그 달을 안 열었으면, 이미 지난달까지
        # 받아둔 단지들이 줄줄이 months[0] 첫 op 1콜에서 비어 돌아온다 — 그대로 두면
        # 매월 초 며칠간 가짜 경보가 울린다. 그래서 표본이 충분하면 판정을 바로
        # 내리지 않고 **카나리**로 API 생사를 직접 확인한다.
        if collected == 0 and failed == 0 and empty >= _ALL_EMPTY_MIN_TARGETS:
            alive, probed = _probe_api_alive(db, months)
            if alive:
                # API 는 살아있다 = 이번 회차의 전량 미공개는 정상(그 달 미공개).
                # ⚠ total 도 0 으로 둔다 — freshness 헛바퀴 감지가 processed==0 AND
                #   total>0 이라, total 만 남기면 "정상인데 빨강" 이 된다.
                _complete_job(db, job, 0, 0)
                logger.info(
                    "[kapt_costs] 훑은 %d단지 전량 미공개 — 저장행 %d건 생존 확인, "
                    "그 달 미공개로 판단 (기준월 %s)",
                    empty, probed, target_month,
                )
                return {
                    "collected": 0, "failed": failed, "empty": empty,
                    "cost_month": target_month, "canary": "alive",
                    "skipped_recent_blank": skipped_recent_blank,
                }
            # 전량 빈 응답 + 카나리도 빈 응답 = 이번 "미공개" 는 장애일 수 있다. 기록하면 다음
            # 회차 대기열이 비어 completed(0,0) 가 직전 실패를 "복구" 로 풀어 장애가 최대 7일
            # 숨는다(세션 426 검사관 A) — 이 회차의 미공개 기록은 반영하지 않는다.
            marks_ready = False
            message = (
                f"대상 {scanned}개 전부 빈 응답 — API 폐기/키 만료 의심"
                + (f" (생존 확인용 {probed}건도 전부 빈 응답)" if probed else " (생존 확인 표본 없음)")
            )
            _fail_job(db, job, message)
            logger.error("[kapt_costs] 전량 빈 응답 감지: %s", message)
            return {
                "collected": 0, "failed": failed, "empty": empty, "error": "all_empty",
                "skipped_recent_blank": skipped_recent_blank,
            }
        if collected == 0 and scanned and empty == scanned:
            logger.warning(
                "[kapt_costs] 대상 %d개 전량 미공개 — 표본이 작아 장애 판정 보류",
                scanned,
            )

        # ⚠ total_items 는 **훑은 단지 수** 여야 한다. collected+failed 로 두면 전량
        # 미공개일 때 total=0 이 되어, freshness 의 헛바퀴 감지(processed==0 AND
        # total>0, routers/admin/freshness.py)가 영영 발동하지 않는다.
        # (위 카나리 경로만은 의도적으로 total=0 — 거기선 "정상"이 확인됐다.)
        #
        # 수집은 있었지만 실패가 수집보다 많으면 failed 로 마감한다 — 한 단지만 성공해도
        # completed 가 되면 monitor 가 직전 crawl_failed 를 "✅ 복구" 로 풀어 버려, 대부분이
        # 오류인 장애가 정상 복구로 보인다(세션 417 최종 검사관 A). 실패 ≤ 수집은 아래 그대로
        # completed + error_message(부분 성공).
        if collected and failed > collected:
            message = (
                f"실패 {failed}단지 > 수집 {collected}단지 — 대부분 오류"
                f"(마지막 사유: {last_failure or '서버 기록 참고'}, 미공개 {empty})"
                + budget_note
            )
            _fail_job(db, job, message)
            logger.error("[kapt_costs] %s", message)
            return {
                "collected": collected, "failed": failed, "empty": empty,
                "cost_month": target_month, "error": "mostly_failed",
                "skipped_recent_blank": skipped_recent_blank,
            }
        _complete_job(db, job, collected, scanned - collected)
        if failed:
            # 부분 성공(수집 ≥1 · 실패 ≥1)은 completed 로 두되, 실패가 있었다는 사실과 마지막
            # 사유를 남긴다 — 인기 단지 잡의 "N/50개 단지 실패" 선례(completed + error_message)와
            # 같은 방식. 이 줄이 없으면 관리자 화면에서 04 부분 장애가 "정상 완료" 로만 보인다.
            job.error_message = (
                f"{failed}단지 호출 실패(마지막 사유: {last_failure or '서버 기록 참고'})"
                + budget_note
            )
            db.commit()
        logger.info(
            "[kapt_costs] 완료: %d 수집, %d 실패, %d 미공개, 최근 미공개라 건너뜀 %d "
            "(대상 %d, 기준월 %s)%s",
            collected, failed, empty, skipped_recent_blank, scanned, target_month,
            (f" — 미공개 스캔 상한 {_EMPTY_SCAN_CAP} 도달로 중단" if scan_capped else "")
            + budget_note,
        )
        return {
            "collected": collected,
            "failed": failed,
            "empty": empty,
            "cost_month": target_month,
            "skipped_recent_blank": skipped_recent_blank,
        }
    except Exception as exc:
        marks_ready = False  # 결과를 믿을 수 없는 회차 — 미공개 기록 반영 안 함
        _fail_job(db, job, str(exc))
        logger.exception("[kapt_costs] 수집 실패")
        return {
            "collected": 0, "error": str(exc),
            "skipped_recent_blank": skipped_recent_blank,
        }
    finally:
        if marks_ready:
            # 관리비 행은 이미 커밋됐다. 기록 반영이 실패해도 잡 결과는 그대로 둔다 —
            # 기록을 잃으면 다음 회차에 다시 확인할 뿐이라 손해가 없다.
            try:
                _persist_blank_marks(db, blank_nos, collected_nos, now)
            except Exception as exc:
                logger.warning(
                    "[kapt_costs] 미공개 기록 반영 실패(잡 결과는 그대로, 다음 회차에 다시 확인): %s",
                    exc,
                )
                try:
                    db.rollback()
                except Exception:
                    logger.warning("[kapt_costs] 미공개 기록 반영 실패 뒤 rollback 도 실패", exc_info=True)
        db.close()
