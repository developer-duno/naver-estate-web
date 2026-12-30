"""공유 DB 소유권 가드(scripts/audit_shared_db_ownership.py) 시험 — 세션 459.

가짜 정본(tmp_path) + 가짜 레포 트리(모델 미니판 포함)로 판정 ①~④·끄기·정본 형식 오류를 본다. 네트워크 0 · DB 0.
양성 대조군(upsert.py·enricher.py·env_infra_fill.py(세션 473 에 지운 옛 범죄 통계 수집기) 의 실제 꼴)은 등록돼 있으면 통과해야 한다.
"""

import http.client
import io
import json
import os
import subprocess
import textwrap
import urllib.error
from datetime import date
from pathlib import Path

import pytest

from scripts import audit_shared_db_ownership as audit_mod
from scripts.audit_shared_db_ownership import (
    FETCH_FAILED,
    FORMAT_CHANGED,
    check_migration_sql,
    main,
    off_file_commit_date,
)

MODELS = """
class Base:
    pass


class Complex(Base):
    __tablename__ = "complexes"


class Article(Base):
    __tablename__ = "articles"


class CrawlJob(Base):
    __tablename__ = "crawl_jobs"
"""

MB_MODELS = """
class Base:
    pass


class Apartment(Base):
    __tablename__ = "apartments"


class Infra(Base):
    __tablename__ = "infra"
"""

# 실제 꼴을 옮긴 양성 대조군 — services/upsert.py(pg_insert·articles 삭제) · services/enricher.py(.update({) ·
# crawler/env_infra_fill.py(헬퍼가 준 Infra 행에 칸 대입) · crawler/env_emergency.py(Infra 생성 + db.add)
UPSERT = """
from sqlalchemy.dialects.postgresql import insert as pg_insert

from db.models import Article as ArticleModel
from db.models import Complex as ComplexModel


def _upsert(db, model, values):
    stmt = pg_insert(model).values(**values)
    db.execute(stmt)


def upsert_complex(db, complex_no):
    _upsert(db, ComplexModel, {"complex_no": complex_no, "complex_name": "단지"})


def delete_missing_articles(db, complex_no, seen_article_nos):
    db.query(ArticleModel).filter(
        ArticleModel.complex_no == complex_no,
        ~ArticleModel.article_no.in_(seen_article_nos),
    ).delete(synchronize_session=False)
"""

ENRICHER = """
from db.models import Complex as ComplexModel


def enrich(db, complex_no, addr):
    db.query(ComplexModel).filter(ComplexModel.complex_no == complex_no).update({
        "address": addr,
    })
"""

ENV_CRIME = """
from crawler.env_common import _prefetch_infra_map


def apply(db, apt_ids, result):
    infra_map = _prefetch_infra_map(db, apt_ids)
    for apt_id in apt_ids:
        infra = infra_map.get(apt_id)
        if not infra:
            continue
        infra.crime_score = result["crime_score"]
    db.commit()
"""

ENV_EMERGENCY = """
from db.mb_models import Apartment, Infra


def apply(db, rows):
    for apt in db.query(Apartment.id).all():
        infra = Infra(apartment_id=apt.id, emergency_hospital=rows[apt.id])
        db.add(infra)
    db.commit()
"""

# 2u 전용 표만 쓰고 공유 표는 읽기만 — 통과해야 한다(캐시 .delete(key) 도 행 삭제가 아니다)
JOBS = """
from db.models import Complex, CrawlJob


def run(db, cache):
    rows = db.query(Complex).all()
    db.add(CrawlJob(job_type="x", total_items=len(rows)))
    db.query(CrawlJob).filter(CrawlJob.status == "running").delete()
    cache("complexes").delete("complex_detail:1")
    db.commit()
"""


def _registry(**override) -> dict:
    reg = {
        "version": 1,
        "updated": "2026-10-09",
        "tables": {
            "complexes": {
                "owner": "shared",
                "readers": ["2u", "mibunyang"],
                "columns": {"key": ["complex_no"], "mibunyang": ["corridor_type"], "2u": ["address"], "contested": ["complex_name"]},
            },
            "articles": {"owner": "shared", "readers": ["2u", "mibunyang"], "columns": {"key": ["article_no"], "2u": ["tags"]}},
            "infra": {
                "owner": "shared",
                "readers": ["2u", "mibunyang"],
                "columns": {"key": ["apartment_id"], "mibunyang": ["hospital"], "2u": ["emergency_hospital", "crime_score"]},
            },
            "apartments": {"owner": "mibunyang", "readers": ["2u"]},
            "crawl_jobs": {"owner": "2u"},
        },
        "writers": {
            "mibunyang": {},
            "2u": {
                "backend/services/upsert.py": {"complexes": ["complex_name", "complex_no"], "articles": []},
                "backend/services/enricher.py": {"complexes": ["address"]},
                "backend/crawler/env_infra_fill.py": {"infra": ["crime_score"]},
                "backend/crawler/env_emergency.py": {"infra": ["apartment_id", "emergency_hospital"]},
            },
        },
        "delete_allowed": {"mibunyang": {}, "2u": {"backend/services/upsert.py": ["articles"]}},
    }
    reg.update(override)
    return reg


