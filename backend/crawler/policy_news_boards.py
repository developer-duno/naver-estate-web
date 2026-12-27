"""새 소식 — 정부 게시판 일곱 곳에서 글 목록을 받고, 국토부 공지는 공고 번호·대상지역까지 읽는다 (세션 582).

이 파일은 DB 를 쓰지 않는다(연습 실행이 DB 없이 돈다). 저장·알림 = crawler/service_policy_news.py.
**못 받음은 「새 글 없음」이 아니다** — 오류 응답·시간 초과·글이 0건인 쪽은 그 게시판의 실패로 돌려준다.
"""

from __future__ import annotations

import html
import logging
import re
import threading
import time
from dataclasses import dataclass
from datetime import date, timedelta
from urllib.parse import parse_qs, urlsplit

import requests

from crawler.policy_news_rules import MOLIT_NOTICE, pick, same_post

logger = logging.getLogger(__name__)

PAGE_PAUSE_S = 1.2          # 요청과 요청 사이
MAX_PAGES = 6               # 평소 한 게시판에서 넘기는 쪽 수(게시판마다 Board.max_pages 로 바꿀 수 있다)
MAX_PAGES_FIRST = 30        # 7일보다 길게 받을 때(처음 한 번)
DEFAULT_DAYS = 7
MAX_DAYS = 30
_TIMEOUT_S = 20             # 연결·조각 하나를 기다리는 시간
_TOTAL_S = 30               # 한 쪽을 다 받는 데 걸리는 전체 시간 — 조금씩 흘려 보내는 답도 여기서 끊는다
STALE_DAYS = 14             # 첫 쪽의 가장 새 글이 이보다 묵으면 고장으로 본다(국세청이 9일 빈 적이 있다)
_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
_MOLIT = "https://www.molit.go.kr"


@dataclass(frozen=True)
class Board:
    key: str        # 글 id 의 앞부분 — 화면과 맞춘 약속이라 바꾸지 않는다
    agency: str
    label: str      # 실패 사유에 적는 이름
    list_url: str
    item: re.Pattern
    view_url: str
    max_pages: int = MAX_PAGES
    pinned: re.Pattern | None = None    # 맨 위에 붙여 둔 글이 놓이는 구역 — 화면 코드로 알 수 있는 곳만 적는다


BOARDS: tuple[Board, ...] = (
    Board("molit-press", "국토교통부", "국토교통부 보도자료",
          _MOLIT + "/USR/NEWS/m_71/lst.jsp?lcmspage={p}",
          re.compile(r'href="dtl\.jsp\?[^"]*?id=(\d+)[^"]*"[^>]*>(.*?)</a>', re.S),
          _MOLIT + "/USR/NEWS/m_71/dtl.jsp?id={i}"),
    Board(MOLIT_NOTICE, "국토교통부", "국토교통부 공지사항",
          _MOLIT + "/USR/BORD0201/m_69/LST.jsp?id=N01_B&lcmspage={p}",
          re.compile(r'href="\./DTL\.jsp\?[^"]*?idx=(\d+)[^"]*"[^>]*>(.*?)</a>', re.S),
          _MOLIT + "/USR/BORD0201/m_69/DTL.jsp?id=N01_B&mode=view&idx={i}",
          max_pages=12),          # 7일에 최다 107건(2026-12 실측 · 한 쪽 10건) — 6쪽이면 사흘치뿐
    Board("fsc", "금융위원회", "금융위원회 보도자료",
          "https://www.fsc.go.kr/no010101?curPage={p}",
          re.compile(r'href="/no010101/(\d+)[^"]*"[^>]*>(.*?)</a>', re.S),
          "https://www.fsc.go.kr/no010101/{i}"),
    Board("nts", "국세청", "국세청 보도자료",
          "https://www.nts.go.kr/nts/na/ntt/selectNttList.do?mi=2201&bbsId=1028&currPage={p}",
          re.compile(r'<a[^>]*data-id="(\d+)"[^>]*class="nttInfoBtn"[^>]*>(.*?)</a>', re.S),
          "https://www.nts.go.kr/nts/na/ntt/selectNttInfo.do?mi=2201&bbsId=1028&nttSn={i}"),
    Board("mois", "행정안전부", "행정안전부 보도자료",
          "https://www.mois.go.kr/frt/bbs/type010/commonSelectBoardList.do?bbsId=BBSMSTR_000000000008&pageIndex={p}",
          re.compile(r'<a href="/frt/bbs/type010/commonSelectBoardArticle[^"]*nttId=(\d+)"[^>]*>(.*?)</a>', re.S),
          "https://www.mois.go.kr/frt/bbs/type010/commonSelectBoardArticle.do"
          "?bbsId=BBSMSTR_000000000008&nttId={i}",
          # 2026-12-27 실측 — 이 구역이 비어 있어도 표시는 늘 있다. 나머지 여섯 곳은 고정 글 표시를 못 찾았다
          pinned=re.compile(r"<!-- Top공지게시물 -->.*?<!-- //Top공지게시물 -->", re.S)),
    Board("mofe", "재정경제부", "재정경제부 보도자료",
          "https://mofe.go.kr/nw/nes/nesdta.do?bbsId=MOSFBBS_000000000028&menuNo=4010100&pageIndex={p}",
          re.compile(r"<a[^>]*(MOSF_\d+)[^>]*>(.*?)</a>", re.S),
          "https://mofe.go.kr/nw/nes/detailNesDtaView.do"
          "?searchBbsId1=MOSFBBS_000000000028&searchNttId1={i}&menuNo=4010100"),
    Board("fss", "금융감독원", "금융감독원 보도자료",
          "https://www.fss.or.kr/fss/bbs/B0000188/list.do?menuNo=200218&pageIndex={p}",
          re.compile(r'href="/fss/bbs/B0000188/view\.do\?nttId=(\d+)[^"]*"[^>]*>(.*?)</a>', re.S),
          "https://www.fss.or.kr/fss/bbs/B0000188/view.do?menuNo=200218&nttId={i}"),
)


