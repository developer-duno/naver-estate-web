# 계산기 전/후 그림 페이지 생성 — 사진을 data URI 로 넣은 html 한 장(아티팩트로 올리는 용도).
# 쓰는 법: python build_before_after.py <설명 JSON> <출력 html>
# 설명 JSON(예: example-page.json):
#   { "title": "짧은 이름(2~4 낱말)", "h1": "...", "lead": "...", "note": "...",
#     "before_tag": "전 · 지금 운영 화면", "after_tag": "후 · 고친 화면",
#     "cases": [ { "title": "...", "note": "...", "before": "<png 경로>", "after": "<png 경로>" } ],
#     "sections": [ { "h2": "...", "items": ["...", "..."] } ] }
#   png 경로는 절대경로이거나 설명 JSON 이 있는 폴더 기준. before 가 없으면(새로 생긴 화면) 그 칸은 그리지 않는다.
# 주의: 손님 실데이터를 넣지 않는다(지어낸 예시만) · 글자는 html 로 그대로 들어가므로 < > & 를 쓰지 않는다.
import base64, io, json, os, sys

spec_path, out = sys.argv[1], sys.argv[2]
spec = json.load(io.open(spec_path, encoding="utf-8"))
base = os.path.dirname(os.path.abspath(spec_path))

STYLE = """<style>
/* 배치: 예시마다 「전」「후」 화면 사진을 나란히(좁으면 세로) — 그 아래 바뀐 글과 남은 일 */
:root {
  --bg: #f5f7f8; --panel: #ffffff; --ink: #18242b; --sub: #55656e; --line: #d5dde1;
  --now: #a4500f; --now-bg: #fdf1e3; --pick: #0b6b62; --pick-bg: #e3f4f1; --alt-bg: #eef2f4;
  --font: "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", system-ui, sans-serif;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --bg: #12181b; --panel: #1b2327; --ink: #e8eef0; --sub: #a3b2b9; --line: #334147;
  --now: #f0a45c; --now-bg: #3a2a18; --pick: #5fd0c3; --pick-bg: #153733; --alt-bg: #232d32; color-scheme: dark } }
:root[data-theme="dark"] {
  --bg: #12181b; --panel: #1b2327; --ink: #e8eef0; --sub: #a3b2b9; --line: #334147;
  --now: #f0a45c; --now-bg: #3a2a18; --pick: #5fd0c3; --pick-bg: #153733; --alt-bg: #232d32; color-scheme: dark }
body { background: var(--bg); color: var(--ink); font-family: var(--font); font-size: 15px; line-height: 1.65;
  padding-block: 28px 48px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
.wrap { max-width: 920px; margin: 0 auto; display: flex; flex-direction: column; gap: 34px; }
h1 { font-size: 26px; margin: 0; text-wrap: balance; }
h2 { font-size: 19px; margin: 0; text-wrap: balance; }
p { margin: 0; }
.lead { color: var(--sub); max-width: 64ch; }
.note { font-size: 13px; color: var(--sub); }
section, header { display: flex; flex-direction: column; gap: 12px; }
.row { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; align-items: start; }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 14px; margin: 0; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.card.now { border-color: var(--now); }
.card.pick { border: 2px solid var(--pick); }
.card img { max-width: 100%; height: auto; border-radius: 6px; background: #fff; }
.tag { align-self: flex-start; font-size: 12px; font-weight: 700; padding: 2px 9px; border-radius: 99px; }
.now .tag { background: var(--now); color: var(--now-bg); }
.pick .tag { background: var(--pick); color: var(--pick-bg); }
ul { margin: 0; padding-left: 18px; }
li + li { margin-top: 4px; }
.box { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 16px; }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { border-bottom: 1px solid var(--line); padding: 6px 8px; text-align: left; vertical-align: top; }
td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.scroll { overflow-x: auto; }
</style>"""


def img(p):
    full = p if os.path.isabs(p) else os.path.join(base, p)
    return "data:image/png;base64," + base64.b64encode(open(full, "rb").read()).decode()


def figure(cls, tag, path, alt):
    return f'<figure class="card {cls}"><span class="tag">{tag}</span><img src="{img(path)}" alt="{alt}"></figure>'


before_tag = spec.get("before_tag", "전 · 지금 운영 화면")
after_tag = spec.get("after_tag", "후 · 고친 화면")
pairs = ""
for c in spec["cases"]:
    figs = ""
    if c.get("before"):
        figs += figure("now", before_tag, c["before"], c["title"] + " 고치기 전")
    figs += figure("pick", after_tag, c["after"], c["title"] + " 고친 뒤")
    pairs += f"""
  <section>
    <h2>{c['title']}</h2>
    <p class="lead">{c.get('note', '')}</p>
    <div class="row">{figs}</div>
  </section>"""

sections = ""
for s in spec.get("sections", []):
    body = ""
    if s.get("items"):
        body += "<ul>" + "".join(f"<li>{i}</li>" for i in s["items"]) + "</ul>"
    if s.get("table"):  # { "head": [...], "rows": [[...], ...], "num_cols": [1, 2] }
        t = s["table"]
        nums = set(t.get("num_cols", []))
        head = "".join(f"<th>{h}</th>" for h in t["head"])
        rows = "".join("<tr>" + "".join(f'<td class="num">{v}</td>' if i in nums else f"<td>{v}</td>" for i, v in enumerate(r)) + "</tr>" for r in t["rows"])
        body += f'<div class="scroll"><table><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table></div>'
    sections += f"""
  <section>
    <h2>{s['h2']}</h2>
    <div class="box">{body}</div>
  </section>"""

html = f"""<title>{spec['title']}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap">
{STYLE}

<div class="wrap">
  <header>
    <h1>{spec['h1']}</h1>
    <p class="lead">{spec.get('lead', '')}</p>
    <p class="note">{spec.get('note', '')}</p>
  </header>
{pairs}
{sections}
</div>
"""
io.open(out, "w", encoding="utf-8", newline="\n").write(html)
print(len(html) // 1024, "KB ·", len(spec["cases"]), "사례")
