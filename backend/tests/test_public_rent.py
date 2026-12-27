"""정부 전세 신고 받기 회귀 시험 (세션 581).

신고 재료의 칸·값 모양은 2026-12-26 에 받은 전월세 창구 실제 응답(노원구 11350 · 2026년 7월) 줄에서 가져왔다 —
숫자 칸이 숫자와 글자로 섞여 오고, 빈칸은 공백 한 칸(" ")이며, 도로명 칸 이름이 전부 소문자다.
"""

import logging
import re
from datetime import timedelta
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from crawler.public_data_api import PublicDataAPI, PublicRentAPI
from crawler.public_rent_match import contract_kind, jeonse_deposit, rent_deal, rents_by_area
from crawler.public_trade_match import SigunguMatcher, road_key_of_rent
from db.models import Complex, ComplexAreaRentStat, ComplexAreaTradeStat, CrawlerCheckpoint, CrawlJob
from utils import utcnow

M1, M2 = "202607", "202608"


@pytest.fixture(autouse=True)
def _fresh_api():
    PublicDataAPI.reset()
    PublicRentAPI.reset()
    yield
    PublicDataAPI.reset()
    PublicRentAPI.reset()


def _rent(**over) -> dict:
    """실제 응답 한 줄(상계동 전세 신규, 도로명 부번 있음) — 필요한 칸만 바꿔 쓴다."""
    return {
        "aptNm": "상계주공1(고층)", "aptSeq": "11350-29", "buildYear": 1988, "contractTerm": "26.10~28.10",
        "contractType": "신규", "dealDay": 30, "dealMonth": 7, "dealYear": 2026, "deposit": "37,000",
        "excluUseAr": 60.5, "floor": 8, "jibun": 765, "monthlyRent": 0, "preDeposit": " ", "preMonthlyRent": " ",
        "roadnm": "덕릉로 459-21", "roadnmbcd": 0, "roadnmbonbun": "00459", "roadnmbubun": "00021",
        "roadnmcd": 3000004, "roadnmseq": 1, "roadnmsggcd": 11350, "sggCd": 11350, "umdNm": "상계동",
        "useRRRight": " ", **over,
    }


NO_ROAD = {"roadnm": " ", "roadnmbcd": "", "roadnmbonbun": "", "roadnmbubun": ""}


def _add(db, no: str, name: str, *, cortar="1135010500", dong="상계동", road=None, kind="APT"):
    db.add(Complex(
        complex_no=no, complex_name=name, cortar_no=cortar, cortar_address=f"서울시 노원구 {dong}",
        real_estate_type_code=kind, road_address=road, use_approve_ymd="19880501",
    ))
    db.commit()


def _matcher(db, sigungu="11350") -> SigunguMatcher:
    return SigunguMatcher.from_db(db, sigungu)


# ── 고르기 (항목 5) ─────────────────────────────────────────────────────


@pytest.mark.parametrize("over, want", [
    ({}, 37000),
    ({"deposit": 500}, 500),                       # 숫자로 오는 보증금
    ({"monthlyRent": "0"}, 37000),
    ({"monthlyRent": 70}, None),                   # 월세 낀 계약
    ({"monthlyRent": "1,006"}, None),              # 쉼표 낀 월세
    ({"monthlyRent": " "}, None),                  # 월세를 못 읽으면 전세로 치지 않는다
    ({"deposit": 0}, None),
    ({"deposit": " "}, None),
    ({"deposit": "협의"}, None),
])
def test_월세가_0인_신고만_전세(over, want):
    assert jeonse_deposit(_rent(**over)) == want


def test_월세_칸이_아예_없으면_전세가_아니다():
    rent = _rent()
    del rent["monthlyRent"]
    assert jeonse_deposit(rent) is None


@pytest.mark.parametrize("value, want", [
    ("신규", "신규"), ("갱신", "갱신"), (" ", None), ("", None), (None, None), ("신규계약", None),
])
def test_계약_구분은_두_낱말만(value, want):
    assert contract_kind(_rent(contractType=value)) == want


def test_신고_한_줄_모양():
    rent = _rent(deposit="30,000", dealDay=14, floor=1)
    assert rent_deal(rent, 30000) == {"p": 30000, "d": "2026-07-14", "f": 1, "t": "신규"}


# ── 짝짓기 (항목 6) ─────────────────────────────────────────────────────


