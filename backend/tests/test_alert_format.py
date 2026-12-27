"""크롤링 장애 메시지 포맷 테스트 — format_issue_message
실행: python -m pytest tests/test_alert_format.py -v

DB 의존 없는 순수 함수 — 정상/엣지 케이스를 dict 입력만으로 검증.
"""

from datetime import datetime, timezone
from unittest.mock import patch

import pytest

from crawler.alert_format import format_issue_message

# 테스트용 헤더 컨텍스트 — 17:40 KST (= 08:40 UTC).
# ⚠ 세션 406 정정: 원래 이 줄은 "17:40 KST 가정" 주석을 달고 값은 `17:40 UTC`(= KST
# 02:40)를 넣고 있었다. 주석과 값이 9시간 어긋나 있었던 것 — 알림 시각이 UTC 로
# 나가던 실제 버그와 같은 혼동이다. 이제 헤더는 KST 로 찍히므로, 주석이 말하던
# 의도대로 값도 KST 17:40 이 되게 UTC 08:40 을 넣는다(단언의 (17:40) 은 그대로 유효).
_NOW = datetime(2026, 5, 19, 8, 40, tzinfo=timezone.utc)


def _ctx(active_count: int = 1) -> dict:
    """헤더 컨텍스트 팩토리."""
    return {"active_count": active_count, "now": _NOW}


def test_failed_message_has_header_and_body():
    """정상: crawl_failed → 헤더 🔴 + job_type + 처리율 포함"""
    data = {
        "job_type": "complex_articles", "count": 1, "error": "네이버 502",
        "processed": 40, "total": 50, "last_completed_at": "2026-05-19T04:00:00+00:00",
    }
    msg = format_issue_message("crawl_failed", data, event="new", header_ctx=_ctx())
    assert msg.startswith("[서버 알림] 🔴 <b>자료 수집에 문제가 생겼어요</b> — 안 풀린 문제 1개 (17:40)")
    # 세션 407 — 영문 job_type 대신 우리말 이름. 영문이 다시 보이면 회귀다.
    assert "단지 매물 가져오기" in msg
    assert "complex_articles" not in msg
    assert "40/50 (80%)" in msg
    # 세션 407 — 행동 안내는 "손님 화면 영향 + 아침에 알려주세요" 두 줄이 됐다.
    assert "손님 화면은 그대로" in msg
    assert "Claude" in msg


def test_failed_message_multiple_count_shows_extra():
    """정상: count>1 이면 '외 N건' 표기"""
    data = {"job_type": "popular_crawl", "count": 3, "error": "타임아웃",
            "processed": 0, "total": 0}
    msg = format_issue_message("crawl_failed", data, event="new", header_ctx=_ctx())
    assert "외 2건" in msg
    # total=0 → 0 나눗셈 없이 처리. 세션 417 최종 검사관 A: 실패 본문은 이 경우 "건수를 세지
    # 않는 작업" 대신 줄 자체를 뺀다(건수를 세는 작업이 한 번도 성공 못 한 경우엔 그 말이 거짓).
    assert "건수를 세지 않는 작업" not in msg
    assert "마지막으로 잘 됐을 때 처리한 양" not in msg


def test_failed_body_omits_amount_line_without_completed_record():
    """마지막 completed 기록이 없으면(monitor 가 None 을 넘김) 처리한 양 줄을 생략한다.

    옛 코드는 `_rate(None, None)` → "건수를 세지 않는 작업이에요" 를 찍어, 한 번도 성공 못 한
    kapt_costs 같은 작업에 거짓 설명을 붙였다. 뮤테이션: `if data.get("total")` 가드를 지우면 FAIL.
    """
    data = {"job_type": "kapt_costs", "count": 1,
            "error": "data.go.kr 오류 코드 04(HTTP 에러) — op=x",
            "processed": None, "total": None, "last_completed_at": None}
    msg = format_issue_message("crawl_failed", data, event="new", header_ctx=_ctx())
    assert "마지막으로 잘 됐을 때 처리한 양" not in msg, msg
    assert "건수를 세지 않는 작업" not in msg, msg
    assert "마지막으로 잘 됐던 때" not in msg, msg
    assert "사유 번호 04" in msg, msg


