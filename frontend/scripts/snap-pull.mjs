#!/usr/bin/env node
/**
 * 다시 찍은 기준 그림(baseline) 꾸러미 받기·가르기·고른 장만 넣기 (세션 603)
 *
 * e2e/README.md 「baseline 재생성 절차」 ②③④ 를 대신한다. 손으로 할 때 틀리던 자리 셋을 막는다:
 *   ① 꾸러미는 **이름을 정해서만** 받는다 — 이름 없이 받으면 시험용 로그인 상태(admin-auth-state)까지 내려온다.
 *   ② 꾸러미마다 기준 그림 전량이 담겨 온다 — 제 접미사(`-<프로젝트>-linux.png`)만 새로 찍은 것이고 나머지는 옛본이다.
 *   ③ 레포에 없는 그림도 「신규」로 알린다(조용히 건너뛰면 새 기준 그림을 커밋에서 빠뜨린다).
 *
 * 까닭 가르기(어디가 달라졌나)는 짝 도구 snap_diff.py 몫이다.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** ci.yml e2e matrix 의 project 목록과 같다(snap_diff.py PROJECTS 도 짝) */
export const PROJECTS = ["admin", "admin-mobile", "public", "public-visual", "public-visual-mobile"];

const DEFAULT_REPO = "developer-duno/naver-estate-web";
const DEFAULT_E2E = resolve(dirname(fileURLToPath(import.meta.url)), "../e2e");

const USAGE = `쓰는 법(어느 폴더에서 불러도 된다):
  node frontend/scripts/snap-pull.mjs fetch <RUN_ID> <빈 폴더> [--repo <주인/이름>] [--e2e <e2e 폴더>]
      꾸러미 다섯을 받고 → 달라진 장을 가르고 → CI 기록의 새로 쓴 장 수와 맞댄다
  node frontend/scripts/snap-pull.mjs compare <받은 폴더> [--e2e <e2e 폴더>]
  node frontend/scripts/snap-pull.mjs take <받은 폴더> <파일 이름>… [--e2e <e2e 폴더>]
      내 변경으로 설명되는 장만 골라 레포에 넣는다(하나라도 목록에 없으면 아무것도 안 넣는다)`;

/** 쓰는 사람이 고칠 수 있는 잘못 — 끝 코드 2 */
class UsageError extends Error {}

const suffixOf = (project) => `-${project}-linux.png`;
const sha256 = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const isDir = (path) => existsSync(path) && statSync(path).isDirectory();

/** PNG 머리 24바이트에서 가로×세로. PNG 가 아니면 null */
export function pngSize(path) {
  const head = readFileSync(path).subarray(0, 24);
  if (head.length < 24 || head.toString("latin1", 1, 4) !== "PNG") return null;
  return `${head.readUInt32BE(16)}×${head.readUInt32BE(20)}`;
}

/** 폴더 아래 파일 전부를 그 폴더 기준 상대 경로(`/` 로 통일)로 */
function listFiles(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(root, join(e.parentPath, e.name)).replace(/\\/g, "/"))
    .sort();
}

/**
 * 받은 꾸러미를 레포 그림과 맞댄다.
 * 반환: 프로젝트마다 { project, missing, files: [{ rel, name, status: "변경"|"신규"|"같음", … }] }
 */
export function comparePackages(root, e2eDir) {
  if (!isDir(e2eDir)) throw new UsageError(`e2e 폴더가 없다: ${e2eDir}`);
  if (!PROJECTS.some((p) => isDir(join(root, p)))) {
    throw new UsageError(`꾸러미가 하나도 없다: ${root} (그 아래에 ${PROJECTS.join(" · ")} 폴더가 있어야 한다)`);
  }
  return PROJECTS.map((project) => {
    const base = join(root, project);
    if (!isDir(base)) return { project, missing: true, files: [] };
    const own = listFiles(base).filter((rel) => rel.endsWith(suffixOf(project)));
    const files = own.map((rel) => {
      const from = join(base, rel);
      const to = join(e2eDir, rel);
      const entry = { rel, name: basename(rel), from, to, after: pngSize(from) };
      if (!existsSync(to)) return { ...entry, status: "신규" };
      if (sha256(from) === sha256(to)) return { ...entry, status: "같음" };
      return { ...entry, status: "변경", before: pngSize(to) };
    });
    return { project, missing: false, files };
  });
}

const countOf = (pack, status) => pack.files.filter((f) => f.status === status).length;

function printCompare(packs, log) {
  const size = (s) => s ?? "크기 못 읽음(PNG 아님)";
  for (const pack of packs) {
    if (pack.missing) {
      log(`[${pack.project}] 꾸러미 없음`);
      continue;
    }
    for (const f of pack.files) {
      if (f.status === "변경") log(`  변경: ${f.name} | ${size(f.before)} → ${size(f.after)} | ${dirname(f.rel)}`);
      if (f.status === "신규") log(`  신규: ${f.name} | ${size(f.after)} | ${dirname(f.rel)}`);
    }
    const [changed, added] = [countOf(pack, "변경"), countOf(pack, "신규")];
    log(`[${pack.project}] 제 접미사 ${pack.files.length}장 · 변경 ${changed} · 신규 ${added}`);
  }
}

/**
 * CI 기록에서 새로 쓴 그림의 **종류 수**를 프로젝트별로 센다(한 장에 같은 줄이 두 번 찍힌다 — README ④).
 * 두 꼴 모두 본다: `<경로> is re-generated, writing actual.` · `A snapshot doesn't exist at <경로>, writing actual.`
 */