@pytest.mark.parametrize("over, want", [
    ({}, ("덕릉로", 459, 21)),
    ({"roadnm": "동일로227길 86", "roadnmbonbun": "00086", "roadnmbubun": "00000"}, ("동일로227길", 86, 0)),
    (NO_ROAD, None),
])
def test_소문자_도로명_칸을_읽는다(over, want):
    assert road_key_of_rent(_rent(**over)) == want


def test_이름이_안_맞으면_도로명으로_붙고_도로명도_없으면_안_붙는다(db):
    _add(db, "101", "수락산벨리체", road="서울시 노원구 덕릉로 459-21")
    m = _matcher(db)
    got = rents_by_area(m, [_rent(), _rent(**NO_ROAD)])
    assert list(got) == ["101"]
    assert [d["p"] for d in got["101"][60]] == [37000]
    assert dict(m.match_counts) == {"road": 1, "unmatched": 1}


def test_이름과_도로명이_다른_단지를_가리키면_안_붙인다(db):
    _add(db, "101", "수락산벨리체", road="서울시 노원구 덕릉로 459-21")
    _add(db, "102", "불암현대", road="서울시 노원구 덕릉로118길 29")
    m = _matcher(db)
    assert rents_by_area(m, [_rent(aptNm="불암현대")]) == {}
    assert dict(m.match_counts) == {"conflict": 1}


@pytest.mark.parametrize("built, want", [(1992, []), (2014, ["1005"])])
def test_같은_도로명이라도_준공_연도가_어긋나면_안_붙는다(db, built, want):
    """실제 재료 — 신고 1992년 래미안청담로이뷰 ↔ 단지 1005 청담래미안로이뷰(2014년), 도로명은 같다. 연도만 맞추면 붙는다."""
    db.add(Complex(
        complex_no="1005", complex_name="청담래미안로이뷰", cortar_no="1168010400", cortar_address="서울시 강남구 청담동",
        real_estate_type_code="APT", road_address="서울시 강남구 영동대로142길 16", use_approve_ymd="20140124",
    ))
    db.commit()
    rent = _rent(
        aptNm="래미안청담로이뷰", umdNm="청담동", buildYear=built, deposit="145,000", excluUseAr=110.2,
        roadnm="영동대로142길 16", roadnmbonbun="00016", roadnmbubun="00000",
    )
    assert list(rents_by_area(_matcher(db, "11680"), [rent])) == want


def test_같은_이름이라도_다른_동에는_안_붙는다(db):
    _add(db, "101", "불암현대", dong="공릉동")
    assert rents_by_area(_matcher(db), [_rent(aptNm="불암현대", **NO_ROAD)]) == {}


def test_면적별로_묶고_계약일_순서이며_월세는_짝짓기_수에도_안_들어간다(db):
    _add(db, "102", "불암현대")
    m = _matcher(db)
    got = rents_by_area(m, [
        _rent(aptNm="불암현대", excluUseAr=84.94, dealDay=24, deposit="42,000", contractType="갱신"),
        _rent(aptNm="불암현대", excluUseAr=84.02, dealDay=3, deposit="45,000"),
        _rent(aptNm="불암현대", excluUseAr=59.4, dealDay=5, deposit="30,000", contractType=" "),
        _rent(aptNm="불암현대", excluUseAr=59.4, monthlyRent=60),
        _rent(aptNm="불암현대", excluUseAr=" "),
    ])
    assert got == {"102": {
        84: [{"p": 45000, "d": "2026-07-03", "f": 8, "t": "신규"}, {"p": 42000, "d": "2026-07-24", "f": 8, "t": "갱신"}],
        59: [{"p": 30000, "d": "2026-07-05", "f": 8, "t": None}],
    }}
    assert dict(m.match_counts) == {"name": 4}
    assert m.area_unreadable == 1


# ── 창구 (항목 4) ───────────────────────────────────────────────────────


def _response(status_code: int, payload: dict | None = None, remaining: int | None = None):
    r = MagicMock()
    r.status_code = status_code
    r.json.return_value = payload
    r.headers = {} if remaining is None else {
        "x-ratelimit-remaining": str(remaining), "x-ratelimit-limit": "10000",
    }
    return r


def _page(items: list[dict], total: int | None) -> dict:
    body = {"items": {"item": items} if items else "", "numOfRows": 1000, "pageNo": 1}
    if total is not None:
        body["totalCount"] = total
    return {"response": {"header": {"resultCode": "000", "resultMsg": "OK"}, "body": body}}