def _write(root: Path, rel: str, text: str) -> None:
    p = root / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(textwrap.dedent(text).lstrip("\n"), encoding="utf-8")


def _tree(tmp_path: Path, registry: dict | None = None) -> tuple[Path, Path]:
    """양성 대조군만 있는 가짜 레포 + 정본 파일. (레포 루트, 정본 경로)"""
    root = tmp_path / "repo"
    _write(root, "backend/db/models.py", MODELS)
    _write(root, "backend/db/mb_models.py", MB_MODELS)
    _write(root, "backend/services/upsert.py", UPSERT)
    _write(root, "backend/services/enricher.py", ENRICHER)
    _write(root, "backend/crawler/env_infra_fill.py", ENV_CRIME)
    _write(root, "backend/crawler/env_emergency.py", ENV_EMERGENCY)
    _write(root, "backend/crawler/jobs.py", JOBS)
    _write(root, "backend/tests/test_x.py", "def test_x(db):\n    db.query(Complex).delete()\n")  # 시험은 제외
    reg_path = tmp_path / "ownership.json"
    reg_path.write_text(json.dumps(registry or _registry(), ensure_ascii=False), encoding="utf-8")
    return root, reg_path


def _run(capsys, root: Path, reg_path: Path, *extra: str) -> tuple[int, str]:
    code = main(["--repo-root", str(root), "--registry", str(reg_path), *extra])
    return code, capsys.readouterr().out


def test_positive_controls_pass(tmp_path, capsys):
    """실제 꼴(pg_insert·.update({·행.칸 대입·Infra 생성)이 등록돼 있으면 🔴 0 · exit 0."""
    root, reg = _tree(tmp_path)
    code, out = _run(capsys, root, reg)
    assert code == 0, out
    assert "🔴 0 · 🟡 0 · 스캔 5파일 · 정본 version 1/2026-10-09" in out
    assert "④ 마이그 생략(--since 없음)" in out


def test_a_unregistered_pg_insert_is_red(tmp_path, capsys):
    """(a) 정본에 없는 파일이 pg_insert(Complex) → 🔴 ① 미등록 쓰기."""
    root, reg = _tree(tmp_path)
    _write(root, "backend/crawler/new_writer.py", """
        from sqlalchemy.dialects.postgresql import insert as pg_insert
        from db.models import Complex


        def save(db):
            db.execute(pg_insert(Complex).values(complex_no="1"))
    """)
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "| 🔴 ① | backend/crawler/new_writer.py:6 | complexes |" in out


def test_a_registered_for_other_table_only_is_red(tmp_path, capsys):
    """(a') 파일이 다른 표로만 등록돼 있어도 그 표 쓰기는 🔴."""
    reg_dict = _registry()
    reg_dict["writers"]["2u"]["backend/crawler/new_writer.py"] = {"crawl_jobs": ["*"]}
    root, reg = _tree(tmp_path, reg_dict)
    _write(root, "backend/crawler/new_writer.py", """
        from db.models import Complex, CrawlJob


        def save(db, no):
            db.add(CrawlJob(job_type="x"))
            db.query(Complex).filter(Complex.complex_no == no).update({"address": "a"})
    """)
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "| 🔴 ① | backend/crawler/new_writer.py:6 | complexes |" in out


def test_a_allow_marker_downgrades_only_without_direct_chain(tmp_path, capsys):
    """allow 주석은 표를 모르는 쓰기만 🟡 로 — 그 표에 직접 쓰는 사슬이 있으면 🔴 유지."""
    root, reg = _tree(tmp_path)
    _write(root, "backend/crawler/reader.py", """
        # ownership-guard: allow complexes 단지는 읽기만 — 쓰는 건 helper 가 준 행
        from db.models import Complex


        def run(db, obj):
            rows = db.query(Complex).all()
            db.add(obj)
            return rows
    """)
    code, out = _run(capsys, root, reg)
    assert code == 0, out
    assert "| 🟡 ① | backend/crawler/reader.py:7 | complexes |" in out
    _write(root, "backend/crawler/reader.py", """
        # ownership-guard: allow complexes 읽기만이라고 적었지만
        from sqlalchemy.dialects.postgresql import insert as pg_insert
        from db.models import Complex


        def run(db):
            db.execute(pg_insert(Complex).values(complex_no="1"))
    """)
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "| 🔴 ① | backend/crawler/reader.py:7 | complexes |" in out


def test_a_raw_sql_write_counts_without_model_name(tmp_path, capsys):
    """모델 이름 없이 text("UPDATE complexes SET …") 만 있어도 ① 미등록 쓰기."""
    root, reg = _tree(tmp_path)
    _write(root, "backend/scripts/raw.py", """
        from sqlalchemy import text


        def run(db):
            db.execute(text("UPDATE complexes SET address = :a WHERE complex_no = :n"), {"a": "x", "n": "1"})
    """)
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "| 🔴 ① | backend/scripts/raw.py:5 | complexes |" in out


