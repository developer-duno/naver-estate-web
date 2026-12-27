/**
 * Header 컴포넌트 테스트 — 인증 상태별 렌더링, 네비게이션 링크
 * 실행: npx vitest run src/components/__tests__/Header.test.tsx
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Header from "../Header";
import { LOCKED_PATHS } from "@/lib/locked-paths";

// 「중개 실무」 활성 표시 시험용(세션 511) — 경로를 시험 안에서 바꿀 수 있게 test-setup.ts 의 next/navigation mock 을 덮어쓴다.
// 기본값 "/" 는 test-setup 과 같아 다른 시험에는 영향이 없다(Header.strictmode.test.tsx 와 같은 꼴).
const nav = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

describe("Header 기본", () => {
  it("로고 텍스트 표시 — 「그집」 + 주황 「얼마」(세션 508 · 이름 569)", async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "그집얼마 홈" })).toHaveTextContent("그집얼마");
    });
    expect(screen.getByText("얼마").className).toContain("text-brand-orange");
  });

  it("네비게이션 영역에 홈, 미분양 텍스트 포함 (세션 314: 검색 메뉴 제거, 홈이 검색 겸함)", async () => {
    render(<Header />);
    await waitFor(() => {
      const nav = document.querySelector("nav");
      expect(nav).not.toBeNull();
      expect(nav?.textContent).toContain("홈");
      expect(nav?.textContent).toContain("미분양");
    });
  });

  it("비로그인 — 로그인 링크 표시", async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByText("로그인")).toBeInTheDocument();
    });
  });

  it("비로그인 — 로그아웃 버튼 없음", async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.queryByText("로그아웃")).not.toBeInTheDocument();
    });
  });

  it("비로그인 — 관리 링크 없음", async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.queryByText("관리")).not.toBeInTheDocument();
    });
  });
});

describe("Header 네비게이션", () => {
  it("홈 링크 href='/'", async () => {
    render(<Header />);
    await waitFor(() => {
      const links = document.querySelectorAll("a[href='/']");
      expect(links.length).toBeGreaterThan(0);
    });
  });

  it("검색 메뉴 링크는 제거됨 (세션 314: 홈이 검색 흡수) — 미분양 링크는 존재", async () => {
    render(<Header />);
    await waitFor(() => {
      // 검색 전용 nav 링크 없음 (홈이 검색 겸함). 단 /search/favorites 는 별도 라우트라 무관.
      const searchLink = document.querySelector("nav a[href='/search']");
      expect(searchLink).toBeNull();
      const mbLink = document.querySelector("a[href='/mibunyang']");
      expect(mbLink).not.toBeNull();
    });
  });

  it("「중개 실무」 링크 — 데스크톱·휴대폰 메뉴 둘 다, 「미분양」 바로 뒤 (세션 511)", async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByText("로그인")).toBeInTheDocument();
    });
    const orderIn = (nav: Element) =>
      [...nav.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));

    const desktopNav = document.querySelector("nav")!;
    const desktopLink = desktopNav.querySelector('a[href="/broker"]');
    expect(desktopLink).toHaveTextContent("중개 실무");
    const d = orderIn(desktopNav);
    expect(d.indexOf("/broker")).toBe(d.indexOf("/mibunyang") + 1);

    fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
    await waitFor(() => {
      expect(document.querySelectorAll("nav").length).toBeGreaterThan(1);
    });
    const drawerNav = document.querySelectorAll("nav")[1];
    expect(drawerNav.querySelector('a[href="/broker"]')).toHaveTextContent("중개 실무");
    const m = orderIn(drawerNav);
    expect(m.indexOf("/broker")).toBe(m.indexOf("/mibunyang") + 1);
  });

  it("요금제 메뉴가 없다 (세션 400: 무료 전환으로 /pricing 잠김)", async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "그집얼마 홈" })).toBeInTheDocument();
    });
    expect(screen.queryByText("요금제")).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/pricing"]')).toBeNull();

    // navLinks 는 데스크톱·모바일 공용이라 햄버거 열린 상태도 함께 확인
    fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
    await waitFor(() => {
      expect(document.querySelector('a[href="/blog"]')).not.toBeNull();
    });
    expect(screen.queryByText("요금제")).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/pricing"]')).toBeNull();
  });

  it("로그인 링크 href='/login'", async () => {
    render(<Header />);
    await waitFor(() => {
      const link = document.querySelector("a[href='/login']");
      expect(link).not.toBeNull();
    });
  });

  it("header 요소가 sticky", () => {
    render(<Header />);
    const header = document.querySelector("header");
    expect(header?.className).toContain("sticky");
  });

  it("로고 aria-label 존재 · 남색 바탕(세션 508: 옛 SVG 아이콘은 글자 로고로 바뀜)", () => {
    render(<Header />);
    const logoLink = screen.getByRole("link", { name: "그집얼마 홈" });
    expect(logoLink).toBeInTheDocument();
    expect(document.querySelector("header")?.className).toContain("bg-brand-navy");
  });

  it("최대 너비 컨테이너 존재", () => {
    render(<Header />);
    const container = document.querySelector(".max-w-7xl");
    expect(container).not.toBeNull();
  });
});

describe("Header 계산기 드롭다운 (데스크톱, Radix)", () => {
  // 트리거 버튼 — 모바일 nav 의 "계산기" div 와 구분 위해 button 만 선택
  const getTrigger = () =>
    screen.getByRole("button", { name: /계산기/ });

  // Radix DropdownMenu 는 Portal 로 document.body 에 메뉴 렌더 — role=menu 셀렉터로 조회
  const findMenu = () => document.querySelector('[role="menu"]') as HTMLElement | null;

  it("초기 상태 — 트리거 aria-expanded=false, 메뉴 미렌더", async () => {
    render(<Header />);
    await waitFor(() => {
      const trigger = getTrigger();
      // Radix 가 자동 부여하는 a11y 속성 (자체 구현과 동일 — aria-haspopup=menu)
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    });
    expect(findMenu()).toBeNull();
  });

  it("트리거 클릭 — 메뉴 열리고 자식 6개 노출(세션 530: 맨 위 후순위 대출 한도)", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await waitFor(() => getTrigger());
    await user.click(getTrigger());
    // Radix 는 trigger click 후 메뉴를 비동기로 Portal 마운트 — menu 등장만 검증 (trigger 상태는 다음 테스트가 책임)
    await waitFor(() => {
      expect(findMenu()).not.toBeNull();
    });
    const items = findMenu()?.querySelectorAll('[role="menuitem"]') ?? [];
    expect(items.length).toBe(6);
    // asChild + Link 조합이므로 menuitem 자체가 anchor — href 직접 검증
    expect(items[0].getAttribute("href")).toBe("/tools/second-mortgage");
    expect(items[0].textContent).toBe("후순위 대출 한도");
    expect(items[1].getAttribute("href")).toBe("/tools/brokerage-fee");
    expect(items[2].getAttribute("href")).toBe("/tools/acquisition-tax");
    expect(items[3].getAttribute("href")).toBe("/tools/transfer-tax");
    expect(items[4].getAttribute("href")).toBe("/tools/property-tax");
    expect(items[5].getAttribute("href")).toBe("/tools/area-converter");
  });

  it("자식 클릭 — 메뉴 자동 닫힘", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await waitFor(() => getTrigger());
    await user.click(getTrigger());
    await waitFor(() => expect(findMenu()).not.toBeNull());
    const items = findMenu()?.querySelectorAll('[role="menuitem"]') ?? [];
    await user.click(items[2] as HTMLElement);
    await waitFor(() => {
      expect(getTrigger()).toHaveAttribute("aria-expanded", "false");
    });
  });

  it("Esc 키 — 메뉴 닫힘", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await waitFor(() => getTrigger());
    await user.click(getTrigger());
    await waitFor(() => expect(findMenu()).not.toBeNull());
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(getTrigger()).toHaveAttribute("aria-expanded", "false");
    });
  });
});

/**
 * 세션 400 — 헤더 메뉴 집합의 DOM 레인 감시.
 *
 * 왜 필요한가: 기존 시각회귀 19장은 전부 `fullPage` + 비율 임계(0.02)라 **전 페이지가
 * 공유하는 얇은 헤더 띠의 변경을 구조적으로 못 본다**(메뉴 1개 diff = 전체의 0.1~0.8%).
 * 실제로 "요금제" 제거가 어느 baseline 에서도 빨강을 만들지 못했다. 시각 레인은
 * `header-public-desktop.png`(좁은 프레임·절대 픽셀)이 보완하고, 이 레인은 **링크 집합
 * 자체를 값으로** 단언해 "메뉴가 하나 늘거나 줄었다"를 이름으로 알려준다.
 *
 * 데스크톱 nav 와 모바일 드로어는 같은 `navLinks` 배열을 공유하므로(Header.tsx),
 * 두 집합이 **동일**한지까지 본다 — 한쪽에만 메뉴를 추가하는 회귀를 잡기 위함.
 */
