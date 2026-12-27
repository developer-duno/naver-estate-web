"""새 소식 — 고르는 규칙과 게시판 받기 (세션 582). 재료 = 2026-12-27 에 받은 실제 화면을 줄인 것."""

import threading
from datetime import date, timedelta
from pathlib import Path

import pytest
import requests

from crawler import policy_news_boards as boards
from crawler.policy_news_boards import BOARDS, BoardError, Fetcher, collect_posts, fetch_board, fill_notice, parse_list
from crawler.policy_news_rules import KINDS, pick, same_post

_FIXTURES = Path(__file__).parent / "fixtures" / "policy_news"
_BY_KEY = {b.key: b for b in BOARDS}
TODAY = date(2026, 12, 27)


def fixture(name: str) -> str:
    return (_FIXTURES / f"{name}.html").read_text(encoding="utf-8")


# ── 고르는 규칙 — 실제 제목 ─────────────────────────────────────────────

@pytest.mark.parametrize(("board", "title", "kind", "big"), [
    ("molit-notice", "토지거래허가구역 재지정 공고", "규제", True),
    ("molit-notice", "토지거래허가구역 조정 공고", "규제", True),
    ("molit-notice", "2027년 표준지공시지가에 관한 소유자 의견청취 공고", "세금", False),
    ("molit-notice", "2027년 표준단독주택가격 소유자 의견청취 공고", "세금", False),
    ("molit-notice", "2026년 6월1일기준 공동주택가격 공시", "세금", False),
    ("molit-notice", "‘27년 부동산 가격공시 추진을 위한 공청회 개최 공고", "세금", False),
    ("nts", "내년도 오피스텔 및 상업용 건물 기준시가 사전열람, 12월 2일까지 의견 제출하세요", "세금", False),
    ("molit-press", "서울 동자동 쪽방촌 공공주택지구 지정, 도심 속 2,150호 규모의 주택공급 추진", "공급", False),
    ("molit-press", "공실 공적임대주택, 입주기준 완화해 무주택자에게 신속히 공급 추진", "임대", False),
    ("molit-press", "「도시정비법 시행령」 개정안 입법예고", "공급", False),
    ("molit-press", "’27년 1기 신도시 특별정비구역 지정 가능물량 대폭 확대", "공급", False),
    ("molit-press", "내년 수도권 공공주택 5.6만호 입주자 모집…집 짓는 속도도 더 빠르게!", "공급", False),
    ("molit-press", "“내 집 어디에, 언제 공급되나” 주택공급, 계획부터 성과까지 정례적으로 공개합니다", "공급", False),
    ("molit-press", "공공재개발 사업수수료 3%→1% 한시 인하", "공급", False),
    ("molit-press", "부정청약 관계부처 합동점검 결과", "공급", False),
    ("molit-press", "분양가의 25%로 입주하는 LH 공공분양주택, 금년 12월 고양창릉서 첫 분양", "공급", False),
    ("molit-press", "더 나은 주거환경, 더 든든한 주거안정 “최저주거기준 높이고 공공임대 선택 넓힌다”", "임대", False),
    ("molit-press", "‘26년 외국인 부동산 이상거래 기획조사 결과, 위법 의심 행위 543건 적발… 관계기관 통보", "거래", False),
    ("molit-press", "전국 주택 직거래 및 서울·경기 아파트 거래 기획조사 결과···위법의심거래 678건 적발", "거래", False),
    ("molit-press", "‘26년 10월 주택통계", "정책", False),
    ("mofe", "「2027년 경제정책방향」 발표", "정책", False),
    ("fsc", "온·오프라인 통합 부채증명서로 개인회생·파산 부채증빙 부담을 덜어드립니다.", "대출", False),
    ("fss", "경기도 특사경 등 지자체와 대부중개사이트 공동점검 결과, 파악된 소비자 유의사항을 안내드립니다", "대출", False),
    ("molit-press", "’27년 표준지·표준주택 공시가격(안), 16일부터 열람", "세금", False),
    ("molit-press", "전세사기피해자등 472건 추가 결정", "임대", False),
    ("fsc", "2026년 11월 가계대출 동향(잠정) 및 ｢가계부채 점검회의｣ 개최", "대출", False),
    ("nts", "주택공급 발목 잡는 알박기, 골목길 쪼개기 기획부동산 등 개발지역 탈세혐의자 84명 세무조사 실시", "공급", False),
    ("mois", "전입세대정보 온라인 제공, 지방은행까지 확대... 주택담보대출 서류 부담 줄인다.", "대출", False),
    ("mofe", "2026 세제개편안 재경위 전체회의 통과", "세금", True),
    ("fss", "26.10월말 국내은행의 원화대출 연체율 현황(잠정)", "대출", False),
])
def test_담을_글(board, title, kind, big):
    assert pick(board, title) == (kind, big)
    assert kind in KINDS


