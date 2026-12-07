"""어린이집 창구(CPMS cpmsapi030) 짝 코드 확인 — 짝 표의 두 코드를 한 번씩 불러 줄 수를 찍는다 (세션 542 · B55).

왜: 코드표(`data/sigungu_codes.json`)는 옛 시군구 코드인데 창구는 바뀐 시군구를 새 코드(또는 바뀌기 전
    코드)로만 돌려준다 — 옛 코드로 물으면 조용히 0건. 수집기는 `crawler/childcare_api.py`
    `CHILDCARE_ALT_CODES` 의 짝을 같이 불러 합친다. 이 스크립트는 그 표의 짝이 실제로 값을 주는지
    (특히 미실측인 전북 12곳·서귀포) 한 번에 본다.

예상 호출 수 = 1 + 짝 45곳 × 2 + 새 구 4 + 2 + 2 = **99콜**(대조 강남 11680 1 · 짝마다 원래 코드와 짝 코드 1씩 ·
    인천 새 구 4곳(`NEW_SIGUNGU_CODES` — 세션 548) 1씩 ·
    짝 모르는 계룡 44250·증평 43745 지금 코드 1씩 · 제주 옛 북제주군 49710·남제주군 49730 1씩).
    429·네트워크 재시도가 붙으면 조금 더(한 코드 최대 3).
    하루 1,000콜을 미분양과 나눠 쓴다 — 04:30 에 미분양이 남은 몫을 다 쓰므로 00:05~04:15 에만 돈다.

쓰는 법:
    합치기 전(워크트리 파일을 운영 폴더 backend 에서 runpy 로 — 워크트리엔 .env 가 없어 열쇠가 안 읽힌다):
    ( cd /d/naver-estate-web/backend && PYTHONUTF8=1 python -c "import db.database, runpy; runpy.run_path(r'D:/naver-estate-web/.claude/worktrees/s542-b55/backend/scripts/probe_childcare_codes.py', run_name='__main__')" )
    합친 뒤(운영 폴더 backend 에서):
    ( cd /d/naver-estate-web/backend && PYTHONUTF8=1 python scripts/probe_childcare_codes.py )

종료 코드: 0 = 끝까지 · 1 = 치명 오류(쿼터·열쇠 — 그 자리에서 멈춤) · 2 = 시간 창 밖(호출 0) ·
    3 = 열쇠가 안 읽힘(호출 0 · 값은 찍지 않는다).
⚠ 창구가 재시도 끝에 실패해도 수집기와 같은 길(`_call_api`)이라 0 으로 보인다 — 0 이 나온 줄은 한 번 더 본다.
"""
import datetime
import logging
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import db.database  # noqa: E402,F401 — 서버와 같은 길로 .env 를 불러온다(없으면 열쇠 미설정으로 전부 건너뜀)
from crawler.childcare_api import (  # noqa: E402
    CHILDCARE_ALT_CODES,
    NEW_SIGUNGU_CODES,
    ChildcareAPI,
    ChildcareAPIError,
    _load_sigungu_map,
)

CONTROL = [("대조: 서울 강남구(정상이어야 함)", "11680")]
NO_PAIR = [("충남 계룡시 지금(짝 모름)", "44250"), ("충북 증평군 지금(짝 모름)", "43745")]
JEJU_OLD = [("제주 옛 북제주군", "49710"), ("제주 옛 남제주군", "49730")]


def build_probes() -> list[tuple[str, str]]:
    """(설명, 코드) 목록 — 대조 1 + 짝마다 원래·짝 2 + 코드표에 없는 새 구 + 짝 모르는 곳 2 + 제주 옛 코드 2"""
    names = {code: f"{region} {gu}" for region, m in _load_sigungu_map().items() for gu, code in m.items()}
    probes = list(CONTROL)
    for code, alt in CHILDCARE_ALT_CODES.items():
        name = names.get(code, code)
        probes += [(f"{name} 코드표", code), (f"{name} 짝", alt)]
    # 코드표에 없는 새 시군구(인천 2026-07 개편) — 창구가 다시 바뀌어도 알아채게 같이 부른다
    probes += [(f"{region} {gu} 새 구", code) for (region, gu), code in NEW_SIGUNGU_CODES.items()]
    return probes + NO_PAIR + JEJU_OLD


def _has_xy(r: dict) -> bool:
    return bool((r.get("la") or "").strip() and (r.get("lo") or "").strip())


_ADDR_FIRST = {"craddr": 0, "sigunname": 1}


def _addr_keys(item: dict) -> list[str]:
    """이름(소문자로 바꿔)에 addr 또는 sigun 이 든 칸 — craddr → sigunname → 나머지(응답 순서)"""
    keys = [k for k in item if "addr" in k.lower() or "sigun" in k.lower()]
    return sorted(keys, key=lambda k: _ADDR_FIRST.get(k, 2))


def first_addr(raw: list[dict]) -> str:
    """주소·시군구 값 앞 30자 — 좌표 있는 item 들 → 나머지 item 들 순서로 훑어 처음 찾은 값, 없으면 「-」.

    12-06 실측 확정(craddr·sigunname): 주소 = craddr · 시군구 = sigunname(빈 값은 건너뜀).
    표 한 줄이 안 깨지게 줄바꿈·공백 묶음은 공백 하나로, `|` 는 `/` 로 바꾼다.
    """
    for item in [r for r in raw if _has_xy(r)] + [r for r in raw if not _has_xy(r)]:
        for key in _addr_keys(item):
            val = (item[key] or "").strip()
            if val:
                return " ".join(val.split()).replace("|", "/")[:30]
    return "-"


def main(now: datetime.datetime | None = None) -> int:
    now = now or datetime.datetime.now()
    if not (datetime.time(0, 5) <= now.time() <= datetime.time(4, 15)):
        print(f"지금 {now:%H:%M} — 00:05~04:15 에만 돌린다(미분양 04:30 하루 할당 소진 · 그 뒤엔 쿼터 오류만 남) · 호출 0")
        return 2
    if not (os.getenv("CHILDCARE_DETAIL_API_KEY") or os.getenv("CHILDCARE_API_KEY")):
        print("어린이집 창구 열쇠가 안 읽혔다 — 호출 0 · backend 폴더에서 돌렸는지, .env 가 불렸는지 확인")
        return 3
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    probes = build_probes()
    print(f"부를 코드 {len(probes)}개")
    print("설명 | 코드 | 받은 줄 | 좌표 있는 줄 | 주소 첫 값")
    zero_pairs: list[str] = []
    xy_by_code: dict[str, int] = {}
    for label, code in probes:
        try:
            raw = ChildcareAPI._call_api({"arcode": code})
        except ChildcareAPIError as e:
            print(f"{label} | {code} | 치명 오류(쿼터·열쇠) — 멈춤: {str(e)[:60]}")
            return 1
        with_xy = sum(1 for r in raw if _has_xy(r))
        xy_by_code[code] = with_xy
        print(f"{label} | {code} | {len(raw)} | {with_xy} | {first_addr(raw)}")
        if label.endswith(" 짝") and with_xy == 0:
            zero_pairs.append(code)
    print(f"좌표 있는 줄이 0 인 짝 코드 {len(zero_pairs)}개: {', '.join(zero_pairs) or '없음'}")
    print("제주 옛 코드 좌표 있는 줄: " + " · ".join(f"{c} {xy_by_code.get(c, 0)}" for _, c in JEJU_OLD))
    return 0


if __name__ == "__main__":
    sys.exit(main())
