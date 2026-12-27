"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";

export default function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [paidUntil, setPaidUntil] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  // SSR/CSR mismatch 방지 — 첫 렌더는 항상 placeholder, 이후 실제 UI
  // Why: Supabase 세션 비동기 로드 결과가 서버(null)와 클라이언트(user)에서 달라
  // React 19가 BAILOUT_TO_CLIENT_SIDE_RENDERING으로 전체 페이지 onClick 핸들러 미부착
  useEffect(() => {
    setMounted(true);
  }, []);

  const isMountedRef = useRef(true);
  const prevTokenRef = useRef<string | null>(null);
  useEffect(() => {
    return () => { isMountedRef.current = false; };
  }, []);

  useEffect(() => {
    // Why: StrictMode(dev) 는 mount→cleanup→mount 를 이중 실행하는데, 위 cleanup effect 가
    // 내린 isMountedRef 를 다시 올리는 곳이 없어 2번째 실행의 getSession/onAuthStateChange
    // 후속이 전부 조기 이탈했다(헤더가 로그아웃 상태로 굳음 — next 16.3.4 admin E2E 회귀 실측, 세션 395).
    isMountedRef.current = true;
    const supabase = createClient();

    const fetchRoleFromSupabase = async () => {
      if (!isMountedRef.current) return;
      const { data: { user } } = await supabase.auth.getUser();
      if (user && isMountedRef.current) {
        const { data } = await supabase
          .from("user_profiles")
          .select("role")
          .eq("user_id", user.id)
          .single();
        if (data) setUserRole(data.role || null);
      }
    };

    const fetchProfile = async (accessToken: string) => {
      if (accessToken === prevTokenRef.current) return;
      prevTokenRef.current = accessToken;
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL;
        if (apiUrl) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 15_000);
          try {
            const res = await fetch(`${apiUrl}/api/users/me`, {
              headers: { Authorization: `Bearer ${accessToken}` },
              signal: controller.signal,
            });
            if (res.ok && isMountedRef.current) {
              const data = await res.json();
              setUserRole(data.role || null);
              setPaidUntil(data.paid_until || null);
            } else if (res.status === 401 && isMountedRef.current) {
              await supabase.auth.signOut();
              setUserRole(null);
              setPaidUntil(null);
            }
          } catch {
            await fetchRoleFromSupabase();
          } finally { clearTimeout(timer); }
        } else {
          await fetchRoleFromSupabase();
        }
      } catch (e) {
        // profile fetch 실패해도 로그인 상태 (userEmail) 유지 — role 만 null 로 남음
        // Why: 네트워크 일시 장애 시 헤더가 갑자기 로그아웃 상태로 안 변하게
        console.error("[Header] profile fetch failed (role unavailable):", e);
      }
    };

    // 현재 세션 확인
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!isMountedRef.current) return;
        setUserEmail(session?.user?.email ?? null);
        if (session?.access_token) {
          fetchProfile(session.access_token);
        }
      } catch {
        if (isMountedRef.current) setUserEmail(null);
      }
    })();

    // 인증 상태 변화 감지
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMountedRef.current) return;
      setUserEmail(session?.user?.email ?? null);
      if (session?.access_token) {
        fetchProfile(session.access_token);
      } else {
        setUserRole(null);
        setPaidUntil(null);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleLogout = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    setUserEmail(null);
    setUserRole(null);
    setPaidUntil(null);
    router.refresh();
  };

  const isAdmin = userRole === "admin";
  // D-day 기준 시각 — 렌더 중 Date.now() 호출은 react-hooks 검사가 막으므로
  // 상태 초기값 함수와 경로 변경 effect 에서만 잰다(경로가 바뀔 때마다 다시 계산되는 것은 그대로).
  const [now, setNow] = useState(() => Date.now());
  // 구독 D-day — paid_until 이 미래면 남은 일수(올림). 만료·없음이면 null (뱃지 미표시).
  const subDaysLeft = (() => {
    if (!paidUntil) return null;
    const ms = new Date(paidUntil).getTime() - now;
    if (Number.isNaN(ms) || ms <= 0) return null;
    return Math.ceil(ms / 86_400_000);
  })();
  const [mobileOpen, setMobileOpen] = useState(false);

  // 경로 변경 시 모바일 메뉴 닫기 (계산기 드롭다운은 Radix 가 자체 관리) + D-day 기준 시각 갱신
  useEffect(() => {
    setMobileOpen(false);
    setNow(Date.now());
  }, [pathname]);

  const toolsActive = pathname?.startsWith("/tools") ?? false;
  const navLinks = [
    // 세션 314: "검색" 메뉴 제거 — 홈(/)이 검색 경험을 흡수(SearchExperience). 홈이 검색 입구 겸함.
    { href: "/", label: "홈", active: pathname === "/" },
    { href: "/mibunyang", label: "미분양", active: pathname?.startsWith("/mibunyang") },
    // 세션 511: 공인중개사 실무 공간(/broker) — 날짜·서식·계산 모음
    // active 는 "/broker" 와 그 아래만 — 접두어가 겹치는 다른 주소(/brokerage 등)에서 켜지지 않게
    { href: "/broker", label: "중개 실무", active: pathname === "/broker" || (pathname?.startsWith("/broker/") ?? false) },
    // 세션 582: 정부 발표 소식 모음(/news) — active 는 위 /broker 와 같은 판정
    { href: "/news", label: "새 소식", active: pathname === "/news" || (pathname?.startsWith("/news/") ?? false) },
    // 세션 400: "요금제" 메뉴 제거 — 무료 전환으로 /pricing 진입 차단(lib/locked-paths.ts).
    { href: "/blog", label: "블로그", active: pathname?.startsWith("/blog") },
    { href: "/help", label: "도움말", active: pathname === "/help" },
    ...(isAdmin ? [{ href: "/admin", label: "관리", active: pathname?.startsWith("/admin") }] : []),
  ];

  return (
    <header className="bg-brand-navy text-white sticky top-0 z-50 no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-14">
          {/* 로고 — 「그집」 흰색 + 「얼마」 주황(색 = 세션 508 · 이름 = 세션 569) */}
          <Link href="/" className="flex items-center" aria-label="그집얼마 홈">
            <span className="text-xl font-black tracking-tight text-white">
              그집<span className="text-brand-orange">얼마</span>
            </span>
          </Link>

          {/* 데스크톱 네비게이션 */}
          <nav className="hidden md:flex items-center gap-4">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`text-sm font-medium ${
                  link.active ? "text-brand-orange" : "text-white hover:text-brand-orange"
                }`}
              >
                {link.label}
              </Link>
            ))}

            {/* 계산기 드롭다운 — Radix (ESC·외부클릭·focus trap·keyboard nav 자동) */}
            <DropdownMenu>
              <DropdownMenuTrigger
                className={`text-sm font-medium outline-none ${
                  toolsActive ? "text-brand-orange" : "text-white hover:text-brand-orange"
                }`}
              >
                계산기 ▾
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-40">
                <DropdownMenuItem asChild>
                  <Link href="/tools/second-mortgage">후순위 대출 한도</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/tools/brokerage-fee">중개수수료</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/tools/acquisition-tax">취득세</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/tools/transfer-tax">양도소득세</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/tools/property-tax">보유세</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/tools/area-converter">평·㎡ 변환</Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {!mounted ? (
              <div className="w-20 h-8.5" aria-hidden />
            ) : userEmail ? (
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  {isAdmin && (
                    <span className="text-xs bg-brand-orange text-brand-navy px-2 py-0.5 rounded-md font-semibold">
                      관리자
                    </span>
                  )}
                  {userRole === "expert" && (
                    <span className="text-xs bg-white text-brand-navy px-2 py-0.5 rounded-md font-semibold">
                      전문가
                    </span>
                  )}
                  {/* 세션 400: 요금제가 잠겨 링크 제거 — 남은 기간 표시만 유지 */}
                  {subDaysLeft !== null && (
                    <span className="text-xs bg-brand-orange-soft text-brand-orange-text px-2 py-0.5 rounded-md font-semibold">
                      구독 D-{subDaysLeft}
                    </span>
                  )}
                  {/* 세션 401: 이메일을 항상 노출하지 않고 "내 계정 ▾" 안으로 옮겼다.
                      이유 = 로그인 상태로 찍히는 시각회귀 baseline PNG 5장(admin 4 + complex 1)에
                      실계정 이메일이 픽셀로 박혀 public 레포에 공개되던 것(세션 400 발견).
                      화면에서 감추면 사진에도 안 박히므로 mask 같은 땜질이 불필요하다.
                      모바일 드로어(:279 mobileOpen 게이트)는 이미 클릭 후에만 보여 그대로 둔다.
                      Radix 라 ESC·외부클릭·포커스 트랩 자동 — frontend/CLAUDE.md §모달 규칙 충족. */}
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      className="text-xs text-brand-on-navy-muted hover:text-white outline-none hidden sm:inline"
                      aria-label="내 계정"
                    >
                      내 계정 ▾
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-50">
                      <DropdownMenuLabel className="break-all font-normal text-brand-muted">
                        {userEmail}
                      </DropdownMenuLabel>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <button
                  onClick={handleLogout}
                  className="text-sm font-medium text-white hover:bg-white/10 border border-brand-navy-line rounded-md px-3 py-1.5"
                >
                  로그아웃
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="text-sm font-medium text-white hover:bg-white/10 border border-brand-navy-line rounded-md px-3 py-1.5"
              >
                로그인
              </Link>
            )}
          </nav>

          {/* 모바일 햄버거 버튼 */}
          <button
            className="md:hidden p-2 text-white hover:text-brand-orange"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={mobileOpen ? "메뉴 닫기" : "메뉴 열기"}
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {mobileOpen ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* 모바일 메뉴 */}
      {mobileOpen && (
        <>
          <div className="fixed inset-0 top-14 bg-black/30 z-40 md:hidden" onClick={() => setMobileOpen(false)} />
          <nav className="fixed top-14 right-0 bottom-0 w-64 bg-brand-navy text-white shadow-xl z-50 p-4 flex flex-col gap-1 md:hidden overflow-y-auto">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`min-h-11 flex items-center px-3 rounded-lg text-base font-medium ${
                  link.active ? "text-brand-orange bg-white/10" : "text-white hover:bg-white/10"
                }`}
              >
                {link.label}
              </Link>
            ))}

            {/* 계산기 그룹 (모바일은 토글 없이 자식 2개 항상 표시) */}
            <div
              className={`min-h-11 flex items-center px-3 rounded-lg text-base font-medium ${
                toolsActive ? "text-brand-orange" : "text-white"
              }`}
            >
              계산기
            </div>
            <Link
              href="/tools/second-mortgage"
              className={`min-h-11 flex items-center pl-7 pr-3 rounded-lg text-sm ${
                pathname === "/tools/second-mortgage"
                  ? "text-brand-orange bg-white/10"
                  : "text-white hover:bg-white/10"
              }`}
            >
              후순위 대출 한도
            </Link>
            <Link
              href="/tools/brokerage-fee"
              className={`min-h-11 flex items-center pl-7 pr-3 rounded-lg text-sm ${
                pathname === "/tools/brokerage-fee"
                  ? "text-brand-orange bg-white/10"
                  : "text-white hover:bg-white/10"
              }`}
            >
              중개수수료
            </Link>
            <Link
              href="/tools/acquisition-tax"
              className={`min-h-11 flex items-center pl-7 pr-3 rounded-lg text-sm ${
                pathname === "/tools/acquisition-tax"
                  ? "text-brand-orange bg-white/10"
                  : "text-white hover:bg-white/10"
              }`}
            >
              취득세
            </Link>
            <Link
              href="/tools/transfer-tax"
              className={`min-h-11 flex items-center pl-7 pr-3 rounded-lg text-sm ${
                pathname === "/tools/transfer-tax"
                  ? "text-brand-orange bg-white/10"
                  : "text-white hover:bg-white/10"
              }`}
            >
              양도소득세
            </Link>
            <Link
              href="/tools/property-tax"
              className={`min-h-11 flex items-center pl-7 pr-3 rounded-lg text-sm ${
                pathname === "/tools/property-tax"
                  ? "text-brand-orange bg-white/10"
                  : "text-white hover:bg-white/10"
              }`}
            >
              보유세
            </Link>
            <Link
              href="/tools/area-converter"
              className={`min-h-11 flex items-center pl-7 pr-3 rounded-lg text-sm ${
                pathname === "/tools/area-converter"
                  ? "text-brand-orange bg-white/10"
                  : "text-white hover:bg-white/10"
              }`}
            >
              평·㎡ 변환
            </Link>

            <hr className="my-2 border-brand-navy-line" />

            {userEmail ? (
              <>
                <div className="px-3 py-2">
                  <div className="flex items-center gap-1.5 mb-1">
                    {isAdmin && (
                      <span className="text-xs bg-brand-orange text-brand-navy px-2 py-0.5 rounded-md font-semibold">관리자</span>
                    )}
                    {userRole === "expert" && (
                      <span className="text-xs bg-white text-brand-navy px-2 py-0.5 rounded-md font-semibold">전문가</span>
                    )}
                    {subDaysLeft !== null && (
                      <span className="text-xs bg-brand-orange-soft text-brand-orange-text px-2 py-0.5 rounded-md font-semibold">구독 D-{subDaysLeft}</span>
                    )}
                  </div>
                  <span className="text-sm text-brand-on-navy-muted break-all">{userEmail}</span>
                </div>
                <button
                  onClick={handleLogout}
                  className="min-h-11 flex items-center px-3 rounded-lg text-base font-medium text-white hover:bg-white/10 w-full"
                >
                  로그아웃
                </button>
              </>
            ) : (
              <Link
                href="/login"
                className="min-h-11 flex items-center px-3 rounded-lg text-base font-medium text-white hover:bg-white/10"
              >
                로그인
              </Link>
            )}
          </nav>
        </>
      )}
    </header>
  );
}
