import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isLockedPath } from "@/lib/locked-paths";

// 관리자 페이지 보호 대상 경로
const ADMIN_PATHS = ["/admin"];
// 로그인 필수 경로 — 단지 화면(/complex)은 세션 481 공개 전환으로 뺐다(비로그인도 공공 자료를 본다.
// 네이버 매물·호가는 화면 안에서 로그인 잠금 카드로 막고, API 가 비로그인 응답에서 걷어낸다).
// /verify 는 지금 잠긴 길(lib/locked-paths.ts)이라 여기까지 오지 않는다 — 다시 열면 이 줄이 다시 쓰인다.
const AUTH_REQUIRED_PATHS = ["/verify"];
// 관리자 user_id 목록 — 서버 전용 env `ADMIN_USER_IDS`(쉼표 구분, NEXT_PUBLIC 아님).
// ⛔ 이메일로 판정하지 않는다(세션 417): 이메일 목록은 가입 안 된 주소가 들어가는 순간
//    그 주소로 가입한 사람이 관리자가 되는 구조다. user.id 는 getUser() 가 Supabase 서버에서
//    검증한 값이라 위조할 수 없다. backend `deps.is_admin_user` 와 같은 목록을 쓴다.
// 요청마다 읽는다(테스트에서 env 를 바꿔 끼울 수 있게 — 쉼표 분리라 비용 무시 가능).
function adminUserIds(): Set<string> {
  return new Set(
    (process.env.ADMIN_USER_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

export async function proxy(request: NextRequest) {
  // 잠긴 페이지(lib/locked-paths.ts — /pricing·/verify·/search/favorites)는 로그인 여부·역할 무관 전원 홈으로.
  // 아래 분기들보다 먼저 두는 이유 2가지:
  //   1) 인증 분기 뒤면 미인증자가 /login?redirect=/pricing 을 거쳐 로그인 후 잠긴 화면에 도달한다.
  //   2) Supabase env 가드(조기 return) 뒤면 env 가 비는 환경에서 잠금이 통째로 풀린다 —
  //      잠금은 인증과 무관한 정책이라 세션 조회 성공 여부에 의존하지 않아야 한다.
  if (isLockedPath(request.nextUrl.pathname)) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  // 단지 번호가 숫자 1~8자리가 아니면 화면을 그리기 전에 404 — 아무 문자열 주소마다 404 장이 하루씩 저장되지 않게(적대🟡2).
  // 세션·쿠키 조회도 하지 않는다. 없는 경로로 바꿔 보내 사이트의 '찾을 수 없음' 화면(app/not-found.tsx)을 404 로 받는다.
  // 페이지(app/complex/[no]) 쪽 같은 검사는 그대로 둔다(이중 안전망).
  const complexSeg = request.nextUrl.pathname.match(/^\/complex\/([^/]+)\/?$/);
  if (complexSeg && !/^\d{1,8}$/.test(complexSeg[1])) {
    return NextResponse.rewrite(new URL("/__complex-not-found", request.url));
  }
  // 지역 장도 같은 방식(세션 484 PR 3c-1b · v2 Y5) — /region/<시군구 5자리>[/<동 10자리>] 모양이 아니면 그리기 전에 404.
  // /region(목록)은 그대로. 동 코드가 시군구 코드로 시작하는지는 페이지(loadDong)가 본다(이중 안전망).
  const regionSeg = request.nextUrl.pathname.match(/^\/region\/([^/]+)(?:\/([^/]+))?\/?$/);
  if (regionSeg && (!/^\d{5}$/.test(regionSeg[1]) || (regionSeg[2] !== undefined && !/^\d{10}$/.test(regionSeg[2])))) {
    return NextResponse.rewrite(new URL("/__complex-not-found", request.url));
  }

  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({
          request: { headers: request.headers },
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  // 세션 자동 갱신 — Supabase 장애 시에도 공개 페이지는 정상 동작
  let user = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data.user;
  } catch {
    // Supabase 장애 시 미인증 상태로 처리
  }

  const pathname = request.nextUrl.pathname;

  // 관리자 경로 보호: 미인증 또는 admin 역할 아닌 경우 차단
  const isAdminPath = ADMIN_PATHS.some((p) => pathname.startsWith(p));
  if (isAdminPath) {
    if (!user) {
      const loginUrl = new URL("/login", request.url);
      if (!pathname.startsWith("/login") && !pathname.startsWith("/signup")) {
        loginUrl.searchParams.set("redirect", pathname);
      }
      return NextResponse.redirect(loginUrl);
    }
    // 관리자 user_id 가 아니면 차단 (ADMIN_USER_IDS 미설정 시 전원 차단 = 안전한 쪽 실패)
    const adminIds = adminUserIds();
    if (adminIds.size === 0) {
      console.warn("[proxy] ADMIN_USER_IDS 미설정 — /admin 전원 차단");
    }
    if (!adminIds.has(user.id)) {
      return NextResponse.redirect(new URL("/", request.url));
    }
  }

  // 로그인 필수 경로 보호 (/verify)
  const isAuthRequired = AUTH_REQUIRED_PATHS.some((p) => pathname.startsWith(p));
  if (isAuthRequired && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // 로그인 사용자가 /login, /signup 접근 시 홈으로 리다이렉트
  // /verify 는 인증 후만 접근 의도라 제외 (AUTH_REQUIRED_PATHS 에 포함)
  // 비밀번호 화면 둘(/forgot-password · /reset-password)도 제외 — 메일 링크는 로그인된 채로 도착하고,
  // 로그인한 사람도 메일을 다시 요청할 수 있어야 한다.
  const isAuthPage = pathname === "/login" || pathname === "/signup";
  if (isAuthPage && user) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
