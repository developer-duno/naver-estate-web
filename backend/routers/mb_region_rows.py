"""지역 통계 응답에서 틀린 줄을 거르는 순수 함수 (세션 596 · 지역 표의 틀린 줄을 숨기기로 한 결정 2026-12-31)

공유 표 `regions` 는 미분양(mibunyang) 소유라 2u 는 읽기만 한다 — 자료는 두고 응답에서만 고른다.
운영 실측(2026-12-31): 옛 이름 줄 35개(6개 시도)가 전부 인구·세대 빈칸이었고, 구가 있는 시 13곳은
구 줄 39개의 미분양 값이 모두 시 줄과 같았다(시 합계를 구마다 되풀이한 값).
"""


def _city_and_district(gu: str | None) -> tuple[str, str] | None:
    """'수원시 권선구' → ('수원시', '권선구'). 그 꼴이 아니면 None."""
    city, _, district = (gu or "").partition(" ")
    return (city, district) if city.endswith("시") and district.endswith("구") else None


def clean_region_rows(rows: list[dict]) -> list[dict]:
    """한 시도의 줄 전체를 받아(짝을 봐야 하므로 시군구로 거르기 전) 새 목록을 돌려준다.

    ① 옛 이름 줄('수원권선구') 빼기 — 짝이 되는 '수원시 권선구' 줄이 있고 자기 인구·세대가 둘 다 빈칸일 때만
    ② '수원시' 줄에 미분양 수가 있으면 '수원시 권선구' 줄의 regional_unsold 는 None (시 줄에만 보인다)
    """
    names = {r["gu"] for r in rows}
    pairs = [p for p in map(_city_and_district, names) if p]
    old_names = {city.removesuffix("시") + district for city, district in pairs}
    counted = {r["gu"] for r in rows if r["regional_unsold"] is not None}

    result = []
    for r in rows:
        if r["gu"] in old_names and r["population"] is None and r["households"] is None:
            continue
        pair = _city_and_district(r["gu"])
        if pair and pair[0] in counted:
            r = {**r, "regional_unsold": None}
        result.append(r)
    return result
