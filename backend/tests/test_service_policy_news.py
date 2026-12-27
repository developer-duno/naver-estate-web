"""새 소식 받기 한 회차 — 저장·알림·실패 판정 (세션 582). 게시판·텔레그램은 가짜, 표는 시험용 SQLite."""

import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest

from crawler import policy_news_alert as alert
from crawler import service_policy_news as svc
from crawler.plain_words import JOB_WORDS, UNKNOWN_ERROR_WORDS, explain_error, explain_stored_error
from db.models import CrawlJob, PolicyNews
from tests.test_policy_news_boards import FakeBoards, LateNotice, LongNotice, fixture, viewer

NOW = datetime(2026, 12, 27, 0, 30, tzinfo=timezone.utc)     # 한국 12월 27일 09:30
DAY = date(2026, 12, 26)
BIG = "토지거래허가구역 재지정 공고"
SMALL = "2025년 부동산서비스산업 실태조사 결과"
ALL_KEYS = ("molit-press", "molit-notice", "fsc", "nts", "mois", "mofe", "fss")


@pytest.fixture
def telegram(monkeypatch):
    """보낸 글을 모으는 가짜 텔레그램. sent.ok = False 로 바꾸면 못 보낸 것으로 답한다."""
    class Sent(list):
        ok = True

    sent = Sent()

    def fake(text, **kw):
        if sent.ok:
            sent.append(text)
        return sent.ok

    monkeypatch.setattr(alert, "send_telegram", fake)
    monkeypatch.setenv("POLICY_NEWS_SEND", "true")
    return sent


def seed(db, id_="fsc-1", **kw):
    """표가 비어 있지 않게 — 이미 알린 옛 글."""
    row = {"agency": "금융위원회", "title": "옛 주택 소식", "published_on": date(2026, 12, 1), "url": "https://x",
           "kind": "거래", "alerted_at": NOW - timedelta(days=20), **kw}
    db.add(PolicyNews(id=id_, **row))
    db.commit()


def run(rows=None, broken=None, docs=None, now=NOW, **kw):
    return svc.run_policy_news(fetcher=FakeBoards(rows, broken, docs), now=now, **kw)


def news(db, id_) -> PolicyNews:
    db.expire_all()
    db.commit()
    return db.get(PolicyNews, id_)


def last_job(db) -> CrawlJob:
    db.commit()
    return db.query(CrawlJob).filter_by(job_type="policy_news").order_by(CrawlJob.id.desc()).first()


# ── 저장 ────────────────────────────────────────────────────────────────

def test_담은_글과_잡_기록(db, telegram):
    seed(db)
    docs = {"idx=270858": fixture("detail-270858"), "id=270858&num=1": viewer("a"), "a.files/1.html": fixture("doc-270858")}
    result = run({"molit-notice": [(270858, BIG, DAY), (5, "부동산투자회사 등록 공고", DAY)]}, docs=docs)
    p = news(db, "molit-notice-270858")
    assert (p.agency, p.title, p.published_on, p.kind, p.is_big) == ("국토교통부", BIG, DAY, "규제", True)
    assert (p.notice_no, p.area) == ("국토교통부공고 제2026-1669호", "전남광주통합특별시 광산구·서구·남구")
    assert p.url == "https://www.molit.go.kr/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx=270858"
    assert news(db, "molit-notice-5") is None
    job = last_job(db)
    assert (job.status, job.total_items, job.processed_items, job.error_message) == ("completed", 9, 1, None)      # 준 글 2 + 게시판마다 무관한 최근 글 1
    assert job.completed_at is not None
    assert result["status"] == "completed"
    # 본문에서 읽은 기간은 바로 알림의 「언제부터」에 실린다
    assert "언제부터: 2026년 12월 29일 ~ 2028년 12월 28일" in telegram[0]


