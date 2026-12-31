"""정부 공시가격 파일을 우리 단지에 짝지어 complex_official_prices 에 넣는다 — 해마다 한 번, 본체에서 손으로 (세션 600).

받는 곳 = https://www.data.go.kr/data/3073746/fileData.do (로그인 없음 · 해마다 10~11월). zip 을 풀어 「…정보(2026).csv」 의
경로를 넘긴다. 새 해 파일이면 먼저 crawler/official_price_file.py 의 KNOWN_FILES 에 포털 설명의 건수·해시를 한 줄 더한다.

사용 (backend 폴더에서)
    python scripts/load_official_price_file.py <csv>                             # 세기만 — 아무것도 안 쓴다
    python scripts/load_official_price_file.py <csv> --apply                     # 저장
    python scripts/load_official_price_file.py <csv> [--apply] --delete-uncovered  # 파일로 안 덮이는 그해 옛 줄 목록(--apply 면 지움)
    옵션: --year 2026 (KNOWN_FILES 의 해 · 기본 = 가장 새 해)
끝 코드: 0 = 됨 · 1 = 파일이 다르거나 저장 실패(전부 되돌림) · 3 = 지금 표의 단지 가운데 이번에도 붙은 단지가 95% 미만이라 안 씀

운영 순서 (세기만 돌려 숫자를 본 뒤)
    ① 저장 전에 표를 백업한다: pg_dump -t complex_official_prices (코드를 되돌려도 자료는 백업으로만 돌아온다)
    ② 「짝이 바뀐 단지」가 있으면 --apply --delete-uncovered 를 한 번에 돌린다(--apply 만 하면 남의 단지 옛 줄이 섞여 보인다)
       그 전에 --apply 없이 --delete-uncovered 만 붙여 지울 줄 목록을 본다 — 이번에 못 붙은 단지는 그해 공시가격이 통째로 사라진다
    ③ 저장 뒤 화면 저장본 날짜(frontend/src/lib/server/public-summary.ts 의 DATA_EDITION)를 올려 배포한다

--apply 때: 03:50~04:10(표 정리) 피하기 · 저장하는 동안 맥 `run.sh --update` 금지
(맥 서버는 켜질 때 5분 넘게 running 인 일을 취소로 적는다).

짝짓기는 service_official_price 의 함수를 그대로 부른다 — 이름 1차 → 이름 2차 → 저장 번호.
"""

import argparse
import logging
import sys
from collections import Counter, defaultdict
from collections.abc import Iterable
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

MIN_KEEP_RATIO = 0.95   # 지금 저장된 단지 가운데 이번에도 붙은 단지가 이 비율보다 적으면 쓰지 않는다
CHUNK = 500             # 한 문장에 담는 줄 수 — 한 줄씩이면 14만 번 왕복한다
CONFLICT_KEY = ["complex_no", "stdr_year", "prvuse_ar"]


def _index_by_name(dong_groups: dict[str, dict]) -> dict[str, list[tuple[str, dict]]]:
    """{단지코드: 묶음} → 짝짓기 함수가 받는 {정규화 이름: [(단지코드, 묶음)]}."""
    from crawler.service_official_price import normalize_complex_name

    index: dict[str, list[tuple[str, dict]]] = {}
    for code, group in dong_groups.items():
        index.setdefault(normalize_complex_name(group["name"]), []).append((code, group))
    return index


