import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

// Isolated synthetic API and auth fixture; never serves production.
const dashboardRoot = process.env.DASHBOARD_ROOT || fileURLToPath(new URL('../', import.meta.url));
const pages = process.env.PAGE ? [process.env.PAGE] : ['positions', 'history', 'overview'];
const landscape = process.env.LANDSCAPE === '1';
const directory = await mkdtemp(path.join(tmpdir(), 'chart-loading-'));
const authFixture = path.join(directory, 'auth.tsx');
await writeFile(authFixture, 'export const isAuthValid = () => true; export const checkServerAuth = async () => true; export const clearStoredAuthKey = () => {}; export const LockScreen = () => null;');
let browser;
const server = await createServer({
  configFile: false,
  root: dashboardRoot,
  envDir: directory,
  resolve: { alias: [{ find: /.*components\/LockScreen$/, replacement: authFixture }] },
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
  logLevel: 'error',
});
try {
  const oldWindow = globalThis.window;
  let fixture;
  try {
    globalThis.window = globalThis;
    fixture = await server.ssrLoadModule('./src/lib/mockDashboardApi.ts');
  } finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
  const get = async endpoint => {
    const old = globalThis.window;
    try { globalThis.window = globalThis; return await fixture.mockDashboardRequest(endpoint); }
    finally { if (old === undefined) delete globalThis.window; else globalThis.window = old; }
  };
  const all = await get('/api/charon/paper/positions');
  const opened = all.positions.filter(row => ['OPEN', 'EXITING', 'PENDING', 'PENDING_CONFIRMATION'].includes(row.status.toUpperCase()));
  const closed = all.positions.filter(row => ['CLOSED', 'EXPIRED'].includes(row.status.toUpperCase()));
  const sync = { ...all, positions: opened, transitions: [] };
  const history = { ...all, positions: closed, closed: closed.length, open: opened.length };
  assert.ok(opened.length && closed.length, 'fixture must exercise both open and closed rows');
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), headless: true });
  for (const pageName of pages) {
    assert.ok(['positions', 'history', 'overview'].includes(pageName));
    const context = await browser.newContext({ viewport: landscape ? { width: 1180, height: 820 } : { width: 820, height: 1180 }, hasTouch: true });
    await context.addInitScript(() => { const now = Date.now(); Date.now = () => now; });
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    let blocked = false;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const report = { fixture: true, page: pageName, landscape };
    try {
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.includes('/.vite/deps/recharts')) { blocked = true; await gate; return route.continue(); }
        if (!url.pathname.startsWith('/api/')) return route.continue();
        requests.push(url.pathname);
        try {
          let value;
          if (url.pathname === '/api/charon/paper/position-sync') value = sync;
          else if (url.pathname === '/api/charon/paper/positions') value = history;
          else if (url.pathname === '/api/charon/summary') value = {
            ...await get('/api/charon/paper/summary'), mode: 'paper',
            scope: { fromMs: Number(url.searchParams.get('fromMs')), toMs: Number(url.searchParams.get('toMs')) },
          };
          else {
            value = await get(url.pathname + url.search);
            if (url.pathname === '/api/charon/paper/summary') value = { ...value, mode: 'paper' };
          }
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, data: value }) });
        } catch (error) {
          errors.push(String(error));
          return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'fixture failure' }) });
        }
      });
      page.on('pageerror', error => errors.push(String(error)));
      await page.goto(`${origin}/#/${pageName}`, { waitUntil: 'domcontentloaded' });
      const token = pageName === 'history' ? closed[0].name : opened[0].name;
      await page.getByText(token, { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 });
      report.dataVisibleBeforeChartRelease = true;
      assert.ok(requests.includes('/api/charon/paper/position-sync'));
      if (pageName === 'positions') assert.equal(blocked, false, 'Positions must not import chart library through trade detail');
      else {
        await page.waitForFunction(() => document.querySelector('.recharts-surface') === null);
        const deadline = performance.now() + 5000;
        while (!blocked && performance.now() < deadline) await page.waitForTimeout(50);
        assert.equal(blocked, true, 'real chart module must be requested and held');
        assert.equal(await page.locator('.recharts-surface').count(), 0);
      }
      release();
      if (pageName !== 'positions') {
        const surface = page.locator('.recharts-surface').first();
        await surface.waitFor({ state: 'visible', timeout: 12000 });
        await surface.scrollIntoViewIfNeeded();
        const box = await surface.boundingBox();
        const tooltip = page.locator(pageName === 'history' ? '.chart-tooltip-box' : '.custom-chart-tooltip').first();
        for (const fraction of [0.35, 0.55, 0.75, 0.9]) {
          await page.mouse.move(box.x + box.width * fraction, box.y + box.height / 2);
          try { await tooltip.waitFor({ state: 'visible', timeout: 700 }); break; } catch {}
        }
        assert.equal(await tooltip.isVisible(), true, 'chart must retain working tooltip');
        assert.match(await tooltip.innerText(), /Trade PnL:/);
        report.chartAndTooltipRestored = true;
        if (pageName === 'history') {
          await page.keyboard.press('Escape');
          await tooltip.waitFor({ state: 'hidden', timeout: 1000 });
          report.escapeDismissesTooltip = true;
        }
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no document overflow');
      assert.deepEqual(errors, []);
      report.accepted = true;
    } catch (error) {
      report.accepted = false;
      report.error = String(error);
      process.exitCode = 1;
    } finally {
      release();
      report.chartHeld = blocked;
      report.requests = requests;
      report.errors = errors;
      console.log(JSON.stringify(report));
      await context.close();
    }
  }
} finally {
  if (browser) await browser.close();
  await server.close();
  await rm(directory, { recursive: true, force: true });
}