def test_다시_받으면_제목_종류_번호만_고치고_나머지는_그대로(db, telegram):
    alerted, found = NOW - timedelta(days=1), NOW - timedelta(days=2)
    seed(db, "molit-notice-7", agency="국토교통부", title="옛 제목 주택", published_on=DAY, notice_no="국토교통부공고 제2026-1호",
         area="서울특별시 용산구", hidden=True, alerted_at=alerted, found_at=found)
    run({"molit-notice": [(7, BIG, DAY)]})
    p = news(db, "molit-notice-7")
    assert (p.title, p.kind, p.is_big) == (BIG, "규제", True)
    assert (p.notice_no, p.area) == ("국토교통부공고 제2026-1호", "서울특별시 용산구")   # 이번에 안 읽었어도 안 지운다
    assert p.hidden is True
    assert p.alerted_at.replace(tzinfo=timezone.utc) == alerted
    assert p.found_at.replace(tzinfo=timezone.utc) == found
    assert telegram == []


def test_번호를_이미_읽은_공지는_상세를_다시_부르지_않는다(db, telegram):
    seed(db, "molit-notice-7", agency="국토교통부", title=BIG, published_on=DAY, notice_no="국토교통부공고 제2026-1호",
         area="서울특별시 용산구")
    f = FakeBoards({"molit-notice": [(7, BIG, DAY)]})
    svc.run_policy_news(fetcher=f, now=NOW)
    assert not any("DTL.jsp" in u for u in f.asked)


def test_지역이_빈_최근_공지는_그날_첫_회차에만_다시_읽는다(db, telegram):
    """못 읽은 날에도 한 글에 하루 한 번 — 이튿날 첫 회차에 읽히면 지역이 채워지고 더는 안 읽는다."""
    seed(db)
    posts = [(7, BIG, DAY), (8, BIG, date(2026, 12, 19)), (9, "주택 공급 공고", DAY), (10, BIG, date(2026, 12, 20))]
    for i, title, day in posts:
        seed(db, f"molit-notice-{i}", agency="국토교통부", title=title, published_on=day, notice_no="국토교통부공고 제2026-1호")
    rows = {"molit-notice": posts}
    good = {"idx=7": fixture("detail-270858"), "id=7&num=1": viewer("a"), "a.files/1.html": fixture("doc-270858")}
    read = []
    for at, docs in ((NOW, {}), (NOW + timedelta(hours=3), good), (NOW + timedelta(days=1), good), (NOW + timedelta(days=2), good)):
        f = FakeBoards(rows, docs=docs)
        svc.run_policy_news(days=30, fetcher=f, now=at)
        read.append([u.rsplit("=", 1)[1] for u in f.asked if "DTL.jsp" in u])
        if at == NOW:       # 8번은 8일 전 글, 9번은 지역 표가 없을 제목이라 세지도 않는다(10번은 꼭 7일 전)
            assert last_job(db).error_message == "공고 2건은 지역 표를 못 읽어 비워 뒀어요"
    assert read == [["7", "10"], [], ["7"], []]
    assert news(db, "molit-notice-7").area == "전남광주통합특별시 광산구·서구·남구"
    assert last_job(db).error_message is None


def test_공지_게시판이_막힌_회차는_다시_읽은_것으로_치지_않는다(db, telegram):
    seed(db)
    seed(db, "molit-notice-7", agency="국토교통부", title=BIG, published_on=DAY, notice_no="국토교통부공고 제2026-1호")
    read = []
    for hour, broken in enumerate(({"molit-notice": "답이 늦음"}, {"nts": "답이 늦음"}, None)):
        f = FakeBoards({"molit-notice": [(7, BIG, DAY)]}, broken)
        svc.run_policy_news(fetcher=f, now=NOW + timedelta(hours=hour))
        read.append(sum("DTL.jsp" in u for u in f.asked))
    assert read == [0, 1, 0]        # 막힘 → 열린 첫 회차에 읽음 → 그날은 더 안 읽음


def test_열린_회차_뒤에_막혔다_다시_열려도_그날은_또_읽지_않는다(db, telegram):
    """바로 앞 회차가 아니라 그날 회차 전부를 본다."""
    seed(db)
    seed(db, "molit-notice-7", agency="국토교통부", title=BIG, published_on=DAY, notice_no="국토교통부공고 제2026-1호")
    read = []
    for hour, broken in enumerate((None, {"molit-notice": "답이 늦음"}, None)):
        f = FakeBoards({"molit-notice": [(7, BIG, DAY)]}, broken)
        svc.run_policy_news(fetcher=f, now=NOW + timedelta(hours=hour))
        read.append(sum("DTL.jsp" in u for u in f.asked))
    assert read == [1, 0, 0]