@dataclass
class Post:
    id: str
    board: str
    agency: str
    title: str
    published_on: date
    url: str
    kind: str = ""
    is_big: bool = False
    notice_no: str | None = None
    area: str | None = None
    period: str | None = None   # 「언제부터」 — 저장하지 않고 이번 회차 알림에만 쓴다
    pinned: bool = False        # 고정 구역에만 있는 글 — 목록이 멈췄는지 볼 때 뺀다


class BoardError(Exception):
    """게시판을 못 받았다 — 메시지는 사장님이 읽는 우리말 사유(영문 금지)."""


class Fetcher:
    """요청 하나마다 1.2초 쉬고 세는 받기 도구."""

    def __init__(self, session: requests.Session | None = None, pause: float = PAGE_PAUSE_S,
                 total: float = _TOTAL_S):
        self.session = session or requests.Session()
        self.session.headers["User-Agent"] = _UA
        self.pause = pause
        self.total = total
        self.count = 0

    def get(self, url: str) -> tuple[str, str]:
        """(본문, 마지막 주소). 못 받으면 BoardError."""
        if self.count and self.pause:
            time.sleep(self.pause)
        self.count += 1
        try:
            resp = self._get_within(url)
        except BoardError:
            raise
        except requests.Timeout:
            raise BoardError("답이 늦음") from None
        except requests.RequestException as e:
            logger.info("[policy_news] 연결 실패 %s — %s", urlsplit(url).netloc, type(e).__name__)
            raise BoardError("연결 안 됨") from None
        except Exception as e:
            # 깨진 넘김 주소는 requests 밖의 예외(ValueError 등)로 난다 — 한 곳의 이상한 답이 회차 전체를 멈추지 않게
            logger.warning("[policy_news] 이상한 답 %s", urlsplit(url).netloc, exc_info=True)
            raise BoardError("답의 모양이 이상함") from e
        if resp.status_code != 200:
            raise BoardError(f"응답 번호 {resp.status_code}")
        return resp.content.decode("utf-8", "replace"), resp.url

    def _get_within(self, url: str) -> requests.Response:
        """전체 시간 안에 다 받는다. requests 의 timeout 은 조각 사이 시간만 재서 흘려 보내는 답을 못 끊는다.

        넘긴 요청의 스레드는 데몬이라 스크립트가 끝나면 같이 사라진다.
        """
        box: dict[str, requests.Response | Exception] = {}

        def work():
            try:
                box["got"] = self.session.get(url, timeout=_TIMEOUT_S)
            except Exception as e:  # noqa: BLE001 — 부른 쪽 스레드에서 다시 던진다
                box["got"] = e

        thread = threading.Thread(target=work, daemon=True)
        thread.start()
        thread.join(self.total)
        got = box.get("got")
        if got is None:
            raise BoardError(f"{self.total:g}초 안에 다 못 받음")
        if isinstance(got, Exception):
            raise got
        return got