@pytest.fixture()
def sessions():
    """두 창구의 HTTP 만 가짜로 — 키·대기·하루 세기를 고정한다(실 네트워크 0)."""
    with patch("crawler.public_data_api.time.sleep"), \
         patch.object(PublicDataAPI, "_throttle"), \
         patch.object(PublicDataAPI, "_get_service_key", return_value="test-key"), \
         patch.object(PublicDataAPI, "_check_daily_limit", return_value=True):
        trade, rent = MagicMock(), MagicMock()
        PublicDataAPI._session, PublicRentAPI._session = trade, rent
        yield trade, rent


def test_전월세는_자기_주소로_부르고_한도도_따로_센다(sessions):
    trade, rent = sessions
    rent.get.return_value = _response(200, _page([_rent()], 1))
    assert PublicRentAPI.get_all_apt_trades("11350", M1) == [_rent()]
    assert rent.get.call_args.args[0] == (
        "https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent"
    )
    trade.get.assert_not_called()
    assert PublicRentAPI._quota_name != PublicDataAPI._quota_name


@pytest.mark.parametrize("bad, good", [(PublicRentAPI, PublicDataAPI), (PublicDataAPI, PublicRentAPI)])
def test_한쪽_실패와_남은_횟수가_다른쪽을_덮지_않는다(sessions, bad, good):
    bad._session.get.return_value = _response(429, remaining=0)
    good._session.get.return_value = _response(200, _page([_rent()], 1), remaining=9000)

    assert bad.get_all_apt_trades("11350", M1) is None
    assert good.last_failure_kind() is None and good.last_rate_limit() is None
    assert good.get_all_apt_trades("11350", M1) == [_rent()]

    assert (bad.last_failure_kind(), good.last_failure_kind()) == ("quota", None)
    assert (bad.last_rate_limit()["remaining"], good.last_rate_limit()["remaining"]) == (0, 9000)


def test_받아_둔_매매_달을_전월세로_내주지_않는다(sessions):
    trade, rent = sessions
    trade.get.return_value = _response(200, _page([{"aptNm": "매매"}], 1))
    rent.get.return_value = _response(200, _page([_rent()], 1))
    assert PublicDataAPI.get_all_apt_trades("11350", M1) == [{"aptNm": "매매"}]
    assert PublicRentAPI.get_all_apt_trades("11350", M1) == [_rent()]
    PublicRentAPI.clear_trade_cache()
    assert PublicDataAPI.get_all_apt_trades("11350", M1) == [{"aptNm": "매매"}]
    assert trade.get.call_count == 1  # 매매 쪽 받아 둔 달은 그대로


def test_둘째_쪽까지_받는다(sessions):
    _, rent = sessions
    rent.get.side_effect = [
        _response(200, _page([_rent()] * 1000, 1002)), _response(200, _page([_rent(floor=9)] * 2, 1002)),
    ]
    assert len(PublicRentAPI.get_all_apt_trades("11350", M1)) == 1002
    assert rent.get.call_count == 2


@pytest.mark.parametrize("responses", [
    [_response(200, _page([_rent()] * 1000, 1002)), _response(200, _page([], 1002))],  # 둘째 쪽이 빔
    [_response(200, _page([_rent()] * 1000, 1001)), _response(200, _page([], 1001))],  # 1건만 모자람
    [_response(200, _page([_rent()] * 1000, 1002)), _response(200, _page([], 0))],     # 둘째 쪽이 비고 전체 건수도 0
    [_response(200, _page([_rent()], None))],                                          # 전체 건수가 없음
    [_response(200, _page([_rent()] * 1000, 1002)), _response(400)],                   # 둘째 쪽 실패
])
@pytest.mark.parametrize("api", [PublicDataAPI, PublicRentAPI])  # 매매도 같은 막이(B78)
def test_덜_받은_달은_빈_달도_온_달도_아니고_실패(sessions, api, responses):
    api._session.get.side_effect = [*responses, *[responses[-1]] * 5]
    assert api.get_all_apt_trades("11350", M1) is None
    assert api.last_failure_kind() == "other"
    assert ("11350", M1) not in api._trade_cache  # 덜 받은 달을 들고 있지 않는다


