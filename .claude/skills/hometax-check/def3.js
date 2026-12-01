// full(C): 결과 팝업 닫기 → runCase → 결과 팝업 읽기 → 요약 줄만 반환(전문은 파일)
globalThis.full = async (page, shot, context, DIR, C) => {
  for (const p of context.pages()) if (p !== page) await p.close().catch(() => {});
  await page.waitForTimeout(1000);
  const r = await globalThis.runCase(page, shot, context, DIR, Object.assign({ calc: true }, C));
  const pg = context.pages().filter(p => /UTERNAAW(66|70)/.test(p.url())).pop();
  const row = (r.grid || []).find(l => /^1 /.test(l)) || "";
  const fs = { state: r.state, row, dlgReg: r.dlgReg, dlg: r.dlg };
  if (!pg) return Object.assign(fs, { NOPOP: true, res: r.res && r.res.slice(0, 30), pages: r.pages });
  let txt = null;
  for (let i = 0; i < 15 && !txt; i++) { await pg.waitForTimeout(2000); txt = await pg.evaluate(() => document.body && document.body.innerText.length > 80 ?document.body.innerText : null).catch(() => null); }
  if (!txt) return Object.assign(fs, { POPEMPTY: true });
  await pg.screenshot({ path: DIR + "ht-" + C.name + "-3result.png", fullPage: true, timeout: 20000 }).catch(e => fs.shotErr = e.message.slice(0, 60));
  const L = txt.split("\n").map(s => s.trim()).filter(Boolean);
  const a = L.findIndex(l => l.startsWith("구분\t금액"));
  fs.result = a >= 0 ? L.slice(a) : L;
  return fs;
};
return "ok";
