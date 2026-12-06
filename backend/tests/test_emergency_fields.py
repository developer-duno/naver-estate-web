"""응급의료 수집 — 병상·등급 필드 정정 회귀 가드 (세션 417)

옛 코드는 목록 op(getEgytListInfoInqire) 응답에 **없는** `hvec`·`dutyLevel` 을 읽어
운영 DB 2,938행 전부 emergency_beds=0 · emergency_level="" 로 저장했다(화면 "병상 수" 전부 "-").
실응답(2026-09-24)으로 확인한 사실:
- 목록 op 항목 = dutyAddr·dutyEmcls·dutyEmclsName·dutyName·dutyTel1·dutyTel3·hpid·phpid·rnum·wgs84Lat·wgs84Lon
- 병상은 실시간 op(getEmrrmRltmUsefulSckbdInfoInqire)의 `hvs01`(응급실 일반병상 기준값)
- 실시간 op 에 없는 기관(528 중 112곳)은 병상을 모른다 → None

아래 fixture 는 실응답 원문에서 모양을 그대로 옮겼다(값 일부만 줄임). 실제 API 호출 0.
"""

from unittest.mock import patch

import pytest

from crawler.emergency_api import (
    EMERGENCY_BEDS_URL,
    EMERGENCY_LIST_URL,
    EmergencyAPI,
    EmergencyListIncomplete,
    _list_page,
    _parse_bed_items,
)


def _list_item(hpid: str, name: str, emcls_name: str | None = "지역응급의료기관") -> dict:
    """목록 op 항목 1건 — 실응답 키 11개 그대로 (hvec·dutyLevel 은 원래 없다)"""
    item = {
        "dutyAddr": "부산광역시 기장군 기장읍 대청로72번길 6",
        "dutyEmcls": "G007",
        "dutyEmclsName": emcls_name,
        "dutyName": name,
        "dutyTel1": "051-723-0171",
        "dutyTel3": "051-723-2119",
        "hpid": hpid,
        "phpid": hpid,
        "rnum": 1,
        "wgs84Lat": 35.23602946449906,
        "wgs84Lon": 129.21649161387128,
    }
    if emcls_name is None:
        del item["dutyEmclsName"]
    return item


def _wrap(items: list[dict], total: int | None = None) -> dict:
    """data.go.kr 공통 응답 봉투"""
    return {
        "response": {
            "header": {"resultCode": "00", "resultMsg": "NORMAL SERVICE."},
            "body": {
                "items": {"item": items},
                "numOfRows": 100,
                "pageNo": 1,
                "totalCount": len(items) if total is None else total,
            },
        }
    }


def _bed_item(hpid: str, hvs01, hvec=-1) -> dict:
    """실시간 op 항목 — 병상 판정에 쓰는 키만 (실응답엔 80여 개 키가 더 있다)"""
    return {"dutyName": "x", "hpid": hpid, "hvec": hvec, "hvs01": hvs01, "hvidate": 20260924201914}


def _fake_call_api(list_resp: dict, bed_resp: dict | None):
    def _call(url, params):
        if url == EMERGENCY_LIST_URL:
            return list_resp
        if url == EMERGENCY_BEDS_URL:
            return bed_resp
        raise AssertionError(f"예상 밖 URL: {url}")
    return _call