def test_b_mibunyang_column_in_registered_file_is_red(tmp_path, capsys):
    """(b) 등록 파일에 미분양 칸 corridor_type= → 🔴 ② · emergency_hospital= 은 hospital 과 달라 통과."""
    root, reg = _tree(tmp_path)
    code, out = _run(capsys, root, reg)
    assert code == 0, out  # env_emergency 의 emergency_hospital= 은 미분양 칸 hospital 이 아니다
    extra = (
        "\n\ndef extra(db, complex_no):\n"
        '    values = dict(corridor_type="계단식")\n'
        "    db.query(ComplexModel).filter(ComplexModel.complex_no == complex_no).update(values)\n"
    )
    _write(root, "backend/services/enricher.py", ENRICHER + extra)
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "| 🔴 ② | backend/services/enricher.py:11 | complexes | 미분양 칸 쓰기 — complexes.corridor_type" in out


def test_b_attribute_assignment_of_mibunyang_column_is_red(tmp_path, capsys):
    """등록 파일(env_infra_fill)에서 헬퍼가 준 Infra 행에 미분양 칸 대입(infra.hospital = …) → 🔴 ②."""
    root, reg = _tree(tmp_path)
    _write(root, "backend/crawler/env_infra_fill.py", ENV_CRIME.replace(
        'infra.crime_score = result["crime_score"]',
        'infra.crime_score = result["crime_score"]\n        infra.hospital = result["h"]',
    ))
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "| 🔴 ② | backend/crawler/env_infra_fill.py:11 | infra | 미분양 칸 쓰기 — infra.hospital" in out


def test_c_shared_table_delete_outside_allowed_is_red(tmp_path, capsys):
    """(c) db.query(Infra).delete() 가 delete_allowed 밖 → 🔴 ③ (allow 주석과 무관)."""
    reg_dict = _registry()
    reg_dict["writers"]["2u"]["backend/crawler/cleanup_infra.py"] = {"infra": ["emergency_hospital"]}
    root, reg = _tree(tmp_path, reg_dict)
    _write(root, "backend/crawler/cleanup_infra.py", """
        # ownership-guard: allow infra 지우는 게 아니라 정리일 뿐
        from db.mb_models import Infra


        def cleanup(db, apt_id):
            db.query(Infra).filter(Infra.apartment_id == apt_id).delete()
    """)
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "| 🔴 ③ | backend/crawler/cleanup_infra.py:6 | infra |" in out


def test_c_row_delete_resolved_through_loop_variable(tmp_path, capsys):
    """db.delete(행) — 행 변수가 Article 질의에서 왔으면 articles 삭제로 푼다(upsert.py 밖이면 🔴 ③)."""
    reg_dict = _registry()
    reg_dict["writers"]["2u"]["backend/crawler/purge.py"] = {"articles": []}
    root, reg = _tree(tmp_path, reg_dict)
    _write(root, "backend/crawler/purge.py", """
        from db.models import Article, CrawlJob


        def purge(db):
            stale = db.query(Article).filter(Article.is_active == False).all()
            for row in stale:
                db.delete(row)


        def purge_jobs(db):
            for row in db.query(CrawlJob).all():
                db.delete(row)
    """)
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "| 🔴 ③ | backend/crawler/purge.py:7 | articles |" in out
    assert "crawl_jobs" not in out  # 다른 함수의 같은 이름 row 는 섞지 않는다


def test_d_2u_only_table_delete_and_cache_delete_pass(tmp_path, capsys):
    """(d) Complex 를 읽기만 하고 CrawlJob 만 쓰고 지우는 미등록 파일 · 캐시 .delete(key) → 통과."""
    root, reg = _tree(tmp_path)  # JOBS 가 이미 들어 있다
    code, out = _run(capsys, root, reg)
    assert code == 0, out
    assert "jobs.py" not in out


def test_d_same_variable_name_in_other_function_is_not_mixed(tmp_path, capsys):
    """함수마다 변수 → 표를 따로 푼다 — 다른 함수에서 Infra 를 읽은 row 와 CrawlJob 을 지우는 row 를 섞지 않는다."""
    root, reg = _tree(tmp_path)
    _write(root, "backend/crawler/report.py", """
        from db.mb_models import Infra
        from db.models import CrawlJob


        def show(db):
            for row in db.query(Infra).all():
                print(row.apartment_id)


        def purge_jobs(db):
            for row in db.query(CrawlJob).all():
                db.delete(row)
    """)
    code, out = _run(capsys, root, reg)
    assert code == 0, out
    assert "report.py" not in out


def _git(root: Path, *args: str) -> str:
    return subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-C", str(root), *args],
        check=True, capture_output=True, text=True,
    ).stdout.strip()


def test_e_since_migration_drop_column_is_red(tmp_path, capsys):
    """(e) --since 이후 새 마이그에 공유 표 DROP COLUMN → 🔴 ④ · 기준 이전 마이그는 안 본다."""
    root, reg = _tree(tmp_path)
    _write(root, "backend/db/migrations/V001__old.sql", "ALTER TABLE complexes DROP COLUMN legacy_a;\n")
    _git(root, "init", "-q")
    _git(root, "add", "-A")
    _git(root, "commit", "-q", "-m", "base")
    base = _git(root, "rev-parse", "HEAD")
    code, out = _run(capsys, root, reg, "--since", base)
    assert code == 0, out
    assert f"④ 마이그 0개 검사(기준 {base})" in out
    _write(root, "backend/db/migrations/V002__drop.sql", "-- 주석\nALTER TABLE public.complexes\n  DROP COLUMN corridor_type;\n")
    _git(root, "add", "-A")
    _git(root, "commit", "-q", "-m", "drop")
    code, out = _run(capsys, root, reg, "--since", base)
    assert code == 1
    assert "| 🔴 ④ | backend/db/migrations/V002__drop.sql:2 | complexes |" in out
    assert "V001" not in out.split("④ 마이그")[0]


