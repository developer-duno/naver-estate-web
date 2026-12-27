"""새 소식 텔레그램 글 — 큰 규제는 바로, 나머지는 아침 묶음 (세션 582 · 시안 그림 4).

글을 만들고 보내는 일만 한다. 무엇을 언제 보낼지·보낸 표시는 crawler/service_policy_news.py.
머리글은 승인된 시안대로 `[그집얼마 새 소식]` 이다 — 서버 고장 알림(`[서버 알림]`)과 다른 창구라 일부러 다르다.
게시판에서 사흘 내리 새 글을 못 받는다는 알림만 서버 고장이라 `[서버 알림]` 을 쓴다.
굵은 글씨·원문 주소는 entities 로 보낸다(~/.claude/shared/telegram-report-style.md).
"""

from __future__ import annotations

import os
import re
from collections.abc import Sequence
from datetime import date

from services.telegram import send_telegram

HEAD = "[그집얼마 새 소식]"
MAX_TITLE = 200             # 이보다 긴 제목은 줄인다 — 한 건이 한 통을 넘겨 뒤 글까지 막지 않게(실제 최장 151자)
MAX_UNITS = 4096            # 텔레그램 한 통 한도(UTF-16 단위)

# 제목의 낱말 → 우리 화면(실제 있는 경로만 — tests/test_policy_news_alert.py 가 파일을 확인한다)
SCREENS: dict[str, str] = {
    "/broker": "중개 실무 「다가오는 날짜」",
    "/broker/jeonse-guarantee": "전세보증 한도 계산",
    "/checklist": "계약 체크 목록",
    "/tools/second-mortgage": "후순위 대출 한도 계산기",
    "/tools/acquisition-tax": "취득세 계산기",
    "/tools/transfer-tax": "양도소득세 계산기",
    "/tools/property-tax": "보유세 계산기",
    "/tools/brokerage-fee": "중개수수료 계산기",
}
_WORD_TO_SCREENS: list[tuple[re.Pattern, tuple[str, ...]]] = [
    (re.compile(r"토지거래|허가구역"), ("/broker",)),
    (re.compile(r"투기과열|조정대상|규제지역"),
     ("/tools/second-mortgage", "/tools/acquisition-tax", "/tools/transfer-tax")),
    (re.compile(r"DSR|LTV|주담대|주택담보대출 (규제|한도)|대출.{0,12}(강화|완화|규제|한도)"), ("/tools/second-mortgage",)),
    (re.compile(r"취득세|지방세"), ("/tools/acquisition-tax",)),
    (re.compile(r"양도소득세|양도세|세제개편|세법"), ("/tools/transfer-tax",)),
    (re.compile(r"재산세|종합부동산세|종부세|보유세|공시가격|공시지가|세제개편|세법"), ("/tools/property-tax",)),
    (re.compile(r"전세보증|전세금반환|보증금\s?반환"), ("/broker/jeonse-guarantee",)),
    (re.compile(r"전세사기|임대차"), ("/checklist",)),
    (re.compile(r"중개보수|중개수수료"), ("/tools/brokerage-fee",)),
]
# 「2027년 1월 1일 시행령 개정안」의 날짜는 시행일이 아니다
_BEGIN = r"(?:부터|시행(?!\s?(?:령|규칙|세칙)))"
_FULL_DAY = re.compile(r"(20\d\d)년\s*(\d{1,2})월\s*(\d{1,2})일\s*" + _BEGIN)
_SHORT_DAY = re.compile(r"[’'‘](\d\d)\.\s?(\d{1,2})\.\s?(\d{1,2})\.?\s?일?\s?" + _BEGIN)


def send_enabled() -> bool:
    """POLICY_NEWS_SEND — 코드 기본 꺼짐. 꺼져 있으면 보낼 글을 로그에만 남긴다."""
    return os.getenv("POLICY_NEWS_SEND", "false").strip().lower() == "true"


def screens_for(title: str) -> list[str]:
    """제목 → 확인할 우리 화면 이름들(겹침 없이). 짝이 없으면 빈 목록 = 그 줄을 안 적고 결론에서 건수로 말한다."""
    paths: list[str] = []
    for pattern, targets in _WORD_TO_SCREENS:
        if pattern.search(title):
            paths += [t for t in targets if t not in paths]
    return [SCREENS[p] for p in paths]