class TestEmergencyListFields:
    def test_병상은_실시간_op_hvs01_등급은_dutyEmclsName(self):
        """정상: 실시간 op 에 있는 기관은 hvs01 을 병상으로, 목록의 dutyEmclsName 을 등급으로.

        hvec(지금 남은 병상, -1)는 쓰지 않는다 — hvs01(21)이 들어가야 한다.
        """
        list_resp = _wrap([_list_item("A1700004", "울산대학교병원", "권역응급의료센터")])
        bed_resp = _wrap([_bed_item("A1700004", 21, hvec=-1)])
        with patch.object(EmergencyAPI, "call_api", side_effect=_fake_call_api(list_resp, bed_resp)):
            got = EmergencyAPI.get_emergency_list()
        assert len(got) == 1
        assert got[0]["beds"] == 21
        assert got[0]["level"] == "권역응급의료센터"

    def test_실시간_op_에_없는_기관은_병상_None_0이_아니다(self):
        """경계: 병상을 모르는 기관은 None — 옛 코드처럼 0 을 넣으면 '0병상'으로 거짓 표시된다.

        등급 필드가 빠진 항목도 빈 문자열이 아니라 None.
        """
        list_resp = _wrap([_list_item("A9999999", "없는병원", emcls_name=None)])
        bed_resp = _wrap([_bed_item("A1700004", 21)])
        with patch.object(EmergencyAPI, "call_api", side_effect=_fake_call_api(list_resp, bed_resp)):
            got = EmergencyAPI.get_emergency_list()
        assert got[0]["beds"] is None
        assert got[0]["level"] is None

    def test_병상_op_실패해도_목록은_수집되고_병상만_None(self):
        """오류: 병상 op 가 None(실패)이어도 목록 수집은 계속된다 — 병상은 부가 정보."""
        list_resp = _wrap([_list_item("A1700004", "울산대학교병원")])
        with patch.object(EmergencyAPI, "call_api", side_effect=_fake_call_api(list_resp, None)):
            got = EmergencyAPI.get_emergency_list()
        assert len(got) == 1
        assert got[0]["beds"] is None
        assert got[0]["level"] == "지역응급의료기관"


class TestBedTotalCountGuard:
    """실시간 병상 op 응답이 numOfRows(1000)를 넘으면 뒷 페이지 누락을 경고 (검사관-573 LOW)"""

    def test_totalCount_이_numOfRows_초과면_경고_로그(self, caplog):
        """totalCount=1200 > numOfRows=1000 이면 경고 1건, 맵은 정상 반환."""
        bed_resp = _wrap([_bed_item("A1700004", 21)], total=1200)
        with patch.object(EmergencyAPI, "call_api", return_value=bed_resp):
            with caplog.at_level("WARNING"):
                got = EmergencyAPI.get_er_bed_map()
        assert got == {"A1700004": 21}
        warnings = [r for r in caplog.records if "한 페이지를 넘음" in r.message]
        assert len(warnings) == 1

    def test_totalCount_이_numOfRows_이하면_경고_없음(self, caplog):
        """totalCount=416 (실측값) <= numOfRows=1000 이면 경고 0건."""
        bed_resp = _wrap([_bed_item("A1700004", 21)], total=416)
        with patch.object(EmergencyAPI, "call_api", return_value=bed_resp):
            with caplog.at_level("WARNING"):
                got = EmergencyAPI.get_er_bed_map()
        assert got == {"A1700004": 21}
        warnings = [r for r in caplog.records if "한 페이지를 넘음" in r.message]
        assert len(warnings) == 0


class TestParseBedItems:
    def test_0은_0으로_보존_None_음수_문자는_None(self):
        """0 병상은 '0'(확정값)으로 남고, 없음·음수·숫자 아님은 None(모름)."""
        got = _parse_bed_items([
            _bed_item("A", 0),
            _bed_item("B", None),
            _bed_item("C", -3),
            _bed_item("D", "abc"),
            _bed_item("E", "17"),
            {"hvs01": 5},  # hpid 없음 → 버림
        ])
        assert got == {"A": 0, "B": None, "C": None, "D": None, "E": 17}


class TestFindNearestNone:
    def test_반경_내_기관_없으면_병상_등급_None(self):
        got = EmergencyAPI.find_nearest(37.0, 127.0, [], radius_m=1000)
        assert got["count"] == 0
        assert got["nearest_beds"] is None
        assert got["nearest_level"] is None

    def test_최근접_기관의_0병상은_0_그대로(self):
        fac = [{"name": "A", "lat": 37.0, "lng": 127.0, "beds": 0, "level": "지역응급의료기관", "addr": ""}]
        got = EmergencyAPI.find_nearest(37.0, 127.0, fac, radius_m=1000)
        assert got["nearest_beds"] == 0


