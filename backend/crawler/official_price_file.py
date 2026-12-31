"""정부 공시가격 파일(공공데이터포털 3073746) 읽기 — 법정동 > 단지코드별로 묶는다 (세션 600).

파일 = 공동주택(아파트·연립·다세대) **호별** 공시가격 CSV 하나(2026년 15,851,336줄 · 3.5GB) · 해마다 10~11월 등록 ·
「이용허락범위 제한 없음」. 파일의 「단지코드」가 우리 aphus_code 와 같은 번호다.

두 번 흘려 읽는다(통째로 메모리에 올리지 않는다):
  1. 머리줄·줄 수·SHA-256 을 포털이 발표한 값과 맞대고, 두 토막으로 떨어져 나오는 법정동을 찾는다.
  2. 법정동마다 묶는다. 토막 난 법정동은 끝까지 모은 뒤 묶는다.
하나라도 어긋나면 FileCheckError — 반쯤 받은 파일이나 칸이 바뀐 파일로 값을 만들지 않는다.
"""

import csv
import hashlib
import itertools
from collections.abc import Iterator
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path

from crawler.service_official_price import (
    TARGET_STDR_MT,
    _group_by_aphus,
    aggregate_area_medians,
)

DATASET_ID = "3073746"

HEADER = [
    "기준연도", "기준월", "법정동코드", "도로명주소", "시도", "시군구", "읍면", "동리",
    "특수지코드", "본번", "부번", "특수지명", "단지명", "동명", "호명", "전용면적",
    "공시가격", "단지코드", "동코드", "호코드", "건축물대장PK",
]
_YEAR, _MONTH, _DONG_CODE = 0, 1, 2
_NAME, _BUILDING, _HO, _AREA, _PRICE, _APHUS = 12, 13, 14, 15, 16, 17


@dataclass(frozen=True)
class PriceFile:
    """포털이 발표한 그해 파일의 값 — 새 파일이 나오면 설명 글의 건수·해시를 KNOWN_FILES 에 한 줄 더한다."""

    year: str
    base_date: str
    rows: int     # 머리줄을 뺀 줄 수
    sha256: str   # zip 이 아니라 푼 CSV 의 해시

    @property
    def target_id(self) -> str:
        """crawl_jobs.target_id 에 남기는 출처 표시."""
        return f"file:{DATASET_ID}:{self.base_date}"


KNOWN_FILES = {
    "2026": PriceFile(
        year="2026",
        base_date="20260101",
        rows=15_851_336,
        sha256="BBDFE3E103AA1C439F987F8B2E63B52F43E14E328CB4D4AA62DAECF11BDD27DA",
    ),
}


class FileCheckError(Exception):
    """파일이 발표값·약속한 꼴과 다르다 — 쓰지 않는다."""


@lru_cache(maxsize=None)
def round_area(raw: str) -> str | None:
    """전용면적 → 소수 둘째 자리 글자. 84.985 → "84.99"(5 는 올림).

    파일은 소수 넷째 자리까지 있고 저장분은 올림으로 만든 두 자리다. _to_area 의 기본(짝수 쪽)에 맡기면
    84.98 이 되어 같은 평형이 다른 줄로 쌓인다(2026 파일 실측 2,316줄).
    """
    try:
        return str(Decimal(raw.strip()).quantize(Decimal("0.01"), ROUND_HALF_UP))
    except InvalidOperation:
        return None


def _verify_and_find_split_dongs(path: Path, spec: PriceFile) -> set[str]:
    """머리줄·줄 수·해시를 맞대고, 떨어진 두 자리 이상에 나오는 법정동 번호를 돌려준다."""
    digest = hashlib.sha256()
    rows = 0
    seen: set[bytes] = set()
    split: set[bytes] = set()
    current = None
    with open(path, "rb") as f:
        head = f.readline()
        digest.update(head)
        try:
            columns = next(csv.reader([head.decode("utf-8")]), [])
        except UnicodeDecodeError:
            columns = []
        if columns != HEADER:
            raise FileCheckError(f"머리줄이 약속한 {len(HEADER)}칸과 다릅니다(읽은 칸 {len(columns)})")
        for line in f:
            digest.update(line)
            rows += 1
            dong = line.split(b",", _DONG_CODE + 1)[_DONG_CODE:_DONG_CODE + 1]
            if dong != current:
                current = dong
                key = dong[0] if dong else b""
                if key in seen:
                    split.add(key)
                seen.add(key)
    if rows != spec.rows:
        raise FileCheckError(f"줄 수가 발표값과 다릅니다: {rows:,} (발표 {spec.rows:,})")
    if digest.hexdigest().upper() != spec.sha256.upper():
        raise FileCheckError("SHA-256 이 발표값과 다릅니다")
    return {key.decode("ascii").strip('"') for key in split}


def _iter_rows(path: Path, spec: PriceFile) -> Iterator[tuple[str, dict]]:
    """(법정동 번호, 공시 행) — 행의 칸 이름은 service_official_price 의 묶기 함수가 읽는 이름이다."""
    with open(path, encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        next(reader)
        for number, row in enumerate(reader, start=2):
            if len(row) != len(HEADER):
                raise FileCheckError(f"{number:,}번째 줄의 칸 수가 {len(row)}개입니다")
            if row[_YEAR] != spec.year or row[_MONTH] != TARGET_STDR_MT:
                raise FileCheckError(
                    f"{number:,}번째 줄의 기준이 {row[_YEAR]}/{row[_MONTH]} 입니다"
                    f"(기대 {spec.year}/{TARGET_STDR_MT})"
                )
            yield row[_DONG_CODE], {
                "stdrMt": row[_MONTH],
                "aphusCode": row[_APHUS],
                "aphusNm": row[_NAME],
                "dongNm": row[_BUILDING],
                "hoNm": row[_HO],
                "prvuseAr": round_area(row[_AREA]),
                "pblntfPc": row[_PRICE],
            }


def _summarize(rows: list[dict]) -> dict[str, dict]:
    """한 법정동의 호별 행 → {단지코드: {name, ho_keys, areas}}.

    겹친 호 없애기·중위값·호수는 aggregate_area_medians 가 그대로 셈한다. ho_keys 는 짝짓기의 세대수 문이
    len() 만 보므로 호 이름 대신 개수만 담은 range 로 줄인다(전국 1,585만 호의 이름을 들고 있지 않게).
    """
    return {
        code: {
            "name": group["name"],
            "ho_keys": range(len(group["ho_keys"])),
            "areas": aggregate_area_medians(group["rows"]),
        }
        for code, group in _group_by_aphus(rows).items()
    }


def read_file_groups(csv_path: str | Path, spec: PriceFile) -> dict[str, dict[str, dict]]:
    """CSV → {법정동 번호: {단지코드: {"name", "ho_keys", "areas": [(면적, 중위값, 호수), …]}}}."""
    path = Path(csv_path)
    split = _verify_and_find_split_dongs(path, spec)
    result: dict[str, dict[str, dict]] = {}
    held: dict[str, list[dict]] = {dong: [] for dong in split}
    for dong, pairs in itertools.groupby(_iter_rows(path, spec), key=lambda pair: pair[0]):
        rows = [row for _, row in pairs]
        if dong in held:
            held[dong].extend(rows)
        else:
            result[dong] = _summarize(rows)
    for dong, rows in held.items():
        result[dong] = _summarize(rows)
    return result