def test_stale_message_body():
    """정상: crawl_stale → 마비 본문 + 재시작 가이드"""
    # ⚠ job_type 은 DB 값(article_detail)이지 스케줄러 잡 id(crawl_details)가 아니다.
    #   옛 픽스처는 스케줄러 id 를 넣고 있었다 — 실제 알림에 그 값이 올 일은 없다
    #   (monitor.py 는 CrawlJob.job_type 을 넣는다). 세션 407 에 실제 값으로 정정.
    data = {"job_type": "article_detail", "count": 2, "stale_hours": 1,
            "started_at": "2026-05-19T15:00:00+00:00"}
    msg = format_issue_message("crawl_stale", data, event="new", header_ctx=_ctx())
    # 세션 407 — 영문 job_type·"마비"(어려운 말) 대신 우리말.
    assert "매물 상세 내용 채우기" in msg
    assert "article_detail" not in msg
    assert "멈춰 있어요" in msg
    # 예약은 맥미니가 돌린다(세션 584) — 집 서버를 다시 켜라고 하지 않는다
    assert "맥미니" in msg and "서버를 다시 켜" not in msg


# ── 시각 표기 = KST 통일 가드 (세션 406) ──────────────────────────────────
#
# 사장님이 읽는 알림에 UTC 가 그대로 나가 "언제 난 장애인지" 혼동을 일으킨 실사고
# (2026-09-14 알림 6건)의 회귀 가드. 헤더(HH:MM)와 본문(MM-DD HH:MM) 양쪽을 본다.


def test_header_time_is_kst_not_utc():
    """헤더 괄호 시각이 KST 로 변환되는지 — UTC 원본이 그대로 나가면 FAIL.

    08:40 UTC = 17:40 KST. 변환이 빠지면 (08:40) 이 찍힌다.
    """
    data = {"job_type": "x", "count": 1, "error": "e", "processed": 1, "total": 1}
    msg = format_issue_message("crawl_failed", data, event="new", header_ctx=_ctx())
    assert "(17:40)" in msg, f"헤더가 KST 가 아니다: {msg.splitlines()[0]}"
    assert "(08:40)" not in msg, "UTC 시각이 그대로 노출됐다"


def test_header_time_handles_naive_datetime_as_utc():
    """naive datetime 도 UTC 로 간주해 KST 변환 — 로컬 시간대 의존 차단.

    서버 로컬(KST)에서는 우연히 맞고 CI·컨테이너(UTC)에서 어긋나는 종류의
    버그를 막는다(timezone-consistency 룰).
    """
    naive = datetime(2026, 5, 19, 8, 40)  # tzinfo 없음
    data = {"job_type": "x", "count": 1, "error": "e", "processed": 1, "total": 1}
    msg = format_issue_message(
        "crawl_failed", data, event="new",
        header_ctx={"active_count": 1, "now": naive},
    )
    assert "(17:40)" in msg, f"naive 를 UTC 로 보고 KST 변환해야 한다: {msg.splitlines()[0]}"


def test_stale_started_at_is_readable_kst():
    """본문 '시작:' 이 ISO 원문이 아니라 KST `MM-DD HH:MM` 인지.

    실사고 알림에 `2026-09-14T03:20:00.008990+00:00` 가 그대로 찍혔다 —
    길고 UTC 라 사장님이 읽을 수 없었다.
    """
    data = {"job_type": "article_detail_backfill", "count": 1, "stale_hours": 4,
            "started_at": "2026-09-14T03:20:00.008990+00:00"}
    msg = format_issue_message("crawl_stale", data, event="new", header_ctx=_ctx())
    # 세션 407 에 "시작:" → "시작한 때:" 로 낱말만 바뀌었다(시각 형식은 그대로).
    assert "시작한 때: 09-14 12:20" in msg, f"KST MM-DD HH:MM 이어야 한다: {msg}"
    assert "T03:20" not in msg, "ISO 원문이 그대로 노출됐다"
    assert "+00:00" not in msg, "UTC 오프셋이 그대로 노출됐다"


def test_failed_last_completed_at_is_readable_kst():
    """본문 '마지막 완료:' 도 동일하게 KST `MM-DD HH:MM`."""
    data = {"job_type": "complex_articles", "count": 1, "error": "네이버 502",
            "processed": 40, "total": 50,
            "last_completed_at": "2026-05-19T04:00:00+00:00"}
    msg = format_issue_message("crawl_failed", data, event="new", header_ctx=_ctx())
    # 세션 407 에 "마지막 완료:" → "마지막으로 잘 됐던 때:" 로 낱말만 바뀌었다.
    assert "마지막으로 잘 됐던 때: 05-19 13:00" in msg, f"KST 변환이 빠졌다: {msg}"
    assert "+00:00" not in msg


def test_stamp_falls_back_to_raw_on_unparsable():
    """파싱 불가한 값이면 원문 그대로 — 시각 표시 때문에 알림 자체가 깨지면 안 된다."""
    data = {"job_type": "x", "count": 1, "stale_hours": 1, "started_at": "알 수 없음"}
    msg = format_issue_message("crawl_stale", data, event="new", header_ctx=_ctx())
    assert "시작한 때: 알 수 없음" in msg


