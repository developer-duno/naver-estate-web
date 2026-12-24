"""매물 API 라우터 테스트
실행: python -m pytest tests/test_articles_router.py -v
"""
from db.models import Article, Complex


def _seed(db):
    c = Complex(complex_no="C001", complex_name="테스트", sido="서울", sigungu="강남")
    db.add(c)
    a = Article(article_no="A001", complex_no="C001", trade_type_name="매매",
                is_active=True, numeric_price=50000, complex_name="테스트")
    db.add(a)
    db.commit()


def test_get_article_200(client, db, approved_headers):
    """매물 상세 조회 성공 (로그인 회원 — 세션 481)"""
    _seed(db)
    res = client.get("/api/articles/A001", headers=approved_headers)
    assert res.status_code == 200
    data = res.json()
    assert data["article_no"] == "A001"


def test_get_article_404(client, approved_headers):
    """존재하지 않는 매물 → 404"""
    res = client.get("/api/articles/NOEXIST", headers=approved_headers)
    assert res.status_code == 404


def test_price_changes_200(client, db, approved_headers):
    """가격 변동 매물 조회 (로그인 회원 — 세션 481)"""
    _seed(db)
    res = client.get("/api/articles/price-changes", headers=approved_headers)
    assert res.status_code == 200
    data = res.json()
    assert isinstance(data, list) or "articles" in data


def test_export_no_articles_error(client, db, approved_headers):
    """매물 없는 단지 내보내기 → 에러 (승인 중개사)"""
    c = Complex(complex_no="EMPTY", complex_name="빈단지", sido="서울", sigungu="강남")
    db.add(c)
    db.commit()
    res = client.post("/api/articles/export?complex_no=EMPTY", headers=approved_headers)
    # 빈 결과 → 404 또는 200 빈 파일
    assert res.status_code in [200, 404, 400]


def test_export_no_auth_403(client, db):
    """비로그인 → 엑셀 내보내기 403 (B2 게이트 — 가드3 흡수, 비로그인 5000행 추출 봉합)"""
    c = Complex(complex_no="EXPGATE", complex_name="t", sido="서울", sigungu="강남")
    db.add(c)
    db.commit()
    res = client.post("/api/articles/export?complex_no=EXPGATE")
    assert res.status_code in (401, 403)


def test_get_article_has_fields(client, db, approved_headers):
    _seed(db)
    data = client.get('/api/articles/A001', headers=approved_headers).json()
    for k in ['article_no','complex_no','trade_type_name']:
        assert k in data

def test_export_with_data(client, db, approved_headers):
    _seed(db)
    res = client.post('/api/articles/export?complex_no=C001', headers=approved_headers)
    assert res.status_code == 200

def test_price_changes_empty(client, approved_headers):
    res = client.get('/api/articles/price-changes', headers=approved_headers)
    assert res.status_code == 200

def test_get_article_inactive(client, db, approved_headers):
    from db.models import Article as A2
    from db.models import Complex as C2
    db.add(C2(complex_no="CI",complex_name="t",sido="s",sigungu="g"))
    db.add(A2(article_no="AI",complex_no="CI",trade_type_name="t",is_active=False,numeric_price=1))
    db.commit()
    assert client.get("/api/articles/AI", headers=approved_headers).status_code == 200

def test_export_content_disposition(client, db, approved_headers):
    _seed(db)
    res = client.post("/api/articles/export?complex_no=C001", headers=approved_headers)
    if res.status_code == 200:
        assert "content-disposition" in res.headers

