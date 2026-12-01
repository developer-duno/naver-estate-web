// 공용 함수 심기: runCase(입력·등록) / calcCase(계산·결과 읽기). 값 넣기 외의 단추는 등록·전체삭제·간이세액계산하기만.
globalThis.__acceptRe = /세액계산 하시겠습니까|삭제하시겠습니까/;
for (const p of context.pages()) if (p !== page) await p.close().catch(() => {});
const P = "#mf_txppWframe_";
globalThis.H = {
  P,
  lines: async (pg) => (await (pg || page).evaluate(() => document.body.innerText)).split("\n").map(s => s.trim()).filter(Boolean),
  radio: async (id) => { await page.click('label[for="mf_txppWframe_' + id + '"]'); await page.waitForTimeout(700); },
  fill: async (id, v) => { await page.click(P + id); await page.fill(P + id, v); await page.press(P + id, "Tab"); await page.waitForTimeout(700); },
  state: async () => page.evaluate(() => {
    const o = {};
    for (const el of document.querySelectorAll("input")) {
      if (!el.id || !el.id.includes("txppWframe_")) continue;
      const k = el.id.replace("mf_txppWframe_", "");
      if (!/23|jnt|actl|prptxHsfm|hsngType/.test(k)) continue;
      o[k] = (el.type === "radio" || el.type === "checkbox") ? (el.checked ? "ON" : "-") + (el.disabled ? "(dis)" : "") : el.value + (el.disabled ? "(dis)" : "");
    }
    return o;
  }),
};
await page.waitForTimeout(500);
const L = await H.lines();
const a = L.findIndex(l => /납세자 기본사항/.test(l));
const b = L.findIndex(l => /간이세액계산등록은/.test(l));
return { pages: context.pages().length, form: L.slice(Math.max(0, a - 15), b + 5) };