@pytest.mark.parametrize(("board", "title"), [
    ("molit-notice", "의왕군포안산 공공주택지구 지구 지정 변경(1차) 승인"),
    ("molit-notice", "전세사기피해자등 결정에 대한 취소 또는 철회 처분사전통지 공시송달 공고"),
    ("molit-notice", "부동산투자회사 등록 신청사실 공고((주)한강제이호기업구조조정부동산투자회사)"),
    ("molit-notice", "공공주택건설 사업계획 변경승인(의정부법조타운 A-1BL)"),
    ("molit-notice", "대전 동구 공공주택지구 지구계획 변경(1차) 고시"),
    ("molit-notice", "도심 공공주택 복합지구 후보지 선정 변경 공고"),
    ("molit-press", "철도안전 강화 종합대책 발표 “사후 대응에서 선제적 예방으로 전환”"),
    ("molit-press", "2026년 공동주택 우수관리단지 선정"),
    ("mois", "행정안전부 장관, 서울 서대문구 주택 화재 관련 긴급 지시"),
    ("fss", "2026년도 제32회 보험중개사 시험 최종 합격자 발표"),
    ("fss", "금융감독원장, 불법사금융 피해자와 함께 ‘사람 살리는 금융’ 릴레이 캠페인 동참"),
    ("mofe", "2027년 1월 개인투자용 국채 발행계획 발표"),
])
def test_뺄_글(board, title):
    assert pick(board, title) is None


def test_공급_낱말은_하나하나_듣는다():
    """앞의 실제 제목은 낱말이 여럿 겹쳐 하나를 빼도 통과한다 → 낱말마다 그 낱말만 든 제목으로 본다."""
    for word in ("아파트 분양", "주택 청약", "재건축", "재개발", "정비사업", "특별정비", "도시정비법", "아파트 공공주택",
                 "주택공급", "주택 공급", "아파트 신도시"):
        assert pick("molit-press", f"{word} 새 소식") == ("공급", False), word


def test_공공주택지구_지정은_국토부_공지에서만_뺀다():
    title = "서울 동자동 쪽방촌 공공주택지구 지정"
    assert pick("molit-notice", title) is None
    assert pick("molit-press", title) == ("공급", False)


def test_같은_글_판정():
    day, title = date(2026, 12, 16), "상호저축은행법 시행령·감독규정 개정안 입법·규정변경예고 실시(‘26.12.16.~‘27.1.25.)"
    other = "상호저축은행법 시행령, 감독규정 개정안 입법규정변경예고 실시(26.12.16.~27.1.25.)"
    assert same_post("금융위원회", day, title, "금융감독원", day, other)
    assert not same_post("금융위원회", day, title, "금융감독원", day + timedelta(days=1), other)
    # 같은 기관의 같은 제목은 서로 다른 공고다
    assert not same_post("국토교통부", day, "토지거래허가구역 재지정 공고", "국토교통부", day, "토지거래허가구역 재지정 공고")


# ── 목록 읽기 — 게시판마다 실제 화면 ────────────────────────────────────