def test_freshness_message_spinning():
    """정상: freshness 헛바퀴 → 'headers 도는데 신규행 0' 문구 + 신선도 링크"""
    data = {"label": "매물", "status": "red", "age_hours": 26, "spinning": True,
            "processed": 53, "total": 53, "new_rows": 0, "link_path": "/admin#freshness"}
    msg = format_issue_message("freshness", data, event="new", header_ctx=_ctx())
    # 세션 407 — 색 코드(red)·"26h" 대신 우리말. 링크는 부연으로 남는다.
    assert "매물" in msg and "한참 안 들어옴" in msg and "26시간째" in msg
    assert "red" not in msg
    # 세션 407 — "(헛바퀴)" 괄호 은어를 뺐다. 쉬운 설명 문장만 남는다.
    assert "새로 저장된 게 하나도 없어요" in msg
    assert "헛바퀴" not in msg
    assert "/admin#freshness" in msg


def test_html_escape_in_error_message():
    """엣지: 본문에 실리는 값에 <script> 가 있으면 HTML 이스케이프 (태그 깨짐·XSS 방어).

    ⚠ 세션 410 에 검사 대상을 `error` → `job_type` 으로 옮겼다. `error` 원문은 이제
    알림에 아예 안 실린다(explain_error 가 모르는 원문을 고정 문장으로 바꾼다) —
    그 필드로는 이스케이프가 **작동해도 관측이 안 되므로** 가드가 장식이 된다.
    `job_type` 은 사전에 없으면 원문이 그대로 흘러 `_esc` 를 실제로 통과하는 값이라
    (job_words 폴백), 이스케이프가 깨지면 이 단언이 FAIL 한다.

    ⚠ 다만 `job_type` 경로는 **운영에서는 도달하지 않는다**(세션 410 검사관 LOW):
    사전에 없는 job_type 은 `tests/test_plain_words.py` 가 CI 에서 막으므로 폴백이
    실제로 쓰일 일이 없다. 그래서 운영 데이터가 실제로 닿는 필드 하나를 함께 본다 —
    해소 알림의 `reason_detail`(`_resolved_line`, reason="unconfirmed")은
    monitor 가 만든 문자열이 `_esc` 를 지나 그대로 본문에 실리는 자리다.
    """
    data = {"job_type": "<script>alert(1)</script>", "count": 1, "error": "boom",
            "processed": 0, "total": 0}
    msg = format_issue_message("crawl_failed", data, event="new", header_ctx=_ctx())
    assert "<script>" not in msg
    assert "&lt;script&gt;" in msg

    # 운영 도달 경로 — 해소 알림의 reason_detail
    resolved = format_issue_message(
        "crawl_failed",
        {
            "alert_key": "crawl_failed:complex_articles",
            "detail": "이전 장애",
            "reason": "unconfirmed",
            "reason_detail": "<script>alert(1)</script>",
        },
        event="resolved",
        header_ctx=_ctx(0),
    )
    assert "<script>" not in resolved, resolved
    assert "&lt;script&gt;" in resolved, resolved


def test_resolved_event_uses_check_emoji():
    """정상: event=resolved → ✅ 헤더 + '정상으로 돌아왔습니다'"""
    data = {"alert_key": "crawl_failed:complex_articles", "detail": "이전 장애"}
    msg = format_issue_message("crawl_failed", data, event="resolved", header_ctx=_ctx(0))
    assert msg.startswith("[서버 알림] ✅ <b>문제가 풀렸어요</b>")
    assert "정상으로 돌아왔습니다" in msg


def test_admin_link_with_frontend_url():
    """정상: FRONTEND_URL 설정 시 절대 링크 — 환경값이 옛 주소여도 링크는 대표 주소(세션 569)"""
    data = {"label": "매물", "status": "red", "spinning": False,
            "processed": None, "total": None, "new_rows": None, "link_path": "/admin#freshness"}
    with patch.dict("os.environ", {"FRONTEND_URL": "https://2u.pe.kr"}, clear=False):
        msg = format_issue_message("freshness", data, event="new", header_ctx=_ctx())
    assert "https://xn--2i0b17tjtjo6d.com/admin#freshness" in msg
    assert "2u.pe.kr" not in msg


def test_admin_link_without_frontend_url():
    """엣지: FRONTEND_URL 미설정 시 경로만 (절대 URL 없음)"""
    data = {"label": "매물", "status": "red", "spinning": False,
            "processed": None, "total": None, "new_rows": None, "link_path": "/admin#freshness"}
    with patch.dict("os.environ", {"FRONTEND_URL": ""}, clear=False):
        msg = format_issue_message("freshness", data, event="new", header_ctx=_ctx())
    # 세션 407 — "데이터 신선도" 라는 말을 빼고, 링크는 부연 괄호로만 남긴다.
    assert "(자료가 언제 들어왔는지 보는 화면: /admin#freshness)" in msg
    assert "신선도" not in msg


