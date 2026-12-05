// srv.js 의 요청 판정·토큰 정하기 (playwright 없이 시험하려고 따로 둠 — 시험 = srv.test.cjs) · 세션 545 B57
const crypto = require("crypto");
const fs = require("fs");

const MIN_TOKEN = 16;

// 인자 토큰이 없거나("-" 포함) 16자 미만이면 무작위 토큰을 만들어 dir + "token.txt" 에 적는다
function resolveToken(arg, dir) {
  if (typeof arg === "string" && arg.length >= MIN_TOKEN) return { token: arg, generated: false, short: false };
  const token = crypto.randomBytes(16).toString("hex");
  // mode 0o600 은 Windows 에선 무시된다(Node 문서 · 읽기 전용 여부만 반영) — 저장 폴더를 사용자 폴더(레포 밖)에 두는 것이 실제 방어
  fs.writeFileSync(dir + "token.txt", token + "\n", { mode: 0o600 });
  return { token, generated: true, short: !!arg && arg !== "-" };
}

// 0 = 통과 · 그 밖은 돌려줄 응답 코드. 브라우저가 보낸 요청(Origin 머리)은 403, POST 아니면 405, 주소 "/" 아니거나 X-Token 이 틀리면 404
function checkRequest(req, token) {
  if (req.headers.origin !== undefined) return 403;
  if (req.method !== "POST") return 405;
  if (req.url !== "/") return 404;
  const got = req.headers["x-token"];
  if (typeof got !== "string") return 404;
  const a = Buffer.from(got);
  const b = Buffer.from(token);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return 404;
  return 0;
}

module.exports = { resolveToken, checkRequest, MIN_TOKEN };
