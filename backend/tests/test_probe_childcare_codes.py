"""scripts/probe_childcare_codes.py 회귀 시험 (세션 544 · B55 보완).

창구(CPMS)는 부르지 않는다 — `ChildcareAPI._call_api` 를 가짜로 바꾸고, 시각은 시간 창(00:05~04:15)
안으로 고정해 넣는다(흐른 시간에 기대지 않음).
"""
import datetime
from unittest.mock import patch

import pytest

from scripts import probe_childcare_codes as probe

_IN_WINDOW = datetime.datetime(2026, 12, 5, 1, 0)


def _run(fake, monkeypatch, capsys):
    """가짜 창구로 main() 을 돌려 (종료 코드, 부른 코드 목록, 출력 줄) 을 돌려준다"""
    monkeypatch.setenv("CHILDCARE_DETAIL_API_KEY", "test-key")
    calls: list[str] = []

    def _call(params):
        calls.append(params["arcode"])
        return fake(params["arcode"])

    with patch.object(probe.ChildcareAPI, "_call_api", side_effect=_call):
        code = probe.main(now=_IN_WINDOW)
    return code, calls, capsys.readouterr().out.splitlines()


def _item(addr: str | None = None, xy: bool = True) -> dict:
    """창구 응답 item 한 개 팩토리 — 주소 칸 이름 craddr(12-06 실측 확정)"""
    item = {"crname": "가나어린이집", "la": "37.5" if xy else "", "lo": "127.0" if xy else ""}
    if addr is not None:
        item["craddr"] = addr
    return item


def test_99콜_새_구_제주_옛_코드_포함(monkeypatch, capsys):
    """대조 1 + 짝 45×2 + 인천 새 구 4 + 짝 모름 2 + 제주 옛 2 = 99 · 49710·49730 을 부르고 끝에 좌표 줄 수를 따로 찍는다"""
    code, calls, out = _run(lambda c: [_item(), _item()] if c == "49710" else [], monkeypatch, capsys)

    assert code == 0
    assert len(calls) == 99
    assert {"28125", "28155", "28275", "28290"} <= set(calls)  # 코드표에 없는 인천 새 구(세션 548)
    assert "49710" in calls and "49730" in calls
    assert "부를 코드 99개" in out
    assert out[-1] == "제주 옛 코드 좌표 있는 줄: 49710 2 · 49730 0"
    # 짝 판정 「짝」 꼬리는 제주 옛 코드에 안 붙는다 → 0 인 짝 목록에 안 들어감
    assert "49730" not in out[-2]


def test_주소_칸이_있으면_줄에_보임_좌표_있는_줄_우선(monkeypatch, capsys):
    """좌표 없는 첫 item 보다 좌표 있는 item 의 주소가 먼저 · 앞 30자만"""
    long_addr = "서울특별시 강남구 테헤란로 123 가나빌딩 1층 어린이집 동관"

    def fake(c):
        return [_item("좌표없는주소", xy=False), _item(long_addr)] if c == "11680" else []

    _, _, out = _run(fake, monkeypatch, capsys)

    line = next(x for x in out if "| 11680 |" in x)
    assert line == f"대조: 서울 강남구(정상이어야 함) | 11680 | 2 | 1 | {long_addr[:30]}"


def test_주소_칸이_없으면_대시(monkeypatch, capsys):
    """주소·시군구 칸이 없는 item 이면 「-」, 빈 응답도 「-」"""
    _, _, out = _run(lambda c: [_item()] if c == "11680" else [], monkeypatch, capsys)

    assert next(x for x in out if "| 11680 |" in x).endswith("| 1 | 1 | -")
    assert next(x for x in out if "| 49730 |" in x).endswith("| 0 | 0 | -")


@pytest.mark.parametrize("hour", [4, 12])
def test_시간_창_밖이면_호출_0(monkeypatch, capsys, hour):
    """04:15 뒤·낮에는 창구를 안 부르고 2 로 끝난다"""
    monkeypatch.setenv("CHILDCARE_DETAIL_API_KEY", "test-key")
    with patch.object(probe.ChildcareAPI, "_call_api") as mock_call:
        assert probe.main(now=datetime.datetime(2026, 12, 5, hour, 30)) == 2
    mock_call.assert_not_called()


def test_빈_주소_칸은_건너뛰고_다음_칸(monkeypatch, capsys):
    """craddr 가 공백뿐이면 건너뛰고 sigunname 값을 쓴다(빈 값 건너뛰기 — 검사관 변이 V6 구멍)"""
    item = {**_item("   "), "sigunname": "강남구"}
    _, _, out = _run(lambda c: [item] if c == "11680" else [], monkeypatch, capsys)

    assert next(x for x in out if "| 11680 |" in x).endswith("| 1 | 1 | 강남구")


def test_좌표_있는_item_에_주소가_없으면_다른_item_주소(monkeypatch, capsys):
    """좌표 있는 item 에 주소 칸이 없어도 좌표 없는 item 의 주소를 찾아 쓴다(「-」 아님)"""
    def fake(c):
        return [_item("좌표없는주소", xy=False), _item()] if c == "11680" else []

    _, _, out = _run(fake, monkeypatch, capsys)

    assert next(x for x in out if "| 11680 |" in x).endswith("| 2 | 1 | 좌표없는주소")


def test_주소에_세로줄_줄바꿈이_있어도_표_한_줄(monkeypatch, capsys):
    """주소의 `|` 는 `/` 로, 줄바꿈은 공백으로 — 표 줄이 갈라지거나 칸이 늘지 않는다"""
    _, _, out = _run(lambda c: [_item("서울|강남\n구\r동")] if c == "11680" else [], monkeypatch, capsys)

    line = next(x for x in out if "| 11680 |" in x)
    assert line == "대조: 서울 강남구(정상이어야 함) | 11680 | 1 | 1 | 서울/강남 구 동"
    assert len(out) == 2 + 99 + 2  # 머리 두 줄 + 코드 99줄 + 끝 두 줄 — 조각 줄이 안 생긴다


def test_주소와_시군구가_둘_다_있으면_주소_먼저(monkeypatch, capsys):
    """같은 item 에 sigunname 이 craddr 보다 앞에 와도 craddr 값을 쓴다(검사관 rv-a 변이 V1 구멍)"""
    item = {"sigunname": "강남구", **_item("서울 강남구 X")}
    _, _, out = _run(lambda c: [item] if c == "11680" else [], monkeypatch, capsys)

    assert next(x for x in out if "| 11680 |" in x).endswith("| 1 | 1 | 서울 강남구 X")