# ── PR #44 batch 합산 의미 일관성 (세션 219 후속) ──
# PR #44 로 freshness._last_job 이 1건 → batch 합산으로 바뀌었는데 알림 본문은
# 여전히 "마지막 작업 처리율" / "작업 후 신규행" 으로 표현해 사용자가 "작업 1개"
# 로 오해. 본문도 "batch 합계 처리율" / "batch 시작 후 신규행" 으로 통일.


def test_freshness_keeps_processed_line_even_when_zero():
    """회차 기록이 있으면 0건이어도 「처리한 양」 줄이 남는다 — 돌았는데 하나도 못 한 것이 제일 알아야 할 숫자다."""
    data = {"label": "매물 상세 내용 채우기", "status": "red", "spinning": True, "processed": 0, "total": 60,
            "new_rows": None, "last_updated": None, "age_hours": 5, "link_path": "/admin#freshness"}
    msg = format_issue_message("freshness", data, event="new", header_ctx=_ctx())
    assert "이번에 처리한 양: 0/60 (0%)" in msg


def test_freshness_body_uses_batch_language():
    """freshness 본문은 '한 회차 합계' 의미를 우리말로 표현 (세션 407).

    PR #44 의 취지("1건이 아니라 회차 통째의 합계")는 그대로 지키되, 사장님이 모르는
    'batch' 라는 말을 쓰지 않는다 — "이번에 처리한 양" / "이번에 새로 쌓인 건수".
    """
    data = {"label": "매물", "status": "red", "age_hours": 26, "spinning": True,
            "processed": 791, "total": 791, "new_rows": 0, "link_path": "/admin#freshness"}
    msg = format_issue_message("freshness", data, event="new", header_ctx=_ctx())
    assert "이번에 처리한 양" in msg, f"회차 합계 표현 필요: {msg}"
    assert "이번에 새로 쌓인 건수" in msg, f"회차 신규 건수 표현 필요: {msg}"
    assert "batch" not in msg, f"영문 'batch' 가 남아 있다: {msg}"
    # 옛 표현이 남아있으면 안 됨 (회귀 가드)
    assert "마지막 작업 처리율" not in msg
    assert "작업 후 신규행" not in msg


def test_failed_body_uses_batch_language():
    """crawl_failed 본문도 같은 우리말 표현으로 통일 (세션 407)."""
    data = {
        "job_type": "complex_articles", "count": 1, "error": "네이버 502",
        "processed": 791, "total": 791, "last_completed_at": "2026-05-19T04:00:00+00:00",
    }
    msg = format_issue_message("crawl_failed", data, event="new", header_ctx=_ctx())
    # 실패 본문의 처리량은 monitor `_job_stats` 가 주는 **마지막 completed 회차** 값이라
    # "이번에" 라고 부르면 거짓이 된다(2026-09-25: 0건 처리한 실패 잡 알림에 500/799(63%)).
    assert "마지막으로 잘 됐을 때 처리한 양: 791/791" in msg, f"라벨이 출처(마지막 성공 회차)와 맞아야 한다: {msg}"
    assert "이번에 처리한 양" not in msg, f"실패 알림에 '이번에' 라벨이 남아 있다(회귀): {msg}"
    assert "batch" not in msg, f"영문 'batch' 가 남아 있다: {msg}"
    assert "마지막 처리율" not in msg


def test_admin_link_skips_localhost_for_comma_separated_urls():
    """FRONTEND_URL 이 콤마 다중값 (main.py CORS 다중 origin) 일 때
    localhost 는 skip 하고 첫 운영 도메인을 링크 베이스로.

    실측 backend/.env = "http://localhost:3000,https://2u.pe.kr,https://www.2u.pe.kr".
    그대로 박으면 알림 링크가 "http://localhost:3000,https://2u.pe.kr,..." 로 깨짐.
    구독자(공인중개사) 가 텔레그램에서 클릭하니 localhost 는 무의미 → 운영 도메인 선택.
    """
    data = {"label": "매물", "status": "red", "spinning": False,
            "processed": None, "total": None, "new_rows": None, "link_path": "/admin#freshness"}
    multi = "http://localhost:3000,https://2u.pe.kr,https://www.2u.pe.kr"
    with patch.dict("os.environ", {"FRONTEND_URL": multi}, clear=False):
        msg = format_issue_message("freshness", data, event="new", header_ctx=_ctx())
    # 콤마 통째로 들어가면 안 됨 + localhost 도 skip
    assert "localhost" not in msg, f"localhost 누출: {msg}"
    assert "," not in msg.split("→")[-1], f"콤마 누출: {msg}"
    assert "https://xn--2i0b17tjtjo6d.com/admin#freshness" in msg, f"운영 도메인 사용 필요: {msg}"