def test_표에_지역이_있는_공고는_못_읽었다고_세지_않는다(db, telegram):
    seed(db, "molit-notice-7", agency="국토교통부", title=BIG, published_on=DAY, area="서울특별시 용산구")
    f = FakeBoards({"molit-notice": [(7, BIG, DAY)]})
    svc.run_policy_news(fetcher=f, now=NOW)
    assert any("DTL.jsp" in u for u in f.asked)         # 번호가 비어 있어 상세는 읽었다(못 받음)
    assert last_job(db).error_message is None
    assert news(db, "molit-notice-7").area == "서울특별시 용산구"


def test_같은_기관의_같은_제목_둘을_둘_다_저장한다(db, telegram):
    seed(db)
    assert run({"molit-notice": [(270963, BIG, DAY), (270859, BIG, DAY)]})["saved"] == 2


# ── 알림 ────────────────────────────────────────────────────────────────

def test_첫_회차는_보내지_않고_전부_알린_것으로_찍는다(db, telegram):
    result = run({"molit-notice": [(1, BIG, DAY)], "molit-press": [(2, SMALL, DAY)]}, days=30, morning=True)
    assert result["first_run"] is True
    assert telegram == []
    assert all(news(db, i).alerted_at for i in ("molit-notice-1", "molit-press-2"))


def test_큰_규제는_바로_나머지는_아침에(db, telegram):
    seed(db)
    rows = {"molit-notice": [(1, BIG, DAY)], "molit-press": [(2, SMALL, DAY)]}
    run(rows)
    assert len(telegram) == 1
    assert telegram[0].startswith("[그집얼마 새 소식] 큰 규제 · 바로 알림")
    assert SMALL not in telegram[0]
    assert news(db, "molit-notice-1").alerted_at and news(db, "molit-press-2").alerted_at is None

    run(rows, morning=True)
    assert len(telegram) == 2
    assert telegram[1].startswith("[그집얼마 새 소식] 아침 모음 · 1건")
    assert SMALL in telegram[1]

    run(rows, morning=True)      # 보낼 것이 없으면 안 보낸다
    assert len(telegram) == 2


def test_사흘보다_오래된_큰_규제는_바로_보내지_않고_아침_묶음으로(db, telegram):
    seed(db)
    rows = {"molit-notice": [(1, BIG, date(2026, 12, 24)), (2, BIG, date(2026, 12, 23))]}
    run(rows)
    assert len(telegram) == 1
    assert news(db, "molit-notice-1").alerted_at      # 사흘 전까지는 바로
    assert news(db, "molit-notice-2").alerted_at is None
    run(rows, morning=True)
    assert telegram[1].startswith("[그집얼마 새 소식] 아침 모음 · 1건")


def test_한국_새벽_회차도_한국_날짜로_사흘을_센다(db, telegram):
    """한국 12월 27일 00:30·08:30 은 세계 표준시로 아직 26일이다."""
    seed(db)
    rows = {"molit-notice": [(1, BIG, date(2026, 12, 24)), (2, BIG, date(2026, 12, 23))]}
    for now in (datetime(2026, 12, 26, 15, 30, tzinfo=timezone.utc), datetime(2026, 12, 26, 23, 30, tzinfo=timezone.utc)):
        run(rows, now=now)
        assert news(db, "molit-notice-1").alerted_at
        assert news(db, "molit-notice-2").alerted_at is None      # 한국 날짜로 나흘 전
    assert len(telegram) == 1


def test_둘째_쪽에_늦게_끼어든_같은_날_글도_저장하고_바로_알린다(db, telegram):
    seed(db)
    for late in (False, True):
        svc.run_policy_news(fetcher=LateNotice(late), now=NOW)
    assert news(db, "molit-notice-21").alerted_at
    assert len(telegram) == 2
    assert "토지거래허가구역 조정 공고" in telegram[1]