def test_export_audit_ip_ignores_forged_xff(client, db, approved_headers):
    """감사 로그 IP: 위조 X-Forwarded-For 무시 + CF-Connecting-IP 채택 (#339 정책 정렬).

    rate_limiter 와 동일하게 XFF 를 신뢰하지 않는다 — 감사 기록이 위조 IP 로
    오염되면 사후 추적이 무력화된다. 저장값은 _mask_ip 로 마지막 옥텟 마스킹.
    """
    from db.models import AuditLog

    _seed(db)
    headers = {
        **approved_headers,
        "x-forwarded-for": "6.6.6.6",
        "cf-connecting-ip": "1.2.3.4",
    }
    res = client.post("/api/articles/export?complex_no=C001", headers=headers)
    assert res.status_code == 200

    row = (
        db.query(AuditLog)
        .filter(AuditLog.action == "export")
        .order_by(AuditLog.id.desc())
        .first()
    )
    assert row is not None
    assert row.ip_address == "1.2.3.xxx"  # CF 헤더 채택 + 마스킹
    assert "6.6.6" not in (row.ip_address or "")  # 위조 XFF 미채택


def test_multiple_articles(client, db, approved_headers):
    from db.models import Article as A3
    from db.models import Complex as C3
    db.add(C3(complex_no="CM",complex_name="m",sido="s",sigungu="g"))
    for i in range(3):
        db.add(A3(article_no=f"AM{i}",complex_no="CM",trade_type_name="m",is_active=True,numeric_price=1000*i))
    db.commit()
    for i in range(3):
        assert client.get(f"/api/articles/AM{i}", headers=approved_headers).status_code == 200


# ── 엑셀 하루 몫 — 내보낼 매물이 있을 때만 깎는다 (세션 576) ──


def _export(client, headers, query="complex_no=C001"):
    return client.post(f"/api/articles/export?{query}", headers=headers).status_code


def _quota_and_audit(db):
    """(오늘 쓴 엑셀 몫, 엑셀 감사 기록 수) — 몫 줄이 아예 없으면 None."""
    from db.models import AuditLog, RateLimitCounter

    db.expire_all()
    counter = db.query(RateLimitCounter).filter(RateLimitCounter.key.like("user:approved-user:export:%")).one_or_none()
    return (counter.count if counter else None), db.query(AuditLog).filter(AuditLog.action == "export").count()


def _set_daily_limit(db, limit):
    from db.models import UserProfile

    db.query(UserProfile).filter(UserProfile.user_id == "approved-user").update({"daily_export_quota": limit})
    db.commit()


def test_export_0건이면_몫도_기록도_안_남는다(client, db, approved_headers):
    """없는 단지 · 필터로 0건 · 고른 매물이 그 단지에 없음 — 셋 다 404, 그 뒤 진짜 내보내기는 첫 몫."""
    _seed(db)
    for query in ("complex_no=NONE", "complex_no=C001&min_price=60000", "complex_no=C001&selected_articles=NOPE"):
        assert _export(client, approved_headers, query) == 404
    assert _quota_and_audit(db) == (None, 0)
    assert _export(client, approved_headers, "complex_no=C001&selected_articles=NOPE,A001") == 200
    assert _quota_and_audit(db) == (1, 1)


def test_export_한도를_넘기면_0건은_404_있는_단지는_429(client, db, approved_headers, monkeypatch):
    from routers import articles as mod

    _seed(db)
    _set_daily_limit(db, 2)
    assert [_export(client, approved_headers) for _ in range(2)] == [200, 200]

    def _too_early(*a, **k):
        raise AssertionError("한도를 넘긴 사람에게 5000행 조회를 돌렸다")

    monkeypatch.setattr(mod.queries, "get_articles_by_complex", _too_early)
    assert _export(client, approved_headers, "complex_no=NONE") == 404
    assert _export(client, approved_headers) == 429
    assert _quota_and_audit(db) == (2, 2)  # 429 는 몫도 기록도 늘리지 않는다


def test_export_관리자는_몫을_안_깎고_기록만_남긴다(client, db):
    from tests.conftest import make_auth_headers

    _seed(db)
    headers = make_auth_headers(db, role="admin")
    _set_daily_limit(db, 0)  # 몫을 봤다면 첫 번째부터 429
    assert [_export(client, headers) for _ in range(2)] == [200, 200]
    assert _quota_and_audit(db) == (None, 2)