def test_e_since_bad_ref_is_red(tmp_path, capsys):
    """--since 기준을 못 풀면 조용히 넘기지 않고 🔴."""
    root, reg = _tree(tmp_path)
    _git(root, "init", "-q")
    code, out = _run(capsys, root, reg, "--since", "no-such-ref")
    assert code == 1
    assert "바뀐 마이그 목록을 못 구함" in out


def test_migration_sql_rules():
    """④ 규칙 단위 — 파괴적 변경은 보호 표만 🔴, 미분양 표 ADD COLUMN 은 🟡, 2u 전용 표는 무관."""
    reg = _registry()
    sql = """
    ALTER TABLE apartments ADD COLUMN x int;
    ALTER TABLE apartments RENAME TO apartments_old;
    ALTER TABLE infra RENAME hospital TO hosp;
    DROP TABLE IF EXISTS crawl_jobs, articles CASCADE;
    ALTER TABLE crawl_jobs DROP COLUMN y;
    /* ALTER TABLE complexes DROP COLUMN z; */
    """
    found = {(f.level, f.table) for f in check_migration_sql("m.sql", sql, reg)}
    assert found == {("yellow", "apartments"), ("red", "apartments"), ("red", "infra"), ("red", "articles")}


def test_f_registry_version_2_is_red(tmp_path, capsys):
    """(f) 정본 version 2 → exit 1 + '정본 형식이 바뀜' 문구(조용히 통과 금지)."""
    root, reg = _tree(tmp_path, _registry(version=2))
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "version 이 1 이 아님(2)" in out
    assert FORMAT_CHANGED in out


def test_f_registry_broken_json_is_red(tmp_path, capsys):
    """정본 JSON 이 깨져도 exit 1."""
    root, reg = _tree(tmp_path)
    reg.write_text("{not json", encoding="utf-8")
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert FORMAT_CHANGED in out


def test_g_off_file_exits_zero(tmp_path, capsys):
    """(g) backend/.ownership-guard-off 가 있으면 정본이 깨져 있어도 판정 없이 exit 0."""
    root, reg = _tree(tmp_path, _registry(version=2))
    (root / "backend/.ownership-guard-off").write_text("2026-10-10 정본 v2 대응 중\n둘째 줄\n", encoding="utf-8")
    code, out = _run(capsys, root, reg)
    assert code == 0
    assert "가드 꺼짐(backend/.ownership-guard-off)" in out
    assert "⚠ 가드 꺼짐 — 끈 날짜·사유는 그 파일 첫 줄\n2026-10-10 정본 v2 대응 중\n" in out


def _off_tree(tmp_path, monkeypatch, commit_day: date | None):
    """끄기 파일이 있는 트리 + 오늘(2026-10-13)·끄기 파일 커밋일을 밖에서 고정."""
    root, reg = _tree(tmp_path)
    (root / "backend/.ownership-guard-off").write_text("2026-09-01 정본 대응 중\n", encoding="utf-8")
    monkeypatch.setattr(audit_mod, "_today", lambda: date(2026, 10, 13))
    monkeypatch.setattr(audit_mod, "off_file_commit_date", lambda _root: commit_day)
    return root, reg


def test_off_stale_over_limit_is_red(tmp_path, capsys, monkeypatch):
    """끄기 파일이 14일 초과(15일) 묵었으면 🔴 + exit 1."""
    root, reg = _off_tree(tmp_path, monkeypatch, date(2026, 9, 28))
    code, out = _run(capsys, root, reg, "--off-stale-days", "14")
    assert code == 1
    assert "🔴 가드가 15일째 꺼져 있음(끈 날 2026-09-28) — 끄기 파일을 지우거나 사유를 새로 적어 다시 커밋" in out


def test_off_stale_within_limit_exits_zero(tmp_path, capsys, monkeypatch):
    """경계: 정확히 14일은 통과(초과가 아니다) — 비교를 >= 로 바꾸면 이 시험이 깨진다."""
    root, reg = _off_tree(tmp_path, monkeypatch, date(2026, 9, 29))
    code, out = _run(capsys, root, reg, "--off-stale-days", "14")
    assert code == 0, out
    assert "🔴" not in out


def test_off_stale_git_date_unknown_exits_zero(tmp_path, capsys, monkeypatch):
    """git 날짜를 못 얻으면(미커밋·git 없음) 경고만 찍고 exit 0."""
    root, reg = _off_tree(tmp_path, monkeypatch, None)
    code, out = _run(capsys, root, reg, "--off-stale-days", "14")
    assert code == 0, out
    assert "커밋 날짜를 못 구함" in out
    assert "🔴" not in out


