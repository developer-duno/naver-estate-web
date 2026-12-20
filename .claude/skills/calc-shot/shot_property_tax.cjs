// 보유세 계산기 화면을 예시 입력으로 채워 결과 카드를 찍고 글자를 뽑는다(전/후 비교용 · 공개 화면).
// 쓰는 법: PW_EXE=<chrome-headless-shell.exe> node shot_property_tax.cjs <주소 뿌리 예: https://xn--2i0b17tjtjo6d.com> <저장 폴더> <이름표 예: before>
const fs = require("fs");
const { chromium } = require((process.env.PW_MODULES || "D:/naver-estate-web/frontend/node_modules") + "/playwright-core");
const [base, outDir, tag, casesFile] = process.argv.slice(2);
// 넷째 인자로 사례 JSON 파일을 주면 그것을 쓴다(s534) — [{key,label,manwon,single,share,coOwner?,spouse?}]
//   coOwner "same"|"other" = 「함께 가진 사람」 라디오(s535 · 칸 그림은 <이름표>-<key>-<폭>-field.png) · spouse true = 부부 특례 체크
//   fill {"#칸id":"값"} = 그 밖의 칸 채우기 · areaShot "#칸id" = 그 칸이 든 입력 묶음 사진(s569)
//   thenHouses 2|3 = 마지막에 「보유 주택수」를 바꿈(s536)
const CASES = casesFile ? JSON.parse(fs.readFileSync(casesFile, "utf8")) : [
  { key: "single15", label: "15억·혼자·1주택", manwon: "150000", single: true, share: "" },
  { key: "single20", label: "20억·혼자·1주택", manwon: "200000", single: true, share: "" },
  { key: "share30", label: "30억·지분 50%·1주택 체크 안 함", manwon: "300000", single: false, share: "50" },
];
const VIEWS = [{ name: "m390", width: 390, height: 844 }, { name: "d1280", width: 1280, height: 900 }];

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_EXE });
  try {
    for (const v of VIEWS) {
      for (const c of CASES) {
        const page = await (await browser.newContext({ viewport: { width: v.width, height: v.height }, locale: "ko-KR" })).newPage();
        await page.goto(`${base}/tools/property-tax`, { waitUntil: "networkidle", timeout: 90000 });
        await page.waitForTimeout(1500);
        await page.fill("#publishedManwon", c.manwon);
        const single = page.locator('input[type="checkbox"]').first();
        if ((await single.isChecked()) !== c.single) await single.click();
        if (c.share || c.spouse || c.coOwner) await page.locator("summary").first().click();
        if (c.share) await page.fill("#ownershipPercentAdv", c.share);
        // s535: coOwner = "same" | "other" (「함께 가진 사람」 라디오 — 없는 화면이면 건너뜀) · spouse = 부부 특례 체크
        let field = null;
        if (c.coOwner) {
          const radio = page.getByLabel(c.coOwner === "other" ? "다른 세대 사람" : "같은 세대(배우자 등)");
          if (await radio.count()) { await radio.first().check(); field = page.locator("fieldset", { hasText: "함께 가진 사람" }).first(); }
          else console.log("   (함께 가진 사람 칸 없음 — 옛 화면)");
        }
        if (c.spouse) await page.getByLabel(/부부 공동명의 1주택자 특례 신청/).check();
        // s536: thenHouses = 2|3 — 앞 단계를 다 한 뒤 「보유 주택수」 라디오를 바꾼다(체크 상태가 남은 채 주택 수만 바뀌는 흐름 재현)
        if (c.thenHouses) { await page.waitForTimeout(600); await page.locator(`input[name="houses"][value="${c.thenHouses}"]`).check(); }
        // s569: fill = {"#칸id": "값"} — 그 밖의 칸(작년 공시가격·연령·보유연수 등). 없는 칸은 알리고 건너뜀(전/후 화면의 칸이 다를 때)
        for (const [sel, val] of Object.entries(c.fill || {})) {
          if (await page.locator(sel).count()) await page.fill(sel, val);
          else console.log(`   (${sel} 칸 없음)`);
        }
        await page.waitForTimeout(1200);
        // 붙어 다니는 머리 띠·개발 표식(Next 표식·React Query 개발 도구 단추)·떠 있는 단추가 칸·카드를 가리지 않게 먼저 숨긴다(s536 — 칸 사진보다 앞에)
        await page.addStyleTag({ content: "header,nav{position:static!important} nextjs-portal,[data-nextjs-toast],.tsqd-parent-container,button[aria-label*='의견'],a[aria-label*='의견']{display:none!important}" });
        await page.waitForTimeout(300);
        if (field && (await field.count())) await field.screenshot({ path: `${outDir}/${tag}-${c.key}-${v.name}-field.png` });
        // s569: areaShot = 사진 찍을 칸의 id — 그 칸을 감싼 입력 묶음(section)을 찍는다
        if (c.areaShot) await page.locator("section", { has: page.locator(c.areaShot) }).last().screenshot({ path: `${outDir}/${tag}-${c.key}-${v.name}-area.png` });
        const boxes = page.locator('section[aria-live="polite"]').filter({ hasText: /총 부담|내가 내는 돈|부부 합계/ });
        const hasTable = (await boxes.count()) > 0;
        const card = hasTable ? boxes.first() : page.locator("body");
        const text = (await card.innerText()).split("\n").map((s) => s.trim()).filter(Boolean);
        const pick = text.filter((s) => /재산세|종부세|농특세|총 부담|내가 내는|부부 합계|원$|지분|함께 가진|과세|주택자/.test(s)).slice(0, 26);
        console.log(`[${tag}·${v.name}·${c.label}] 표 ${hasTable} · 1주택 체크 ${await single.isChecked()} · 가로 넘침 ${await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)}px`);
        console.log("   " + pick.join(" | ").slice(0, 700));
        // 카드 맨 위 ~ 합계 상자까지만 자른다
        const sum = card.locator("div.rounded-md", { hasText: /총 부담|내가 내는 돈|부부 합계/ }).last();
        const cb = await card.boundingBox();
        const sb = hasTable && (await sum.count()) ? await sum.boundingBox() : null;
        const sy = await page.evaluate(() => window.scrollY);
        if (cb && sb) {
          await page.screenshot({ path: `${outDir}/${tag}-${c.key}-${v.name}.png`, fullPage: true, clip: { x: Math.max(0, cb.x - 4), y: cb.y + sy - 4, width: cb.width + 8, height: sb.y + sb.height - cb.y + 20 } });
        } else {
          await card.screenshot({ path: `${outDir}/${tag}-${c.key}-${v.name}.png` });
        }
        await page.context().close();
      }
    }
    console.log("exit=0");
  } catch (e) {
    console.log("실패:", String(e).split("\n")[0].slice(0, 300));
    console.log("exit=1");
  } finally {
    await browser.close();
  }
})();
