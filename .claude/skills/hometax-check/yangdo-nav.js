// 홈 → 양도소득세 간편계산(1개 부동산) 입력 화면 → 공용 함수 yd 심기 (s582). 한 번만 보낸다.
page.setDefaultTimeout(9000);
await page.goto("https://hometax.go.kr/", { waitUntil: "domcontentloaded", timeout: 60000 });
const MENU = "menuAtag_4104060100";
for (let i = 0; i < 8; i++) { await page.waitForTimeout(3000); if (await page.evaluate((m) => !!document.getElementById(m), MENU)) break; }
if (!(await page.evaluate((m) => { const a = document.getElementById(m); if (!a) return false; a.click(); return true; }, MENU))) { await shot("yd-nav-fail.png"); return "NO MENU"; }
await page.waitForTimeout(9000);
await page.getByText("계산하기", { exact: true }).first().click(); // 첫 단추 = 1개 부동산
await page.waitForTimeout(8000);
const P = "mf_txppWframe_";
for (const b of ["btnOpenCls01", "btnOpenCls03"]) { await page.evaluate((i) => document.getElementById(i).click(), P + b); await page.waitForTimeout(1200); } // 취득가액·필요경비 칸 펴기
await shot("yd-nav.png");
// c = { name, trf:[년,월,일], acq:[년,월,일], t:양도가액, a:취득가액, e:필요경비, h:1|2|3(조정지역 안 주택 수) }
globalThis.yd = async (c) => {
  const sel = (id, v) => page.locator("#" + P + id).selectOption(String(v));
  await sel("selYear", c.trf[0]); await sel("selMonth", +c.trf[1]); await sel("selDay", +c.trf[2]);
  await sel("selYear2", c.acq[0]); await sel("selMonth2", +c.acq[1]); await sel("selDay2", +c.acq[2]);
  const rad = (id) => page.evaluate((i) => document.getElementById(i).click(), P + id);
  await rad("radRenGodsKndCd_input_1");
  const num = async (id, v) => { const l = page.locator("#" + P + id); await l.click(); await l.fill(String(v)); await l.press("Tab"); };
  await num("inptTrnCft", c.t); await num("edtPymnAmt01", c.a); await num("edtPymnAmt08", c.e);
  // 미등기·상속·비사업용 토지·2년 거주 = 아니오 (0=예 · 1=아니오)
  for (const r of ["radNrgsTrnYn", "radInhAstsYn", "radNnbsLndYn", "radYr2RenYn"]) await rad(r + "_input_1");
  await rad("radMetnRgnHsng2Yn_input_" + (c.h === 2 ? 0 : 1)); await rad("radMetnRgnHsng3Yn_input_" + (c.h === 3 ? 0 : 1));
  await page.waitForTimeout(800); await shot("yd-" + c.name + "-in.png");
  const before = new Set(page.context().pages());
  await page.locator("#" + P + "btnNxt").click();
  await page.waitForTimeout(6000);
  const pop = page.context().pages().filter((p) => !before.has(p));
  if (!pop[0]) { await shot("yd-" + c.name + "-nopop.png"); return { name: c.name, error: "NOPOP" }; }
  const text = (await pop[0].evaluate(() => document.body.innerText)).split("\n").map((s) => s.trim());
  await pop[0].close().catch(() => {});
  return { name: c.name, result: text.filter((s) => /^(구분|[②③④⑧⑪⑫⑬⑭])/.test(s)) };
};
return { years: await page.evaluate((i) => [...document.getElementById(i).options].map((o) => o.value).slice(0, 4), P + "selYear") };