def test_off_stale_without_flag_exits_zero(tmp_path, capsys, monkeypatch):
    """--off-stale-days 가 없으면 끄기 파일이 아무리 오래돼도 지금처럼 exit 0."""
    root, reg = _off_tree(tmp_path, monkeypatch, date(2025, 1, 1))
    code, out = _run(capsys, root, reg)
    assert code == 0, out
    assert "🔴" not in out


def test_off_file_commit_date_reads_real_git(tmp_path):
    """진짜 git: 커밋 날짜(GIT_COMMITTER_DATE 고정)를 읽고, 커밋 안 된 파일은 None."""
    env = {
        **os.environ,
        "GIT_COMMITTER_DATE": "2026-09-01T12:00:00+00:00",
        "GIT_AUTHOR_DATE": "2026-09-01T12:00:00+00:00",
    }

    def git(*a: str) -> None:
        subprocess.run(["git", "-C", str(tmp_path), *a], check=True, capture_output=True, env=env)

    git("init", "-q")
    off = tmp_path / "backend/.ownership-guard-off"
    off.parent.mkdir(parents=True)
    off.write_text("2026-09-01 사유\n", encoding="utf-8")
    assert off_file_commit_date(tmp_path) is None  # 아직 커밋 전
    git("add", "--", "backend/.ownership-guard-off")
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "off")
    assert off_file_commit_date(tmp_path) == date(2026, 9, 1)


def test_missing_registered_file_is_yellow(tmp_path, capsys):
    """정본에 등록됐으나 레포에 없는 파일은 🟡(통과)."""
    reg_dict = _registry()
    reg_dict["writers"]["2u"]["backend/gone.py"] = {"crawl_jobs": ["*"]}
    root, reg = _tree(tmp_path, reg_dict)
    code, out = _run(capsys, root, reg)
    assert code == 0
    assert "| 🟡 정본 | backend/gone.py:0 | - | writers.2u 에 등록됐으나 파일 없음 |" in out


# ── 보완(검사관 지적) — 같은 파일에 2u 전용 표 쓰기(db.add(CrawlJob(..)))가 섞여도 공유·미분양 표 쓰기를 잡는다 ──


def _red_for(capsys, tmp_path, rel: str, body: str) -> str:
    root, reg = _tree(tmp_path)
    _write(root, rel, body)
    code, out = _run(capsys, root, reg)
    assert code == 1, out
    return out


def test_g1a_any_receiver_add_and_delete(tmp_path, capsys):
    """받는 쪽 이름이 db 가 아니어도(sess.add · s.delete) 인자가 모델 생성·풀린 행이면 쓰기·삭제."""
    out = _red_for(capsys, tmp_path, "backend/crawler/w_a.py", """
        from db.models import Complex, CrawlJob


        def save(db, sess, no):
            db.add(CrawlJob(job_type="x"))
            sess.add(Complex(complex_no=no))
    """)
    assert "| 🔴 ① | backend/crawler/w_a.py:6 | complexes |" in out
    out = _red_for(capsys, tmp_path, "backend/crawler/w_a2.py", """
        from db.models import Article, CrawlJob


        def purge(db, s):
            db.add(CrawlJob(job_type="x"))
            for row in s.query(Article).all():
                s.delete(row)
    """)
    assert "| 🔴 ③ | backend/crawler/w_a2.py:7 | articles |" in out


def test_g1b_other_module_name_update_model(tmp_path, capsys):
    """sa.update(모델) — 앞 이름이 sa 여도 첫 인자가 모델이면 그 표 쓰기."""
    out = _red_for(capsys, tmp_path, "backend/crawler/w_b.py", """
        import sqlalchemy as sa
        from db.models import Complex, CrawlJob


        def save(db):
            db.add(CrawlJob(job_type="x"))
            db.execute(sa.update(Complex).values(address="a"))
    """)
    assert "| 🔴 ① | backend/crawler/w_b.py:7 | complexes |" in out


def test_g1c_imported_insert_alias(tmp_path, capsys):
    """from sqlalchemy.dialects.sqlite import insert as db_insert — 별명 호출도 insert 와 같다(2u 실제 꼴)."""
    out = _red_for(capsys, tmp_path, "backend/crawler/w_c.py", """
        from sqlalchemy.dialects.sqlite import insert as db_insert
        from db.mb_models import Apartment
        from db.models import CrawlJob


        def save(db):
            db.add(CrawlJob(job_type="x"))
            db.execute(db_insert(Apartment).values(name="a"))
    """)
    assert "| 🔴 ① | backend/crawler/w_c.py:8 | apartments |" in out


def test_g1d_table_chain(tmp_path, capsys):
    """모델.__table__.update() 사슬."""
    out = _red_for(capsys, tmp_path, "backend/crawler/w_d.py", """
        from db.models import Complex, CrawlJob


        def save(db):
            db.add(CrawlJob(job_type="x"))
            db.execute(Complex.__table__.update().values(address="a"))
    """)
    assert "| 🔴 ① | backend/crawler/w_d.py:6 | complexes |" in out


