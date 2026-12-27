"""새 소식 텔레그램 글 모양 (세션 582 · 시안 그림 4). 실제 발송 0 — send_telegram 을 바꿔 끼운다."""

from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest

from crawler import policy_news_alert as alert

_APP = Path(__file__).resolve().parents[2] / "frontend" / "src" / "app"


def post(title, *, agency="국토교통부", day=date(2026, 12, 17), notice_no=None, area=None, id_="x-1"):
    return SimpleNamespace(id=id_, title=title, agency=agency, published_on=day, url="https://www.molit.go.kr/x",
                           notice_no=notice_no, area=area)


def marked(text: str, entity: dict) -> str:
    """텔레그램처럼 UTF-16 단위로 잘라 본다."""
    raw = text.encode("utf-16-le")
    return raw[entity["offset"] * 2:(entity["offset"] + entity["length"]) * 2].decode("utf-16-le")


def test_큰_규제_글():
    p = post("토지거래허가구역 재지정 공고", notice_no="국토교통부공고 제2026-1691호", area="서울특별시 용산구 이촌동")
    text, entities, count = alert.build_message([p], True, {"x-1": "2027년 1월 1일 ~ 2027년 12월 31일"})
    assert text == (
        "[그집얼마 새 소식] 큰 규제 · 바로 알림\n"
        "결론: 확인할 화면 1곳\n\n"
        "1. 토지거래허가구역 재지정 공고\n"
        "· 언제부터: 2027년 1월 1일 ~ 2027년 12월 31일\n"
        "· 지역: 서울특별시 용산구 이촌동\n"
        "· 우리 화면: 중개 실무 「다가오는 날짜」\n"
        "· 원문: 국토교통부공고 제2026-1691호"
    )
    assert count == 1
    assert [(e["type"], marked(text, e)) for e in entities] == [
        ("bold", "[그집얼마 새 소식] 큰 규제 · 바로 알림"),
        ("bold", "1. 토지거래허가구역 재지정 공고"),
        ("text_link", "국토교통부공고 제2026-1691호"),
    ]


def test_아침_모음_글():
    posts = [
        post("안심신탁 월세도 받고 주택연금도 받으세요. 전월세 안심신탁-주택연금 연계, ’27.1.1일부터 시행"),
        post("전입세대정보 온라인 제공, 지방은행까지 확대", agency="행정안전부"),
    ]
    text, _, _ = alert.build_message(posts, False)
    assert text == (
        "[그집얼마 새 소식] 아침 모음 · 2건\n"
        "결론: 제목만으로는 고칠 화면을 못 찾은 소식 2건\n\n"
        "1. 안심신탁 월세도 받고 주택연금도 받으세요. 전월세 안심신탁-주택연금 연계, ’27.1.1일부터 시행\n"
        "· 언제부터: 2027년 1월 1일\n"
        "· 원문: 국토교통부 12월 17일 발표\n\n"
        "2. 전입세대정보 온라인 제공, 지방은행까지 확대\n"
        "· 원문: 행정안전부 12월 17일 발표"
    )


def test_글자_밖_그림글자가_있어도_굵은_자리가_안_어긋난다():
    text, entities, _ = alert.build_message([post("𝐀 주택 통계"), post("둘째 주택 통계")], False)
    assert marked(text, entities[3]) == "2. 둘째 주택 통계"


@pytest.mark.parametrize(("title", "names"), [
    ("토지거래허가구역 조정 공고", ["중개 실무 「다가오는 날짜」"]),
    ("스트레스 DSR 3단계 시행", ["후순위 대출 한도 계산기"]),
    ("생애최초 주택 취득세 감면 연장", ["취득세 계산기"]),
    ("2026 세제개편안 재경위 전체회의 통과", ["양도소득세 계산기", "보유세 계산기"]),
    ("전세보증 가입 요건 바뀐다", ["전세보증 한도 계산"]),
    ("전세사기피해자등 472건 추가 결정", ["계약 체크 목록"]),
    ("2026년 11월 가계대출 동향(잠정)", []),
    ("2025년 부동산서비스산업 실태조사 결과", []),
])
def test_우리_화면_짝(title, names):
    assert alert.screens_for(title) == names


