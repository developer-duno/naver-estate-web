"""새 소식 받기 — 정부 게시판 일곱 곳 → policy_news 표 → 텔레그램 (세션 582).

사용법(backend 폴더에서):
    python scripts/run_policy_news.py                 # 받고, 큰 규제는 바로 알림
    python scripts/run_policy_news.py --morning       # 받고, 밀린 나머지도 아침 묶음으로 알림
    python scripts/run_policy_news.py --days 30       # 처음 한 번 — 30일치(첫 회차는 알림 없음)
    python scripts/run_policy_news.py --dry-run       # DB 를 읽지도 쓰지도 않고 담긴 글과 보낼 글만 찍음

실제 발송 = backend/.env 의 POLICY_NEWS_SEND=true 이고 텔레그램이 켜져 있을 때만(코드 기본 꺼짐).
스케줄러에는 등록하지 않는다. 두 번 겹쳐 돌아도 같은 글이 두 번 가지 않는다.
"""

import argparse
import logging
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

_KST = timezone(timedelta(hours=9))


def dry_run(days: int, morning: bool, fetcher=None, today=None) -> int:
    """DB 모듈을 아예 불러오지 않는다 — 표가 비어 있다고 치고 고르기와 글 모양만 본다."""
    from crawler.policy_news_alert import build_message
    from crawler.policy_news_boards import BOARDS, Fetcher, collect_posts, fill_notice
    from crawler.policy_news_rules import MOLIT_NOTICE

    fetcher = fetcher or Fetcher()
    today = today or datetime.now(_KST).date()
    got = collect_posts(fetcher, today, days)
    for p in got.picked:
        if p.board == MOLIT_NOTICE:
            fill_notice(fetcher, p)

    print(f"연습 실행 {today} · 최근 {days}일 · 받은 글 {got.received} · 담긴 글 {len(got.picked)} · 요청 {fetcher.count}번")
    for p in got.dropped_same:
        print(f"  겹쳐서 뺌: {p.id} {p.title}")
    for p in sorted(got.picked, key=lambda p: (p.published_on, p.is_big), reverse=True):
        print(f"{p.published_on} [{p.kind}]{' 큰 규제' if p.is_big else ''} {p.id} {p.title}")
        if p.notice_no or p.area:
            print(f"    {p.notice_no or '번호 못 읽음'} · {p.area or '지역 못 읽음'}")
    for label, reason in got.failures:
        print(f"못 받음: {label} — {reason}")
    for label, pages in got.short:
        print(f"기간을 다 못 봄: {label} — {pages}쪽까지만 봄")

    periods = {p.id: p.period for p in got.picked if p.period}
    urgent = [p for p in got.picked if p.is_big and p.published_on >= today - timedelta(days=3)]
    rest = [p for p in got.picked if p not in urgent]
    for posts, is_urgent in ((urgent, True), (rest if morning else [], False)):
        if posts:
            posts.sort(key=lambda p: (not p.is_big, -p.published_on.toordinal(), p.id))
            print(f"\n----- 보낼 글({'큰 규제' if is_urgent else '아침 모음'}) — 실제로는 안 보냄 -----")
            print(build_message(posts, is_urgent, periods)[0])
    return 1 if len(got.failures) == len(BOARDS) else 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="정부 새 소식 받기")
    p.add_argument("--morning", action="store_true", help="밀린 나머지 소식도 한 통으로 묶어 알림")
    p.add_argument("--days", type=int, default=7, choices=range(1, 31), metavar="1~30", help="며칠 전 글까지(기본 7)")
    p.add_argument("--dry-run", action="store_true", help="DB·텔레그램 없이 화면에만 찍음")
    args = p.parse_args(argv)
    if args.dry_run:
        return dry_run(args.days, args.morning)

    from dotenv import load_dotenv

    load_dotenv()
    from crawler.service_policy_news import run_policy_news

    result = run_policy_news(days=args.days, morning=args.morning)
    print(
        f"상태 {result['status']} · 받은 글 {result['received']} · 저장 {result['saved']} · 요청 {result['requests']}번"
        + (" · 첫 회차라 알림 없음" if result["first_run"] else "")
    )
    if result["error"]:
        print(f"사유: {result['error']}")
    return 0 if result["status"] == "completed" else 1


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    sys.exit(main())