def match_complexes(
    targets: Iterable, groups: dict[str, dict[str, dict]], stored_codes: dict[str, str], year: str
) -> tuple[dict[str, tuple[str, dict]], Counter]:
    """우리 단지 ↔ 파일 단지. 반환: ({단지번호: (단지코드, 묶음)}, 길마다 붙은 단지 수). DB 를 안 건드린다."""
    from crawler import service_official_price as sop
    from crawler.cortar_legacy import to_vworld_cortar

    picked: dict[str, tuple[str, dict]] = {}
    ways: Counter = Counter()

    def keep(_db, complex_no: str, _year: str, code: str, group: dict) -> int:
        if group["areas"]:
            picked[complex_no] = (code, group)
        return len(group["areas"])

    def run(rows: list, dong_groups: dict[str, dict], place: str) -> None:
        index = _index_by_name(dong_groups)
        claimed: set[str] = set()
        for way, matcher in (
            ("이름 1차", lambda t: sop.match_complex_group(
                t.complex_name, t.total_household_count, index)),
            ("이름 2차", lambda t: sop.match_complex_group_secondary(
                t.complex_name, t.total_household_count, index, claimed)),
        ):
            # 이름이 비슷한 두 단지가 파일의 한 단지를 다투면 먼저 본 쪽이 가져간다. DB 가 주는 순서는 정해져 있지 않으니
            # 세대수가 그 파일 단지의 호수에 가까운 쪽부터, 같으면 지금 짝이 있는 쪽부터 본다(예: 부천중동역푸르지오
            # 1,001세대와 송내역푸르지오센트비엔 1,045세대가 1,001호짜리 「푸르지오」를 다툰다).
            def gap(target, matcher=matcher):
                hit = matcher(target)
                return (abs(len(hit[1]["ho_keys"]) - target.total_household_count) if hit else 0,
                        target.complex_no not in stored_codes, target.complex_no)

            left = []
            for target in sorted(rows, key=gap):
                hit = matcher(target)
                if hit is None:
                    left.append(target)
                elif keep(None, target.complex_no, year, *hit):
                    claimed.add(hit[0])
                    ways[f"{place} {way}"] += 1
            rows = left
        linked, *_ = sop._link_by_stored_codes(
            None, rows, year, index, claimed, stored_codes, save=keep)
        ways[f"{place} 저장 번호"] += len(linked)

    by_dong: dict[str, list] = defaultdict(list)
    for target in targets:
        by_dong[target.cortar_no].append(target)
    dongs = sorted(by_dong)

    for dong in dongs:
        run(by_dong[dong], groups.get(to_vworld_cortar(dong), {}), "같은 동")

    # 읍·면 번호로 적힌 단지는 그 읍·면의 리를 전부 본다(번역한 번호 앞 8자리가 같은 것).
    # RI_CODE_MAP 으로 하면 526단지를 놓친다(2026 파일 실측).
    by_prefix: dict[str, list[str]] = defaultdict(list)
    for file_dong in groups:
        by_prefix[file_dong[:8]].append(file_dong)
    for dong in dongs:
        file_dong = to_vworld_cortar(dong)
        if not file_dong.endswith("00"):
            continue
        for ri in sorted(by_prefix[file_dong[:8]]):
            if ri != file_dong:
                run([t for t in by_dong[dong] if t.complex_no not in picked], groups[ri], "리")

    # 그래도 못 찾으면 저장 번호로 전국에서 — 파일에 하나뿐이고 아무도 안 가져간 번호만, 세대수 문은 그대로.
    nationwide: dict[str, list[dict]] = defaultdict(list)
    for dong_groups in groups.values():
        for code, group in dong_groups.items():
            nationwide[code].append(group)
    used = {code for code, _ in picked.values()}
    for dong in dongs:
        for target in by_dong[dong]:
            code = stored_codes.get(target.complex_no)
            if target.complex_no in picked or not code or code in used or len(nationwide[code]) != 1:
                continue
            group = nationwide[code][0]
            if sop._household_gate_ok(len(group["ho_keys"]), target.total_household_count) and keep(
                    None, target.complex_no, year, code, group):
                used.add(code)
                ways["전국 저장 번호"] += 1
    return picked, ways


def _bulk_upsert(db, values: list[dict]) -> None:
    """여러 줄을 한 문장으로 덮어쓰기 — services.upsert._do_upsert 와 같은 꼴의 여러 줄 판."""
    from db.models import ComplexOfficialPrice

    if db.bind.dialect.name == "sqlite":
        from sqlalchemy.dialects.sqlite import insert
    else:
        from sqlalchemy.dialects.postgresql import insert
    stmt = insert(ComplexOfficialPrice).values(values)
    db.execute(stmt.on_conflict_do_update(
        index_elements=CONFLICT_KEY,
        set_={c: stmt.excluded[c] for c in values[0] if c not in CONFLICT_KEY},
    ))


