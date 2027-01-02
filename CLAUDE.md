# 네이버 아파트·오피스텔 매물 조회 — 웹 버전

Next.js + FastAPI + Supabase 기반 웹 서비스. 실시간 네이버 부동산 크롤링.

## 진입점

새 컨텍스트 읽기 순서 = ① `.claude/rules/` 10종 상시 + `infra-scheduler.md`·`seo-metadata.md` 2종(필요할 때 — 아래 표) → ② `.claude/ASSETS.md` · `.claude/GLOSSARY.md` · `.claude/BLOG.md` (필요 시 참조) → ③ FE/BE 깊이 토픽 5종 (FE/BE 작업 시 명시 참조) → ④ `memory/MEMORY.md` (세션 누적 박제).

(상세: .claude/rules-detail/CLAUDE-root.md §자료 위치 표)

## 비즈니스 모델

정보·자료 무료 공개(비로그인·검색엔진 — 공공 자료와 우리 지표) + 공인중개사는 핵심 사용자(단지 화면은 인증과 상관없이 모두 같은 화면 · 세션 583) + 수익 = 후순위 담보대출 중개·소개(금융위 등록 뒤) + 광고(공개 전환 뒤). 2026-10-26 사장님 결정, 정본 = 메모리 project_pivot_loan_hub_2026-10-26.md. 네이버 매물·호가는 단지 화면에 싣지 않는다(로그인해도 · 세션 583).

