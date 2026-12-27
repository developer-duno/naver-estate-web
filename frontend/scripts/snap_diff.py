"""재촬영한 비교 그림이 지금 것과 어디서 달라졌나 — 장마다 자리(bbox)와 픽셀 수(e2e/README.md 「장별 원인 가르기」).

쓰는 법(Pillow 필요 · 파일은 읽기만):
    python -I frontend/scripts/snap_diff.py <꾸러미 뿌리> [e2e 폴더]
        꾸러미 뿌리 = 내려받은 artifact 를 프로젝트 이름 폴더로 푼 곳(<뿌리>/public-visual/… 처럼)
        꾸러미마다 `*-<프로젝트>-linux.png` 만 본다(나머지는 옛본이다)
출력: 파일 · 크기 · 달라진 자리 · 눈에 띄는 차이 픽셀 · 그중 머리 메뉴(위 70px) 아래 픽셀과 자리
"""

import sys
from pathlib import Path

from PIL import Image, ImageChops

PROJECTS = ("admin", "admin-mobile", "public", "public-visual", "public-visual-mobile")
HEADER_PX = 70
MIN_GAP = 24  # 0~255 밝기 차가 이보다 커야 센다(글자 가장자리 떨림은 뺌)


def main(root: Path, e2e: Path) -> int:
    seen = 0
    for project in PROJECTS:
        for new in sorted((root / project).rglob(f"*-{project}-linux.png")):
            seen += 1
            old = e2e / new.relative_to(root / project)
            if not old.exists():
                print(f"{new.name} | 새 장(지금 것 없음)")
                continue
            a, b = Image.open(old).convert("RGB"), Image.open(new).convert("RGB")
            w, h = min(a.width, b.width), min(a.height, b.height)
            diff = ImageChops.difference(a.crop((0, 0, w, h)), b.crop((0, 0, w, h))).convert("L")
            if a.size == b.size and not diff.getbbox():
                continue
            mask = diff.point(lambda v: 255 if v > MIN_GAP else 0)
            below = mask.crop((0, min(HEADER_PX, h), w, h))
            size = "크기 같음" if a.size == b.size else f"크기 {a.size}→{b.size}"
            print(f"{new.name} | {size} | 자리 {mask.getbbox()} | {mask.histogram()[255]}px"
                  f" | 머리 아래 {below.histogram()[255]}px {below.getbbox()}")
    print(f"본 장 {seen}")
    return 0 if seen else 1


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    sys.stdout.reconfigure(encoding="utf-8")
    default = Path(__file__).resolve().parents[1] / "e2e"
    sys.exit(main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else default))