@pytest.mark.parametrize("api", [PublicDataAPI, PublicRentAPI])
def test_거래가_0건인_달은_실패가_아니라_빈_달(sessions, api):
    """창구는 거래 없는 달에도 totalCount 0 을 준다(매매 실측 2026-12-27 · 울릉 47940 두 달)."""
    api._session.get.return_value = _response(200, _page([], 0))
    assert api.get_all_apt_trades("47940", M1) == []


@pytest.mark.parametrize("api", [PublicDataAPI, PublicRentAPI])
def test_전체_건수보다_더_온_달은_온_달(sessions, api):
    api._session.get.return_value = _response(200, _page([_rent()] * 5, 3))
    assert len(api.get_all_apt_trades("11350", M1)) == 5


@pytest.mark.parametrize("api", [PublicDataAPI, PublicRentAPI])
def test_전체_건수가_null_이면_예외가_아니라_그_달만_실패(sessions, api):
    payload = _page([_rent()], 1)
    payload["response"]["body"]["totalCount"] = None
    api._session.get.return_value = _response(200, payload)

    assert api.get_all_apt_trades("11350", M1) is None
    assert api.last_failure_kind() == "other"


def test_새_창구는_매매의_남은_횟수와_실패_종류를_물려받지_않는다():
    """실제 순서(창구가 먼저 만들어지고 매매가 응답을 받음)대로 — reset() 이 한 번도 안 불린 창구로 본다."""
    class _New(PublicDataAPI):
        pass

    PublicDataAPI._remember_rate_limit(_response(200, remaining=7))
    PublicDataAPI._set_failure_kind("quota")
    assert PublicDataAPI.last_rate_limit()["remaining"] == 7
    assert _New.last_rate_limit() is None
    assert _New.last_failure_kind() is None


@pytest.mark.parametrize("name", ["_lock", "_trade_cache_lock"])
def test_매매가_자물쇠를_쥐고_있어도_전세는_기다리지_않는다(name):
    with getattr(PublicDataAPI, name):
        mine = getattr(PublicRentAPI, name)
        assert mine.acquire(blocking=False)
        mine.release()


def test_정상_빈_달은_실패가_아니다(sessions):
    _, rent = sessions
    rent.get.return_value = _response(200, _page([], 0))
    assert PublicRentAPI.get_all_apt_trades("11350", M1) == []
    assert PublicRentAPI.last_failure_kind() is None


# ── 받는 잡 (항목 2·7·9) ────────────────────────────────────────────────


def _run(fetch, months=(M1,), kind="other"):
    """fetch(시군구, 달) 로 전월세 창구를 갈음하고 한 회차 — 부른 (시군구, 달) 목록을 돌려준다."""
    from crawler.service import collect_public_rent_data

    calls: list[tuple[str, str]] = []

    def _fake(sigungu_cd, deal_ymd):
        calls.append((sigungu_cd, deal_ymd))
        return fetch(sigungu_cd, deal_ymd)

    with patch.dict("os.environ", {"PUBLIC_DATA_API_KEY": "test-key"}), \
         patch("crawler.service_public._recent_months", return_value=list(months)), \
         patch.object(PublicRentAPI, "get_all_apt_trades", side_effect=_fake), \
         patch.object(PublicRentAPI, "last_failure_kind", return_value=kind), \
         patch.object(PublicDataAPI, "get_all_apt_trades", side_effect=AssertionError("매매 창구를 부름")):
        collect_public_rent_data(batch_size=10, scheduler_job_id="collect_public_rents")
    return calls


def _job(db) -> CrawlJob:
    db.expire_all()
    return db.query(CrawlJob).filter(CrawlJob.job_type == "public_rent_data").order_by(CrawlJob.id.desc()).first()


def _stats(db) -> dict[tuple, ComplexAreaRentStat]:
    db.expire_all()
    return {(r.complex_no, r.base_month, r.area_m2): r for r in db.query(ComplexAreaRentStat).all()}


def _old(no: str, month=M1, area=84, hours=24) -> ComplexAreaRentStat:
    return ComplexAreaRentStat(
        complex_no=no, base_month=month, area_m2=area, new_count=1, renew_count=0, unknown_count=0,
        deposits_new=[1], deals=[], recorded_at=utcnow() - timedelta(hours=hours),
    )