def test_7일_넘게_밀린_글은_보내지_않고_표시만(db, telegram, monkeypatch, caplog):
    seed(db)
    seed(db, "molit-press-1", title="여드레 된 주택 소식", published_on=date(2026, 12, 19), alerted_at=None)
    seed(db, "molit-notice-2", title="여드레 된 큰 규제", published_on=date(2026, 12, 19), is_big=True, alerted_at=None)
    seed(db, "molit-press-3", title="이레 된 주택 소식", published_on=date(2026, 12, 20), alerted_at=None)
    seed(db, "molit-press-4", title="숨긴 주택 소식", published_on=date(2026, 12, 19), hidden=True, alerted_at=None)
    ids = [f"molit-{i}" for i in ("press-1", "notice-2", "press-3", "press-4")]

    monkeypatch.setenv("POLICY_NEWS_SEND", "false")
    with caplog.at_level("INFO"):
        run(morning=True)
    assert [bool(news(db, i).alerted_at) for i in ids] == [False] * 4      # 꺼져 있으면 아무 표시도 안 한다
    assert last_job(db).error_message is None
    assert "이레 된 주택 소식" in caplog.text and "여드레" not in caplog.text      # 로그의 「보낼 글」도 켰을 때와 같다

    monkeypatch.setenv("POLICY_NEWS_SEND", "true")
    run()
    assert telegram == []
    assert [bool(news(db, i).alerted_at) for i in ids] == [True, True, False, False]
    words = last_job(db).error_message
    assert words == "게시일이 7일 넘은 글 2건은 알리지 않고 넘겼어요(큰 규제 1건 포함)" == explain_stored_error(words)
    run(morning=True)
    assert len(telegram) == 1
    assert "이레 된 주택 소식" in telegram[0] and "여드레" not in telegram[0]
    assert last_job(db).error_message is None       # 넘긴 글이 없는 회차에는 안 적는다


def test_글_하나가_이상해도_나머지는_저장되고_알려진다(db, telegram):
    seed(db)
    docs = {"idx=1": fixture("detail-270858"), "id=1&num=1": viewer("a"),
            "a.files/1.html": fixture("doc-270858").replace('colspan="3"', 'colspan="0"', 1)}
    result = run({"molit-notice": [(1, BIG, DAY)], "molit-press": [(2, "주택\x00 통계", DAY), (3, "주택 " + "가" * 5000, DAY)]},
                 docs=docs, morning=True)
    assert (result["status"], result["saved"]) == ("completed", 3)
    assert result["error"] == "공고 1건은 지역 표를 못 읽어 비워 뒀어요"
    assert news(db, "molit-press-2").title == "주택 통계"
    assert news(db, "molit-notice-1").area is None
    assert "2건" in telegram[1] and "주택 통계" in telegram[1]


def test_못_보내면_표시를_안_찍고_다음_회차가_다시_보낸다(db, telegram):
    seed(db)
    rows = {"molit-notice": [(1, BIG, DAY)]}
    telegram.ok = False
    result = run(rows)
    assert news(db, "molit-notice-1").alerted_at is None
    assert result["status"] == "completed"
    assert "텔레그램을 못 보내 다음 회차에 다시 보내요" in last_job(db).error_message
    telegram.ok = True
    run(rows)
    assert len(telegram) == 1
    assert news(db, "molit-notice-1").alerted_at


def test_보내는_순간에는_아직_표시가_없다(db, telegram, monkeypatch):
    """표시를 먼저 찍으면 보내다 죽었을 때 그 글은 영영 안 간다."""
    seed(db)
    seen = []

    def dies(text, **kw):
        seen.append(news(db, "molit-notice-1").alerted_at)
        raise RuntimeError("보내다 죽음")

    monkeypatch.setattr(alert, "send_telegram", dies)
    result = run({"molit-notice": [(1, BIG, DAY)]})
    assert seen == [None]
    assert news(db, "molit-notice-1").alerted_at is None
    assert result["status"] == "completed"       # 받은 자료는 남는다
    assert "알림을 보내다 문제가 생겨" in result["error"]


def test_한_통에_못_실은_글은_표시를_안_찍는다(db, telegram):
    seed(db)
    rows = {"molit-press": [(n, f"{n}번째 주택 " + "가" * 200, DAY) for n in range(1, 31)]}
    run(rows, morning=True)
    db.commit()
    waiting = db.query(PolicyNews).filter(PolicyNews.alerted_at.is_(None)).count()
    assert 0 < waiting < 30
    assert f"외 {waiting}건은" in telegram[0]
    run(rows, morning=True)
    db.commit()
    assert db.query(PolicyNews).filter(PolicyNews.alerted_at.is_(None)).count() < waiting


