// 이미 열린 홈 화면에서 메뉴 클릭 → 「주택」 계산하기
const ok = await page.evaluate(() => { const a = document.getElementById("menuAtag_4113030000"); if (!a) return false; a.click(); return true; });
if (!ok) return "NO MENU";
await page.waitForTimeout(10000);
const all = (await page.evaluate(() => document.body.innerText)).split("\n").map(s => s.trim()).filter(Boolean);
const stop = all.filter(l => /중지|이용시간|00:00|06:00|05:59/.test(l)).slice(0, 20);
await shot("ht-nav-menu.png");
// 새해에는 다음 해가 먼저 골라져 있다 → 잴 귀속 연도를 직접 고른다(다른 해를 재려면 YEAR 만 바꾼다)
const YEAR = "2026년 귀속분";
await page.selectOption("#mf_txppWframe_selectbox3", YEAR);
await page.waitForTimeout(1500);
await page.getByText("계산하기", { exact: true }).first().click();
await page.waitForTimeout(8000);
await shot("ht-nav-house.png");
const lines = (await page.evaluate(() => document.body.innerText)).split("\n").map(s => s.trim()).filter(Boolean);
const year = await page.evaluate(() => document.getElementById("mf_txppWframe_sbxAttrYr")?.value ?? null);
return { url: page.url(), year, stopNotice: stop, menuHead: all.filter(l => /귀속|주택|토지|계산/.test(l)).slice(0, 20), has: lines.filter(l => /간이세액계산|중지|이용시간|안내/.test(l)).slice(0, 20) };