def test_짝_표의_주소는_실제로_있는_화면이다():
    used = {p for _, paths in alert._WORD_TO_SCREENS for p in paths}
    assert used == set(alert.SCREENS)
    missing = [p for p in alert.SCREENS if not (_APP / p.strip("/") / "page.tsx").is_file()]
    assert missing == []


@pytest.mark.parametrize(("title", "expected"), [
    ("전월세 안심신탁-주택연금 연계, ’27.1.1일부터 시행", "2027년 1월 1일"),
    ("2027년 3월 2일부터 전세 신고 의무화", "2027년 3월 2일"),
    ("’27년 표준지·표준주택 공시가격(안), 16일부터 열람", None),            # 달을 모른다
    ("저축은행법 시행령 개정안 입법예고 실시(‘26.12.16.~‘27.1.25.)", None),   # 예고 기간이지 시행일이 아니다
    ("2026년 6월1일기준 공동주택가격 공시", None),
    ("2027년 1월 1일 시행 전세 신고 의무화", "2027년 1월 1일"),
    ("주택법 2027년 1월 1일 시행령 개정안 입법예고", None),
    ("주택법 2027년 1월 1일 시행규칙 개정안 입법예고", None),
    ("지방세법 ’27.1.1. 시행 규칙 개정안", None),
    ("대출 규정 ’27.1.1. 시행세칙 개정 예고", None),
])
def test_언제부터는_확실할_때만(title, expected):
    assert alert.starts_on(title) == expected


def test_한_통에_안_들어가면_외_N건():
    posts = [post("주택 " + "가" * 200, id_=f"x-{n}") for n in range(30)]
    text, _, count = alert.build_message(posts, False)
    assert alert.units(text) <= 4096
    assert 0 < count < 30
    assert text.endswith(f"외 {30 - count}건은 다음 알림에 이어서 보내요.")
    assert f"아침 모음 · {count}건" in text
    # 결론은 이 통에 실린 글만 센다
    assert f"제목만으로는 고칠 화면을 못 찾은 소식 {count}건\n" in text


def test_섞인_통은_못_찾은_글만_센다():
    posts = [post("토지거래허가구역 재지정 공고", id_="x-1"), post("주택 통계", id_="x-2"), post("둘째 통계", id_="x-3")]
    text, _, _ = alert.build_message(posts, False)
    assert "결론: 확인할 화면 1곳 · 제목만으로는 고칠 화면을 못 찾은 소식 2건\n" in text
    assert text.count("· 우리 화면:") == 1


def test_너무_긴_제목은_줄여_뒤_글이_안_막힌다():
    posts = [post("주택 " + "가" * 5000), post("둘째 주택 통계", id_="x-2")]
    text, _, count = alert.build_message(posts, False)
    assert count == 2
    assert "1. 주택 " + "가" * 196 + "…\n" in text
    assert "2. 둘째 주택 통계" in text


def test_보내기는_entities_로_미리보기_없이(monkeypatch):
    calls = []
    monkeypatch.setattr(alert, "send_telegram", lambda text, **kw: calls.append((text, kw)) or True)
    assert alert.send_posts([post("주택 통계")], False) == 1
    assert calls[0][1]["disable_link_preview"] is True
    assert calls[0][1]["entities"][0]["type"] == "bold"
    monkeypatch.setattr(alert, "send_telegram", lambda text, **kw: False)
    assert alert.send_posts([post("주택 통계")], False) == 0


@pytest.mark.parametrize(("value", "on"), [(None, False), ("false", False), ("1", False), ("true", True), (" TRUE ", True)])
def test_발송_스위치_기본은_꺼짐(monkeypatch, value, on):
    monkeypatch.delenv("POLICY_NEWS_SEND", raising=False)
    if value is not None:
        monkeypatch.setenv("POLICY_NEWS_SEND", value)
    assert alert.send_enabled() is on