- 단지 화면은 로그인 벽 없이 열리고, 비로그인 API 응답은 네이버 재료 칸을 뺀다(`backend/routers/public_fields.py`). 단지·지역 화면은 2026-10-29(PR 3c-2 #782)부터 검색 색인이 열려 있다(등급 기준·스위치·AI 학습 봇 차단 = `.claude/rules/seo-metadata.md` 룰 5). 비로그인 화면은 빠진 네이버 칸을 "-"·"없음"·"실패"로 그리지 말고 그 행·상자를 숨긴다(비교표는 세션 583 부터 비로그인 응답에 있는 칸만 줄로 둔다 — `frontend/src/app/compare/page.tsx` `BASE_ROWS`).

## 디자인 원칙

**진실의 원천**: [docs/superpowers/specs/2026-05-20-2upekr-redesign-design.md](docs/superpowers/specs/2026-05-20-2upekr-redesign-design.md) (역사 기록·디자인 원칙 참조용).

후속 UI 작업은 spec 의 디자인 원칙을 따른다 = Claude 디자인 5색 + Pretendard 단일 + shadcn/Radix (모방 전략) + 사용자 명시 잣대 "사용자가 쓰기 쉽게"·"기능 다 만들지 말고 GitHub 가져다 쓴다" + 네이버 크롤링 IP 차단 방지.

`frontend/.claude/{ui-patterns,hooks-and-state,pages-and-mb,tools-lineup}.md` 의 UI 컴포넌트·페이지 박제는 **UI 변경 시 함께 갱신**. spec 와 drift 시 spec 우선.

## 기술 스택

- **Frontend**: Next.js 16 (App Router) + TypeScript + Tailwind CSS 4 + React Query (TanStack Query v5) + Recharts 3 + MDX
- **Backend**: FastAPI + SQLAlchemy 2.0 + curl_cffi + requests + APScheduler
- **DB**: Supabase (PostgreSQL) + Supabase Auth
- **배포**: Vercel (frontend, 그집얼마.com) + 집 서버 (backend 화면·API, Cloudflare Named Tunnel api.2u.pe.kr) + 맥미니 (같은 backend 코드의 예약 수집 · 2026-12-28 부터 · `.claude/rules/release.md` §0)

## 아키텍처

(상세: .claude/rules-detail/CLAUDE-root.md §아키텍처 그림)

**핵심**: 사전 크롤링이 아닌 **실시간 크롤링** — 사용자 검색 시 네이버 API 호출 → DB upsert → 결과 반환

> ⚠ **2026-12-23 17시대부터 네이버 옛 주소(`new.land.naver.com`)가 404 라 네이버 자료는 새로 안 들어온다** — 세션 581 부터 예약된 네이버 잡 15개는 스위치 `NAVER_CRAWL_ENABLED`(코드 기본 꺼짐)로 **예약하지 않는다**: 관리자 예약표는 「꺼짐」, 네이버에만 기대는 신선도 카드는 「꺼 둠」, 그 경보는 멈춘다(목록 = `backend/config/crawl_switches.py`). 다시 켜기 = 맥과 본체 두 곳의 `.env` 에 `NAVER_CRAWL_ENABLED=true` + 다시 켜기(`release.md` §0). 저장된 자료·손님이 누르는 실시간 길·관리자 수동 버튼은 그대로라, 그 길이나 다시 켠 뒤의 네이버 잡이 「연속 5개」로 멈춰 `failed` 인 것은 주소가 닫혀 있는 동안만 정상이다(#943 · `.claude/rules/error-propagation.md` 5번). 그 문장은 429·401·403·네트워크 오류와 같아 원인을 못 가르므로 `curl -s -o /dev/null -w "%{http_code}" https://new.land.naver.com/api/complexes/13543` 이 404 일 때만 그렇게 본다 — 다른 값이거나 네이버를 안 쓰는 잡이면 평소대로 원인을 찾는다. 새 사이트(`fin.land.naver.com`)의 자료 창구 `/front-api/v1/` 은 robots 금지라 부르지 않는다. 대체 방향 = 정부 자료 + 정식 제휴(2026-12-24 사장님 승인 · 시세는 세션 581 에 정부 신고로 바꿈) — 정본 = 메모리 `project_naver_replacement_plan_2026-12-23.md`.

## 데이터 흐름

(상세: .claude/rules-detail/CLAUDE-root.md §데이터 흐름 (매물·미분양·환경 수집))

## 주요 기능·구현 사항

> **인프라·운영**: 상세 = `.claude/rules/infra.md` §스케줄러 (APScheduler) + 서버 자동 시작 / Named Tunnel / 공유 쿼터 / 연결 창고(QueuePool) / CSP·Hydration.
>
> **공인중개사 검증 (B2B 구독 모델)**: FE = `/verify`(세션 583 부터 잠긴 길 — `frontend/src/lib/locked-paths.ts`, 누구든 홈으로) + `/admin/users`(role=expert). BE 워크플로 상세 = `backend/.claude/details.md` §공인중개사 검증 워크플로 참조.

## 환경변수

### 필수 (3곳 동기화: Vercel + backend/.env + frontend/.env.local)
- `ADMIN_USER_IDS` — 관리자 user_id(Supabase `auth.users.id`, 쉼표 구분). BE `deps.is_admin_user`(= `role == "admin"` 또는 이 목록) + FE `src/proxy.ts`(/admin 은 이 목록만, 서버 전용 env) 가 같은 값을 쓴다. 미설정이면 BE 는 role=admin 만·FE /admin 은 전원 차단. CI e2e 는 secret `TEST_ADMIN_USER_ID` 로 주입. ⛔ 옛 `ADMIN_EMAIL` 은 세션 417 에 폐지 — **이메일로 관리자 판정 금지**(가입 안 된 주소가 목록에 들어가면 그 주소로 가입한 사람이 관리자가 된다)
- `NEXT_PUBLIC_API_URL` — 백엔드 API URL (Named Tunnel: https://api.2u.pe.kr)

### SEO (Vercel 등록 완료, 세션 388 `vercel env ls` 실측 확인)
- 대표 주소 = `그집얼마.com`(`https://xn--2i0b17tjtjo6d.com` · 2026-12-20 세션 569) — 정본은 코드(`frontend/src/lib/constants.ts` `SITE_URL` · `backend/config/site_urls.py`). Vercel 의 `NEXT_PUBLIC_SITE_URL` 은 지웠다(**다시 넣지 않는다** — 옛 값이 코드를 덮는다). 옛 `2u.pe.kr`·`www` 는 새 주소로 넘긴다 · 서버 주소 `api.2u.pe.kr` 은 그대로
- `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` / `NEXT_PUBLIC_NAVER_SITE_VERIFICATION` (서치 콘솔 인증)
- `NEXT_PUBLIC_GA_ID`(코드 기본 없음 = 꺼짐) — 방문 통계(구글 애널리틱스) 측정 ID(`G-…`). 넣고 다시 배포해야 동의 띠·바닥글 「방문 통계 설정」·구글 코드가 생기고, 비면 셋 다 없다(세션 584 · 구현 = `frontend/src/lib/visit-stats/`). ⛔ 개인정보처리방침 시행일 전에 넣지 않는다

### 백엔드 전용 (backend/.env)
> ⚠ 2026-12-28 부터 이 파일은 **집 서버와 맥미니 두 벌**이다 — 예약 일이 읽는 값은 맥 것도 고친다(자리·다시 켜는 명령 = `.claude/rules/release.md` §0).
- `NAVER_CRAWL_ENABLED`(기본 **false**) — 예약된 네이버 수집 15개 전체 스위치. 개별 스위치(`POPULAR_CRAWL_ENABLED`·`BACKFILL_DETAIL_ENABLED` 등)와 **둘 다** 켜져야 등록된다 (세션 581, 네이버 옛 주소 닫힘)
- `SCHEDULER_ENABLED`(기본 **true**) — `false` 면 이 컴퓨터는 화면·API 만 답하고 예약 일감·부팅 때 멈춘 작업 정리·스케줄러 자물쇠를 전부 건너뛴다. 같은 DB 를 보는 두 컴퓨터가 같은 일을 겹쳐 하지 않게 한다(세션 581). **2026-12-28 부터 집 서버 = `false`, 맥미니가 예약을 돈다** — 집 서버의 이 줄을 그냥 지우지 않는다(`release.md` §0)
- `EMERGENCY_ENABLED`, `CHILDCARE_ENABLED`, `REGION_STATS_ENABLED`(기본 true) — 수집 토글 (옛 `CRIME_STATS_ENABLED` 는 세션 473 에 범죄 점수 잡과 함께 삭제)
- `RONE_API_KEY` — 한국부동산원 R-ONE 열린 API 인증키(동네 공식 통계 받기, 월 3콜). 비어 있으면 그 잡을 등록하지 않는다
- `CHILDCARE_DETAIL_API_KEY` — cpmsapi030 운영키
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — Gmail SMTP SSL 465
- `GA_PROPERTY_ID`(속성 번호 · 숫자) · `GA_SERVICE_ACCOUNT_FILE`(서비스 계정 열쇠 JSON 의 절대경로) — 손님이 방문 통계를 끄면 이미 보낸 기록을 구글에 지워 달라고 요청하는 데 쓴다(`POST /api/visit-stats/forget` · 집 서버만). 하나라도 비면 503 이고 화면은 번호를 두었다가 다음 방문에 다시 보낸다(세션 584)
- `AGENT_VERIFY_ENABLED`(코드 기본 **false**) — 공인중개사 인증을 새로 받는 스위치(세션 583, 사장님 결정 2026-12-27 「새로 받지 않고 꺼 둔다」). 꺼져 있으면 신청(`POST /api/verify/submit`)·자격증 올리기(`POST /api/verify/upload-license`)가 **403**(`지금은 공인중개사 인증을 받지 않습니다`), 비로그인은 401 그대로. 내 상태 보기·관리자 심사·이미 승인된 회원의 권한은 그대로이고 코드와 받아 둔 자료도 지우지 않는다. 매물을 정식 제휴로 받게 되면 `AGENT_VERIFY_ENABLED=true` + 재시작으로 다시 연다. 구현 = `config/agent_verify_flags.py`, 회귀 = `tests/test_verify_disabled.py`
- `PAYMENT_ENABLED` — 결제 기능 전역 스위치 (**코드 기본값 false = 꺼짐**, 세션 400 무료 전환). 꺼져 있으면 결제 API 7종(`/api/payment/{prepare,complete,webhook}`·`/api/payment/billing/{prepare,register,list,cancel}`)이 전부 **403**(`결제 기능이 비활성화되어 있습니다`)이고 04:50 빌링키 자동결제 잡도 미등록. 라이브 `.env` 에 항목이 없으므로 배포·재시작만으로 잠긴다(`.env` 편집 불필요). 매출 시작 시 `PAYMENT_ENABLED=true` 한 줄 추가 + 재시작으로 결제 코드 그대로 재개. 게이트 구현 = `config/payment_flags.py`, 회귀 = `tests/test_payment_disabled.py`
  - ⚠ **재개는 BE·FE 를 반드시 한 묶음으로** (세션 405 적대검증 HIGH). BE 는 집서버 `.env`+재시작, FE 는 Vercel 커밋+배포라 **배포 경로가 완전히 다르다.** BE 만 켜면 결제 API 는 열렸는데 `/terms`·`/refund`·`/privacy` 는 "지금은 무료로 운영 중입니다" 를 계속 띄운다 — **실제로는 과금되는데 화면은 안 된다고 고지**하는 상태라, 환불 분쟁 시 사업자에게 불리한 증거가 된다. 재개 체크리스트 = ①BE `.env` 에 `PAYMENT_ENABLED=true` + 재시작 — **집 서버와 맥 두 곳 다**(집 서버만 켜면 첫 결제는 되는데 04:50 정기결제가 안 걷힌다) ②FE `lib/locked-paths.ts` 의 `LOCKED_PATHS` 에서 `/pricing` 제거 + 헤더 메뉴·sitemap·robots 원복 ③`pricing/page.tsx:83` 등 "7일 무료 체험" 문구가 **그때 가격 정책과 맞는지** 재확인(잠긴 동안 방치돼 낡아 있다) + 홈 머리의 「로그인 없이 · 무료」 줄(`components/home/HomeHero.tsx`, 세션 508 — 옛 "무료로 시작하기" 버튼은 이때 없어졌다)도 유료 전환에 맞게 정정 ④라이브에서 세 문서의 배너 소멸 확인(`curl -s https://xn--2i0b17tjtjo6d.com/terms | grep -c "무료로 운영 중"` = 0) ⑤ 사이트 제목·설명·OG 그림·manifest 의 "누구나 무료" 문구 정정(layout.tsx·opengraph-image.tsx·manifest.ts — 세션 484 PR 3c-1a 에서 넣음) ⑥ `payment_webhook`(async)의 동기 DB·결제사 조회가 서버 전체를 멈추지 않게 원문 읽기만 async 의존성으로 떼고 본체를 `def` 로(#906 검사) ⑦ 정기결제는 결제자 이름을 중개사 인증 기록에서 읽는다(`routers/billing.py` `_get_customer`) — 인증이 꺼진 동안 가입한 회원은 기록이 없어 카드 등록이 400 이니, `AGENT_VERIFY_ENABLED` 를 함께 켜거나 이름을 따로 받게 고친 뒤 연다. 새 회원은 대기 상태라 결제해도 승인 회원 기능이 403 이다(`deps.py` 가 `status` 를 먼저 본다) — 승인 판정도 함께 정한다 ⑧ 세 사이트(그집얼마·미분양아파트·그상가얼마) 바닥글에 전화번호를 넣어야 하므로 그때 사장님께 다시 여쭌다(지금은 주유소모든것만 전화를 적고 세 사이트 바닥글에는 전화번호를 적지 않는다 — 2026-12-31 사장님 결정 · 대출 중개 등록을 여는 날도 같다 · 「넣어야 한다」는 전자상거래법 제10조를 읽은 Claude 판단이고 법률가 확인은 아니다 · 원문 = 메모리 `project_pivot_loan_hub_2026-10-26.md` 의 「전화」 줄). 배너 판정 = `isPaidServicePaused()`(= `/pricing` 잠금 파생)

## 테스트 현황 (FE = 6ce67d18(#1028) run 53291974708 · 2027-01-02 · BE = 6adf74ce(#1004) run 53004138967 · 2027-01-01)

| 영역 | 도구 | 테스트 수 |
|------|------|----------|
| FE Vitest | `frontend/src/**/__tests__/` + `frontend/scripts/__tests__/` | **4,409개** (main 6ce67d18(#1028) CI 전체 1회 2027-01-02 20:42 KST · run 53291974708 Frontend CI 잡: Test Files 353 · 4,409. 옛 4,258(#1022, 345파일)은 `.claude/history/test-baseline-history.md`). RegionSelector 는 세션 416 에 구조 수정 — 이 파일이 타임아웃으로 실패하면 **새 원인**이다 |
| FE E2E | `frontend/e2e/*.spec.ts` | **22 파일** (Playwright, --webpack 모드) · 시각회귀 baseline PNG **20장**(세는 법 = `find frontend/e2e -name "*.png" \| wc -l`). 재생성 순서·판정·함정 = `frontend/e2e/README.md` |
| BE pytest | `backend/tests/` | **4,345개** (main 6adf74ce(#1004) CI 전체 1회 passed 2027-01-01 02:05 KST · run 53004138967 Backend CI 잡 · 9 skipped · 6 xfailed — 그 뒤 main 커밋은 서버 코드를 안 바꿔 Backend CI 가 건너뜀. 옛 4,154(#1002)는 `.claude/history/test-baseline-history.md`). ⚠ `backend/` 안에서 실행이 표준 · 작업반 보고를 옮기지 말고 **매번 직접 재실측** |

> 숫자마다의 옛 값·근거 run·증감 사유(세션 396~427)는 `.claude/history/test-baseline-history.md` 로 옮겼다(세션 430). 숫자를 갱신하면 옛 값을 그 파일에 한 줄 더한다.

## 커밋 전 필수 검증

```bash
# BE 변경 시
cd backend && ruff check . && python -m pytest --tb=short -q

# FE 변경 시 — ⚠ tsc·lint·test 만으로는 CI 를 통과 못 한다. 게이트 3종을 같이 돌릴 것
cd frontend && npx tsc --noEmit && npm run lint && npm test \
  && npm run check:ad-compliance && npm run check:mdx-jsx && npm run check:job-labels \
  && npm run check:visual-guard
```

> ⚠ **게이트 3종 누락이 CI 왕복을 만든다 (세션 401 실사고)**: `src/app`·`src/components`·
> `src/content/blog` 하위 텍스트는 `check:ad-compliance` 가 광고법 위험 단어(최고·유일한·100% 등,
> `scripts/check-ad-compliance.mjs` RISKY)를 검사한다. **코드 주석도 검사 대상**이다 — 세션 401 에
> 주석에 쓴 "유일한" 한 단어로 Frontend CI 가 실패했고, 그 여파로 e2e job 이 통째로 skip 돼
> baseline 재촬영 dispatch 까지 헛돌았다. 표현을 바꿔 해결할 것 — **WHITELIST 추가는 금지**
> (내 주석 하나 때문에 법령 준수 게이트를 느슨하게 만드는 잘못된 교환).
>
> **CI 보안 게이트 (세션 339)**: CI 는 BE `pip-audit -r requirements.txt --strict`(prod 취약점 자동 차단) + FE `npm audit --omit=dev --audit-level=high`(prod high/critical 자동 차단)를 상시 실행한다. 의존성 추가·bump PR 은 이 게이트를 통과해야 머지된다. 로컬 사전 확인 = `cd frontend && npm audit --omit=dev`. ⚠ 윈도우 로컬 `pip-audit` 은 requirements.txt UTF-8 한글 주석을 cp949 로 읽어 `UnicodeDecodeError` 로 죽으니 `PYTHONUTF8=1 pip-audit ...` 로 실행(CI 리눅스는 정상). dependabot PR 재생성·secrets 처리는 메모리 `[[dependabot-secrets-gate]]` 참조.

## 머지 뒤 라이브 확인 (전역 CLAUDE.md §0-8 — "합쳤습니다"로 끝내지 않는다 · 2026-11-02 실측)

| 칸 | FE (`frontend/**`) | BE (`backend/**`) |
|---|---|---|
| 배포 곳 | **Vercel** 자동(main push → 그집얼마.com) | **두 곳** — 화면·API = 집 서버 nssm `naver-orchestrator`(사람이 재시작) · 예약 수집 = 맥미니(`run.sh --update`). 둘 다 자동 배포 없음(`.claude/rules/release.md` §0·§1·§3 · 여러 PR 은 묶어 한 번) |
| 그 커밋 배포 확인 | `gh api repos/developer-duno/naver-estate-web/commits/<전체 해시>/status --jq '.state, (.statuses[]\|"\(.context) \(.state)")'` → `success` + `Vercel success`(맨 위 기록 아님 — 해시로). BE 전용 커밋에도 Vercel 기록이 붙어 `Vercel success` 가 나온다(2026-12-08 실측 84079c4e·fe3bb0dc·83b059fd — 옛 「빈다」는 틀림) | release.md §2 4중 지표(`scripts/orchestrator.pid` mtime · `scripts/backend.log` 첫 줄 시각 · 해당 잡 crawl_jobs · 관리자 라이브 GET) + 예약 일이면 맥 `run.sh --check` 의 해시 = 합친 해시 **그리고** 「스케줄러 시작됨」 시각이 다시 켠 뒤 |
| 라이브 확인 주소(기대) | `https://xn--2i0b17tjtjo6d.com/` 200 · `https://2u.pe.kr/` 308 · `/complex/13543` 200(비로그인 열림) · `/admin` 307 · `/verify`·`/search/favorites`·`/pricing` 307(잠긴 길 — 홈으로) | `https://api.2u.pe.kr/health` 200 · `/health/db` `{"status":"ok","db":"ok"}` · `/api/live/article/1/detail` 401(비로그인 잠금 — 200 이면 결함) |
| 바뀐 글자 | 서버 렌더 글자 = `curl.exe -s https://xn--2i0b17tjtjo6d.com/<경로> \| grep -c "<글자>"` · 클라 번들·버튼은 playwright(글로벌 스킬 `live-verify`, chromium 데스크톱 + webkit 390px) | 바뀐 API 의 라이브 GET 응답 칸 |
| 로그인 뒤 화면 | ① 시험 관리자 계정 qa-admin(메모리 `project_qa_admin_account` — 켜고 끄기 SQL · 끝나면 반드시 끔) ② 비로그인 응답·번들 grep ③ 사장님이 연 별도 크롬에 로그인 뒤 Claude 조종 ④ 사장님 새로고침 확인 | 관리자 API 는 왼쪽 ① qa-admin 로그인으로(release.md §2 표 4번째 행 · `.env` 비밀값으로 토큰 직접 서명 금지) |

> 보고는 숫자로(응답 코드·grep 개수·배포 상태 글자). 쿼터를 깎는 경로(크롤·시세 수집)의 라이브 확인은 `browser-automation-isolation.md` §실계정 부수효과(admin 계정).

## 규칙 & 커맨드

### 항상 로드 (`.claude/rules/`)
| 파일 | 내용 |
|------|------|
| `infra-scheduler.md` (**필요할 때만** — `paths`) | 잡별 주기·배치·토글 표·잡 이름 대조표·알림 창구 적용 현황·관찰성·data.go.kr 호출 일정 표 (세션 430 infra.md 에서 이동). `backend/crawler`·`scripts`·`routers/admin`·`services`·`tests` 등을 열면 자동 로드 — **DB 만 조회하거나 수동 실행을 정할 땐 직접 연다** |
| `seo-metadata.md` (**필요할 때만** — `paths`) | og:image PNG·openGraph 상속 끊김·Suspense 첫 HTML·sitemap lastModified (세션 442 에 paths 전환). `frontend/src/app/**` 를 열면 자동 로드 — **curl·빌드 산출물로만 SEO 를 진단할 땐 직접 연다** |

(상세: .claude/rules-detail/CLAUDE-root.md §항상 로드 규칙 표)

### 프로젝트 자율자산 (`.claude/agents/` · `.claude/skills/` — 세션 309 신설)

repo 에 박혀 git 으로 전파되는 도메인 특화 자산. description 매칭으로 자동 발동 (글로벌 `~/.claude` 가 아니라 프로젝트 추적).

(상세: .claude/rules-detail/CLAUDE-root.md §프로젝트 자율자산 표·안전장치)

## 양쪽 영향 체크리스트 (FE↔BE 동기화)

### FE → BE (frontend 변경 시 확인)

- [ ] 새 API 호출 추가? → `frontend/src/lib/api/` 9 모듈에 함수 추가 + 백엔드 라우터 존재 확인
- [ ] 새 타입 필드 사용? → `frontend/src/types/` + `backend/db/models.py` + `backend/routers/*serializers.py` 동기화
- [ ] 인증 필요 엔드포인트? → Authorization 헤더 전달 확인 (`session.access_token`)
- [ ] 관리자 전용? → `frontend/src/proxy.ts` 라우트 보호 확인 (Next 16: middleware → proxy)

### BE → FE (backend 변경 시 확인)

- [ ] BE 라우터 변경 시 → FE `lib/api/` 9 모듈 동기화 (새 함수·시그니처 갱신)
- [ ] serializers 변경 시 → FE `types/` 인터페이스 동기화 (필드 추가/삭제)
- [ ] `.env` 변경 시 → `.env.local` (FE) + Vercel 환경변수 동기화
- [ ] V021+ 마이그레이션 시 → FE 영향 검토 (테이블 컬럼 변경 시 타입·UI 영향)