def test_g1e_setattr_on_resolved_row(tmp_path, capsys):
    """setattr(풀린 행 변수, …) 는 그 표 쓰기."""
    out = _red_for(capsys, tmp_path, "backend/crawler/w_e.py", """
        from db.mb_models import Infra
        from db.models import CrawlJob


        def run(db):
            db.add(CrawlJob(job_type="x"))
            for row in db.query(Infra).all():
                setattr(row, "crime_score", 1)
    """)
    assert "| 🔴 ① | backend/crawler/w_e.py:8 | infra |" in out


def test_g1f_concatenated_sql_in_text(tmp_path, capsys):
    """text('UPDATE ' + '표' + …) 이어 붙인 SQL 은 표 모름 쓰기 → 언급한 표가 미등록이면 🔴."""
    out = _red_for(capsys, tmp_path, "backend/crawler/w_f.py", """
        from sqlalchemy import text
        from db.models import CrawlJob


        def run(db):
            db.add(CrawlJob(job_type="x"))
            db.execute(text("UPDATE " + "apartments" + " SET x = 1"))
    """)
    assert "| 🔴 ① | backend/crawler/w_f.py:7 | apartments |" in out


def test_g2_sql_set_with_spaces_is_red(tmp_path, capsys):
    """등록 파일의 SQL 문자열 `SET corridor_type = :v`(공백) → 🔴 ② · WHERE 뒤 칸은 대입이 아니다."""
    root, reg = _tree(tmp_path)
    extra = (
        "\n\ndef extra(db, no):\n"
        '    db.execute(text("UPDATE complexes SET corridor_type = :v WHERE complex_no = :n"), {"v": "a", "n": no})\n'
    )
    _write(root, "backend/services/enricher.py", ENRICHER + extra)
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "| 🔴 ② | backend/services/enricher.py:11 | complexes | 미분양 칸 쓰기 — complexes.corridor_type" in out


def test_g2_setattr_dict_key_and_dict_call_are_red(tmp_path, capsys):
    """setattr(행, "칸", …) · {모델.칸: v} · dict(칸 = …) 도 ② 칸 키."""
    root, reg = _tree(tmp_path)
    for snippet in ('setattr(obj, "corridor_type", "a")', 'vals = {ComplexModel.corridor_type: "a"}', 'vals = dict(corridor_type = "a")'):
        _write(root, "backend/services/enricher.py", ENRICHER + f"\n\ndef extra(db, obj):\n    {snippet}\n")
        code, out = _run(capsys, root, reg)
        assert code == 1, snippet
        assert "| 🔴 ② | backend/services/enricher.py:11 | complexes | 미분양 칸 쓰기 — complexes.corridor_type" in out, snippet


def test_g3_migration_add_without_column_and_shared_add():
    """④ ADD(COLUMN 생략)도 칸 추가 · 공유 표 칸 추가도 🟡 · 제약 추가·2u 전용 표는 무관."""
    sql = (
        "ALTER TABLE apartments ADD y int;\n"
        "ALTER TABLE complexes ADD COLUMN z text;\n"
        "ALTER TABLE complexes ADD CONSTRAINT c UNIQUE (z);\n"
        "ALTER TABLE crawl_jobs ADD w int;\n"
    )
    found = [(f.level, f.table, f.line) for f in check_migration_sql("m.sql", sql, _registry())]
    assert found == [("yellow", "apartments", 1), ("yellow", "complexes", 2)]


def test_g4_registry_fetch_failure_says_rerun(tmp_path, capsys):
    """정본 받기 실패는 '재실행' 문구 — '형식이 바뀜' 이 아니다."""
    root, _ = _tree(tmp_path)
    code, out = _run(capsys, root, tmp_path / "no-such.json")
    assert code == 1
    assert FETCH_FAILED in out
    assert FORMAT_CHANGED not in out