@pytest.mark.parametrize("first", ["https://2u.pe.kr", "https://www.2u.pe.kr"])
def test_admin_link_old_site_first_becomes_new_site(first):
    """FRONTEND_URL 첫 값이 옛 주소 둘 중 무엇이든 두 알림 창구의 링크는 대표 주소로(세션 569)."""
    from crawler import alert_format, job_error_listener

    with patch.dict("os.environ", {"FRONTEND_URL": f"{first},https://example.com"}, clear=False):
        for mod in (alert_format, job_error_listener):
            assert mod._admin_link("/admin") == "https://xn--2i0b17tjtjo6d.com/admin"


def test_admin_link_uses_only_origin_when_single():
    """FRONTEND_URL 이 단일값일 때는 그대로 사용 (회귀 가드)."""
    data = {"label": "매물", "status": "red", "spinning": False,
            "processed": None, "total": None, "new_rows": None, "link_path": "/admin#freshness"}
    with patch.dict("os.environ", {"FRONTEND_URL": "https://example.com"}, clear=False):
        msg = format_issue_message("freshness", data, event="new", header_ctx=_ctx())
    assert "https://example.com/admin#freshness" in msg


def test_admin_link_only_localhost_falls_back_to_localhost():
    """FRONTEND_URL 이 localhost 만 있으면 (dev 환경) localhost 그대로 사용."""
    data = {"label": "매물", "status": "red", "spinning": False,
            "processed": None, "total": None, "new_rows": None, "link_path": "/admin#freshness"}
    with patch.dict("os.environ", {"FRONTEND_URL": "http://localhost:3000"}, clear=False):
        msg = format_issue_message("freshness", data, event="new", header_ctx=_ctx())
    assert "http://localhost:3000/admin#freshness" in msg


# ── 세션 391: 해소 알림 사유 3분기 (가짜 복구 통지 차단) ──
# 배경: "이번 스캔에 키가 없다" 를 전부 "✅ 정상으로 돌아왔습니다" 로 내보내
# 스윕 강제정리·24h 창 이탈까지 복구로 통지되던 결함. reason 으로 문구를 가른다.


def test_resolved_reason_recovered_says_success_confirmed():
    """reason=recovered → ✅ + '최근 실행 성공 확인' 명시."""
    data = {"alert_key": "crawl_failed:complex_list", "detail": "이전 장애",
            "reason": "recovered", "reason_detail": ""}
    msg = format_issue_message("crawl_failed", data, event="resolved", header_ctx=_ctx(0))
    assert "✅" in msg
    assert "정상으로 돌아왔습니다" in msg
    assert "최근 실행 성공 확인" in msg


def test_resolved_reason_swept_warns_cause_unresolved():
    """reason=swept → ⚠️ + '강제 정리' + '원인은 미해결' (복구라고 말하지 않는다)."""
    data = {"alert_key": "crawl_stale:crawl_details", "detail": "이전 마비",
            "reason": "swept", "reason_detail": ""}
    msg = format_issue_message("crawl_stale", data, event="resolved", header_ctx=_ctx(0))
    assert "⚠️" in msg
    assert "강제 정리" in msg
    assert "원인은 미해결" in msg
    # 가짜 복구 문구가 섞이면 안 된다 (회귀 가드)
    assert "정상으로 돌아왔습니다" not in msg


def test_resolved_reason_unconfirmed_includes_last_run_detail():
    """reason=unconfirmed → ℹ️ + '성공 실행은 확인되지 않았습니다' + 마지막 실행 상태."""
    data = {"alert_key": "crawl_failed:complex_list", "detail": "이전 장애",
            "reason": "unconfirmed", "reason_detail": "마지막 실행: 실패 (24h 관찰 창 경과)"}
    msg = format_issue_message("crawl_failed", data, event="resolved", header_ctx=_ctx(0))
    assert "ℹ️" in msg
    assert "성공 실행은 확인되지 않았습니다" in msg
    assert "마지막 실행: 실패 (24h 관찰 창 경과)" in msg
    assert "정상으로 돌아왔습니다" not in msg


