// 양도세 계산기 화면을 예시 입력으로 채워 결과 카드를 찍고 글자를 뽑는다(전/후 비교용 · 공개 화면 · s531 shot.cjs 를 고쳐 씀).
// 쓰는 법: PW_EXE=<chrome-headless-shell.exe> node shot_transfer_tax.cjs <주소 뿌리 예: https://xn--2i0b17tjtjo6d.com> <저장 폴더> <이름표 예: before> [사례 JSON 파일]
// 사례 JSON = [{ "key": "...", "label": "...", "transfer": 90000, "acquisition": 60000, "expenses": 0,
//               "acq": "2024-03-01", "trf": "2026-03-01", "lived": 2, "houses": 1, "regAcq": false }]  (금액 = 만원)
const fs = require("fs");
const path = require("path");
const { chromium } = require((process.env.PW_MODULES || "D:/naver-estate-web/frontend/node_modules") + "/playwright-core");
const [base, outDir, tag, casesFile] = process.argv.slice(2);

// 기본 사례 = B46 ② 보유 기간 경계(세션 534)
const DEFAULT_CASES = [
  { key: "y2-sameday", label: "9억/6억 · 2024-03-01 → 2026-03-01(같은 월일) · 1주택 · 거주 2년", transfer: 90000, acquisition: 60000, expenses: 0, acq: "2024-03-01", trf: "2026-03-01", lived: 2, houses: 1, regAcq: false },
  { key: "y2-daybefore", label: "9억/6억 · 2024-03-01 → 2026-02-28(전날) · 1주택 · 거주 2년", transfer: 90000, acquisition: 60000, expenses: 0, acq: "2024-03-01", trf: "2026-02-28", lived: 2, houses: 1, regAcq: false },
  { key: "y2-twodays", label: "대조: 9억/6억 · 2024-03-01 → 2026-02-27(이틀 전 · 안 바뀜)", transfer: 90000, acquisition: 60000, expenses: 0, acq: "2024-03-01", trf: "2026-02-27", lived: 2, houses: 1, regAcq: false },
  { key: "y1-sameday", label: "9억/6억 · 2025-06-15 → 2026-06-15(1년 같은 월일) · 2주택", transfer: 90000, acquisition: 60000, expenses: 0, acq: "2025-06-15", trf: "2026-06-15", lived: 0, houses: 2, regAcq: false },
  { key: "y3-sameday", label: "9억/6억 · 2025-01-01 → 2028-01-01(3년 같은 월일) · 2주택", transfer: 90000, acquisition: 60000, expenses: 0, acq: "2025-01-01", trf: "2028-01-01", lived: 0, houses: 2, regAcq: false },
  { key: "y12-control", label: "대조: 15억/5억/경비 2,000만 · 2014-04-01 → 2026-04-01(12년 · 안 바뀜) · 1주택 · 거주 5년 · 조정 취득", transfer: 150000, acquisition: 50000, expenses: 2000, acq: "2014-04-01", trf: "2026-04-01", lived: 5, houses: 1, regAcq: true },
];
const CASES = casesFile ? JSON.parse(fs.readFileSync(casesFile, "utf8")) : DEFAULT_CASES;
const VIEWS = [{ name: "m390", width: 390, height: 844 }, { name: "d1280", width: 1280, height: 900 }];

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.PW_EXE });
  const rows = [];
  try {
    for (const v of VIEWS) {
      for (const c of CASES) {
        const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, locale: "ko-KR" });
        const page = await ctx.newPage();
        await page.goto(`${base}/tools/transfer-tax`, { waitUntil: "networkidle", timeout: 90000 });
        const card = page.locator('section[aria-live="polite"]').first();
        // 화면이 살아나기 전에 넣은 값은 지워진다 → 잠깐 기다리고, 결과가 안 나오면 다시 넣는다(최대 4번)
        for (let attempt = 0; attempt < 4; attempt++) {
          await page.waitForTimeout(1500);
          await page.getByLabel("양도가액 (만원)").fill(String(c.transfer));
          await page.getByLabel("취득가액 (만원)").fill(String(c.acquisition));
          await page.getByLabel("필요경비 (만원)").fill(String(c.expenses));
          await page.locator("#acquisitionDate").fill(c.acq);
          await page.locator("#transferDate").fill(c.trf);
          await page.getByLabel("거주연수").fill(String(c.lived));
          await page.locator(`input[type="radio"][name="houses"][value="${c.houses}"]`).check();
          if (c.regAcq) await page.getByRole("checkbox", { name: /취득시 조정대상지역/ }).check();
          if (c.regTrf) await page.getByRole("checkbox", { name: /양도시 조정대상지역/ }).check();
          if (c.filed27) await page.getByRole("checkbox", { name: /2027년.*신고/ }).check({ timeout: 3000 }).catch(() => console.log("(2027년 신고 칸 없음 — 옛 화면)"));
          await page.waitForTimeout(800);
          if (!(await card.innerText()).includes("입력값이 부족")) break;
        }
        const cardText = (await card.innerText()).replace(/\s+/g, " ").trim();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        await card.screenshot({ path: path.join(outDir, `${tag}-${c.key}-${v.name}-card.png`) });
        rows.push({ view: v.name, key: c.key, label: c.label, overflow, card: cardText.slice(0, 480) });
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(outDir, `${tag}-text.json`), JSON.stringify(rows, null, 2), "utf8");
  for (const r of rows) console.log(`[${r.view}] ${r.key} 넘침=${r.overflow}\n  ${r.card}`);
})().catch((err) => { console.error("실패:", err.message); process.exit(1); });