def _save(db, spec, new_rows: dict, picked: dict, delete_ids: list[int]) -> None:
    """저장과 지우기를 한 트랜잭션으로 — 도중에 멈추면 전부 되돌리고 일감 줄만 실패로 닫는다."""
    from crawler.env_common import _complete_job, _fail_job, _record_job
    from db.models import ComplexOfficialPrice
    from utils import utcnow

    # scheduler_job_id 는 예전 예약 잡과 같은 값 — 관리자 카드의 「마지막 실행」이 이어진다.
    job = _record_job(db, "official_price", "official_price")
    try:
        job.target_id = spec.target_id
        now = utcnow()
        values = [
            {
                "complex_no": complex_no,
                "stdr_year": spec.year,
                "prvuse_ar": area,
                "price_median": price,
                "ho_count": ho_count,
                "aphus_code": picked[complex_no][0],
                "aphus_nm": picked[complex_no][1]["name"],
                "collected_at": now,
            }
            for (complex_no, area), (price, ho_count) in new_rows.items()
        ]
        for start in range(0, len(values), CHUNK):
            _bulk_upsert(db, values[start:start + CHUNK])
        for start in range(0, len(delete_ids), CHUNK):
            db.query(ComplexOfficialPrice).filter(
                ComplexOfficialPrice.id.in_(delete_ids[start:start + CHUNK])
            ).delete(synchronize_session=False)
        _complete_job(db, job, len(picked), 0)
    except BaseException:  # Ctrl+C 로 멈춰도 일감 줄이 running 으로 남지 않게
        # 이 글은 관리자 화면·알림에 그대로 나온다 — 영어 오류 이름을 붙이면 「처음 보는 문제」로 바뀐다(이름은 main 이 stderr 에).
        _fail_job(db, job, "정부 공시가격 파일을 저장하다 멈춤 — 전부 되돌림")
        raise


def _changed_links(picked: dict, old_rows: dict, stored_codes: dict[str, str]) -> list[tuple[str, str, str, list]]:
    """저장된 정부 단지 번호와 이번 번호가 다른 단지 — [(단지번호, 옛 번호, 새 번호, 옛 번호로 적힌 그해 줄)].

    그해 줄에 적힌 번호를 먼저 본다 — stored_codes 는 번호가 섞인 단지(지우기 없이 저장한 뒤)를 뺀다.
    """
    by_complex: dict[str, list] = defaultdict(list)
    for (complex_no, _), row in old_rows.items():
        if (row.aphus_code or "").strip():
            by_complex[complex_no].append(row)
    changed = []
    for complex_no, (code, _) in sorted(picked.items()):
        rows = by_complex[complex_no]
        old = {row.aphus_code.strip() for row in rows} or {stored_codes.get(complex_no, code)}
        if old - {code}:
            changed.append((complex_no, "·".join(sorted(old - {code})), code,
                            [row for row in rows if row.aphus_code.strip() != code]))
    return changed