def test_resolved_headers_match_reason_not_always_recovery():
    """헤더도 사유별로 갈린다 — 본문이 '원인 미해결' 인데 헤더가 '✅ 크롤링 복구' 면
    헤더만 본 사장님이 정상으로 오인한다(헤더·본문 모순 가드)."""
    base = {"alert_key": "crawl_stale:crawl_details", "detail": "이전 마비"}

    swept = format_issue_message(
        "crawl_stale", {**base, "reason": "swept"}, event="resolved", header_ctx=_ctx(0)
    )
    assert swept.startswith("[서버 알림] ⚠️ <b>알림 종료</b>")
    assert "풀렸어요" not in swept

    unconfirmed = format_issue_message(
        "crawl_stale", {**base, "reason": "unconfirmed", "reason_detail": "마지막 실행: 실패"},
        event="resolved", header_ctx=_ctx(0),
    )
    assert unconfirmed.startswith("[서버 알림] ℹ️ <b>알림 종료</b>")
    assert "풀렸어요" not in unconfirmed

    # recovered 는 기존 헤더 유지 (진짜 복구니까)
    recovered = format_issue_message(
        "crawl_stale", {**base, "reason": "recovered"}, event="resolved", header_ctx=_ctx(0)
    )
    assert recovered.startswith("[서버 알림] ✅ <b>문제가 풀렸어요</b>")


def test_resolved_without_reason_keeps_legacy_wording():
    """하위호환: reason 미지정(옛 호출·수동 호출)이면 기존 문구 그대로."""
    data = {"alert_key": "crawl_failed:complex_articles", "detail": "이전 장애"}
    msg = format_issue_message("crawl_failed", data, event="resolved", header_ctx=_ctx(0))
    assert msg.startswith("[서버 알림] ✅ <b>문제가 풀렸어요</b>")
    assert "▸ 이전 장애 — 정상으로 돌아왔습니다." in msg


# ── 세션 393 §5-J ④: 해소 알림 묶음 포맷 (format_resolved_batch) ──


def test_resolved_batch_all_recovered_uses_recovery_header():
    """전부 recovered → '✅ 크롤링 복구' 헤더 + 해소 N건 표기 + 항목별 한 줄."""
    from crawler.alert_format import format_resolved_batch

    items = [
        {"detail": "A 작업 실패", "reason": "recovered"},
        {"detail": "B 작업 실패", "reason": "recovered"},
    ]
    msg = format_resolved_batch(items, header_ctx=_ctx(0))

    assert msg.startswith("[서버 알림] ✅ <b>문제가 풀렸어요</b>")
    assert "해소 2건" in msg
    assert "✅ A 작업 실패 — 정상으로 돌아왔습니다 (최근 실행 성공 확인)." in msg
    assert "✅ B 작업 실패 — 정상으로 돌아왔습니다 (최근 실행 성공 확인)." in msg


def test_resolved_batch_mixed_reason_uses_warning_header():
    """하나라도 swept·unconfirmed 가 섞이면 '⚠️ 알림 종료' — '복구' 금지."""
    from crawler.alert_format import format_resolved_batch

    items = [
        {"detail": "A 작업 실패", "reason": "recovered"},
        {"detail": "B 작업 마비", "reason": "swept"},
        {"detail": "C 작업 실패", "reason": "unconfirmed", "reason_detail": "마지막 실행: 실패"},
    ]
    msg = format_resolved_batch(items, header_ctx=_ctx(0))

    assert msg.startswith("[서버 알림] ⚠️ <b>알림 종료</b>")
    assert "복구" not in msg.split("\n")[0]
    assert "해소 3건" in msg
    # 각 줄은 자기 사유대로 이모지·문구가 갈린다
    assert "⚠️ B 작업 마비 — 멈춘 작업을 강제 정리해" in msg
    assert "ℹ️ C 작업 실패 — 알림 조건이 해소됐지만" in msg
    assert "마지막 실행: 실패" in msg


def test_resolved_batch_escapes_html_in_detail():
    """detail 에 HTML 특수문자가 들어와도 이스케이프된다(텔레그램 파싱 깨짐 방지)."""
    from crawler.alert_format import format_resolved_batch

    items = [
        {"detail": "<b>주입</b> & 시도", "reason": "recovered"},
        {"detail": "정상 항목", "reason": "recovered"},
    ]
    msg = format_resolved_batch(items, header_ctx=_ctx(0))

    assert "&lt;b&gt;주입&lt;/b&gt; &amp; 시도" in msg
    assert "<b>주입</b>" not in msg


def test_resolved_batch_missing_reason_treated_as_recovered_header():
    """reason 미지정(폴백 경로)은 legacy 문구 + 복구 헤더 — 하위호환."""
    from crawler.alert_format import format_resolved_batch

    items = [{"detail": "A 장애"}, {"detail": "B 장애"}]
    msg = format_resolved_batch(items, header_ctx=_ctx(0))

    assert msg.startswith("[서버 알림] ✅ <b>문제가 풀렸어요</b>")
    assert "▸ A 장애 — 정상으로 돌아왔습니다." in msg
    assert "▸ B 장애 — 정상으로 돌아왔습니다." in msg