@pytest.mark.parametrize(("key", "ids", "days", "title", "url"), [
    ("molit-press", ["95092790", "95092789"], ["2026-12-24"] * 2, "’26년 3분기 건설공사 계약액",
     "https://www.molit.go.kr/USR/NEWS/m_71/dtl.jsp?id=95092789"),
    ("molit-notice", ["271089", "270966"], ["2026-12-24"] * 2, "공공주택건설 사업계획 변경승인(의정부법조타운 A-1BL)",
     "https://www.molit.go.kr/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx=270966"),
    ("fsc", ["88466", "88463"], ["2026-12-24"] * 2,
     "새도약기금 대부업권 참여를 확대하여 지원의 사각지대를 해소하겠습니다. "
     "-3개 대형 매입채권추심업체, 1조원 규모 채권 매각의사 표명", "https://www.fsc.go.kr/no010101/88463"),
    ("nts", ["1356901", "1356897"], ["2026-12-24"] * 2,
     "“오늘의 성과를 내일의 혁신으로” 국세청, 특별성과포상금 및 적극행정 우수공무원 시상",
     "https://www.nts.go.kr/nts/na/ntt/selectNttInfo.do?mi=2201&bbsId=1028&nttSn=1356897"),
    ("mois", ["132109", "132108"], ["2026-12-25"] * 2,
     "행정안전부 장관, 전남광주시 진도군 선박(석유제품운반선) 충돌, 해양오염 사고 관련 긴급지시",
     "https://www.mois.go.kr/frt/bbs/type010/commonSelectBoardArticle.do?bbsId=BBSMSTR_000000000008&nttId=132108"),
    ("mofe", ["MOSF_000000000080349", "MOSF_000000000080355"], ["2026-12-24"] * 2,
     "27.1월 국고채, 재정증권, 원화표시 외평채 발행 계획",
     "https://mofe.go.kr/nw/nes/detailNesDtaView.do?searchBbsId1=MOSFBBS_000000000028"
     "&searchNttId1=MOSF_000000000080355&menuNo=4010100"),
    ("fss", ["250642", "250632"], ["2026-12-24", "2026-12-23"],
     "세계적 수준의 자금세탁방지 체계를 구축하고, 민생침해범죄에 대한 대응 역량을 강화해 나가겠습니다",
     "https://www.fss.or.kr/fss/bbs/B0000188/view.do?menuNo=200218&nttId=250632"),
])
def test_게시판별_목록_읽기(key, ids, days, title, url):
    posts = parse_list(_BY_KEY[key], fixture(key))
    assert [p.id for p in posts] == [f"{key}-{i}" for i in ids]
    assert [p.published_on.isoformat() for p in posts] == days
    assert (posts[1].title, posts[1].url) == (title, url)


def test_첨부_파일_이름의_날짜는_게시일이_아니다():
    body = fixture("fsc").replace("261228_금융위 인사보도(고공).hwpx", "2026.11.02 인사보도.hwpx")
    assert "2026.11.02" in body
    assert parse_list(_BY_KEY["fsc"], body)[0].published_on == date(2026, 12, 24)


# ── 쪽 넘기기와 못 받음 ─────────────────────────────────────────────────

def row(number: int, day: date, title: str = "2025년 부동산서비스산업 실태조사 결과") -> str:
    return f'<tr><td><a href="dtl.jsp?lcmspage=1&amp;id={number}" class="">{title}</a></td><td>{day}</td></tr>'


class PagedFetcher:
    """쪽 번호 → 본문(또는 던질 BoardError). 모르는 쪽을 부르면 시험이 깨진다."""

    def __init__(self, pages: dict[int, str | BoardError]):
        self.pages, self.asked = pages, []

    def get(self, url):
        page = int(url.rsplit("=", 1)[1])
        self.asked.append(page)
        body = self.pages[page]
        if isinstance(body, BoardError):
            raise body
        return body, url


PRESS = _BY_KEY["molit-press"]
CUTOFF = TODAY - timedelta(days=7)


def day_page(start: int, *ago: int) -> str:
    return "".join(row(start + n, TODAY - timedelta(days=a)) for n, a in enumerate(ago))


def test_가장_새_글이_기준일보다_오래된_쪽에서_멈춘다():
    f = PagedFetcher({1: day_page(10, 0, 3), 2: day_page(20, 6, 9), 3: day_page(30, 10, 11)})
    posts, error, short = fetch_board(f, PRESS, TODAY, CUTOFF, 6)
    assert (error, short) == (None, False)
    assert f.asked == [1, 2, 3]
    assert [p.id for p in posts] == ["molit-press-10", "molit-press-11", "molit-press-20"]


def test_쪽_수_상한():
    f = PagedFetcher({n: day_page(n * 10, 0, 0) for n in range(1, 4)})
    posts, error, short = fetch_board(f, PRESS, TODAY, CUTOFF, 2)
    assert (f.asked, len(posts), error, short) == ([1, 2], 4, None, True)


def test_상한_쪽이_기준일보다_오래된_글로_끝나면_다_본_것이다():
    f = PagedFetcher({1: day_page(10, 0, 3), 2: day_page(20, 6, 9)})
    posts, error, short = fetch_board(f, PRESS, TODAY, CUTOFF, 2)
    assert (len(posts), error, short) == (3, None, False)