_TAGS = re.compile(r"<!--.*?-->|<[^>]+>", re.S)
_LINKS = re.compile(r"<a\b.*?</a>", re.S)
_DAY = re.compile(r"(20\d\d)[-./]\s?(\d\d)[-./]\s?(\d\d)")


def _text(fragment: str) -> str:
    # NUL 은 PostgreSQL 이 못 담아 그 회차의 저장이 통째로 실패한다 → 지운다
    return re.sub(r"\s+", " ", html.unescape(_TAGS.sub(" ", fragment)).replace("\x00", "")).strip()


def parse_list(board: Board, body: str) -> list[Post]:
    """목록 한 쪽 → 글들. 게시일은 그 글의 링크 뒤, 다음 글의 링크 앞에서 찾는다."""
    out: dict[str, Post] = {}
    found = list(board.item.finditer(body))
    top = board.pinned.search(body) if board.pinned else None
    for n, m in enumerate(found):
        number, title = m[1], _text(m[2])
        end = next((x.start() for x in found[n + 1:] if x[1] != number), m.end() + 6000)
        # 첨부 파일 이름(링크)에 적힌 날짜를 게시일로 읽지 않게 링크를 걷어 낸 뒤 찾는다
        day = _DAY.search(_text(_LINKS.sub(" ", body[m.end():min(end, m.end() + 6000)])))
        post_id = f"{board.key}-{number}"
        pinned = top is not None and top.start() < m.start() < top.end()
        if post_id in out and not pinned:
            out[post_id].pinned = False         # 아래 보통 목록에도 있는 글이다
        if post_id in out or len(title) < 5 or not day:
            continue
        try:
            published = date(int(day[1]), int(day[2]), int(day[3]))
        except ValueError:
            continue
        out[post_id] = Post(post_id, board.key, board.agency, title, published, board.view_url.format(i=number),
                            pinned=pinned)
    return list(out.values())


def fetch_board(
    fetcher: Fetcher, board: Board, today: date, cutoff: date, max_pages: int,
) -> tuple[list[Post], str | None, bool]:
    """첫 쪽부터 넘기며 cutoff 이후 글을 모은다 → (글들, 못 받은 사유 또는 None, 쪽 상한에 걸려 cutoff 까지 못 갔나).

    멈추는 곳 = 그 쪽의 가장 새 글이 cutoff 보다 오래됨 · max_pages. 「이미 아는 글만 나온 쪽」에서는 멈추지 않는다 —
    목록은 올라온 차례가 아니라 날짜순이라 같은 날 늦게 올라온 글이 뒤쪽에 끼어든다(세션 582 검사).
    첫 쪽의 가장 새 글이 STALE_DAYS 보다 묵었으면 멈춘 게시판이라 실패로 친다.
    고정 글은 두 판정에서 뺀다(새 날짜의 고정 글 하나가 멈춘 목록을 가리지 않게).
    도중에 못 받으면 그때까지 받은 글과 사유를 함께 돌려준다.
    """
    posts: dict[str, Post] = {}
    short = False
    for page in range(1, max_pages + 1):
        try:
            body, _ = fetcher.get(board.list_url.format(p=page))
            found = parse_list(board, body)
            if not found:
                raise BoardError("글 목록이 비었거나 모양이 바뀜")
            if all(p.id in posts for p in found):
                raise BoardError("다음 쪽으로 안 넘어감")
        except BoardError as e:
            return [p for p in posts.values() if p.published_on >= cutoff], str(e), False
        for p in found:
            posts.setdefault(p.id, p)
        newest = max(p.published_on for p in [p for p in found if not p.pinned] or found)
        if page == 1 and (age := (today - newest).days) > STALE_DAYS:
            kept = [p for p in posts.values() if p.published_on >= cutoff]
            return kept, f"가장 새 글이 {age}일 전 것이라 목록이 멈춘 듯함", False
        if newest < cutoff:
            break
    else:
        # 마지막 쪽이 기준일보다 오래된 글로 끝났으면 다 본 것이다
        short = found[-1].published_on >= cutoff
        if short:
            logger.info("[policy_news] %s: %d쪽을 다 넘겨도 기준일까지 못 감", board.label, max_pages)
    return [p for p in posts.values() if p.published_on >= cutoff], None, short


@dataclass
class Collected:
    picked: list[Post]
    received: int
    failures: list[tuple[str, str]]     # (게시판 이름, 사유)
    dropped_same: list[Post]            # 다른 기관이 같은 날 낸 같은 글이라 뺀 것
    short: list[tuple[str, int]]        # (게시판 이름, 쪽 상한) — 상한에 걸려 기간을 다 못 본 곳


