// 새 창의 콘솔 오류 글자만 기록(쿠키·헤더 아님)
globalThis.__con = [];
context.removeAllListeners("page");
context.on("page", (p) => {
  require_fs: null;
  p.on("console", (m) => { if (m.type() === "error") globalThis.__con.push(m.text().slice(0, 200)); });
  p.on("pageerror", (e) => globalThis.__con.push("PAGEERR " + String(e.message).slice(0, 200)));
  p.on("dialog", async (d) => { globalThis.__dlg.push("pop " + d.type() + ": " + d.message()); await d.accept().catch(() => {}); });
});
return "ok";
