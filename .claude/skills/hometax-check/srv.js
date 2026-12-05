// 홈택스 조사용 단일 브라우저 조종 서버 (127.0.0.1 전용 · 새 격리 context · 쿠키/저장소 미열람) — s535·s536 srv.js 를 스킬로 옮김
// 쓰는 법: node srv.js <토큰 16자 이상 | -> <저장 폴더(끝에 /)>   · 환경 변수 PW_EXE(브라우저 exe) · PW_MODULES(node_modules 폴더)
// 토큰을 안 주거나 짧으면 무작위 토큰을 만들어 <저장 폴더>/token.txt 에만 적는다(표준 출력엔 값을 안 찍는다 — srv.out 에 남지 않게) · 요청은 POST "/" + X-Token 머리만 받는다(브라우저 요청 403)
const http = require("http");
const fs = require("fs");
const { resolveToken, checkRequest, MIN_TOKEN } = require("./guard.js");
const { chromium } = require((process.env.PW_MODULES || "D:/naver-estate-web/frontend/node_modules") + "/playwright-core");
const EXE = process.env.PW_EXE || "C:/Users/user/AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe";
const DIR = process.argv[3] || "D:/tmp/hometax/";
fs.mkdirSync(DIR, { recursive: true });
const tok = resolveToken(process.argv[2], DIR);
const TOKEN = tok.token;
if (tok.short) console.log("경고: 토큰이 " + MIN_TOKEN + "자보다 짧아 쓰지 않고 무작위 토큰을 만들었습니다");
if (tok.generated) console.log("TOKEN 만듦 (" + DIR + "token.txt 에 적음)");
globalThis.__nav = 0;
globalThis.__dlg = [];
globalThis.__acceptRe = /세액계산 하시겠습니까/;
(async () => {
  const browser = await chromium.launch({ executablePath: EXE, headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: "ko-KR" });
  const page = await context.newPage();
  const hook = (p) => {
    p.on("framenavigated", (f) => { if (f === p.mainFrame()) { globalThis.__nav++; fs.appendFileSync(DIR + "nav.log", new Date().toISOString() + " #" + globalThis.__nav + " " + f.url() + "\n"); } });
    p.on("dialog", async (d) => {
      const m = d.message();
      globalThis.__dlg.push(d.type() + ": " + m);
      fs.appendFileSync(DIR + "nav.log", "DIALOG " + d.type() + " " + m + "\n");
      if (d.type() === "alert" || globalThis.__acceptRe.test(m)) await d.accept().catch(() => {});
      else await d.dismiss().catch(() => {});
    });
  };
  hook(page);
  context.on("page", (p) => { fs.appendFileSync(DIR + "nav.log", "NEWPAGE\n"); hook(p); });
  const shot = async (name, full) => { await page.screenshot({ path: DIR + name, fullPage: !!full }); return name; };
  const server = http.createServer(async (req, res) => {
    const code = checkRequest(req, TOKEN);
    if (code) { res.writeHead(code); return res.end(); }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      if (body.trim() === "QUIT") { res.end("bye"); await browser.close(); server.close(); process.exit(0); }
      let out;
      try {
        const fn = new Function("page", "shot", "context", "DIR", "return (async () => {" + body + "})()");
        out = await fn(page, shot, context, DIR);
      } catch (e) { out = "ERR " + String(e && e.message || e).slice(0, 2000); }
      res.end(typeof out === "string" ? out : JSON.stringify(out, null, 1));
    });
  });
  server.listen(18731, "127.0.0.1", () => fs.appendFileSync(DIR + "nav.log", "READY\n"));
})();