def test_첫_쪽에_글이_없으면_실패다():
    posts, error, short = fetch_board(PagedFetcher({1: "<html>점검 중입니다</html>"}), PRESS, TODAY, CUTOFF, 6)
    assert posts == []
    assert error == "글 목록이 비었거나 모양이 바뀜"


def test_도중에_막히면_받은_글과_사유를_함께_돌려준다():
    f = PagedFetcher({1: day_page(10, 0, 1), 2: BoardError("응답 번호 503")})
    posts, error, short = fetch_board(f, PRESS, TODAY, CUTOFF, 6)
    assert (len(posts), error) == (2, "응답 번호 503")


def test_다음_쪽이_같은_글이면_실패다():
    f = PagedFetcher({1: day_page(10, 0, 1), 2: day_page(10, 0, 1)})
    assert fetch_board(f, PRESS, TODAY, CUTOFF, 6)[1] == "다음 쪽으로 안 넘어감"


class _Session:
    def __init__(self, result):
        self.result, self.headers = result, {}

    def get(self, url, timeout):
        if isinstance(self.result, Exception):
            raise self.result
        r = requests.Response()
        r.status_code, r._content, r.url = self.result, b"", url
        return r


@pytest.mark.parametrize(("result", "words"), [
    (503, "응답 번호 503"),
    (404, "응답 번호 404"),
    (requests.ReadTimeout("read timed out"), "답이 늦음"),
    (requests.ConnectTimeout("connect timed out"), "답이 늦음"),
    (requests.ConnectionError("refused"), "연결 안 됨"),
])
def test_못_받음은_우리말_사유로_던진다(result, words):
    with pytest.raises(BoardError, match=words):
        Fetcher(_Session(result), pause=0).get("https://example.go.kr/")


def test_깨진_넘김_주소도_그_게시판만_못_받은_것이다():
    """진짜 requests 가 「http://[깨짐」 으로 넘기라는 답을 받으면 requests 밖의 예외(ValueError)를 낸다."""
    class Broken(requests.adapters.BaseAdapter):
        def send(self, request, **kw):
            r = requests.Response()
            r.status_code, r._content, r._content_consumed = 302, b"", True
            r.headers["Location"], r.url, r.request = "http://[broken", request.url, request
            return r

        def close(self):
            pass

    session = requests.Session()
    session.mount("https://", Broken())
    with pytest.raises(ValueError):
        session.get("https://example.go.kr/")
    with pytest.raises(BoardError, match="답의 모양이 이상함"):
        Fetcher(session, pause=0).get("https://example.go.kr/")


def test_조금씩_흘려_보내는_답은_전체_시간에서_끊는다():
    release = threading.Event()

    class Trickle(_Session):
        def get(self, url, timeout):
            release.wait(5)         # 아주 늦게 끝나는 답 — 시험이 끝날 때 바로 풀어 준다
            return super().get(url, timeout)

    try:
        with pytest.raises(BoardError, match="0.01초 안에 다 못 받음"):
            Fetcher(Trickle(200), pause=0, total=0.01).get("https://example.go.kr/")
    finally:
        release.set()
    assert Fetcher(_Session(200)).total == 30


def test_요청_사이를_쉰다(monkeypatch):
    slept = []
    monkeypatch.setattr(boards.time, "sleep", slept.append)
    f = Fetcher(_Session(200))
    for _ in range(3):
        f.get("https://example.go.kr/")
    assert (slept, f.count) == ([1.2, 1.2], 3)


# ── 일곱 게시판을 모아 고르기 ───────────────────────────────────────────

_ROWS = {
    "molit-press": '<a href="dtl.jsp?lcmspage=1&amp;id={i}" class="">{t}</a><td>{d}</td>',
    "molit-notice": '<a href="./DTL.jsp?id=N01_B&amp;mode=view&amp;idx={i}&amp;key=">{t}</a><td>{d}</td>',
    "fsc": '<a href="/no010101/{i}?curPage=1" title="">{t}</a><div class="day">{d}</div>',
    "nts": '<a href="javascript:;" data-id="{i}" title="" class="nttInfoBtn">{t}</a><td>{d}</td>',
    "mois": '<a href="/frt/bbs/type010/commonSelectBoardArticle.do?bbsId=B&amp;nttId={i}" onclick="">{t}</a><td>{d}</td>',
    "mofe": "<a href=\"javascript:fn_egov_select('MOSF_{i}');\">{t}</a><span>{d}</span>",
    "fss": '<a href="/fss/bbs/B0000188/view.do?nttId={i}&menuNo=200218">{t}</a><td>{d}</td>',
}


