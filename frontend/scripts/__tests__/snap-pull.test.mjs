/**
 * snap-pull.mjs 단위 테스트 (세션 603)
 * 실행: npx vitest run scripts/__tests__/snap-pull.test.mjs
 *
 * 이 도구가 틀리면 「옛본을 새 기준 그림으로 커밋」·「새 그림을 빠뜨림」처럼 CI 초록인 채 지나간다.
 * 그래서 갈라내기(제 접미사·변경·신규)와 거절(하나라도 틀리면 아무것도 안 넣음)을 붙잡는다.
 * 진짜 gh 는 부르지 않는다 — gh 자리에 가짜를 넣고, 오류 글과 기록 줄은 실제 출력에서 옮겨 왔다.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { countWritten, main, PROJECTS } from "../snap-pull.mjs";

let DIR, PULLED, E2E, lines;

beforeEach(() => {
  DIR = mkdtempSync(join(tmpdir(), "snap-pull-"));
  PULLED = join(DIR, "pulled");
  E2E = join(DIR, "e2e");
  mkdirSync(E2E);
  lines = [];
});
afterEach(() => rmSync(DIR, { recursive: true, force: true }));

/** 머리 24바이트만 진짜인 작은 PNG. body 를 바꾸면 크기는 같고 sha 만 다른 그림이 된다 */
function makePng(width, height, body = "") {
  const head = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
  const size = Buffer.alloc(8);
  size.writeUInt32BE(width, 0);
  size.writeUInt32BE(height, 4);
  return Buffer.concat([head, size, Buffer.from(body)]);
}

function put(root, rel, png) {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, png);
  return path;
}

/** 꾸러미 폴더와 레포 폴더에 그림을 깐다: { "<프로젝트>/<상대 경로>": png } · { "<상대 경로>": png } */
function layout({ pulled = {}, repo = {} }) {
  for (const [rel, png] of Object.entries(pulled)) put(PULLED, rel, png);
  for (const [rel, png] of Object.entries(repo)) put(E2E, rel, png);
}

const run = (argv, gh = () => { throw new Error("이 시험에서는 gh 를 부르면 안 된다"); }) =>
  main([...argv, "--e2e", E2E], { gh, log: (s) => lines.push(s) });
const output = () => lines.join("\n");

const HOME = "home.spec.ts-snapshots/home-public-linux.png";
const NEW = "new.spec.ts-snapshots/new-public-linux.png";
const SAME = "blog.spec.ts-snapshots/blog-public-linux.png";

/** 변경 1 + 신규 1 + 같음 1 이 섞인 public 꾸러미 */
function mixedPublic() {
  layout({
    pulled: {
      [`public/${HOME}`]: makePng(1280, 3334),
      [`public/${NEW}`]: makePng(390, 700),
      [`public/${SAME}`]: makePng(800, 600),
    },
    repo: { [HOME]: makePng(1280, 3489), [SAME]: makePng(800, 600) },
  });
}

describe("compare — 달라진 장 가르기", () => {
  it("변경·신규만 찍고 가로×세로 전 → 후가 맞다(같은 장은 안 찍는다)", () => {
    mixedPublic();
    expect(run(["compare", PULLED])).toBe(0);
    expect(output()).toContain("변경: home-public-linux.png | 1280×3489 → 1280×3334 |");
    expect(output()).toContain("신규: new-public-linux.png | 390×700 |");
    expect(output()).not.toContain("blog-public-linux.png");
    expect(output()).toContain("[public] 제 접미사 3장 · 변경 1 · 신규 1");
  });

  it("크기가 같아도 내용이 다르면 변경이다", () => {
    layout({ pulled: { [`public/${HOME}`]: makePng(10, 20, "새") }, repo: { [HOME]: makePng(10, 20, "옛") } });
    run(["compare", PULLED]);
    expect(output()).toContain("변경: home-public-linux.png | 10×20 → 10×20 |");
  });

  it("꾸러미에 섞여 온 다른 프로젝트 그림(옛본)은 세지 않는다", () => {
    // 두 꾸러미 모두 세 장이 담겨 오지만 제 것은 admin 1장 · admin-mobile 2장.
    // 이름이 겹치는 두 프로젝트(admin 과 admin-mobile)를 골라 접미사가 섞이지 않는지도 본다.
    const all = {
      "a.spec.ts-snapshots/a-admin-linux.png": makePng(1, 1),
      "a.spec.ts-snapshots/a-admin-mobile-linux.png": makePng(2, 2),
      "b.spec.ts-snapshots/b-admin-mobile-linux.png": makePng(3, 3),
    };
    for (const p of ["admin", "admin-mobile"]) {
      layout({ pulled: Object.fromEntries(Object.entries(all).map(([rel, png]) => [`${p}/${rel}`, png])) });
    }
    run(["compare", PULLED]);
    expect(output()).toContain("[admin] 제 접미사 1장 · 변경 0 · 신규 1");
    expect(output()).toContain("[admin-mobile] 제 접미사 2장 · 변경 0 · 신규 2");
    expect(output()).toContain("[public] 꾸러미 없음");
  });

  it("꾸러미가 하나도 없는 폴더나 없는 e2e 폴더는 「변경 0」이 아니라 끝 코드 2", () => {
    mkdirSync(PULLED);
    expect(run(["compare", PULLED])).toBe(2);
    expect(output()).toContain("꾸러미가 하나도 없다");
    mixedPublic();
    expect(main(["compare", PULLED, "--e2e", join(DIR, "없음")], { log: (s) => lines.push(s) })).toBe(2);
    expect(output()).toContain("e2e 폴더가 없다");
  });
});