def collect_posts(
    fetcher: Fetcher, today: date, days: int = DEFAULT_DAYS,
    stored: list[tuple[str, str, date, str]] | None = None,
) -> Collected:
    """일곱 게시판 → 담을 글. stored = 이미 저장된 (id, 기관, 게시일, 제목) — 다른 기관이 낸 같은 글을 거르는 데 쓴다."""
    stored = stored or []
    stored_ids = {s[0] for s in stored}
    cutoff = today - timedelta(days=days)
    result = Collected([], 0, [], [], [])

    def twin_stored(p: Post) -> bool:
        return any(same_post(p.agency, p.published_on, p.title, a, d, t) for _, a, d, t in stored)

    for board in BOARDS:
        max_pages = board.max_pages if days <= DEFAULT_DAYS else MAX_PAGES_FIRST
        posts, error, short = fetch_board(fetcher, board, today, cutoff, max_pages)
        result.received += len(posts)
        if error:
            result.failures.append((board.label, error))
        if short:
            result.short.append((board.label, max_pages))
        for p in posts:
            chosen = pick(board.key, p.title)
            if chosen is None:
                continue
            p.kind, p.is_big = chosen
            if p.id not in stored_ids and (twin_stored(p) or any(
                same_post(p.agency, p.published_on, p.title, q.agency, q.published_on, q.title)
                for q in result.picked
            )):
                result.dropped_same.append(p)
                continue
            result.picked.append(p)
    return result


# ── 국토부 공지 — 공고 번호·대상지역·기간 ────────────────────────────────

_NUMBER = re.compile(r"(공고|고시)\s*제\s*(20\d\d)\s*-\s*(\d+)\s*호")
_VIEWER = re.compile(r"viewer\.do\?[^'\"]*?&(?:amp;)?num=(\d+)[^>]*?title=['\"]([^'\"]*)['\"]")
_AREA_TITLE = re.compile(r"구역|지역|지구")
_DATE = r"(20\d\d)년\s*(\d{1,2})월\s*(\d{1,2})일"
_PERIOD = re.compile(r"지정\s*기간[^:：]{0,10}[:：]\s*" + _DATE + r"\s*부터\s*" + _DATE + r"\s*까지")
_AREA_MAX = 60
_VIEWER_TRIES = 2


def wants_area(title: str) -> bool:
    """제목으로 보아 지역 표가 있을 공고인가."""
    return bool(_AREA_TITLE.search(title))


def parse_notice_no(body: str) -> str | None:
    """상세 화면 → 「국토교통부공고 제2026-1691호」.

    본문 뒤쪽에는 고치는 대상인 옛 공고 번호가 나온다 → 본문 맨 앞이나 첨부 파일 이름에 있는 번호만 쓴다.
    """
    start = body.find("bd_view_cont")
    m = _NUMBER.search(_text(body[body.find(">", start) + 1:])[:60]) if start >= 0 else None
    if m is None:
        m = next(filter(None, (_NUMBER.search(t) for _, t in _VIEWER.findall(body))), None)
    return f"국토교통부{m[1]} 제{m[2]}-{m[3]}호" if m else None


def _shorten(names: list[str]) -> str | None:
    """이름들을 60자 안 한 줄로 — 넘으면 「외 N곳」."""
    if not names:
        return None
    line = ", ".join(names)
    if len(line) <= _AREA_MAX:
        return line
    for keep in range(len(names) - 1, 0, -1):
        line = f"{', '.join(names[:keep])} 외 {len(names) - keep}곳"
        if len(line) <= _AREA_MAX:
            return line
    return None


def _place_rows(body: str) -> list[list[str]]:
    """「대상지역」 표의 지역 칸만 줄마다 — 위아래로 합쳐진 칸(rowspan)은 아래 줄에도 채운다. 합계 줄은 뺀다."""
    for table in re.findall(r"<table.*?</table>", body, re.S):
        rows = []
        for row in re.findall(r"<tr.*?</tr>", table, re.S):
            cells = re.findall(r"<td([^>]*)>(.*?)</td>", row, re.S)
            rows.append([(_text(c), _span("col", attrs), _span("row", attrs)) for attrs, c in cells])
        if not rows or not rows[0] or "대상지역" not in rows[0][0][0].replace(" ", ""):
            continue
        width = rows[0][0][1]
        held: dict[int, tuple[str, int]] = {}       # 칸 자리 → (글자, 아래로 더 이어질 줄 수)
        out = []
        for row in rows[1:]:
            place: list[str] = []
            rest = iter(row)
            while len(place) < width:
                text, left = held.get(len(place), ("", 0))
                if left:
                    held[len(place)] = (text, left - 1)
                    place.append(text)
                    continue
                cell = next(rest, None)
                if cell is None:
                    break
                for _ in range(min(cell[1], width - len(place))):
                    held[len(place)] = (cell[0], cell[2] - 1)
                    place.append(cell[0])
            if len(place) == width and all(place) and place[0].replace(" ", "") not in ("계", "합계", "소계"):
                out.append(place)
        return out
    return []


