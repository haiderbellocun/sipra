const { chromium } = require('C:/Users/haider_bello/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright');
const path = require('path'); const fs = require('fs');
(async () => {
  const [modo, ...ts] = process.argv.slice(2);
  let browser;
  try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto('file:///' + path.resolve(__dirname, 'video.html').replace(/\\/g, '/'));
  await page.evaluate(() => window.listo);
  const out = path.resolve(__dirname, modo === 'stills' ? 'stills' : 'frames'); fs.mkdirSync(out, { recursive: true });
  if (modo === 'stills') {
    for (const t of ts) { await page.evaluate((t) => render(t), +t); await page.screenshot({ path: path.join(out, `s_${t}.png`) }); }
  } else {
    const N = 720;
    for (let f = 0; f < N; f++) {
      await page.evaluate((t) => render(t), f / 30);
      await page.screenshot({ path: path.join(out, `f${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
    }
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