describe("take — 고른 장만 넣기", () => {
  it("변경·신규를 레포 쪽 같은 자리에 넣고 바이트가 꾸러미 것과 같다", () => {
    mixedPublic();
    expect(run(["take", PULLED, "home-public-linux.png", "new-public-linux.png"])).toBe(0);
    for (const rel of [HOME, NEW]) {
      expect(readFileSync(join(E2E, rel)).equals(readFileSync(join(PULLED, "public", rel)))).toBe(true);
    }
    expect(lines.filter((l) => l.startsWith("넣음"))).toHaveLength(2);
  });

  // 넣어도 되는 이름을 **앞에** 두어, 앞에서부터 하나씩 넣다가 멈추는 꼴도 잡는다.
  it.each([
    ["레포와 같은 장", "blog-public-linux.png", "레포 것과 같다"],
    ["꾸러미에 없는 이름", "ghost-public-linux.png", "없는 이름"],
    ["프로젝트 접미사가 아닌 이름", "home.png", "제 접미사"],
    ["같은 이름이 두 곳", "twin-public-linux.png", "2곳"],
  ])("%s 하나가 섞이면 전부 거절하고 레포 그림은 그대로다", (_label, bad, why) => {
    mixedPublic();
    layout({
      pulled: {
        "public/x.spec.ts-snapshots/twin-public-linux.png": makePng(5, 5),
        "public/y.spec.ts-snapshots/twin-public-linux.png": makePng(6, 6),
      },
    });
    const before = readFileSync(join(E2E, HOME));
    expect(run(["take", PULLED, "home-public-linux.png", bad])).toBe(2);
    expect(output()).toContain(why);
    expect(readFileSync(join(E2E, HOME)).equals(before)).toBe(true);
    expect(readdirSync(E2E).sort()).toEqual(["blog.spec.ts-snapshots", "home.spec.ts-snapshots"]);
  });

  it("다른 프로젝트 꾸러미에만 옛본으로 담긴 이름은 거절한다", () => {
    layout({
      pulled: { [`admin/${HOME}`]: makePng(1, 1), "admin/a.spec.ts-snapshots/a-admin-linux.png": makePng(2, 2) },
      repo: { [HOME]: makePng(9, 9) },
    });
    expect(run(["take", PULLED, "home-public-linux.png"])).toBe(2);
    expect(readFileSync(join(E2E, HOME)).equals(makePng(9, 9))).toBe(true);
  });
});

/** 실제 기록 줄(run 53036931695)의 꼴: 「잡 이름 \t 단계 \t 시각 경로 …」 */
const logLine = (project, rel, kind) => {
  const path = `/home/runner/work/naver-estate-web/naver-estate-web/frontend/e2e/${rel}`;
  const text =
    kind === "신규"
      ? `Error: A snapshot doesn't exist at ${path}, writing actual.`
      : `${path} is re-generated, writing actual.`;
  return `Frontend E2E (${project})\tRun E2E (${project})\t2026-12-31T21:01:25.2346646Z ${text}`;
};

describe("countWritten — 기록에서 새로 쓴 장 세기", () => {
  it("같은 그림 두 줄은 1장이고, 두 꼴 모두 프로젝트별로 갈라 센다", () => {
    const mobile = "m.spec.ts-snapshots/m-public-visual-mobile-linux.png";
    const log = [
      logLine("public", HOME, "변경"),
      logLine("public", HOME, "변경"),
      logLine("public", NEW, "신규"),
      logLine("public", NEW, "신규"),
      logLine("public-visual-mobile", mobile, "변경"),
      logLine("public-visual-mobile", mobile, "변경"),
      // 새로 쓰지 않은 줄(비교 실패·일반 줄)은 안 센다
      `Frontend E2E (admin)\tRun\tt Expected: /x/frontend/e2e/a.spec.ts-snapshots/a-admin-linux.png`,
    ].join("\n");
    expect(countWritten(log)).toEqual({
      admin: 0,
      "admin-mobile": 0,
      public: 2,
      "public-visual": 0,
      "public-visual-mobile": 1,
    });
  });
});