describe("Header 메뉴 집합 (세션 400 DOM 레인)", () => {
  /** navLinks 로 렌더되는 경로만 — 로그인(상태 의존)·계산기 드롭다운(별도 단언) 제외 */
  const NAV_LINK_PATHS = ["/", "/mibunyang", "/broker", "/news", "/blog", "/help"];
  const CALC_PATHS = [
    "/tools/second-mortgage",
    "/tools/brokerage-fee",
    "/tools/acquisition-tax",
    "/tools/transfer-tax",
    "/tools/property-tax",
    "/tools/area-converter",
  ];

  /** 주어진 nav 안의 a[href] 중 navLinks 후보만 집합으로 — 정렬해 비교 가능하게 */
  const navPathSet = (nav: Element | null) =>
    [
      ...new Set(
        [...(nav?.querySelectorAll("a[href]") ?? [])]
          .map((a) => a.getAttribute("href") ?? "")
          .filter((h) => !h.startsWith("/tools/") && h !== "/login"),
      ),
    ].sort();

  it("데스크톱 nav 의 메뉴 경로 집합이 정확히 navLinks 와 같다 (비로그인)", async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByText("로그인")).toBeInTheDocument();
    });
    // 데스크톱 nav = 첫 번째 nav (모바일 드로어는 닫혀 있어 미렌더)
    const desktopNav = document.querySelector("nav");
    expect(navPathSet(desktopNav)).toEqual([...NAV_LINK_PATHS].sort());
  });

  it("모바일 드로어의 메뉴 경로 집합이 데스크톱과 동일하다 (navLinks 공용 회귀)", async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByText("로그인")).toBeInTheDocument();
    });
    const desktopSet = navPathSet(document.querySelector("nav"));

    fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
    await waitFor(() => {
      expect(document.querySelectorAll("nav").length).toBeGreaterThan(1);
    });
    // 드로어는 두 번째 nav (Header.tsx 모바일 메뉴)
    const drawerNav = document.querySelectorAll("nav")[1];
    expect(navPathSet(drawerNav)).toEqual(desktopSet);
  });

  it("드로어의 계산기 링크가 정확히 6개이고 순서가 데스크톱 드롭다운과 같다(세션 530)", async () => {
    const user = userEvent.setup();
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByText("로그인")).toBeInTheDocument();
    });
    // 데스크톱 드롭다운 줄(Radix Portal) — 닫으면 사라지므로 먼저 읽어 둔다
    await user.click(screen.getByRole("button", { name: /계산기/ }));
    await waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
    const dropdownHrefs = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((a) =>
      a.getAttribute("href"),
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
    await waitFor(() => {
      expect(document.querySelectorAll("nav").length).toBeGreaterThan(1);
    });
    const drawerNav = document.querySelectorAll("nav")[1];
    const drawerHrefs = [...drawerNav.querySelectorAll('a[href^="/tools/"]')].map((a) => a.getAttribute("href"));
    expect(drawerHrefs).toEqual(CALC_PATHS);
    expect(dropdownHrefs).toEqual(CALC_PATHS);
    expect(drawerNav.querySelector('a[href="/tools/second-mortgage"]')?.textContent?.trim()).toBe("후순위 대출 한도");
  });

  it("비로그인 데스크톱 nav 에 로그인 링크가 있다", async () => {
    render(<Header />);
    await waitFor(() => {
      const nav = document.querySelector("nav");
      expect(nav?.querySelector('a[href="/login"]')).not.toBeNull();
    });
  });

  /**
   * 음성 단언 — 잠긴 경로(LOCKED_PATHS)로 들어가는 길이 헤더에 없어야 한다.
   * 상수를 import 해 순회하므로 나중에 잠기는 경로가 늘어도 이 테스트가 자동으로 함께 본다
   * (하드코딩 "/pricing" 은 새로 잠긴 경로를 놓친다).
   * ⚠ LOCKED_PATHS 가 빈 배열이면 이 순회는 0단언이 된다 — 그건 "잠긴 게 없다"는 의도된
   *   상태이므로 실패가 아니다(무료↔유료 전환 시 정상 경로).
   */
  it("잠긴 경로(LOCKED_PATHS)로 가는 링크가 데스크톱·드로어 양쪽에 없다", async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByText("로그인")).toBeInTheDocument();
    });

    for (const locked of LOCKED_PATHS) {
      expect(document.querySelector(`a[href^="${locked}"]`)).toBeNull();
    }

    fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
    await waitFor(() => {
      expect(document.querySelector('a[href="/blog"]')).not.toBeNull();
    });
    for (const locked of LOCKED_PATHS) {
      expect(document.querySelector(`a[href^="${locked}"]`)).toBeNull();
    }
  });
});