def test_export_승인_대기_회원은_매물이_있어도_없어도_403(client, db):
    from tests.conftest import make_auth_headers

    _seed(db)
    headers = make_auth_headers(db, user_id="waiting", status="pending")
    assert client.get("/api/articles/A001", headers=headers).status_code == 200  # 로그인은 된 사람이다
    assert _export(client, headers) == 403
    assert _export(client, headers, "complex_no=NONE") == 403


def test_export_있는지_본_직후_매물이_사라지면_404(client, db, approved_headers, monkeypatch):
    from routers import articles as mod

    monkeypatch.setattr(mod.queries, "has_articles_by_complex", lambda *a, **k: True)
    assert _export(client, approved_headers, "complex_no=GONE") == 404


def _excel_articles(client, headers, query):
    import io

    import pandas as pd

    res = client.post(f"/api/articles/export?{query}", headers=headers)
    assert res.status_code == 200
    return sorted(pd.read_excel(io.BytesIO(res.content))["매물번호"])


def _seed_wolse(db):
    """C001 = 매매 A001 + 월세 W2(연 2.4%) · W6(연 6%)"""
    _seed(db)
    for no, rent in (("W2", 20), ("W6", 50)):
        db.add(Article(article_no=no, complex_no="C001", trade_type_name="월세", is_active=True,
                       numeric_price=10000, numeric_rent_price=rent, complex_name="테스트"))
    db.commit()


def test_export_고른_매물만_담는다(client, db, approved_headers):
    _seed_wolse(db)
    assert _excel_articles(client, approved_headers, "complex_no=C001") == ["A001", "W2", "W6"]
    assert _excel_articles(client, approved_headers, "complex_no=C001&selected_articles=W2") == ["W2"]


def test_export_수익률_필터는_목록과_같은_매물을_담는다(client, db, approved_headers):
    _seed_wolse(db)
    for query, expected in (("min_yield=3", ["W6"]), ("max_yield=3", ["W2"]), ("min_yield=1", ["W2", "W6"])):
        listed = client.get(f"/api/complexes/C001/articles?{query}", headers=approved_headers).json()["articles"]
        assert sorted(a["article_no"] for a in listed) == expected
        assert _excel_articles(client, approved_headers, f"complex_no=C001&{query}") == expected
    assert _export(client, approved_headers, "complex_no=C001&min_yield=50") == 404


def test_export_목록이_받는_필터를_빠짐없이_받아_똑같이_쓴다(client, approved_headers, monkeypatch):
    """목록에 필터를 더하고 엑셀에 빠뜨리면(받지 않거나, 받고 안 쓰거나) 여기서 걸린다."""
    from routers import articles as mod

    paths = client.app.openapi()["paths"]

    def _params(path, method):
        return {p["name"]: p["schema"] for p in paths[path][method]["parameters"] if p["in"] == "query"}

    listing = _params("/api/complexes/{complex_no}/articles", "get")
    export = _params("/api/articles/export", "post")
    assert set(listing) - {"page", "page_size"} == set(export) - {"complex_no", "selected_articles"}

    names = sorted(set(listing) - {"page", "page_size", "sort_by"})
    sample = {}
    for i, name in enumerate(names, start=1):
        kinds = {s.get("type") for s in (listing[name], *listing[name].get("anyOf", []))}
        sample[name] = "true" if "boolean" in kinds else str(i) if kinds & {"integer", "number"} else f"값{i}"
    sample["trade_types"] = "매매,월세"

    used = []
    monkeypatch.setattr(mod.queries, "has_articles_by_complex", lambda db, no, filters, nos: used.append(filters))
    monkeypatch.setattr(mod.queries, "get_articles_by_complex",
                        lambda db, no, filters, **k: (used.append(filters), ([], 0))[1])
    assert client.get("/api/complexes/C001/articles", params=sample, headers=approved_headers).status_code == 200
    assert client.post("/api/articles/export", params={"complex_no": "C001", **sample},
                       headers=approved_headers).status_code == 404
    from_list, from_export = used
    assert sorted(from_list) == names  # 보기 값이 걸러져 조용히 빠지지 않았다
    assert from_export == from_list