export function countWritten(logText) {
  const seen = Object.fromEntries(PROJECTS.map((p) => [p, new Set()]));
  for (const line of logText.split("\n")) {
    const path = line.match(/[/\\]e2e[/\\](\S+?\.png)\b.*writing actual/)?.[1];
    const project = path && PROJECTS.find((p) => path.endsWith(suffixOf(p)));
    if (project) seen[project].add(path);
  }
  return Object.fromEntries(PROJECTS.map((p) => [p, seen[p].size]));
}

/** gh 한 번 부르기 — 로그인은 부르는 쪽 환경 그대로 쓴다 */
function runGh(args) {
  return execFileSync("gh", args, {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 512 * 1024 * 1024,
    timeout: 10 * 60 * 1000,
  });
}

const reasonOf = (err) => String(err.stderr || err.message).trim().split("\n")[0];

function fetchCommand([runId, dest, ...extra], { repo, e2e }, { gh, log }) {
  if (!/^\d+$/.test(runId ?? "") || !dest || extra.length) throw new UsageError(USAGE);
  if (existsSync(dest) && (!isDir(dest) || readdirSync(dest).length > 0)) {
    throw new UsageError(`받을 폴더가 비어 있지 않다: ${dest} (지우지 않았다 — 새 폴더 이름을 준다)`);
  }
  if (!isDir(e2e)) throw new UsageError(`e2e 폴더가 없다: ${e2e}`);

  let failed = false;
  for (const p of PROJECTS) {
    try {
      gh(["run", "download", runId, "-R", repo, "-n", `updated-snapshots-${p}`, "-D", join(dest, p)]);
      log(`받음: ${p}`);
    } catch (err) {
      // 「그 이름의 꾸러미가 없음」만 없음으로 친다 — 로그인·네트워크 실패를 「없음」으로 적으면 덜 받은 줄 모른다.
      if (/no artifact matches any of the names|no valid artifacts found/.test(reasonOf(err))) {
        log(`꾸러미 없음: ${p}`);
      } else {
        failed = true;
        log(`받기 실패: ${p} — ${reasonOf(err)}`);
      }
    }
  }

  const packs = comparePackages(dest, e2e);
  printCompare(packs, log);

  let written;
  try {
    written = countWritten(gh(["run", "view", runId, "-R", repo, "--log"]));
  } catch (err) {
    log(`기록을 못 받아 장 수를 맞대지 못했다 — ${reasonOf(err)}`);
    return 1;
  }
  log("기록의 새로 쓴 장 수와 맞대기:");
  for (const pack of packs) {
    const mine = countOf(pack, "변경") + countOf(pack, "신규");
    const inLog = written[pack.project];
    log(`  ${pack.project}: 기록 ${inLog} · sha 로 가른 장 ${mine} → ${inLog === mine ? "같음" : "다름"}`);
  }
  return failed ? 1 : 0;
}

function compareCommand([root, ...extra], { e2e }, { log }) {
  if (!root || extra.length) throw new UsageError(USAGE);
  printCompare(comparePackages(root, e2e), log);
  return 0;
}

/** 넣을 수 없는 까닭. 넣어도 되면 null */
function refusal(name, found) {
  if (!PROJECTS.some((p) => name.endsWith(suffixOf(p)))) return "제 접미사(-<프로젝트>-linux.png)가 아니다";
  if (found.length === 0) return "그 접미사의 꾸러미에 없는 이름이다";
  if (found.length > 1) return `같은 이름이 ${found.length}곳에 있다(${found.map((f) => f.rel).join(" · ")})`;
  if (found[0].status === "같음") return "레포 것과 같다(sha256)";
  return null;
}

function takeCommand([root, ...names], { e2e }, { log }) {
  if (!root || names.length === 0) throw new UsageError(USAGE);
  const own = comparePackages(root, e2e).flatMap((pack) => pack.files);
  const picks = [...new Set(names)].map((name) => {
    const found = own.filter((f) => f.name === name);
    return { name, file: found[0], why: refusal(name, found) };
  });
  const refused = picks.filter((p) => p.why);
  if (refused.length) {
    const lines = refused.map((p) => `  ${p.name} — ${p.why}`);
    throw new UsageError(["아무것도 넣지 않았다. 넣을 수 없는 이름:", ...lines].join("\n"));
  }
  for (const { name, file } of picks) {
    mkdirSync(dirname(file.to), { recursive: true });
    copyFileSync(file.from, file.to);
    log(`넣음(${file.status}): ${name} → ${file.to.replace(/\\/g, "/")}`);
  }
  return 0;
}

/** `--repo`·`--e2e` 를 떼어 낸다. 모르는 `--` 는 거절 */
function parseArgs(argv) {
  const opts = { repo: DEFAULT_REPO, e2e: DEFAULT_E2E };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) {
      rest.push(argv[i]);
      continue;
    }
    const key = argv[i].slice(2);
    const value = argv[++i];
    if (!Object.hasOwn(opts, key) || !value) throw new UsageError(USAGE);
    opts[key] = value;
  }
  return { rest, opts };
}

const COMMANDS = { fetch: fetchCommand, compare: compareCommand, take: takeCommand };

/** 끝 코드를 돌려준다: 0 됨 · 1 일부를 못 받음 · 2 쓰는 법이 틀림(아무것도 바꾸지 않음) */
export function main(argv, { gh = runGh, log = console.log } = {}) {
  try {
    const { rest, opts } = parseArgs(argv);
    const [command, ...args] = rest;
    if (!command || !Object.hasOwn(COMMANDS, command)) throw new UsageError(USAGE);
    return COMMANDS[command](args, opts, { gh, log });
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    log(err.message);
    return 2;
  }
}

if (process.argv[1]?.endsWith("snap-pull.mjs")) process.exitCode = main(process.argv.slice(2));
