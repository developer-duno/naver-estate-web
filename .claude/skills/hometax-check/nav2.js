// 이미 열린 홈 화면에서 메뉴 클릭 → 「주택」 계산하기
const ok = await page.evaluate(() => { const a = document.getElementById("menuAtag_4113030000"); if (!a) return false; a.click(); return true; });
if (!ok) return "NO MENU";
await page.waitForTimeout(10000);
const all = (await page.evaluate(() => document.body.innerText)).split("\n").map(s => s.trim()).filter(Boolean);
const stop = all.filter(l => /중지|이용시간|00:00|06:00|05:59/.test(l)).slice(0, 20);
await shot("ht-nav-menu.png");
await page.getByText("계산하기", { exact: true }).first().click();
await page.waitForTimeout(8000);
await shot("ht-nav-house.png");
const lines = (await page.evaluate(() => document.body.innerText)).split("\n").map(s => s.trim()).filter(Boolean);
return { url: page.url(), stopNotice: stop, menuHead: all.filter(l => /귀속|주택|토지|계산/.test(l)).slice(0, 20), has: lines.filter(l => /간이세액계산|중지|이용시간|안내/.test(l)).slice(0, 20) };
