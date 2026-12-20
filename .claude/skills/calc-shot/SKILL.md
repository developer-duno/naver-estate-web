---
name: calc-shot
description: 계산기(/tools 의 보유세·양도세 등) 화면에 예시 값을 넣어 결과 숫자를 읽고 전/후 사진(휴대폰 390·데스크톱 1280)을 찍어 전/후 그림 페이지까지 만든다. 자율발동 = 계산기 계산 식·결과 카드·안내 글을 바꾼 PR 을 사장님께 보여 드리기 전, "계산기 전/후", "계산기 사진", "결과 숫자 실측", "운영 값이 바뀌었나", 계산기 PR 합친 뒤 라이브 값 확인. 사용 안 함 = 계산기가 아닌 화면(전역 스킬 live-verify 의 measure.cjs), 단위 시험으로 충분한 엔진 내부 수정.
---

# calc-shot — 계산기에 값 넣기 → 결과 읽기 → 전/후 사진·그림 페이지

계산기는 「칸에 값을 넣어야 결과가 나오는」 화면이라 전역 측정 도구(주소만 여는 `measure.cjs`)로는 못 잰다.
세션 531~536 에서 PR 네 개(#862·#873·#874·#875)마다 같은 절차를 손으로 다시 짰다 — 이 스킬이 그 절차다.

## 언제

- 계산 식·결과 카드·안내 글을 바꾼 PR → 사장님께 「전/후」를 보여 드리기 전(전역 규칙 show-screen-changes-first)
- 합친 뒤 운영 화면이 새 값을 내는지 확인(전역 CLAUDE.md §0-8 라이브 검증)
- 홈택스 대조(스킬 `hometax-check`)에 넣을 「우리 값」을 뽑을 때

## 재료 (이 폴더)

| 파일 | 하는 일 |
|---|---|
| `shot_property_tax.cjs` | 보유세: 공시가격·1주택 체크·지분·함께 가진 사람·부부 특례·(마지막에 주택 수 바꾸기) → 결과 카드 글자 + 사진 |
| `shot_transfer_tax.cjs` | 양도세: 양도가·취득가·경비·날짜·거주·주택 수 → 결과 카드 글자(`<이름표>-text.json`) + 사진 |
| `build_before_after.py` | 설명 JSON → 전/후 그림 페이지 html 한 장(사진을 data URI 로) |
| `example-cases-property-tax.json` | 보유세 사례 JSON 예시 |

사례 JSON 칸은 각 `.cjs` 머리 주석이 정본이다. 금액은 만원.

## 절차

1. **사례를 정한다** — 바뀌는 사례 + **안 바뀌어야 하는 대조 사례**를 같이(원래 멀쩡하던 입력은 전/후가 같아야 한다). 예시는 지어낸 값만(손님 자료 금지). 기대값은 구현 지시서의 기대값 표에서 가져온다 — 화면이 낸 값을 정답으로 삼지 않는다.
2. **「전」 = 운영 화면** (공개 계산기 — 로그인·쿼터와 무관)
   ```bash
   PW_EXE=<chrome-headless-shell.exe> node .claude/skills/calc-shot/shot_property_tax.cjs https://xn--2i0b17tjtjo6d.com <저장 폴더> before <사례.json> > <저장 폴더>/before.log 2>&1
   ```
   `PW_EXE` = `ls C:/Users/user/AppData/Local/ms-playwright/` 의 `chromium_headless_shell-*/chrome-headless-shell-win64/chrome-headless-shell.exe`.
   브라우저 모듈은 기본 `D:/naver-estate-web/frontend/node_modules`(다른 곳이면 `PW_MODULES=<…/node_modules>`).
3. **「후」 = 고친 코드를 이 PC 에서** — 작업 워크트리의 `frontend` 에서 가짜 공개 값 4개를 앞에 두고 띄운다(운영 키·운영 백엔드를 쓰지 않는다 · 전역 규칙 prod-key-injection):
   ```bash
   ( cd <워크트리>/frontend && NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=fake-anon-key-for-local-shot NEXT_PUBLIC_API_URL=http://127.0.0.1:9 NEXT_PUBLIC_SITE_URL=http://localhost:3119 timeout 900 npx next dev --webpack -p 3119 > <로그> 2>&1 )   # 백그라운드로
   curl.exe -s -o /dev/null -w "%{http_code}\n" --retry 15 --retry-delay 6 --retry-connrefused --max-time 180 http://localhost:3119/tools/property-tax   # 200 을 본 뒤
   PW_EXE=… node …/shot_property_tax.cjs http://localhost:3119 <저장 폴더> after <사례.json> > <저장 폴더>/after.log 2>&1
   ```
4. **끄기·뒷정리(예외 없음)** — `netstat -ano | grep ":3119.*LISTENING"` 의 PID 를 `taskkill //PID <pid> //T //F` → 포트 0 확인 → 워크트리 `git status --short` 빈 출력(서버가 `next-env.d.ts`·`CLAUDE.md` 를 건드렸으면 되돌린다).
5. **숫자 대조** — 로그의 사례 줄마다 합계 이름·금액·세목 금액을 기대값 표와 맞댄다. 가로 넘침 0 도 같이. **사진 한두 장은 Read 로 직접 본다**(숫자가 맞아도 카드가 잘렸거나 다른 상태가 찍힐 수 있다).
6. **전/후 그림 페이지** — 설명 JSON(제목·머리글·사례마다 전/후 png·「확인한 것」「안 고친 것」 절)을 쓰고
   `python .claude/skills/calc-shot/build_before_after.py <설명.json> <출력.html>` → Artifact 로 올려 사장님께. 「진행」을 받기 전에는 합치지 않는다.
7. **합친 뒤** — Vercel 이 그 커밋에 success 를 낸 뒤 2번 명령을 이름표 `live` 로 다시 돌려 「후」와 같은 값인지 본다.

## 함정

- **재검사관이 같은 워크트리에서 변이 시험을 도는 동안 dev 서버를 띄우지 않는다** — 망가뜨린 화면이 찍힌다. 사진을 먼저 찍거나 검사가 끝난 뒤에.
- 화면이 살아나기 전에 넣은 값은 지워진다 → 도구가 1.5초 기다린 뒤 넣는다. 결과가 「입력값이 부족」이면 다시 넣는다(양도세 도구는 4번까지).
- `next dev` 는 `--webpack` 으로(Turbopack 은 워크트리에서 패닉 사례). `timeout 900` 을 붙여 잊어도 15분 뒤 꺼지게.
- Git Bash 에서 `/` 로 시작하는 인자는 윈도우 경로로 바뀐다 → 주소는 `http://…` 꼴 그대로, 저장 폴더는 `D:/…` 또는 `/c/Users/…`.
- 화면의 칸 이름·선택지 글자가 바뀌면 도구의 선택자(`getByLabel(…)`)도 같이 고친다 — 없는 칸은 로그에 「(… 칸 없음 — 옛 화면)」 으로 찍고 넘어간다(운영 「전」 화면에는 새 칸이 없는 것이 정상).
- 세금 계산 식을 바꾼 PR 은 이 사진만으로 합치지 않는다 — 합치기 전 홈택스 모의계산 대조(사장님 결정 2026-12-01 · 스킬 `hometax-check` · 홈택스 계산은 06:00 부터).

## 새 계산기를 더할 때

`shot_property_tax.cjs` 를 틀로 복사해 ① 주소(`/tools/<이름>`) ② 칸 채우기(`#id` 또는 `getByLabel`) ③ 결과 카드 선택자(`section[aria-live="polite"]`) 세 곳만 바꾼다. 사례는 JSON 인자로 받게 둔다.