# ── 목록을 끝까지 받았나 (세션 548 · B55) ──
# 옛 코드는 중간 쪽이 실패·빈 쪽·오류 봉투여도 그냥 멈추고 받은 데까지 돌려줬다 → 수집기가
# 일부 목록으로 전 단지 응급실 칸(공유 표 infra)을 덮어썼다. 끝 판정도 좌표 없는 줄을 버린
# 개수로 해서 정상 회차와 덜 받음을 못 갈랐다.


def _items(n: int, start: int = 0) -> list[dict]:
    return [_list_item(f"H{start + i:05d}", f"병원{start + i}") for i in range(n)]


def _error_envelope(body: dict | None = None) -> dict:
    """data.go.kr 오류 봉투 — HTTP 200 인데 resultCode 가 00 이 아니다(22 = 한도 초과)."""
    return {"response": {"header": {"resultCode": "22", "resultMsg": "LIMITED NUMBER OF SERVICE REQUESTS"},
                         "body": body or {}}}


def _paged_call_api(pages: dict[int, dict | None], calls: list[int]):
    """목록 op 는 pageNo 별로 pages 에서 꺼내고(없는 쪽은 None), 병상 op 는 빈 응답."""
    def _call(url, params):
        if url == EMERGENCY_BEDS_URL:
            return _wrap([])
        assert url == EMERGENCY_LIST_URL, url
        page = int(params["pageNo"])
        calls.append(page)
        return pages.get(page)
    return _call


def _run_list(pages: dict[int, dict | None]) -> tuple[list[dict], list[int]]:
    calls: list[int] = []
    with patch.object(EmergencyAPI, "call_api", side_effect=_paged_call_api(pages, calls)):
        return EmergencyAPI.get_emergency_list(), calls