def test_신규와_갱신을_따로_세고_신규_보증금만_담는다(db, caplog):
    """신규 3 · 갱신 2 · 구분 없음 1 — 세 수를 서로 다르게 해 자리가 바뀌면 드러나게 한다."""
    _add(db, "102", "불암현대")
    rows = [
        _rent(aptNm="불암현대", dealDay=9, deposit="50,000"),
        _rent(aptNm="불암현대", dealDay=2, deposit="48,000"),
        _rent(aptNm="불암현대", dealDay=5, deposit="52,000"),
        _rent(aptNm="불암현대", dealDay=6, deposit="41,000", contractType="갱신"),
        _rent(aptNm="불암현대", dealDay=7, deposit="40,000", contractType="갱신"),
        _rent(aptNm="불암현대", dealDay=8, deposit="44,000", contractType=" "),
        _rent(aptNm="불암현대", dealDay=8, deposit="10,000", monthlyRent=60),
        _rent(aptNm="없는단지", **NO_ROAD),
    ]
    caplog.set_level(logging.INFO)
    _run(lambda s, m: rows)

    (key, row), = _stats(db).items()
    assert key == ("102", M1, 60)
    assert (row.new_count, row.renew_count, row.unknown_count) == (3, 2, 1)
    assert row.deposits_new == [48000, 50000, 52000]
    assert [(d["d"][-2:], d["p"], d["t"]) for d in row.deals] == [
        ("02", 48000, "신규"), ("05", 52000, "신규"), ("06", 41000, "갱신"),
        ("07", 40000, "갱신"), ("08", 44000, None), ("09", 50000, "신규"),
    ]
    job = _job(db)
    assert (job.status, job.total_items, job.processed_items) == ("completed", 8, 1)
    assert db.query(ComplexAreaTradeStat).count() == 0

    log = "\n".join(r.getMessage() for r in caplog.records)
    assert "저장한 전세 신고: 신규 3 · 갱신 2 · 구분 없음 1" in log
    assert "[정부 전세 신고] 거래 짝짓기: 이름으로 6 · 도로명으로 0 · 서로 달라 안 붙임 0 · 못 붙임 1" in log


def test_월세를_못_읽어_버린_수를_회차_끝_로그에_남긴다(db, caplog):
    _add(db, "102", "불암현대")
    caplog.set_level(logging.INFO)
    _run(lambda s, m: [
        _rent(aptNm="불암현대"), _rent(aptNm="불암현대", monthlyRent=60), _rent(aptNm="불암현대", monthlyRent=60),
        _rent(aptNm="불암현대", monthlyRent=60), *[_rent(aptNm="불암현대", monthlyRent=" ")] * 2,
    ])
    line, = [r.getMessage() for r in caplog.records if "저장한 전세 신고" in r.getMessage()]
    assert "신규 1 · 갱신 0 · 구분 없음 0 · 월세를 못 읽어 버림 2 ·" in line  # 월세 낀 3건은 세지 않는다


@pytest.mark.parametrize("remaining", [0, 500])
def test_한도가_모자라면_같이_쓰는_두_곳을_다_말한다(db, caplog, remaining):
    from datetime import datetime, timezone

    _add(db, "102", "불암현대")
    caplog.set_level(logging.INFO)

    def _fetch(sigungu_cd, deal_ymd):
        PublicRentAPI._rate_limit = {"remaining": remaining, "limit": 10000, "at": datetime.now(timezone.utc)}
        return []

    with patch("services.telegram.send_telegram") as tg:
        _run(_fetch)
    message = tg.call_args.args[0]
    assert "정부 전세 신고 창구의 오늘 남은 횟수가" in message
    assert "이 창구는 미분양 사이트·코스피 보고서와 같이 씁니다" in message
    assert "(이 창구는 미분양 사이트·코스피 보고서와 같이 씁니다)" in caplog.text


def test_다시_받으면_덮어쓴다(db):
    _add(db, "102", "불암현대")
    _run(lambda s, m: [_rent(aptNm="불암현대"), _rent(aptNm="불암현대", floor=3)])
    _run(lambda s, m: [_rent(aptNm="불암현대", deposit="36,000", contractType="갱신")])
    (row,), = [list(_stats(db).values())]
    assert (row.new_count, row.renew_count, row.deposits_new) == (0, 1, [])


