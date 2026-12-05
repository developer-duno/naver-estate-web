// srv.js 요청 판정·토큰 정하기 시험 (playwright·브라우저·외부 호출 없음) — 실행: node --test .claude/skills/hometax-check/srv.test.cjs
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { resolveToken, checkRequest } = require("./guard.js");

const TOKEN = "0123456789abcdef0123456789abcdef";
const req = (over = {}) => ({ method: "POST", url: "/", headers: { "x-token": TOKEN }, ...over });
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "hometax-guard-")) + path.sep;

test("맞는 요청(POST / + 맞는 X-Token)은 통과", () => {
  assert.strictEqual(checkRequest(req(), TOKEN), 0);
});

test("브라우저가 보낸 요청(Origin 머리)은 토큰이 맞아도 403", () => {
  assert.strictEqual(checkRequest(req({ headers: { "x-token": TOKEN, origin: "https://evil.example" } }), TOKEN), 403);
  assert.strictEqual(checkRequest(req({ headers: { "x-token": TOKEN, origin: "null" } }), TOKEN), 403);
});

test("POST 가 아니면 405 (GET·OPTIONS)", () => {
  assert.strictEqual(checkRequest(req({ method: "GET" }), TOKEN), 405);
  assert.strictEqual(checkRequest(req({ method: "OPTIONS" }), TOKEN), 405);
});

test("X-Token 이 틀리거나 없거나 길이가 다르면 404", () => {
  assert.strictEqual(checkRequest(req({ headers: { "x-token": TOKEN.replace(/.$/, "0") } }), TOKEN), 404);
  assert.strictEqual(checkRequest(req({ headers: {} }), TOKEN), 404);
  assert.strictEqual(checkRequest(req({ headers: { "x-token": "short" } }), TOKEN), 404);
});

test("옛 꼴(토큰을 주소에 · 머리 없음)은 404 · 주소는 / 하나만", () => {
  assert.strictEqual(checkRequest(req({ url: "/" + TOKEN, headers: {} }), TOKEN), 404);
  assert.strictEqual(checkRequest(req({ url: "/" + TOKEN }), TOKEN), 404);
  assert.strictEqual(checkRequest(req({ url: "/?a=1" }), TOKEN), 404);
});

test("토큰 없이 시작하면 무작위 16바이트 hex 를 만들어 token.txt 에 적는다", () => {
  for (const arg of [undefined, "", "-"]) {
    const dir = tmpDir();
    try {
      const t = resolveToken(arg, dir);
      assert.match(t.token, /^[0-9a-f]{32}$/);
      assert.strictEqual(t.generated, true);
      assert.strictEqual(t.short, false);
      assert.strictEqual(fs.readFileSync(dir + "token.txt", "utf8").trim(), t.token);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  const d1 = tmpDir(), d2 = tmpDir();
  try { assert.notStrictEqual(resolveToken(undefined, d1).token, resolveToken(undefined, d2).token); }
  finally { fs.rmSync(d1, { recursive: true, force: true }); fs.rmSync(d2, { recursive: true, force: true }); }
});

test("16자 미만 토큰(예 'x')은 쓰지 않고 무작위로 바꾸며 경고 표시", () => {
  const dir = tmpDir();
  try {
    const t = resolveToken("x", dir);
    assert.notStrictEqual(t.token, "x");
    assert.match(t.token, /^[0-9a-f]{32}$/);
    assert.strictEqual(t.short, true);
    assert.strictEqual(checkRequest(req({ headers: { "x-token": "x" } }), t.token), 404);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("16자 이상 토큰은 그대로 쓰고 token.txt 를 만들지 않는다", () => {
  const dir = tmpDir();
  try {
    const t = resolveToken(TOKEN, dir);
    assert.deepStrictEqual(t, { token: TOKEN, generated: false, short: false });
    assert.strictEqual(fs.existsSync(dir + "token.txt"), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