describe("fetch — 꾸러미 받기", () => {
  /** gh 가짜: public 만 받아지고 나머지는 failWith 오류. 불린 인자를 calls 에 남긴다 */
  function fakeGh({ log = "", failWith = "no artifact matches any of the names or patterns provided\n" } = {}) {
    const calls = [];
    const gh = (args) => {
      calls.push(args);
      if (args[1] === "view") return log;
      const [name, dest] = [args[args.indexOf("-n") + 1], args[args.indexOf("-D") + 1]];
      if (name !== "updated-snapshots-public") throw Object.assign(new Error("Command failed"), { stderr: failWith });
      put(dest, HOME, makePng(1280, 3334));
      return "";
    };
    return { gh, calls };
  }

  it("받을 폴더가 비어 있지 않으면 gh 를 한 번도 안 부르고 끝 코드 2 · 있던 파일은 그대로", () => {
    const kept = put(PULLED, "남의것.txt", Buffer.from("그대로"));
    const { gh, calls } = fakeGh();
    expect(run(["fetch", "123", PULLED], gh)).toBe(2);
    expect(calls).toHaveLength(0);
    expect(readFileSync(kept, "utf-8")).toBe("그대로");
  });

  it("꾸러미 다섯을 이름을 정해서만 받고, 없는 것은 알리고 계속하며, 기록과 맞댄다", () => {
    layout({ repo: { [HOME]: makePng(1280, 3489) } });
    const { gh, calls } = fakeGh({ log: [logLine("public", HOME, "변경"), logLine("public", HOME, "변경")].join("\n") });
    expect(run(["fetch", "123", PULLED, "--repo", "o/r"], gh)).toBe(0);
    // 이름(-n) 없는 받기·무늬(-p) 받기가 끼면 로그인 상태 꾸러미가 내려온다 → 인자를 통째로 붙잡는다
    expect(calls).toEqual([
      ...["admin", "admin-mobile", "public", "public-visual", "public-visual-mobile"].map((p) => [
        "run", "download", "123", "-R", "o/r", "-n", `updated-snapshots-${p}`, "-D", join(PULLED, p),
      ]),
      ["run", "view", "123", "-R", "o/r", "--log"],
    ]);
    expect(output()).toContain("꾸러미 없음: admin-mobile");
    expect(output()).toContain("[public] 제 접미사 1장 · 변경 1 · 신규 0");
    expect(output()).toContain("public: 기록 1 · sha 로 가른 장 1 → 같음");
  });

  it("기록에는 있는데 달라진 장이 없으면 「다름」이라 알린다", () => {
    layout({ repo: { [HOME]: makePng(1280, 3334) } });
    run(["fetch", "123", PULLED], fakeGh({ log: logLine("public", HOME, "변경") }).gh);
    expect(output()).toContain("public: 기록 1 · sha 로 가른 장 0 → 다름");
  });

  it("로그인·네트워크 실패는 「꾸러미 없음」이 아니라 「받기 실패」 + 끝 코드 1", () => {
    const { gh } = fakeGh({ failWith: "HTTP 401: Bad credentials" });
    expect(run(["fetch", "123", PULLED], gh)).toBe(1);
    expect(output()).toContain("받기 실패: admin — HTTP 401: Bad credentials");
    expect(output()).not.toContain("꾸러미 없음: admin");
  });

  it("실행 번호가 숫자가 아니면 gh 를 안 부르고 끝 코드 2", () => {
    const { gh, calls } = fakeGh();
    expect(run(["fetch", "-p", PULLED], gh)).toBe(2);
    expect(calls).toHaveLength(0);
    expect(existsSync(PULLED)).toBe(false);
  });
});

describe("쓰는 법", () => {
  it.each([[[]], [["모르는명령"]], [["compare"]], [["take", "폴더만"]], [["compare", "x", "--모름", "y"]]])(
    "%j → 쓰는 법을 찍고 끝 코드 2",
    (argv) => {
      expect(main(argv, { log: (s) => lines.push(s) })).toBe(2);
      expect(output()).toContain("snap-pull.mjs fetch <RUN_ID>");
    },
  );

  it("--e2e 를 안 주면 이 레포의 e2e 폴더와 맞댄다(부른 폴더와 무관)", () => {
    // 레포에 실제로 있는 그림과 같은 상대 경로를 꾸러미에 넣어 「신규」가 아니라 「변경」으로 나오는지 본다
    const rel = "public-flow.spec.ts-snapshots/home-public-visual-linux.png";
    layout({ pulled: { [`public-visual/${rel}`]: makePng(1, 1) } });
    expect(main(["compare", PULLED], { log: (s) => lines.push(s) })).toBe(0);
    expect(output()).toContain("변경: home-public-visual-linux.png");
  });

  it("프로젝트 목록이 ci.yml 의 e2e matrix 와 같다", () => {
    const ci = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../.github/workflows/ci.yml"), "utf-8");
    const matrix = ci.match(/^\s*project:\s*\[([^\]]+)\]/m)[1].split(",").map((s) => s.trim());
    expect([...PROJECTS].sort()).toEqual(matrix.sort());
  });
});