def _span(kind: str, attrs: str) -> int:
    m = re.search(kind + r'span="(\d{1,3})"', attrs)
    return int(m[1]) if m else 1


def _area_line(rows: list[list[str]]) -> str | None:
    """시군구가 여럿이면 「시도 구·구·구」, 하나면 그 안의 동 이름까지."""
    if not rows:
        return None
    if len(rows[0]) == 1:
        return _shorten([n.strip() for r in rows for n in r[0].split(",") if n.strip()])
    heads = list(dict.fromkeys(" ".join(r[:-1]) for r in rows))
    if len(heads) == 1:
        towns = [r[-1] for r in rows]
        return _shorten([f"{heads[0]} {towns[0]}", *towns[1:]])
    if len(rows[0]) == 2:
        return _shorten(heads)
    by_sido: dict[str, list[str]] = {}
    for r in rows:
        names = by_sido.setdefault(r[0], [])
        if r[1] not in names:
            names.append(r[1])
    line = ", ".join(f"{sido} {'·'.join(names)}" for sido, names in by_sido.items())
    return line if len(line) <= _AREA_MAX else _shorten(heads)


def parse_notice_doc(body: str) -> tuple[str | None, str | None]:
    """공고문(미리보기 글자) → (대상지역 한 줄, 지정 기간 한 줄)."""
    period = None
    m = _PERIOD.search(_text(body))
    if m:
        a, b = [int(x) for x in m.groups()[:3]], [int(x) for x in m.groups()[3:]]
        period = f"{a[0]}년 {a[1]}월 {a[2]}일 ~ {b[0]}년 {b[1]}월 {b[2]}일"
    return _area_line(_place_rows(body)), period


def fill_notice(fetcher: Fetcher, post: Post) -> None:
    """담긴 국토부 공지 하나에 번호·지역·기간을 채운다. 못 읽은 칸은 비워 둔다(추측 금지).

    글 하나의 이상한 표가 회차 전체를 막지 않게, 읽다 난 예외는 여기서 끝내고 지역·기간만 비운다.
    """
    try:
        _read_notice(fetcher, post)
    except Exception:
        logger.warning("[policy_news] 공지 덧붙임을 읽다 문제 — 비워 두고 넘어감 %s", post.id, exc_info=True)
        post.area = post.period = None      # 이미 읽은 공고 번호는 맞는 값이라 남긴다


def _read_notice(fetcher: Fetcher, post: Post) -> None:
    try:
        body, _ = fetcher.get(post.url)
    except BoardError as e:
        logger.info("[policy_news] 공지 상세 못 받음 %s — %s", post.id, e)
        return
    post.notice_no = parse_notice_no(body)
    if not wants_area(post.title):
        return
    numbers = [n for n, title in _VIEWER.findall(body) if "공고" in title and "조서" not in title]
    for num in numbers[:_VIEWER_TRIES]:
        # 미리보기는 한글 문서만 글자로 풀린다(PDF 는 쪽마다 그림이라 글자 파일이 없어 404) → 다음 첨부로.
        try:
            _, final = fetcher.get(
                f"{_MOLIT}/USR/viewer.do?mode=pc&type=BORD0201&id={post.id.rsplit('-', 1)[1]}&num={num}&bid=N01_B")
            q = parse_qs(urlsplit(final).query)
            fn, folder = q.get("fn", [""])[0], q.get("rs", [""])[0]
            if not re.fullmatch(r"\w+", fn) or not re.fullmatch(r"/viewer/result/\d+", folder):
                continue
            doc, _ = fetcher.get(f"{_MOLIT}{folder}/{fn}.files/1.html")
        except BoardError as e:
            logger.info("[policy_news] 공지 미리보기 못 읽음 %s(%s번째) — %s", post.id, num, e)
            continue
        post.area, post.period = parse_notice_doc(doc)
        if post.area or post.period:
            return