class FakeBoards:
    """게시판마다 한 쪽짜리 화면. rows = {판: [(번호, 제목, 게시일)]}, broken = {판: 사유}, docs = 상세·미리보기 주소 조각 → 본문.

    모든 게시판의 첫 쪽에는 부동산과 무관한 최근 글과 오래된 글이 하나씩 더 있다(= 잘 열렸고 담을 것이 없음).
    """

    def __init__(self, rows=None, broken=None, docs=None):
        self.rows, self.broken, self.docs = rows or {}, broken or {}, docs or {}
        self.count, self.asked = 0, []

    def get(self, url):
        self.count += 1
        self.asked.append(url)
        for part, body in self.docs.items():
            if part in url:
                return (body, url) if isinstance(body, str) else body
        for b in BOARDS:
            head, tail = b.list_url.split("{p}")
            if url.startswith(head):
                if b.key in self.broken:
                    raise BoardError(self.broken[b.key])
                page = int(url[len(head):])
                assert not tail
                rows = [(900 + page, "호우 피해 지역 점검 결과", TODAY - timedelta(days=60))]
                if page == 1:
                    rows = [*self.rows.get(b.key, []), (900, "호우 피해 지역 점검 결과", TODAY - timedelta(days=1)), *rows]
                return "".join(_ROWS[b.key].format(i=i, t=t, d=d) for i, t, d in rows), url
        raise BoardError("응답 번호 404")


def test_다른_기관이_같은_날_낸_같은_글은_하나만():
    title = "새도약기금 대부업권 참여를 확대하여 지원의 사각지대를 해소하겠습니다."
    day = date(2026, 12, 24)
    got = collect_posts(FakeBoards({
        "fsc": [(88463, title + " -3개 대형 매입채권추심업체, 1조원 규모", day)], "fss": [(250642, title, day)],
    }), TODAY)
    assert [p.id for p in got.picked] == ["fsc-88463"]
    assert [p.id for p in got.dropped_same] == ["fss-250642"]


def test_앞_회차에_담은_글과_같은_글도_또_담지_않는다():
    title, day = "2026년 11월 가계대출 동향(잠정) 및 「가계부채 점검회의」 개최", date(2026, 12, 24)
    got = collect_posts(FakeBoards({"fss": [(1, title, day)]}), TODAY, stored=[("fsc-9", "금융위원회", day, title)])
    assert got.picked == []


def test_같은_기관의_같은_제목_둘은_둘_다_담는다():
    title, day = "토지거래허가구역 재지정 공고", date(2026, 12, 24)
    got = collect_posts(FakeBoards({"molit-notice": [(270963, title, day), (270859, title, day)]}), TODAY)
    assert [p.id for p in got.picked] == ["molit-notice-270963", "molit-notice-270859"]
    assert all(p.is_big and p.kind == "규제" for p in got.picked)


def test_못_받은_게시판은_이름과_사유로_남는다():
    got = collect_posts(FakeBoards(broken={"nts": "답이 늦음"}), TODAY)
    assert got.failures == [("국세청 보도자료", "답이 늦음")]


