"""GET /api/news — 화면과 맞춘 약속 (세션 582)."""

from datetime import date

import pytest

from crawler.policy_news_rules import KINDS
from db.models import PolicyNews


def add(db, id_, day, kind="거래", **kw):
    db.add(PolicyNews(id=id_, agency="국토교통부", title=f"{id_} 제목", published_on=day, url=f"https://x/{id_}", kind=kind, **kw))
    db.commit()


def test_응답_모양과_캐시_머리(client, db):
    add(db, "molit-notice-270963", date(2026, 12, 24), "규제", is_big=True, notice_no="국토교통부공고 제2026-1691호")
    r = client.get("/api/news")      # 로그인 없이
    assert r.status_code == 200
    assert r.headers["cache-control"] == "public, max-age=600"
    assert r.json() == {
        "items": [{
            "id": "molit-notice-270963", "agency": "국토교통부", "title": "molit-notice-270963 제목",
            "published_on": "2026-12-24", "url": "https://x/molit-notice-270963", "kind": "규제", "is_big": True,
            "notice_no": "국토교통부공고 제2026-1691호", "area": None,
        }],
        "total": 1,
    }


def test_한_건도_없으면_빈_목록(client):
    r = client.get("/api/news")
    assert (r.status_code, r.json()) == (200, {"items": [], "total": 0})


def test_순서_최신_먼저_같은_날은_큰_규제_먼저(client, db):
    add(db, "b", date(2026, 12, 20))
    add(db, "a", date(2026, 12, 20))
    add(db, "z", date(2026, 12, 20), is_big=True)
    add(db, "c", date(2026, 12, 21))
    assert [i["id"] for i in client.get("/api/news").json()["items"]] == ["c", "z", "a", "b"]


def test_종류_거르기와_숨김과_쪽(client, db):
    for n in range(3):
        add(db, f"t{n}", date(2026, 12, 20 + n), "세금")
    add(db, "loan", date(2026, 12, 25), "대출")
    add(db, "hidden", date(2026, 12, 26), "세금", hidden=True)
    body = client.get("/api/news", params={"kind": "세금", "limit": 2}).json()
    assert ([i["id"] for i in body["items"]], body["total"]) == (["t2", "t1"], 3)
    body = client.get("/api/news", params={"kind": "세금", "limit": 2, "offset": 2}).json()
    assert ([i["id"] for i in body["items"]], body["total"]) == (["t0"], 3)
    assert client.get("/api/news").json()["total"] == 4


def test_허용하는_종류는_규칙의_일곱_가지_그대로(client):
    params = client.get("/openapi.json").json()["paths"]["/api/news"]["get"]["parameters"]
    allowed = next(p for p in params if p["name"] == "kind")["schema"]["anyOf"][0]["enum"]
    assert allowed == list(KINDS) == ["규제", "대출", "세금", "임대", "공급", "거래", "정책"]
    assert client.get("/api/news", params={"kind": "청약"}).status_code == 422      # 옛 이름


@pytest.mark.parametrize("params", [{"kind": "없는종류"}, {"limit": 0}, {"limit": 101}, {"offset": -1}, {"offset": 10001},
                                    {"offset": 2**63}])
def test_잘못된_값은_422(client, params):
    assert client.get("/api/news", params=params).status_code == 422


def test_쪽_상한까지는_빈_목록(client):
    assert client.get("/api/news", params={"offset": 10000}).json() == {"items": [], "total": 0}


def test_표를_못_읽으면_503_이고_캐시_머리가_없다(client, db):
    PolicyNews.__table__.drop(db.get_bind())
    r = client.get("/api/news")
    assert r.status_code == 503
    assert "cache-control" not in r.headers
