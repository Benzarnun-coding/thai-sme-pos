// Browser check before deploy: runs the site locally (mock Meta, made-up data in a throwaway local D1), opens the
// pages people use and clicks through the training room the way staff do. Fails on any page error, failed /api
// call or missing element. `npm run e2e`; the deploy workflows run it before deploying.
// Things that need real keys (Claude, Meta) aren't exercised — they answer "not set" locally and that's expected.

import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = new URL('../../', import.meta.url).pathname;
const port = 8799, base = `http://127.0.0.1:${port}`;
const state = mkdtempSync(join(tmpdir(), 'ads-web-e2e-'));
const devVars = join(root, '.dev.vars');
const ownVars = !existsSync(devVars);
if (ownVars) writeFileSync(devVars, 'DEV_BYPASS_AUTH=true\nDEV_MOCK_META=true\n');

const sh = (args) => execFileSync('npx', args, { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
const errors = [];
let dev;
try {
  sh(['vite', 'build']);
  sh(['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state]);
  sh(['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', state, '--file', 'scripts/e2e/seed.sql']);
  dev = spawn('npx', ['wrangler', 'dev', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', state], { cwd: root, stdio: 'ignore' });
  for (let i = 0; ; i++) {
    if ((await fetch(`${base}/api/me`).catch(() => null))?.ok) break;
    if (i > 60) throw new Error('local server did not start');
    await new Promise((r) => setTimeout(r, 1000));
  }

  const browser = await chromium.launch(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}) // cloud sessions: E2E_CHROMIUM=/opt/pw-browsers/chromium;
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (e) => errors.push(`page error on ${page.url()}: ${e.message}`));
  page.on('response', (r) => {
    // 400s from "no API key here" are expected locally; 500s never are.
    if (r.url().includes('/api/') && r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`);
  });
  const step = async (name, f) => { try { await f(); console.log(`ok  ${name}`); } catch (e) { errors.push(`${name}: ${e.message.split('\n')[0]}`); console.log(`ERR ${name}`); } };
  const visible = (sel) => page.locator(sel).first().waitFor({ state: 'visible', timeout: 10_000 });

  // Every page in the link bar loads and shows the bar.
  for (const path of ['/', '/catalog', '/catalog/orders', '/catalog/sales', '/catalog/profit', '/catalog/profit/sku', '/catalog/stock', '/catalog/todo', '/botkb', '/requests', '/studio/posts', '/studio', '/studio/train', '/studio/sets', '/brain']) {
    await step(`open ${path}`, async () => { await page.goto(base + path); await visible('.site-nav'); });
  }

  await step('วัตถุดิบ: add a style card with a picture, a caption example, open a product', async () => {
    await page.goto(`${base}/studio`);
    await page.fill('input[placeholder^="ชื่อสไตล์"]', 'e2e style');
    await page.click('button:has-text("เพิ่มสไตล์")');
    await visible('.style-card:has-text("e2e style")');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    await page.setInputFiles('.style-card input[type=file]', { name: 'a.png', mimeType: 'image/png', buffer: png });
    await visible('.style-card .thumb img');
    await page.fill('textarea[placeholder="วางแคปชัน"]', 'e2e caption');
    await page.fill('input[placeholder^="ชอบเพราะ"]', 'short');
    await page.click('.new-example button:has-text("เพิ่ม")');
    await visible('.example:has-text("e2e caption")');
    await page.locator('.product-row [role=button]').first().click();
  });

  await step('โพสต์ที่ยิงอยู่: code box suggests by name and saves', async () => {
    await page.goto(`${base}/studio/posts`);
    const box = page.locator('.post-card:has-text("REV 5011") .code-picker input');
    await box.fill('ขาตรง');
    await page.locator('.suggest li:has-text("5011")').click();
    await page.waitForResponse((r) => r.url().includes('/meta-posts/code'));
  });

  await step('ห้องฝึก ภาพ: prompt, upload two images, judge the pair', async () => {
    await page.goto(`${base}/studio/train`);
    await page.click('button:has-text("🖼 ฝึกภาพ")');
    await page.fill('.product-picker input', '801');
    await page.locator('.product-picker .suggest li:has-text("801")').first().click();
    await visible('.product-picker .picked');
    await page.locator('.image-tools select').first().selectOption({ label: 'e2e style' });
    await page.click('button:has-text("ขอ prompt สำหรับ ChatGPT")');
    await visible('.kb-paste textarea');
    const jpg = (n) => ({ name: `${n}.png`, mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
    await page.setInputFiles('.image-tools input[type=file]', [jpg('a'), jpg('b')]);
    await visible('.uploaded-row');
    await visible('.pair .cand');
    await page.locator('.pair .cand button:has-text("ดีกว่า")').first().click();
    await page.waitForResponse((r) => r.url().includes('/api/studio/judge'));
  });

  await step('ห้องจับคู่: lists the product with a passed image', async () => {
    await page.goto(`${base}/studio/sets`);
    await visible('button:has-text("801")');
  });

  await step('เก็บบิลที่เติมทีหลัง: starts off, the owner can switch it on', async () => {
    await page.goto(`${base}/#sales`);
    const card = page.locator('.banner:has-text("เก็บบิลที่เติมทีหลัง")').last();
    await card.locator('text=ปิดอยู่').waitFor({ timeout: 10_000 });
    if (process.env.E2E_SHOTS) await card.screenshot({ path: `${process.env.E2E_SHOTS}/late.png` });
    await card.locator('button:has-text("(เจ้าของ)")').click();
    await card.locator('text=เปิดอยู่').waitFor({ timeout: 10_000 });
  });

  await step('แยกเพจ: starts off; switch on, choose a page, look at one page on ยอดขาย and กำไร', async () => {
    const range = async () => { await page.locator('input[type=date]').first().fill('2026-12-20'); await page.locator('input[type=date]').nth(1).fill('2026-12-22'); };
    await page.goto(`${base}/catalog/sales`);
    await range();
    await visible('.page-bills:has-text("แยกเพจปิดอยู่")');
    if (await page.locator('[aria-label="เพจ"]').count()) throw new Error('page tabs show while the split is off');
    await page.click('.page-bills button:has-text("เปิดแยกเพจ")');
    await visible('.page-bills button:has-text("ปิดแยกเพจ")');
    await visible('[aria-label="เพจ"]');
    const row = page.locator('.page-bills tr:has-text("#90002")');
    await Promise.all([page.waitForResponse((r) => r.url().includes('/api/page-split/bill') && r.ok()), row.locator('button:has-text("เพจสอง")').click()]);
    await visible('.page-bills summary:has-text("ที่เลือกเอง")');
    await page.goto(`${base}/catalog/profit`);
    await range();
    await page.click('[aria-label="เพจ"] button:has-text("เพจสอง")');
    await visible('.error:has-text("อ่านค่าแอดเพจสองไม่ได้")');
    await visible('.kpi:has-text("599")');
    if (process.env.E2E_SHOTS) for (const [w, h] of [[1280, 900], [375, 812]]) for (const colorScheme of ['light', 'dark']) {
      await page.setViewportSize({ width: w, height: h }); await page.emulateMedia({ colorScheme });
      for (const p of ['sales', 'profit']) {
        await page.goto(`${base}/catalog/${p}`); await range(); await visible('[aria-label="เพจ"]'); await page.waitForTimeout(700);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        if (wide > 0) console.log(`wide ${p} ${w}: ${wide}px`);
        await page.screenshot({ path: `${process.env.E2E_SHOTS}/${p}-${w}-${colorScheme}.png`, fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  await step('ภาพรวม: switch between เพจหลัก, เพจสอง and รวม', async () => {
    await page.goto(`${base}/`);
    await visible('.page-switch');
    await visible('h2:has-text("เทียบสองเพจ")');
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/all.png` });
    await page.click('.page-switch button:has-text("เพจสอง")');
    await page.locator('.scoreboard').waitFor({ state: 'detached' });
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/second.png` });
    await page.reload();
    await visible('.page-switch button.on:has-text("เพจสอง")');
    await page.click('.page-switch button:has-text("เพจหลัก")');
    await visible('.meta-line');
    await page.click('.page-switch button:has-text("รวม")');
    await visible('h2:has-text("เทียบสองเพจ")');
  });

  await step('the manual PDF is served', async () => {
    const r = await fetch(`${base}/studio-guide.pdf`);
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('pdf')) throw new Error(`HTTP ${r.status}`);
  });

  await browser.close();
} catch (e) {
  errors.push(String(e?.message ?? e));
} finally {
  dev?.kill();
  if (ownVars) rmSync(devVars, { force: true });
  rmSync(state, { recursive: true, force: true });
}

if (errors.length) {
  console.error(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('\nbrowser check passed');
