---
name: live-verify
description: 코드 변경이 라이브 backend 에 실제 반영됐는지, 새 기능이 실제 동작하는지를 라이브 실측으로만 판정한다(정적분석 금지). 자율발동 = "라이브 확인", "실제 동작하나", "재시작 반영됐나", "정적분석 말고 실측", 그리고 "재시작 불필요"를 정적분석으로 단정하려는 순간.
---

# live-verify — 라이브 실측으로만 판정

코드 변경의 라이브 반영·실제 동작을 판정할 때, 정적 분석이 아니라 라이브 실측을 ground truth 로 삼는다. release.md §5-1 의 "정적분석 금지" 원칙을 일반화한 skill.

## When to Use

- "라이브 확인", "실제 동작하나", "재시작 반영됐나"
- **"재시작 불필요" 를 코드 읽기·pytest 로 단정하려는 순간** ← 세션 257·301 사고 지점

## 사전 체크 — 브라우저 자동화 실계정 분리 (세션 351 실토큰 노출 사고)

브라우저 자동화(chrome-devtools·playwright MCP)로 라이브를 실측하기 전,
`.claude/rules/browser-automation-isolation.md` 의 분리 확인을 먼저 수행한다 —
자동화 브라우저에서 대상 사이트가 **로그인 상태면 레드 플래그**(영속 프로필에 실계정
세션 잔존 가능). 토큰·쿠키 원문을 출력에 찍지 않는다.

## 핵심 안티패턴 (금지)

- **pytest 통과 = 라이브 증명 아님** — pytest 는 디스크 코드 self-consistency 만 검증(fresh import + fresh scheduler). 부팅 프로세스 메모리와 무관.
- **lazy import = 안심 아님** — `함수 내부 from X import` 는 X 만 지연. 그 import 를 담은 함수 정의는 부팅 때 옛 버전 상주.
- **git diff 깔끔 = 라이브 새 코드 아님** — 세션 301: 라이브 PID 가 머지 19h 전 부팅 = 옛 코드 상주(zombie).

## 라이브 실측 3대 방법

### 1️⃣ 살아있는 엔드포인트 호출 → 응답으로 판정

시험 관리자 계정 qa-admin 을 켜고(사장님 PowerShell 1줄 — 메모리 `project_qa_admin_account`) 그 계정으로 로그인해 받은 토큰으로 **localhost:8002 직접 호출**(api.2u.pe.kr 는 Cloudflare 1010 봇차단) · 끝나면 반드시 끔. ⛔ `.env` 비밀값으로 토큰을 직접 서명하지 않는다(10-27 가짜 관리자 정리로 승인된 관리자 줄 없음 · 운영 로그인 만들어 내기 금지 — release.md §2 표 4번째 행).

```bash
curl -s http://localhost:8002/api/admin/scheduler-status -H "Authorization: Bearer <TOKEN>"
```

응답값(`jobs[].schedule`·배치 크기 등)이 PR 새값이면 "새 코드 상주" 확정, 옛값이면 zombie. 노하우: 빈 body 422 가 새 필수필드를 요구하면 새 코드 상주 입증(세션 307).

### 2️⃣ prod PG 직접 실측 (거짓양성 제거)

라이브 응답이 "우연히 같은 결과"일 가능성 제거. `SessionLocal` 읽기전용 스크립트로 같은 PG·같은 데이터에 OLD/NEW 쿼리를 직접 던져 비교.

```bash
cd backend && PYTHONPATH=. python <읽기전용 스크립트>
# ⚠ 임시 uvicorn 금지 — SCHEDULER_ENABLED=false 가 없으면(코드 기본 켜짐) 예약까지 켜져 맥미니와 겹쳐 돈다
```

OLD/NEW 결과가 다르면 "디스크 코드는 새 버전 정상". 라이브 응답이 OLD 결과면 zombie 확정. 패턴 예시: 정렬 PR 이면 `OLD ORDER BY` 와 `NEW ORDER BY` 를 같은 PG 데이터에 던져 결과 배열을 비교 (예: 옛 정렬 `[0,0,0,0,0]` vs 새 정렬 `[1122,1277,...]`). 스크립트는 1회용이라 글로벌 메모리 `memory/scripts/` 에 보존(repo 비추적).

### 3️⃣ backend.log / orchestrator.pid 부팅 시각

```bash
netstat -ano | grep ":8002" | grep LISTENING   # PID — ground truth
head -1 scripts/backend.log                      # 부팅 시각
stat -c '%y' scripts/orchestrator.pid
```

부팅 시각이 PR 머지 시각 이후면 새 코드, 이전이면 zombie. 이 셋은 **집 서버(화면·API)만** 본다 — 예약 일의 새 코드는 맥 `run.sh --check` 로(`.claude/rules/release.md` §0).

실제 사이트를 브라우저로 볼 때 여러 화면을 한꺼번에 열면 휴대폰 엔진이 늦어 「빠짐」이 뜰 수 있다 → 그 화면만 따로 다시 연 뒤 판정한다(세션 583).

## 판정 요약

| 방법 | 판정 |
|---|---|
| 엔드포인트 호출 | 응답값이 새값 → ✅ (부팅 시각 추가 확인) |
| prod PG 실측 | NEW 결과가 OLD 와 다름 → 디스크 정상, 라이브가 OLD → zombie |
| 부팅 시각 | 머지 시각 이후 → ✅ |

정적분석(코드·pytest)은 보조일 뿐, 라이브 판정이 ground truth.

## Cross-link

- `.claude/rules/release.md` §5-1 (정적분석 함정)
- `.claude/skills/release-verify/SKILL.md` — PR 머지 후 zombie cross-check
- zombie 처리 절차 = release-verify §zombie 발견 시 처리