def _fake_download(monkeypatch, answers):
    """창구 답을 차례로 준다(숫자 = HTTP 오류 코드, 예외 = 그대로 던짐, 글 = 정상). 쉰 초를 돌려준다."""
    waits, left = [], list(answers)

    def fake_urlopen(url, timeout):
        got = left.pop(0)
        if isinstance(got, Exception):
            raise got
        if isinstance(got, int):
            raise urllib.error.HTTPError(url, got, "오류", None, None)
        return io.BytesIO(got.encode("utf-8"))

    monkeypatch.setattr(audit_mod.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(audit_mod.time, "sleep", waits.append)
    return waits, left


@pytest.mark.parametrize(
    "first", [429, 500, 502, 503, TimeoutError("시간 초과"), urllib.error.URLError("끊김"), http.client.IncompleteRead(b"{")]
)
def test_registry_download_retries_temporary_failures(monkeypatch, first):
    """5xx·429·연결 실패·읽다가 끊김은 쉬었다 다시 받는다(세션 582 — 하루 두 번 503 으로 필수 검사가 빨강)."""
    waits, left = _fake_download(monkeypatch, [first, first, json.dumps(_registry())])
    assert audit_mod.load_registry(None)["version"] == 1
    assert waits == list(audit_mod.FETCH_WAITS) and left == []


@pytest.mark.parametrize("fail", [503, http.client.IncompleteRead(b"{")])
def test_registry_download_gives_up_after_last_try(monkeypatch, fail):
    """계속 실패하면 조용히 통과하지 않고 받기 실패로 끝난다 · 쉬는 시간은 워크플로 제한(5분)보다 훨씬 짧다."""
    assert sum(audit_mod.FETCH_WAITS) <= 30
    waits, left = _fake_download(monkeypatch, [fail, fail, fail, json.dumps(_registry())])
    with pytest.raises(audit_mod.RegistryFetchError):
        audit_mod.load_registry(None)
    assert waits == list(audit_mod.FETCH_WAITS) and len(left) == 1


def test_registry_download_does_not_retry_not_found(monkeypatch):
    """404 는 확정 답이라 쉬지 않고 바로 실패."""
    waits, left = _fake_download(monkeypatch, [404, json.dumps(_registry())])
    with pytest.raises(audit_mod.RegistryFetchError):
        audit_mod.load_registry(None)
    assert waits == [] and len(left) == 1


def test_g4_registry_shape_odd_owner_or_column_key_is_red(tmp_path, capsys):
    """owner 값·columns 키가 모르는 값이면 🔴 형식 바뀜 · 미분양 가드가 쓰는 orphan·clock 키는 통과."""
    reg_dict = _registry()
    reg_dict["tables"]["complexes"]["columns"]["orphan"] = ["has_pool"]
    reg_dict["tables"]["complexes"]["columns"]["clock"] = ["created_at"]
    root, reg = _tree(tmp_path, reg_dict)
    code, out = _run(capsys, root, reg)
    assert code == 0, out
    reg_dict["tables"]["complexes"]["owner"] = "someone"
    reg.write_text(json.dumps(reg_dict, ensure_ascii=False), encoding="utf-8")
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "tables[\"complexes\"].owner 가 모르는 값('someone')" in out and FORMAT_CHANGED in out
    reg_dict["tables"]["complexes"]["owner"] = "shared"
    reg_dict["tables"]["infra"]["columns"]["weird"] = []
    reg.write_text(json.dumps(reg_dict, ensure_ascii=False), encoding="utf-8")
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "tables[\"infra\"].columns 에 모르는 키(['weird'])" in out and FORMAT_CHANGED in out


def test_g4_model_table_missing_from_registry_is_yellow(tmp_path, capsys):
    """모델의 __tablename__ 이 정본 tables 에 없으면 🟡(통과)."""
    root, reg = _tree(tmp_path)
    _write(root, "backend/db/models.py", MODELS + '\n\nclass NewThing(Base):\n    __tablename__ = "new_things"\n')
    code, out = _run(capsys, root, reg)
    assert code == 0, out
    assert "| 🟡 정본 | backend/db/models.py:18 | new_things | 정본에 없는 표" in out


def test_g4_zero_scanned_files_is_red(tmp_path, capsys):
    """스캔한 파일이 0개(엉뚱한 --repo-root)면 조용히 통과하지 않는다."""
    _, reg = _tree(tmp_path)
    empty = tmp_path / "empty"
    empty.mkdir()
    code, out = _run(capsys, empty, reg)
    assert code == 1
    assert "스캔한 파일이 0개" in out


def test_negative_set_add_of_column_values_is_not_a_write(tmp_path, capsys):
    """음성 대조 — 미등록 파일이 Complex 행을 읽기만 하고 집합에 칸 값을 모은 뒤 CrawlJob 만 쓰면 🔴 0.

    `ids.add(c.complex_no)` 는 행 쓰기가 아니다 — '.add( 는 무엇이든 쓰기' 로 넓히면 이 시험이 깨진다.
    """
    root, reg = _tree(tmp_path)
    _write(root, "backend/crawler/collect_ids.py", """
        from db.models import Complex, CrawlJob


        def run(db):
            ids = set()
            names = set()
            for c in db.query(Complex).all():
                ids.add(c.complex_no)
                names.add(c.complex_name)
            db.add(CrawlJob(job_type="x", total_items=len(ids)))
    """)
    code, out = _run(capsys, root, reg)
    assert code == 0, out
    assert "collect_ids.py" not in out


# ── 우리 이름 옛 값 "2u" · 새 값 "그집얼마" (세션 592) — 미분양이 정본의 이름을 바꾸는 동안 둘 다 받는다 ──


def _renamed(reg: dict, ours: str) -> dict:
    """정본의 우리 이름(열쇠·값)을 전부 `ours` 로 바꾼 사본."""
    return json.loads(json.dumps(reg, ensure_ascii=False).replace('"2u"', f'"{ours}"'))


@pytest.mark.parametrize("ours", ["2u", "그집얼마"])
def test_our_name_old_and_new_registry_pass_the_same(tmp_path, capsys, ours):
    """등록된 파일만 있는 레포는 옛 정본·새 정본 모두 🔴 0 · 🟡 0 (writers·delete_allowed 를 그 이름으로 읽는다)."""
    reg_dict = _renamed(_registry(), ours)
    reg_dict["sources"] = {"2u-public": "일부만 같은 글자 — 우리 이름으로 치지 않는다"}
    root, reg = _tree(tmp_path, reg_dict)
    code, out = _run(capsys, root, reg)
    assert code == 0, out
    assert "🔴 0 · 🟡 0 · 스캔 5파일" in out


@pytest.mark.parametrize("ours", ["2u", "그집얼마"])
def test_our_name_old_and_new_registry_catch_the_same(tmp_path, capsys, ours):
    """어긴 코드도 옛 정본·새 정본에서 ①·②·③·정본(파일 없음)이 똑같이 나오고, 안내 글은 그 정본의 이름을 찍는다."""
    reg_dict = _renamed(_registry(), ours)
    reg_dict["writers"][ours]["backend/crawler/cols.py"] = {"complexes": ["address"]}
    reg_dict["writers"][ours]["backend/gone.py"] = {"crawl_jobs": ["*"]}
    reg_dict["delete_allowed"][ours]["backend/gone2.py"] = ["articles"]
    root, reg = _tree(tmp_path, reg_dict)
    _write(root, "backend/crawler/new_writer.py", """
        from db.models import Complex


        def save(db, no):
            db.add(Complex(complex_no=no))
    """)
    _write(root, "backend/crawler/cols.py", """
        from db.models import Complex


        def save(db, no):
            db.query(Complex).filter(Complex.complex_no == no).update({"corridor_type": "a"})
    """)
    _write(root, "backend/crawler/purge.py", """
        from db.models import Article


        def purge(db):
            db.query(Article).delete()
    """)
    code, out = _run(capsys, root, reg)
    assert code == 1
    rows = [ln for ln in out.splitlines() if ln.startswith(("| 🔴", "| 🟡"))]
    assert [ln.split(" | ")[:3] for ln in rows] == [
        ["| 🔴 ②", "backend/crawler/cols.py:5", "complexes"],
        ["| 🔴 ①", "backend/crawler/new_writer.py:5", "complexes"],
        ["| 🔴 ①", "backend/crawler/purge.py:5", "articles"],
        ["| 🔴 ③", "backend/crawler/purge.py:5", "articles"],
        ["| 🟡 정본", "backend/gone.py:0", "-"],
        ["| 🟡 정본", "backend/gone2.py:0", "-"],
    ]
    assert f'정본 writers.{ours}["backend/crawler/new_writer.py"]["complexes"]' in out
    assert f'delete_allowed.{ours}["backend/crawler/purge.py"] 에 articles 없음' in out
    assert f"writers.{ours} 에 등록됐으나 파일 없음" in out
    assert f"delete_allowed.{ours} 에 등록됐으나 파일 없음" in out


def _rename_key(d: dict) -> None:
    d["그집얼마"] = d.pop("2u")


# 자리마다 그 한 곳만 새 이름으로 바꾼다 — (사유에 찍혀야 할 자리, 바꾸는 법)
MIXED = {
    "owner": ("tables.crawl_jobs.owner", lambda r: r["tables"]["crawl_jobs"].update(owner="그집얼마")),
    "readers": ("tables.apartments.readers", lambda r: r["tables"]["apartments"].update(readers=["그집얼마"])),
    "writers": ("writers.그집얼마", lambda r: _rename_key(r["writers"])),
    "delete_allowed": ("delete_allowed.그집얼마", lambda r: _rename_key(r["delete_allowed"])),
    "columns": ("tables.infra.columns.그집얼마", lambda r: _rename_key(r["tables"]["infra"]["columns"])),
    "views.readers": ("views.v.readers", lambda r: r.update(views={"v": {"readers": ["mibunyang", "그집얼마"]}})),
    "row_create": ("tables.infra.row_create", lambda r: r["tables"]["infra"].update(row_create=["그집얼마"])),
    "row_lifecycle": ("tables.infra.row_lifecycle.그집얼마", lambda r: r["tables"]["infra"].update(row_lifecycle={"그집얼마": "x"})),
    "repos": ("repos.그집얼마", lambda r: r.update(repos={"그집얼마": "o/r"})),
}


@pytest.mark.parametrize("spot", list(MIXED))
def test_our_name_half_renamed_registry_is_red(tmp_path, capsys, spot):
    """한 자리만 새 이름인 반쯤 바뀐 정본은 어느 자리든 🔴 — 사유에 두 이름과 그 자리가 찍힌다."""
    place, change = MIXED[spot]
    reg_dict = _registry()
    change(reg_dict)
    root, reg = _tree(tmp_path, reg_dict)
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "우리 이름이 두 가지로 섞여 있음" in out and FORMAT_CHANGED in out
    assert '"2u" ' in out and f'"그집얼마" 1곳({place})' in out


def test_our_name_missing_from_registry_is_red(tmp_path, capsys):
    """우리 이름이 하나도 없거나, 다른 자리엔 있는데 writers 에만 없으면 🔴(조용히 통과 금지)."""
    root, reg = _tree(tmp_path, _renamed(_registry(), "someone"))
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "tables 또는 writers.2u(새 이름 그집얼마) 가 없음" in out and FORMAT_CHANGED in out
    reg_dict = _renamed(_registry(), "그집얼마")
    del reg_dict["writers"]["그집얼마"]
    reg.write_text(json.dumps(reg_dict, ensure_ascii=False), encoding="utf-8")
    code, out = _run(capsys, root, reg)
    assert code == 1
    assert "tables 또는 writers.그집얼마 가 없음" in out and FORMAT_CHANGED in out