def test_숨긴_글은_알리지_않는다(db, telegram):
    seed(db, "molit-notice-1", title=BIG, published_on=DAY, is_big=True, hidden=True, alerted_at=None)
    run(morning=True)
    assert telegram == []


def test_스위치가_꺼져_있으면_로그에만_남기고_표시도_안_찍는다(db, telegram, monkeypatch, caplog):
    monkeypatch.delenv("POLICY_NEWS_SEND")
    seed(db)
    with caplog.at_level("INFO"):
        run({"molit-notice": [(1, BIG, DAY)]})
    assert telegram == []
    assert news(db, "molit-notice-1").alerted_at is None
    assert "[그집얼마 새 소식] 큰 규제" in caplog.text


def test_자물쇠를_못_잡으면_안_보낸다(db, telegram, monkeypatch):
    monkeypatch.setattr(svc, "_take_lock", lambda _db: False)
    seed(db)
    result = run({"molit-notice": [(1, BIG, DAY)]})
    assert telegram == []
    assert "다른 회차가 알림을 보내는 중" in result["error"]


def test_자물쇠는_PG_에서_기다리며_다시_잡는다(monkeypatch):
    class Pg:
        answers = [False, False, True]
        asked = []

        def get_bind(self):
            return type("B", (), {"dialect": type("D", (), {"name": "postgresql"})})

        def scalar(self, stmt):
            self.asked.append(str(stmt))
            return self.answers.pop(0)

    monkeypatch.setattr(svc.time, "sleep", lambda s: None)
    pg = Pg()
    assert svc._take_lock(pg) is True
    assert len(pg.asked) == 3 and "pg_try_advisory_xact_lock" in pg.asked[0]
    pg.answers = [False] * 99
    assert svc._take_lock(pg) is False


# ── 못 받음 ─────────────────────────────────────────────────────────────

def test_몇_곳만_못_받으면_completed_와_사유(db, telegram):
    seed(db)
    result = run({"molit-press": [(2, SMALL, DAY)]}, broken={"nts": "답이 늦음", "fsc": "응답 번호 503"})
    job = last_job(db)
    assert job.status == "completed"
    assert job.error_message == "새 소식 게시판 2곳은 못 받음 — 금융위원회 보도자료(응답 번호 503), 국세청 보도자료(답이 늦음)"
    assert result["saved"] == 1


def test_쪽_상한에_걸리면_사유에_남는다(db, telegram):
    seed(db)
    for ago in (3, 2, 1, 0):
        svc.run_policy_news(fetcher=LongNotice(per_day=99), now=NOW - timedelta(days=ago))
    job = last_job(db)
    assert job.status == "completed"
    assert job.error_message == ("새 소식 게시판 2곳은 글이 많아 7일 치를 다 못 봄 — "
                                 "국토교통부 보도자료 6쪽까지만 봄, 국토교통부 공지사항 12쪽까지만 봄 · 공고 1건은 지역 표를 못 읽어 비워 뒀어요")
    assert explain_error(job.error_message) == job.error_message
    assert not any("[서버 알림]" in t for t in telegram)      # 못 연 것이 아니므로 고장 알림은 없다


def test_전부_못_받으면_failed(db, telegram):
    seed(db)
    run(broken=dict.fromkeys(ALL_KEYS, "연결 안 됨"))
    job = last_job(db)
    assert job.status == "failed"
    assert job.error_message.startswith("새 소식 게시판을 한 곳도 못 받음 — ")
    assert explain_error(job.error_message) == job.error_message      # 알림에 원문 그대로 실린다


def test_사흘_내리_못_받으면_한_번만_알린다(db, telegram):
    seed(db)
    broken = {"nts": "답이 늦음"}
    for ago, expected in ((3, 0), (2, 0), (2, 0), (1, 1), (0, 1)):     # 사흘째에 한 통, 그 뒤로는 조용
        run(broken=broken, now=NOW - timedelta(days=ago))
        assert len(telegram) == expected
    assert telegram[0].startswith("[서버 알림] 새 소식 게시판 1곳에서 3일 내리 새 글을 못 받고 있어요")
    assert "국세청 보도자료: 답이 늦음" in telegram[0]