def run(db, spec, groups: dict, *, apply: bool, delete_uncovered: bool) -> int:
    """짝짓고 숫자를 찍는다. apply 일 때만 쓴다. 반환 = 끝 코드."""
    from crawler.service_official_price import TARGET_TYPE_CODES, _load_stored_aphus_codes
    from db.models import Complex
    from db.models import ComplexOfficialPrice as Price

    targets = db.query(
        Complex.complex_no, Complex.complex_name, Complex.cortar_no, Complex.total_household_count,
    ).filter(
        Complex.real_estate_type_code.in_(TARGET_TYPE_CODES), Complex.cortar_no.isnot(None),
    ).all()
    stored_complexes = {no for (no,) in db.query(Price.complex_no).distinct()}
    old_rows = {
        (row.complex_no, row.prvuse_ar): row
        for row in db.query(
            Price.id, Price.complex_no, Price.prvuse_ar, Price.price_median, Price.ho_count,
            Price.aphus_code,
        ).filter(Price.stdr_year == spec.year)
    }

    stored_codes = _load_stored_aphus_codes(db)
    db.rollback()   # 짝짓기가 1~2분 걸린다 — 그동안 읽기 트랜잭션을 열어 두지 않는다

    picked, ways = match_complexes(targets, groups, stored_codes, spec.year)
    new_rows = {
        (complex_no, area): (price, ho_count)
        for complex_no, (_, group) in picked.items()
        for area, price, ho_count in group["areas"]
    }
    lost = sorted(stored_complexes - picked.keys())
    both = new_rows.keys() & old_rows.keys()
    uncovered = [old_rows[key] for key in sorted(old_rows.keys() - new_rows.keys())]
    holders = Counter(code for code, _ in picked.values())

    print(f"대상 단지 {len(targets):,} · 짝 단지 {len(picked):,} · 줄 {len(new_rows):,}")
    print("  길마다: " + " · ".join(f"{way} {count:,}" for way, count in ways.items()))
    print(f"  파일의 한 단지를 우리 단지 여럿이 쥔 것 {sum(n > 1 for n in holders.values()):,}")
    print(f"지금 저장된 단지 {len(stored_complexes):,} · 새로 붙는 단지 {len(picked.keys() - stored_complexes):,}"
          f" · 못 붙는 단지 {len(lost):,}")
    names = {t.complex_no: t.complex_name for t in targets}
    for complex_no in lost:
        print(f"  못 붙음: {complex_no} {names.get(complex_no, '(대상 밖)')}")
    print(f"{spec.year}년 줄: 지금 {len(old_rows):,} · 값이 다른 줄 "
          f"{sum(new_rows[k][0] != old_rows[k].price_median for k in both):,}"
          f" · 호수만 다른 줄 "
          f"{sum(new_rows[k][0] == old_rows[k].price_median and new_rows[k][1] != old_rows[k].ho_count for k in both):,}"
          f" · 새 줄 {len(new_rows.keys() - old_rows.keys()):,} · 파일로 안 덮이는 옛 줄 {len(uncovered):,}")
    changed = _changed_links(picked, old_rows, stored_codes)
    print(f"짝이 바뀐 단지 {len(changed):,}")
    for complex_no, old_code, new_code, rows in changed:
        print(f"  짝 바뀜: {complex_no} {names[complex_no]} · {old_code} → {new_code} · {spec.year}년 옛 줄 {len(rows):,}")
    leftover = sum((row.complex_no, row.prvuse_ar) not in new_rows for *_, rows in changed for row in rows)
    if leftover:
        print(f"  이 단지들의 옛 줄 {leftover:,}개는 --delete-uncovered 없이는 남아 남의 단지 값이 섞여 보입니다.")
    if delete_uncovered:
        for row in uncovered:
            print(f"  안 덮임: {row.complex_no} {names.get(row.complex_no, '(대상 밖)')} "
                  f"{row.prvuse_ar}㎡ {row.price_median:,}원")

    kept = len(picked.keys() & stored_complexes)   # 짝 수만 세면 다른 단지로 싹 바뀌어도 지나간다
    if not picked or kept < len(stored_complexes) * MIN_KEEP_RATIO:
        print(f"멈춤 — 지금 저장된 단지 {len(stored_complexes):,} 가운데 이번에도 붙은 단지가 {kept:,}곳이라 "
              f"{MIN_KEEP_RATIO:.0%} 에 못 미칩니다. 쓰지 않았습니다.")
        return 3
    if not apply:
        print("세기만 했습니다(쓰기 0). 저장하려면 --apply")
        return 0

    _save(db, spec, new_rows, picked, [row.id for row in uncovered] if delete_uncovered else [])
    print(f"저장 끝 — {len(new_rows):,}줄 · 지운 옛 줄 {len(uncovered) if delete_uncovered else 0:,}")
    return 0


def main(argv: list[str] | None = None) -> int:
    from crawler.official_price_file import KNOWN_FILES, FileCheckError, read_file_groups

    parser = argparse.ArgumentParser(description="정부 공시가격 파일 → complex_official_prices (기본 = 세기만)")
    parser.add_argument("csv_path", type=Path)
    parser.add_argument("--year", choices=sorted(KNOWN_FILES), default=max(KNOWN_FILES))
    parser.add_argument("--apply", action="store_true", help="실제로 저장")
    parser.add_argument("--delete-uncovered", action="store_true",
                        help="파일로 안 덮이는 그해 옛 줄 목록(--apply 와 함께면 지움)")
    args = parser.parse_args(argv)
    spec = KNOWN_FILES[args.year]

    try:
        groups = read_file_groups(args.csv_path, spec)   # 몇 분 걸린다 — DB 는 다 읽은 뒤에 연다
        print(f"파일 확인 끝 — {spec.rows:,}줄 · 법정동 {len(groups):,} · "
              f"단지 {sum(map(len, groups.values())):,}")
        from db.database import SessionLocal

        with SessionLocal() as db:
            return run(db, spec, groups, apply=args.apply, delete_uncovered=args.delete_uncovered)
    except FileCheckError as exc:
        print(f"멈춤 — {exc}")
    except Exception as exc:   # 접속 오류 원문에는 DB 주소가 들어 있을 수 있어 종류 이름만 찍는다
        print(f"멈춤 — {type(exc).__name__}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    from dotenv import load_dotenv

    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    logging.disable(logging.CRITICAL)   # 저장 실패 때 다른 모듈이 접속 오류 원문을 로그로 찍지 않게
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
    sys.exit(main())