def test_failed_burst_message_uses_dedicated_builder():
    """정상: crawl_failed_burst → 전용 본문(창·건수·대상 수·대표 에러).

    ⚠ 등록 누락 가드: format_issue_message 는 미등록 kind 를 '▸ {detail}' 한 줄로
    조용히 폴백한다(빈 본문이 아니라서 눈에 안 띈다). 그래서 "비어있지 않다" 가
    아니라 "폴백 형태가 아니다 + 전용 필드가 보인다" 를 단언한다.
    """
    data = {
        "job_type": "complex_articles", "count": 13, "window_min": 60,
        "error": "statement timeout", "targets": 13,
        "detail": "폴백이면 이 문자열이 그대로 본문이 된다",
    }
    msg = format_issue_message("crawl_failed_burst", data, event="new", header_ctx=_ctx())
    assert msg.startswith("[서버 알림] 🔴 <b>자료 수집에 문제가 생겼어요</b> — 안 풀린 문제 1개 (17:40)")
    # 전용 빌더가 등록됐다 = detail 폴백 문자열이 본문으로 쓰이지 않는다
    assert "폴백이면 이 문자열이" not in msg
    # 세션 407 — 영문 job_type·개발자 에러 원문 대신 우리말.
    assert "단지 매물 가져오기" in msg
    assert "complex_articles" not in msg
    assert "60분" in msg
    assert "13건" in msg
    assert "실패한 대상 13개" in msg
    assert "statement timeout" not in msg, f"개발자 에러 원문이 그대로 노출됐다: {msg}"
    assert "데이터베이스가 너무 오래 걸려" in msg
    assert "Claude 에게 알려주세요" in msg


# ── 작업 경보 해소 문장 — "상태 먼저, 문제는 뒤에" (2026-10-06 사장님 결정) ──────────
# 저장 문장("<작업> 작업 2건 실패 — <원인>")을 그대로 앞에 두면
# "✅ …2건 실패 — 네이버 응답 없음 — 정상으로 돌아왔습니다" 처럼 앞뒤가 안 맞았다.
# monitor 가 작업 경보에만 job_type 을 실어 주고, alert_format 이 상태를 앞에 쓴다.

from crawler.alert_format import format_resolved_batch as _fmt_batch  # noqa: E402
from crawler.plain_words import job_words as _jw  # noqa: E402

# monitor.detect_issues_ex 가 저장하는 세 문장 모양 그대로 (job_type 은 사전에 있는 것).
_JOB_STORED = {
    "crawl_failed": ("article_detail", f"{_jw('article_detail')} 작업 2건 실패 — 네이버 응답 없음"),
    "crawl_failed_burst": (
        "complex_articles",
        f"{_jw('complex_articles')} 작업 최근 60분 내 5건 실패 (일부는 성공했지만 몰려서 실패)"
        " — 네이버 응답 없음",
    ),
    "crawl_stale": (
        "price_history",
        f"{_jw('price_history')} 작업 2건이 3시간 넘게 끝나지 않고 있어요 — 멈춘 것으로 보입니다",
    ),
}
_JOB_PROBLEM = {
    "crawl_failed": "2건 실패, 네이버 응답 없음",
    "crawl_failed_burst": "최근 60분 내 5건 실패 (일부는 성공했지만 몰려서 실패), 네이버 응답 없음",
    "crawl_stale": "2건이 3시간 넘게 끝나지 않고 있어요, 멈춘 것으로 보입니다",
}


def _job_data(kind: str, reason: str, reason_detail: str = "") -> dict:
    job_type, stored = _JOB_STORED[kind]
    return {
        "alert_key": f"{kind}:{job_type}", "detail": stored, "job_type": job_type,
        "reason": reason, "reason_detail": reason_detail,
    }


def test_job_resolved_recovered_puts_state_first_for_all_three_kinds():
    """1. 작업 경보 3종 × recovered — 상태가 앞, 문제였던 것이 뒤. 옛 꼴은 없다."""
    for kind, (job_type, _) in _JOB_STORED.items():
        msg = format_issue_message(kind, _job_data(kind, "recovered"), event="resolved", header_ctx=_ctx(0))
        line = (
            f"✅ {_jw(job_type)} 작업이 정상으로 돌아왔어요 (최근 실행 성공 확인)"
            f" — 문제였던 것: {_JOB_PROBLEM[kind]}"
        )
        assert line in msg, msg
        assert msg.startswith("[서버 알림] ✅ <b>문제가 풀렸어요</b>"), msg
        assert "정상으로 돌아왔습니다" not in msg, msg
        assert " — 네이버 응답 없음 — " not in msg, msg