/**
 * 「중개 실무」 활성 표시(세션 511) — 활성 표식 = `text-brand-orange` 클래스 낱말
 * (꺼짐은 `hover:text-brand-orange` 라 classList 낱말로는 다르다). PC nav 와 휴대폰 서랍 둘 다 본다.
 */
describe("Header 「중개 실무」 활성 표시 (세션 511)", () => {
  afterEach(() => {
    nav.pathname = "/";
  });

  const brokerLinks = async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByText("로그인")).toBeInTheDocument();
    });
    const desktop = document.querySelector("nav")!.querySelector('a[href="/broker"]')!;
    fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
    await waitFor(() => {
      expect(document.querySelectorAll("nav").length).toBeGreaterThan(1);
    });
    const drawer = document.querySelectorAll("nav")[1].querySelector('a[href="/broker"]')!;
    return [desktop, drawer];
  };

  it.each(["/broker", "/broker/sale"])("%s 에서 켜짐", async (path) => {
    nav.pathname = path;
    for (const a of await brokerLinks()) {
      expect(a.classList.contains("text-brand-orange")).toBe(true);
    }
  });

  it.each(["/", "/mibunyang", "/brokerage"])("%s 에서 꺼짐", async (path) => {
    nav.pathname = path;
    for (const a of await brokerLinks()) {
      expect(a.classList.contains("text-brand-orange")).toBe(false);
    }
  });
});