def test_최근_6달을_시군구마다_부른다(db):
    from datetime import date

    from crawler.service_public import _recent_months
    from crawler.service_public_rent import RENT_MONTHS

    assert _recent_months(date(2026, 12, 27), RENT_MONTHS) == [
        "202607", "202608", "202609", "202610", "202611", "202612",
    ]
    _add(db, "101", "가")
    _add(db, "201", "나", cortar="2635010500")
    with patch("crawler.service_public._recent_months", return_value=[M1]) as months, \
         patch.dict("os.environ", {"PUBLIC_DATA_API_KEY": "test-key"}), \
         patch.object(PublicRentAPI, "get_all_apt_trades", return_value=[]) as get:
        from crawler.service import collect_public_rent_data
        collect_public_rent_data()
    assert months.call_args.args[1] == 6
    assert {c.args for c in get.call_args_list} == {("11350", M1), ("26350", M1)}


def test_실패한_달은_저장도_완료_표시도_정리도_하지_않는다(db):
    _add(db, "102", "불암현대")
    _add(db, "103", "극동")
    db.add_all([_old("102", M2), _old("103", M1)])
    db.commit()

    _run(lambda s, m: [_rent(aptNm="불암현대")] if m == M1 else None, months=(M1, M2))

    assert _job(db).status == "failed"
    assert _job(db).error_message.startswith("정부 전세 신고 창구 호출이 실패해 1개 시군구를 못 받음")
    got = _stats(db)
    assert got[("102", M2, 84)].deposits_new == [1]  # 못 받은 달의 옛 줄이 빈 값으로 덮이지 않는다
    assert ("103", M1, 84) in got                    # 다 못 받은 시군구는 정리도 안 한다
    assert db.get(CrawlerCheckpoint, _job(db).id).state_json["done_codes"] == []  # 다음 회차가 다시 받는다


def test_연속_5곳_실패면_멈추고_한도면_한도라고_적는다(db):
    for k in range(7):
        _add(db, str(200 + k), f"단지{k}", cortar=f"{11000 + k * 10}00000")
    calls = _run(lambda s, m: None, kind="quota")
    assert len(calls) == 5
    job = _job(db)
    assert job.status == "failed"
    assert job.error_message == (
        "정부 전세 신고 창구가 하루 요청 한도 초과라고 답해 0/7개 시군구까지만 받고 중단 — 다음 회차가 다시 받아요"
    )


def test_끊긴_회차를_이어받되_매매_회차는_안_이어받는다(db):
    from crawler.utils import CheckpointManager

    _add(db, "101", "가")
    _add(db, "201", "나", cortar="2635010500")
    for job_type, code in (("public_rent_data", "11350"), ("public_trade_data", "26350")):
        prev = CrawlJob(job_type=job_type, status="failed", started_at=utcnow() - timedelta(hours=1))
        db.add(prev)
        db.commit()
        CheckpointManager(checkpoint_interval=5).save(db, prev.id, {"done_codes": [code], "total": 2})
    assert {s for s, _ in _run(lambda s, m: [])} == {"26350"}


def test_안_쓰인_옛_줄은_온_달만_정리한다(db):
    _add(db, "102", "불암현대")
    _add(db, "103", "극동")
    db.add_all([_old("102", M1, 60), _old("102", M1, 59), _old("103", M1), _old("103", M2)])
    db.commit()
    # 7월은 신고가 왔고(60㎡·84㎡ 를 새로 씀 → 옛 줄 2 / 보유 4) 8월은 정상인데 비어 있다
    _run(lambda s, m: [_rent(aptNm="불암현대"), _rent(aptNm="불암현대", excluUseAr=84.9)] if m == M1 else [],
         months=(M1, M2))
    assert set(_stats(db)) == {("102", M1, 60), ("102", M1, 84), ("103", M2, 84)}


def test_지울_줄이_절반을_넘으면_정리하지_않는다(db, caplog):
    _add(db, "102", "불암현대")
    _add(db, "103", "극동")
    db.add_all([_old("103", M1, 84), _old("103", M1, 59)])
    db.commit()
    _run(lambda s, m: [_rent(aptNm="불암현대")])  # 새 줄 1 · 옛 줄 2 / 보유 3
    assert len(_stats(db)) == 3
    assert "옛 줄 정리 건너뜀 — 지울 줄 2 이 보유 3 의 절반을 넘음" in caplog.text


def test_한_줄도_못_붙이면_옛_줄을_지우지_않는다(db):
    _add(db, "102", "불암현대")
    db.add(_old("102"))
    db.commit()
    _run(lambda s, m: [_rent(aptNm="없는단지", **NO_ROAD)])
    assert set(_stats(db)) == {("102", M1, 84)}