def test_job_resolved_swept_unconfirmed_and_empty_reason():
    """2. swept·unconfirmed(사유 있음/없음)·빈 사유 — 각 갈래 문장."""
    name = _jw("price_history")
    problem = _JOB_PROBLEM["crawl_stale"]
    swept = format_issue_message("crawl_stale", _job_data("crawl_stale", "swept"),
                                 event="resolved", header_ctx=_ctx(0))
    assert (
        f"⚠️ {name} 작업 — 멈춘 작업을 강제 정리해 알림을 종료합니다. "
        f"원인은 아직 안 풀렸으니 다음 실행을 지켜보세요 — 문제였던 것: {problem}"
    ) in swept, swept

    unc = format_issue_message(
        "crawl_stale", _job_data("crawl_stale", "unconfirmed", "마지막 실행: 실패"),
        event="resolved", header_ctx=_ctx(0),
    )
    assert (
        f"ℹ️ {name} 작업 — 알림은 끝났지만 성공한 실행은 아직 확인되지 않았어요"
        f" (마지막 실행: 실패) — 문제였던 것: {problem}"
    ) in unc, unc

    unc_bare = format_issue_message("crawl_stale", _job_data("crawl_stale", "unconfirmed"),
                                    event="resolved", header_ctx=_ctx(0))
    assert f"확인되지 않았어요 — 문제였던 것: {problem}" in unc_bare, unc_bare
    assert "()" not in unc_bare, unc_bare

    empty = format_issue_message("crawl_stale", _job_data("crawl_stale", ""),
                                 event="resolved", header_ctx=_ctx(0))
    assert f"▸ {name} 작업 — 알림 조건이 사라졌어요 — 문제였던 것: {problem}" in empty, empty
    assert "정상으로 돌아왔" not in empty, empty


def test_job_resolved_batch_mixed_reasons_same_sentences():
    """2. 묶음(3건, 갈래 섞임) — 단건과 같은 문장 + ⚠️ 알림 종료 헤더."""
    items = [
        _job_data("crawl_failed", "recovered"),
        _job_data("crawl_failed_burst", "unconfirmed", "마지막 실행: 실패"),
        _job_data("crawl_stale", "swept"),
    ]
    msg = _fmt_batch(items, header_ctx=_ctx(0))
    assert msg.startswith("[서버 알림] ⚠️ <b>알림 종료</b>"), msg
    assert "해소 3건" in msg
    assert f"✅ {_jw('article_detail')} 작업이 정상으로 돌아왔어요 (최근 실행 성공 확인)" in msg
    assert f"문제였던 것: {_JOB_PROBLEM['crawl_failed_burst']}" in msg
    assert f"⚠️ {_jw('price_history')} 작업 — 멈춘 작업을 강제 정리해" in msg
    assert "정상으로 돌아왔습니다" not in msg, msg


def test_job_resolved_old_stored_sentence_without_head_kept_whole():
    """3. 머리("<작업> 작업 ")가 안 맞는 옛 저장 문장 → 다듬은 문장 전체가 {문제}."""
    data = {"detail": "이전 장애 — 원인 모름", "job_type": "article_detail", "reason": "recovered"}
    msg = format_issue_message("crawl_failed", data, event="resolved", header_ctx=_ctx(0))
    assert (
        f"✅ {_jw('article_detail')} 작업이 정상으로 돌아왔어요 (최근 실행 성공 확인)"
        " — 문제였던 것: 이전 장애, 원인 모름"
    ) in msg, msg


def test_freshness_resolved_unknown_and_resumed_wording():
    """4. 신선도 — 확인 못 함(새 문장) · 다시 들어옴(#659 문장 그대로). 작업 문장으로 안 바뀐다."""
    unknown = format_issue_message(
        "freshness",
        {"detail": "단지 자료", "reason": "unconfirmed", "reason_detail": "", "fresh_unknown": True},
        event="resolved", header_ctx=_ctx(0),
    )
    assert "ℹ️ 단지 자료 — 알림은 끝났지만 지금 자료가 들어오는지는 확인할 값이 없어요." in unknown
    assert "성공 실행" not in unknown and "문제였던 것" not in unknown, unknown

    resumed = format_issue_message(
        "freshness",
        {"detail": "단지 자료가 다시 들어오고 있어요 (마지막으로 들어온 때 10-06 01:40)",
         "reason": "recovered", "resumed": True},
        event="resolved", header_ctx=_ctx(0),
    )
    assert "✅ 단지 자료가 다시 들어오고 있어요 (마지막으로 들어온 때 10-06 01:40)." in resumed
    assert "문제였던 것" not in resumed, resumed