class LongNotice(FakeBoards):
    """국토부 공지·보도가 하루 per_day 쪽씩 끝없이 이어진다. 공지 1쪽 첫 글만 담을 글(번호 100)."""

    def __init__(self, per_day):
        super().__init__()
        self.per_day = per_day

    def get(self, url):
        for key, part in (("molit-notice", "m_69/LST"), ("molit-press", "m_71/lst")):
            if part in url:
                self.asked.append(url)
                page = int(url.rsplit("=", 1)[1])
                day = TODAY - timedelta(days=(page - 1) // self.per_day)
                title = "토지거래허가구역 재지정 공고" if (key, page) == ("molit-notice", 1) else "호우 피해 지역 점검"
                return "".join(_ROWS[key].format(i=page * 100 + n, t=title if n == 0 else "도로 점검", d=day)
                               for n in range(2)), url
        return super().get(url)

    def pages(self, part):
        return len([u for u in self.asked if part in u])


def test_국토부_공지만_열두_쪽까지_다른_게시판은_여섯_쪽():
    f = LongNotice(per_day=99)
    got = collect_posts(f, TODAY)
    assert (f.pages("m_69/LST"), f.pages("m_71/lst")) == (12, 6)
    assert got.short == [("국토교통부 보도자료", 6), ("국토교통부 공지사항", 12)]
    assert got.failures == []
    assert [b.key for b in BOARDS if b.max_pages != 6] == ["molit-notice"]


def test_상한보다_기간_밖에서_먼저_멈춘다():
    # 하루 한 쪽 — 여덟째 쪽이 7일 전, 아홉째 쪽이 기간 밖이라 거기서 멈춘다
    f = LongNotice(per_day=1)
    assert "국토교통부 공지사항" not in dict(collect_posts(f, TODAY).short)
    assert f.pages("m_69/LST") == 9


class LateNotice(FakeBoards):
    """국토부 공지 — 첫 쪽은 늘 같은 큰 규제 글, late=True 면 둘째 쪽에 같은 날 새 글이 끼어 있다."""

    TITLE, DAY = "토지거래허가구역 재지정 공고", date(2026, 12, 26)

    def __init__(self, late):
        super().__init__()
        self.late = late

    def get(self, url):
        if "m_69/LST" not in url:
            return super().get(url)
        self.asked.append(url)
        rows = {1: [(20, self.TITLE, self.DAY), (19, "도로 점검 공고", self.DAY)],
                2: [(21, "토지거래허가구역 조정 공고", self.DAY)] * self.late + [(18, "도로 점검 공고", self.DAY)],
                3: [(1, "도로 점검 공고", date(2026, 11, 1))]}[int(url.rsplit("=", 1)[1])]
        return "".join(_ROWS["molit-notice"].format(i=i, t=t, d=d) for i, t, d in rows), url


def test_앞쪽이_다_아는_글이어도_기준일까지_본다():
    stored = [("molit-notice-20", "국토교통부", LateNotice.DAY, LateNotice.TITLE)]
    got = collect_posts(LateNotice(late=True), TODAY, stored=stored)
    assert [p.id for p in got.picked] == ["molit-notice-20", "molit-notice-21"]


@pytest.mark.parametrize(("days", "ago", "stale"), [(7, 14, False), (7, 15, True), (30, 14, False), (30, 15, True)])
def test_첫_쪽의_가장_새_글이_14일_넘게_묵으면_실패다(days, ago, stale):
    class Old(FakeBoards):
        def get(self, url):
            if "m_71/lst" in url:
                page = int(url.rsplit("=", 1)[1])
                return row(50 - page, TODAY - timedelta(days=ago if page == 1 else 60)), url
            return super().get(url)

    got = collect_posts(Old(), TODAY, days)
    expected = [("국토교통부 보도자료", "가장 새 글이 15일 전 것이라 목록이 멈춘 듯함")] if stale else []
    assert got.failures == expected


def mois_page(pinned: list[tuple[int, int]], rest: list[tuple[int, int]]) -> str:
    """행정안전부 목록 — 고정 구역 표시는 2026-12-27 실제 화면 그대로. (번호, 며칠 전) 목록 둘."""
    top, low = ("".join(_ROWS["mois"].format(i=i, t="지방세 안내 말씀", d=TODAY - timedelta(days=a)) for i, a in rows)
                for rows in (pinned, rest))
    return f"<!-- Top공지게시물 -->{top}<!-- //Top공지게시물 --><!-- 일반게시물 -->{low}"


@pytest.mark.parametrize(("pinned", "rest", "stale"), [
    ([(1, 0)], [(2, 15), (3, 16)], True),       # 새 고정 글이 멈춘 목록을 가리지 못한다
    ([(1, 400)], [(2, 0), (3, 16)], False),     # 묵은 고정 글이 맨 위여도 정상
    ([(1, 0)], [(1, 0), (3, 16)], False),       # 고정 글이 보통 목록에도 있으면 새 글로 센다
    ([(1, 0)], [], False),                      # 고정 글뿐이면 그것으로라도 본다
])
def test_목록이_멈췄는지는_고정_글을_빼고_본다(pinned, rest, stale):
    f = PagedFetcher({1: mois_page(pinned, rest), 2: mois_page([], [(9, 60)])})
    posts, error, _ = fetch_board(f, _BY_KEY["mois"], TODAY, CUTOFF, 6)
    assert error == ("가장 새 글이 15일 전 것이라 목록이 멈춘 듯함" if stale else None)
    if pinned[0][1] == 0:
        assert posts[0].id == "mois-1"          # 고정 글도 글로는 담는다


def test_고정_표시를_모르는_게시판도_묵은_글이_맨_위라고_실패는_아니다():
    f = PagedFetcher({1: day_page(10, 400, 0, 1), 2: day_page(20, 60)})
    posts, error, _ = fetch_board(f, PRESS, TODAY, CUTOFF, 6)
    assert ([p.id for p in posts], error) == (["molit-press-11", "molit-press-12"], None)


def test_제목의_NUL_은_지운다():
    post = parse_list(PRESS, row(1, TODAY, "주택\x00 통계\x00 발표"))[0]
    assert post.title == "주택 통계 발표"


# ── 국토부 공지 — 번호·지역·기간 ────────────────────────────────────────

def notice(number: int, title: str = "토지거래허가구역 재지정 공고") -> boards.Post:
    b = _BY_KEY["molit-notice"]
    return boards.Post(f"molit-notice-{number}", b.key, b.agency, title, date(2026, 12, 24), b.view_url.format(i=number))


def viewer(fn: str) -> tuple[str, str]:
    return "", f"https://www.molit.go.kr/viewer/skin/doc.html?fn={fn}&rs=/viewer/result/20261223"


def test_공고_번호와_지역과_기간():
    # 270859 — 첫째 미리보기(PDF)는 글자 파일이 없어 404, 둘째에서 읽힌다(실제로 그랬다)
    f = FakeBoards(docs={
        "idx=270859": fixture("detail-270859"), "id=270859&num=1": viewer("aaa"), "id=270859&num=2": viewer("bbb"),
        "20261223/bbb.files/1.html": fixture("doc-270859"),
    })
    p = notice(270859)
    fill_notice(f, p)
    assert p.notice_no == "국토교통부공고 제2026-1670호"
    assert p.area == "서울특별시 용산구 이촌동, 한강로1가, 한강로2가, 한강로3가, 용산동3가, 원효로4가"
    assert p.period == "2027년 1월 1일 ~ 2027년 12월 31일"
    assert not any("DWN" in u for u in f.asked)


def test_시군구가_여럿이면_시군구까지만():
    area, period = boards.parse_notice_doc(fixture("doc-270858"))
    assert area == "전남광주통합특별시 광산구·서구·남구"
    assert period == "2026년 12월 29일 ~ 2028년 12월 28일"


def test_PDF_만_있는_공고는_번호만_남고_지역은_비운다():
    f = FakeBoards(docs={"idx=270963": fixture("detail-270963"), "id=270963&num=1": viewer("ccc")})
    p = notice(270963)
    fill_notice(f, p)
    assert (p.notice_no, p.area, p.period) == ("국토교통부공고 제2026-1691호", None, None)
    # 토지조서 첨부(둘째·셋째)는 부르지 않는다
    assert not any("num=2" in u or "num=3" in u for u in f.asked)


def test_고치는_대상인_옛_번호를_이_공고의_번호로_읽지_않는다():
    body = '<div class="bd_view_cont">「부동산 거래신고 등에 관한 법률」 제10조에 따라 국토교통부장관이 지정한 토지거래허가구역을 ' \
           "다음과 같이 고칩니다(국토교통부공고 제2025-1219호 관련)</div>"
    assert boards.parse_notice_no(body) is None


def test_이상한_표가_있어도_예외를_내지_않고_지역만_비운다():
    doc = fixture("doc-270858").replace('colspan="3"', 'colspan="0"', 1)
    with pytest.raises(IndexError):
        boards.parse_notice_doc(doc)
    p = notice(270858)
    fill_notice(FakeBoards(docs={"idx=270858": fixture("detail-270858"), "id=270858&num=1": viewer("a"), "a.files/1.html": doc}), p)
    assert (p.notice_no, p.area, p.period) == ("국토교통부공고 제2026-1669호", None, None)


def test_상세를_못_받으면_비워_두고_넘어간다():
    p = notice(1)
    fill_notice(FakeBoards(), p)
    assert (p.notice_no, p.area) == (None, None)


def test_긴_지역은_60자_안에서_외_N곳():
    line = boards._shorten([f"서울특별시 강남구 역삼{n}동" for n in range(1, 9)])
    assert len(line) <= 60
    assert line == "서울특별시 강남구 역삼1동, 서울특별시 강남구 역삼2동, 서울특별시 강남구 역삼3동 외 5곳"
