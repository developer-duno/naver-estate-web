// runCase(C): 전체삭제 → 칸 채우기 → 등록 → (calc) 간이세액계산하기 → 결과 글자·그림
// C = {name, one:"여"|"부", price, jnt:"여"|"부", eq, bh, acq, actl, mrdc:{...}, calc:true}
globalThis.runCase = async (page, shot, context, DIR, C) => {
  const out = { name: C.name, log: [] };
  globalThis.__dlg = [];
  // 전체삭제(목록만 비움)
  await page.click(H.P + "trigger24").catch(e => out.log.push("del " + e.message)); await page.waitForTimeout(1500);
  await H.radio(C.one === "부" ? "hshHsngThcYn23_input_1" : "hshHsngThcYn23_input_0");
  await H.fill("rbfyrHsngPaPrc23", "");
  await H.fill("hsngPaPrc23", String(C.price));
  if (C.jnt === "여") { await H.radio("jntNeYn_input_0"); await H.fill("jntNeEqtrt", String(C.eq)); } else await H.radio("jntNeYn_input_1");
  const tId = C.type || "hsngTypeCl_input_0";
  const tDis = await page.evaluate((i) => document.getElementById("mf_txppWframe_" + i).disabled, tId);
  if (!tDis) await H.radio(tId); else out.log.push("주택유형칸 잠김");
  const spDis = await page.evaluate(() => document.getElementById("mf_txppWframe_prptxHsfmTxrteSpcsYn_input_0").disabled);
  if (!spDis) await H.radio(C.spcs === "부" ? "prptxHsfmTxrteSpcsYn_input_1" : "prptxHsfmTxrteSpcsYn_input_0"); else out.log.push("특례칸 잠김");
  if (C.bh) await H.fill("bhdt23_input", C.bh);
  if (C.acq) await H.fill("acqDt23_input", C.acq);
  if (C.pre) for (const s of C.pre) { if (s[0] === "r") await H.radio(s[1]); else await H.fill(s[1], s[2]); }
  if (C.actl) { await H.radio("actlPrptxYn_input_0"); await H.fill("actlPrptxAmt", String(C.actl)); } else await H.radio("actlPrptxYn_input_1");
  out.state = await H.state();
  await page.click(H.P + "trigger23"); await page.waitForTimeout(3000);
  const g = await H.lines();
  const gi = g.findIndex(l => /^선택\t번호/.test(l));
  const gj = g.findIndex(l => l.startsWith("합계"));
  out.grid = g.slice(gi, gj + 2);
  out.dlgReg = [...globalThis.__dlg];
  await shot("ht-" + C.name + "-1reg.png");
  if (!C.calc) return out;
  globalThis.__dlg = [];
  const n0 = context.pages().length;
  await page.click(H.P + "trigger28"); await page.waitForTimeout(9000);
  out.dlg = [...globalThis.__dlg];
  out.url = page.url();
  out.pages = context.pages().map(p => p.url());
  await shot("ht-" + C.name + "-2res.png", true);
  const L = await H.lines();
  out.n = L.length;
  const h = L.findIndex(l => /결과|산출세액|과세표준/.test(l));
  out.res = h >= 0 ? L.slice(Math.max(0, h - 5), h + 140) : L.slice(0, 60);
  return out;
};
return "ok";