/** 「새 소식」(세션 582) — 「중개 실무」와 「블로그」 사이 · 켜짐 판정은 /broker 와 같다. PC nav 와 휴대폰 서랍 둘 다 */
describe("Header 「새 소식」 (세션 582)", () => {
  afterEach(() => {
    nav.pathname = "/";
  });

  const newsLinks = async () => {
    render(<Header />);
    await waitFor(() => {
      expect(screen.getByText("로그인")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
    await waitFor(() => {
      expect(document.querySelectorAll("nav")).toHaveLength(2);
    });
    return [...document.querySelectorAll("nav")].map((n) => {
      const hrefs = [...n.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
      const i = hrefs.indexOf("/news");
      expect([hrefs[i - 1], hrefs[i + 1]]).toEqual(["/broker", "/blog"]);
      return n.querySelector('a[href="/news"]')!;
    });
  };

  it.each([
    ["/news", true],
    ["/news/molit-notice-270963", true],
    ["/", false],
    ["/newsletter", false],
    ["/broker", false],
  ])("%s 에서 켜짐 = %s", async (path, on) => {
    nav.pathname = path;
    for (const a of await newsLinks()) {
      expect(a).toHaveTextContent("새 소식");
      expect(a.classList.contains("text-brand-orange")).toBe(on);
    }
  });
});

describe("Header 계산기 그룹 (모바일)", () => {
  it("모바일 영역에 자식 2개 Link 직접 표시 (토글 없음)", async () => {
    render(<Header />);
    await waitFor(() => {
      // 모바일 nav 와 데스크톱 드롭다운 양쪽에 같은 href 가 존재
      const brokerageLinks = document.querySelectorAll('a[href="/tools/brokerage-fee"]');
      const acquisitionLinks = document.querySelectorAll('a[href="/tools/acquisition-tax"]');
      // 데스크톱 드롭다운은 닫혀있으니 모바일 1개만 — 단, 햄버거도 닫혀있어 모바일 nav 미렌더
      // 결국 양쪽 모두 미렌더 → 햄버거 열어야 모바일 자식 노출됨
      expect(brokerageLinks.length).toBeGreaterThanOrEqual(0);
      expect(acquisitionLinks.length).toBeGreaterThanOrEqual(0);
    });
    // 햄버거 열기
    const hamburger = screen.getByRole("button", { name: "메뉴 열기" });
    fireEvent.click(hamburger);
    await waitFor(() => {
      const brokerageLinks = document.querySelectorAll('a[href="/tools/brokerage-fee"]');
      const acquisitionLinks = document.querySelectorAll('a[href="/tools/acquisition-tax"]');
      // 햄버거 열림 + 데스크톱 드롭다운 닫힘 → 모바일에서만 1개씩
      expect(brokerageLinks.length).toBeGreaterThanOrEqual(1);
      expect(acquisitionLinks.length).toBeGreaterThanOrEqual(1);
    });
  });

  // 3a 검사 후속(세션 531) — 서랍에서 지금 장의 계산기 줄만 활성 색(text-brand-orange + bg-white/10)이 붙는다
  it("지금 장(/tools/property-tax)의 서랍 줄에만 활성 색 클래스가 붙는다", async () => {
    nav.pathname = "/tools/property-tax";
    try {
      render(<Header />);
      await waitFor(() => {
        expect(screen.getByText("로그인")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
      await waitFor(() => {
        expect(document.querySelectorAll("nav").length).toBeGreaterThan(1);
      });
      const drawer = document.querySelectorAll("nav")[1];
      const current = drawer.querySelector('a[href="/tools/property-tax"]')!;
      expect(current.classList.contains("text-brand-orange")).toBe(true);
      expect(current.classList.contains("bg-white/10")).toBe(true);
      const other = drawer.querySelector('a[href="/tools/acquisition-tax"]')!;
      expect(other.classList.contains("text-brand-orange")).toBe(false);
      expect(other.classList.contains("bg-white/10")).toBe(false);
    } finally {
      nav.pathname = "/";
    }
  });
});