def starts_on(title: str) -> str | None:
    """제목에 연·월·일이 다 있고 「부터」나 「시행」이 붙었을 때만."""
    m = _FULL_DAY.search(title)
    year = int(m[1]) if m else None
    if m is None:
        m = _SHORT_DAY.search(title)
        year = 2000 + int(m[1]) if m else None
    if m is None:
        return None
    try:
        day = date(year, int(m[2]), int(m[3]))
    except ValueError:
        return None
    return f"{day.year}년 {day.month}월 {day.day}일"


def units(text: str) -> int:
    """텔레그램이 세는 글자 수(UTF-16 단위)."""
    return len(text.encode("utf-16-le")) // 2


class _Letter:
    """글을 이어 붙이며 굵은 글씨·링크 자리를 센다."""

    def __init__(self):
        self.text = ""
        self.entities: list[dict] = []

    def add(self, piece: str, **entity) -> _Letter:
        if entity:
            self.entities.append({**entity, "offset": units(self.text), "length": units(piece)})
        self.text += piece
        return self


def _write_post(letter: _Letter, number: int, post, period: str | None) -> None:
    title = post.title if len(post.title) <= MAX_TITLE else post.title[:MAX_TITLE - 1] + "…"
    letter.add("\n\n").add(f"{number}. {title}", type="bold")
    begin = period or starts_on(post.title)
    if begin:
        letter.add(f"\n· 언제부터: {begin}")
    if post.area:
        letter.add(f"\n· 지역: {post.area}")
    screens = screens_for(post.title)
    if screens:
        letter.add(f"\n· 우리 화면: {', '.join(screens)}")
    day = post.published_on
    letter.add("\n· 원문: ").add(
        post.notice_no or f"{post.agency} {day.month}월 {day.day}일 발표", type="text_link", url=post.url)


def _conclusion(posts: Sequence) -> str:
    names = {s for p in posts for s in screens_for(p.title)}
    unknown = sum(1 for p in posts if not screens_for(p.title))
    parts = []
    if names:
        parts.append(f"확인할 화면 {len(names)}곳")
    if unknown:
        parts.append(f"제목만으로는 고칠 화면을 못 찾은 소식 {unknown}건")
    return f"결론: {' · '.join(parts)}"


def build_message(posts: Sequence, urgent: bool, periods: dict[str, str] | None = None) -> tuple[str, list[dict], int]:
    """(글, entities, 실린 글 수). 한 통에 다 못 실으면 뒤쪽은 「외 N건」 — 그 글들은 다음 회차가 보낸다."""
    periods = periods or {}
    for count in range(len(posts), 0, -1):
        shown, left = posts[:count], len(posts) - count
        what = "큰 규제 · 바로 알림" if urgent else f"아침 모음 · {count}건"
        letter = _Letter().add(f"{HEAD} {what}", type="bold").add(f"\n{_conclusion(shown)}")
        for n, p in enumerate(shown, 1):
            _write_post(letter, n, p, periods.get(p.id))
        if left:
            letter.add(f"\n\n외 {left}건은 다음 알림에 이어서 보내요.")
        if units(letter.text) <= MAX_UNITS:
            return letter.text, letter.entities, count
    raise ValueError("한 건도 한 통에 안 들어감")


def send_posts(posts: Sequence, urgent: bool, periods: dict[str, str] | None = None) -> int:
    """보내고 실린 글 수를 돌려준다(posts 앞에서부터). 못 보냈으면 0."""
    text, entities, count = build_message(posts, urgent, periods)
    return count if send_telegram(text, disable_link_preview=True, entities=entities) else 0


def broken_board_text(names: list[tuple[str, str]], days: int) -> str:
    """게시판이 여러 날 내리 안 열리거나 멈춰 있을 때 — (게시판 이름, 사유)."""
    lines = "\n".join(f"- {label}: {reason}" for label, reason in names)
    return (
        f"[서버 알림] 새 소식 게시판 {len(names)}곳에서 {days}일 내리 새 글을 못 받고 있어요\n\n"
        f"{lines}\n\n"
        "→ 이 기관의 새 소식이 빠지고 있어요. 다른 기관 소식은 그대로 들어와요.\n"
        "→ 게시판 주소나 모양이 바뀌었을 수 있으니 Claude 에게 알려주세요."
    )


def send_broken_board(names: list[tuple[str, str]], days: int) -> bool:
    return bool(send_telegram(broken_board_text(names, days)))