class TestEmergencyListComplete:
    def test_끝_판정은_원래_줄_수로_좌표_없는_줄이_있어도_더_안_부름(self):
        """total 150 · 1쪽 100줄(좌표 없는 줄 1) + 2쪽 50줄 → 원래 줄 150 이라 3쪽을 안 부른다."""
        page1 = _items(100)
        page1[0]["wgs84Lat"] = None
        got, calls = _run_list({1: _wrap(page1, total=150), 2: _wrap(_items(50, 100), total=150)})
        assert len(got) == 149
        assert calls == [1, 2]

    def test_중간_쪽_실패면_예외_받은_줄과_전체를_우리말로(self):
        """total 250 · 3쪽째 호출 실패(None) → 덜 받음 예외(받은 줄 200)."""
        pages = {1: _wrap(_items(100), total=250), 2: _wrap(_items(100, 100), total=250), 3: None}
        with pytest.raises(EmergencyListIncomplete) as ei:
            _run_list(pages)
        assert (ei.value.received, ei.value.total) == (200, 250)
        assert str(ei.value) == "응급의료기관 목록을 끝까지 못 받음 (받은 줄 200 / 전체 250) — 덮어쓰지 않음"

    def test_중간_쪽_오류_봉투면_body_가_있어도_쓰지_않고_예외(self):
        """2쪽이 HTTP 200 오류 봉투 — body 에 줄이 남아 있어도 받은 것으로 치지 않는다."""
        envelope = _error_envelope({"items": {"item": _items(100, 100)}, "totalCount": 200})
        with pytest.raises(EmergencyListIncomplete) as ei:
            _run_list({1: _wrap(_items(100), total=200), 2: envelope})
        assert ei.value.received == 100

    def test_빈_쪽으로_끝났는데_덜_받았으면_예외(self):
        with pytest.raises(EmergencyListIncomplete) as ei:
            _run_list({1: _wrap(_items(100), total=250), 2: _wrap([], total=250)})
        assert ei.value.received == 100

    def test_첫_쪽부터_실패면_예외_없이_빈_목록(self):
        """첫 쪽 None·오류 봉투 → 빈 목록(수집기가 「목록 조회 실패」로 failed)."""
        assert _run_list({1: None}) == ([], [1])
        assert _run_list({1: _error_envelope()}) == ([], [1])


    # ── 2쪽 이후 이상 응답이 전체 개수를 덮지 않는다 (세션 548 · B55 검사관 🟠1) ──
    # 옛 판(717a06ec)은 쪽마다 total 을 덮어써 2쪽이 body null·totalCount 빠짐·줄어든 값이면
    # 덜 받은 목록이 「다 받음」으로 통과해 수집기가 infra 를 덮어썼다.

    def test_2쪽_body_null_이면_예외(self):
        page2 = {"response": {"header": {"resultCode": "00"}, "body": None}}
        with pytest.raises(EmergencyListIncomplete) as ei:
            _run_list({1: _wrap(_items(100), total=300), 2: page2})
        assert (ei.value.received, ei.value.total) == (100, 300)

    def test_2쪽_totalCount_빠짐이면_예외(self):
        page2 = _wrap(_items(100, 100))
        del page2["response"]["body"]["totalCount"]
        with pytest.raises(EmergencyListIncomplete) as ei:
            _run_list({1: _wrap(_items(100), total=300), 2: page2})
        assert (ei.value.received, ei.value.total) == (100, 300)

    def test_2쪽_totalCount_가_줄어도_첫_쪽_값으로_예외(self):
        """300 → 150 으로 줄어든 값은 무시 — 받은 200 < 300 이라 덜 받음."""
        pages = {1: _wrap(_items(100), total=300), 2: _wrap(_items(100, 100), total=150), 3: None}
        with pytest.raises(EmergencyListIncomplete) as ei:
            _run_list(pages)
        assert (ei.value.received, ei.value.total) == (200, 300)

    def test_뒤_쪽이_더_크게_알려_오면_올린다(self):
        """150 → 250 으로 늘면 큰 쪽을 믿는다 — 150 에서 멈추지 않고 3쪽까지 받는다."""
        pages = {1: _wrap(_items(100), total=150), 2: _wrap(_items(100, 100), total=250),
                 3: _wrap(_items(50, 200), total=250)}
        got, calls = _run_list(pages)
        assert (len(got), calls) == (250, [1, 2, 3])

    def test_첫_쪽_totalCount_빠짐이면_빈_목록(self):
        """첫 쪽부터 모양 이상 → 빈 목록(수집기 「목록 조회 실패」) — 0 으로 채워 1쪽만 받고 끝내지 않는다."""
        page1 = _wrap(_items(100))
        del page1["response"]["body"]["totalCount"]
        assert _run_list({1: page1}) == ([], [1])


class TestListPage:
    def test_오류_봉투는_None_정상_코드와_머리_없음은_통과(self):
        body = {"items": {"item": _items(1)}, "totalCount": 1}
        assert _list_page(_error_envelope(body)) is None
        assert _list_page({"response": {"header": {"resultCode": "00"}, "body": body}})[1] == 1
        assert _list_page({"response": {"body": body}})[1] == 1

    def test_모양_이상은_None(self):
        assert _list_page(None) is None
        assert _list_page([]) is None
        assert _list_page({"response": {"body": {"items": ["x"], "totalCount": 1}}}) is None
        assert _list_page({"response": {"body": {"items": {"item": []}, "totalCount": "abc"}}}) is None
        assert _list_page({"response": {"header": {"resultCode": "00"}, "body": None}}) is None
        assert _list_page({"response": {"body": {"items": {"item": _items(1)}}}}) is None  # totalCount 칸 없음