def test_표가_아직_없으면_창구를_부르지_않고_이_잡만_실패(db, client):
    from crawler.plain_words import explain_error, explain_stored_error

    _add(db, "102", "불암현대")
    ComplexAreaRentStat.__table__.drop(db.get_bind())
    try:
        calls = _run(lambda s, m: [_rent(aptNm="불암현대")])
        job = _job(db)
        assert (calls, job.status) == ([], "failed")
        assert job.completed_at is not None
        for shown in (explain_error(job.error_message), explain_stored_error(job.error_message)):
            assert shown == job.error_message  # 알림·화면 모두 이 사유 그대로
        assert not re.search(r"[A-Za-z_]", job.error_message)

        # 다른 잡은 그대로 — 매매 주간 수집
        with patch.dict("os.environ", {"PUBLIC_DATA_API_KEY": "test-key"}), \
             patch("crawler.service_public._recent_months", return_value=[M1]), \
             patch.object(PublicDataAPI, "get_all_apt_trades", return_value=[]):
            from crawler.service import collect_public_trade_data
            collect_public_trade_data()
        assert db.query(CrawlJob).filter(CrawlJob.job_type == "public_trade_data").one().status == "completed"
    finally:
        ComplexAreaRentStat.__table__.create(db.get_bind(), checkfirst=True)


def test_열쇠가_없으면_건너뛴_기록만(db):
    from crawler.service import collect_public_rent_data
    with patch.dict("os.environ", {"PUBLIC_DATA_API_KEY": ""}):
        collect_public_rent_data(scheduler_job_id="collect_public_rents")
    job = _job(db)
    assert (job.status, job.error_message) == ("cancelled", "정부 전세 신고 열쇠가 설정돼 있지 않아 건너뜀")


# ── 예약 (항목 7·8) ─────────────────────────────────────────────────────


@pytest.mark.parametrize("enabled", [True, False])
def test_일요일_5시에_등록되고_스위치를_같이_쓴다(enabled):
    import crawler.scheduler as sched

    with patch.object(sched, "PUBLIC_DATA_ENABLED", enabled):
        job = sched.create_scheduler().get_job("collect_public_rents")
    if not enabled:
        assert job is None
        return
    fields = {f.name: str(f) for f in job.trigger.fields}
    assert (fields["day_of_week"], fields["hour"], fields["minute"]) == ("sun", "5", "0")
    assert job.name == "정부 전세 신고 받기"
    assert job.max_instances == 1
    assert job.kwargs["scheduler_job_id"] == "collect_public_rents"


# ── 표 (항목 1·3) ───────────────────────────────────────────────────────

_V077 = Path(__file__).resolve().parent.parent / "db" / "migrations" / "V077__complex_area_rent_stats.sql"


def test_V077_표_권한_자체점검():
    sql = _V077.read_text(encoding="utf-8")
    ex = "\n".join(ln for ln in sql.splitlines() if not ln.lstrip().startswith("--"))
    assert "CREATE TABLE IF NOT EXISTS public.complex_area_rent_stats" in ex
    assert "PRIMARY KEY (complex_no, base_month, area_m2)" in ex
    assert "ENABLE ROW LEVEL SECURITY" in ex
    assert "REVOKE ALL ON public.complex_area_rent_stats FROM PUBLIC, anon, authenticated, service_role;" in ex
    assert "GRANT SELECT ON public.complex_area_rent_stats TO service_role;" in ex
    assert "complex_area_rent_stats self-check" in ex
    assert "SET LOCAL lock_timeout = '5s';" in ex
    assert "NOTIFY pgrst, 'reload schema';" in ex
    assert "DROP " not in ex  # 되돌리는 문장은 주석에만


def test_모델_칸이_마이그와_같다():
    ex = _V077.read_text(encoding="utf-8")
    table = ex[ex.index("CREATE TABLE IF NOT EXISTS"):ex.index("PRIMARY KEY (")]
    in_sql = re.findall(r"^  (\w+)\s+(?:varchar|integer|jsonb|timestamptz)", table, re.M)
    cols = ComplexAreaRentStat.__table__.c
    assert in_sql == [c.name for c in cols]
    assert all(not c.nullable for c in cols)
    assert [c.name for c in ComplexAreaRentStat.__table__.primary_key] == ["complex_no", "base_month", "area_m2"]