def test_중간에_한_번_열리면_다시_센다(db, telegram):
    seed(db)
    broken = {"nts": "답이 늦음"}
    for ago, b in ((3, broken), (2, broken), (1, None), (0, broken)):
        run(broken=b, now=NOW - timedelta(days=ago))
    assert telegram == []


def test_못_보낸_게시판_알림은_다음_회차에_다시(db, telegram):
    seed(db)
    broken = {"nts": "답이 늦음"}
    telegram.ok = False
    for ago in (3, 2, 1):
        run(broken=broken, now=NOW - timedelta(days=ago))
    telegram.ok = True
    run(broken=broken)
    assert len(telegram) == 1


def test_표가_없으면_게시판을_부르지_않고_failed(db, telegram):
    PolicyNews.__table__.drop(db.get_bind())
    f = FakeBoards()
    result = svc.run_policy_news(fetcher=f, now=NOW)
    assert (result["status"], f.count) == ("failed", 0)
    assert explain_error(result["error"]) == svc._NO_TABLE_WORDS


def test_도중에_죽으면_잡을_failed_로_닫고_예외를_올린다(db, telegram, monkeypatch):
    seed(db)
    monkeypatch.setattr(svc, "upsert_posts", lambda *a: 1 / 0)
    with pytest.raises(ZeroDivisionError):
        run({"molit-press": [(2, SMALL, DAY)]})
    job = last_job(db)
    assert (job.status, job.error_message) == ("failed", svc._CRASH_WORDS)
    assert explain_error(svc._CRASH_WORDS) != UNKNOWN_ERROR_WORDS


def test_잡_이름은_우리말():
    assert JOB_WORDS[svc._JOB_TYPE] == "정부 새 소식 받기"


# ── 연습 실행·명령 ──────────────────────────────────────────────────────

def test_연습_실행은_표를_건드리지_않는다(db, telegram, capsys):
    from scripts.run_policy_news import dry_run

    code = dry_run(7, True, FakeBoards({"molit-notice": [(1, BIG, DAY)], "molit-press": [(2, SMALL, DAY)]}), date(2026, 12, 27))
    out = capsys.readouterr().out
    assert code == 0
    assert "담긴 글 2" in out and "큰 규제 · 바로 알림" in out and "아침 모음 · 1건" in out
    assert db.query(PolicyNews).count() == 0 and db.query(CrawlJob).count() == 0
    assert telegram == []


def test_며칠_범위():
    with pytest.raises(ValueError):
        svc.run_policy_news(days=31)


# ── 표 V078 ─────────────────────────────────────────────────────────────

_V078 = Path(__file__).resolve().parent.parent / "db" / "migrations" / "V078__policy_news.sql"


def test_V078_권한과_자체점검():
    sql = _V078.read_text(encoding="utf-8")
    ex = "\n".join(ln for ln in sql.splitlines() if not ln.lstrip().startswith("--"))
    assert "ENABLE ROW LEVEL SECURITY" in ex
    assert "REVOKE ALL ON public.policy_news FROM PUBLIC, anon, authenticated, service_role;" in ex
    assert "GRANT SELECT ON public.policy_news TO service_role;" in ex
    assert "policy_news self-check" in ex and "complex_area_rent_stats" not in ex
    assert "SET LOCAL lock_timeout = '5s';" in ex
    assert "NOTIFY pgrst, 'reload schema';" in ex
    assert "DROP " not in ex and "CREATE POLICY" not in ex


def test_모델_칸이_마이그와_같다():
    sql = _V078.read_text(encoding="utf-8")
    table = sql[sql.index("CREATE TABLE IF NOT EXISTS"):sql.index("\n);")]
    in_sql = re.findall(r"^  (\w+)\s+(?:text|date|boolean|timestamptz)(.*)$", table, re.M)
    cols = PolicyNews.__table__.c
    assert [name for name, _ in in_sql] == [c.name for c in cols]
    assert [("NOT NULL" in rest) for _, rest in in_sql] == [not c.nullable for c in cols]
    assert [c.name for c in PolicyNews.__table__.primary_key] == ["id"]
