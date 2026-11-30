import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const DASHBOARD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEMO_PW = 'audit-demo-local-only';

const VIEWPORTS = [
  { name: 'mob-360x780', width: 360, height: 780, kind: 'mobile-portrait' },
  { name: 'mob-375x812', width: 375, height: 812, kind: 'mobile-portrait' },
  { name: 'mob-land-844x390', width: 844, height: 390, kind: 'mobile-landscape' },
  { name: 'ipad-768x1024', width: 768, height: 1024, kind: 'tablet-portrait' },
  { name: 'ipad-820x1180', width: 820, height: 1180, kind: 'tablet-portrait' },
  { name: 'ipad-pro-port-1024x1366', width: 1024, height: 1366, kind: 'tablet-portrait' },
  { name: 'ipad-land-1024x768', width: 1024, height: 768, kind: 'tablet-landscape' },
  { name: 'ipad-air-land-1180x820', width: 1180, height: 820, kind: 'tablet-landscape' },
  { name: 'laptop-1280x800', width: 1280, height: 800, kind: 'desktop' },
  { name: 'ipad-pro-land-1366x1024', width: 1366, height: 1024, kind: 'desktop' },
  { name: 'desktop-1440x900', width: 1440, height: 900, kind: 'desktop' },
];

const PAGES = ['overview', 'positions', 'signals', 'history', 'research', 'blacklist', 'learning', 'doctor', 'settings'];

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

async function waitForServer(url, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Vite demo server did not become ready at ${url}`);
}

async function auditCurrentView(page, vw) {
  return page.evaluate((viewW) => {
    const docOv = Math.round(document.documentElement.scrollWidth - viewW);
    const bodyOv = Math.round(document.body.scrollWidth - viewW);
    const main = document.querySelector('main.main');
    const mainOv = main ? Math.round(main.scrollWidth - main.clientWidth) : 0;

    const problems = [];
    if (docOv > 2) problems.push(`docOverflowX=${docOv}px`);
    if (bodyOv > 2) problems.push(`bodyOverflowX=${bodyOv}px`);
    if (mainOv > 2) problems.push(`mainOverflowX=${mainOv}px`);

    const selectors = [
      '.panel', '.stat-card', '.page-intro', '.history-toolbar', '.stream-tools',
      '.research-tabs', '.signals-side', '.signals-layout', '.history-layout',
      '.overview-primary', '.overview-lower', '.settings-grid', '.blacklist-layout',
      'input', 'select', 'button',
    ].join(', ');

    const seen = new Set();
    for (const el of (main ? main.querySelectorAll(selectors) : [])) {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;

      if (r.right > viewW + 3) {
        let hasScrollAncestor = false;
        let p = el.parentElement;
        while (p && p !== document.body) {
          const pst = getComputedStyle(p);
          if (['auto', 'scroll'].includes(pst.overflowX) && p.scrollWidth > p.clientWidth + 2) {
            hasScrollAncestor = true;
            break;
          }
          p = p.parentElement;
        }
        if (!hasScrollAncestor) {
          const name = typeof el.className === 'string' && el.className.trim()
            ? el.className.trim().split(/\s+/).slice(0, 2).join('.')
            : el.tagName;
          const k = `out:${name}`;
          if (!seen.has(k)) {
            seen.add(k);
            problems.push(`OUTSIDE_VP:${name}(right=${Math.round(r.right)}/${viewW})`);
          }
        }
      }

      if (['hidden', 'clip'].includes(st.overflowX) && el.scrollWidth > el.clientWidth + 6 && r.width > 30) {
        const name = typeof el.className === 'string' && el.className.trim()
          ? el.className.trim().split(/\s+/).slice(0, 2).join('.')
          : el.tagName;
        if (!name.includes('neural-') && !name.includes('recharts') && !seen.has(`clip:${name}`)) {
          seen.add(`clip:${name}`);
          problems.push(`CLIPPED:${name}(sw=${el.scrollWidth}>cw=${el.clientWidth})`);
        }
      }
    }
    return problems;
  }, vw);
}

const port = await getFreePort();
const baseUrl = `http://127.0.0.1:${port}`;
const viteBin = path.join(DASHBOARD_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
const viteProc = spawn(
  process.execPath,
  [viteBin, '--mode', 'demo', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
  {
    cwd: DASHBOARD_DIR,
    env: { ...process.env, DASHBOARD_PASSWORD: DEMO_PW, DASHBOARD_HOST: '127.0.0.1' },
    stdio: 'ignore',
    detached: process.platform !== 'win32',
  },
);

let browser = null;
try {
  await waitForServer(baseUrl);
  browser = await chromium.launch({ headless: true });

  const consoleErrors = [];
  const failures = [];

  // 1. LockScreen check on mobile portrait, mobile landscape, iPad mini portrait (Light mode explicit)
  for (const vp of [VIEWPORTS[0], VIEWPORTS[2], VIEWPORTS[3]]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: 'light' });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => consoleErrors.push(`Lock@${vp.name}: ${e.message}`));
    await p.goto(baseUrl, { waitUntil: 'networkidle' });
    const lockRes = await p.evaluate(() => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const form = document.querySelector('.lock-card, form');
      const r = form ? form.getBoundingClientRect() : null;
      return {
        ovX: Math.round(document.documentElement.scrollWidth - vw),
        fitsH: r ? (r.top >= -2 && r.bottom <= vh + 2) : false,
      };
    });
    if (lockRes.ovX > 2 || !lockRes.fitsH) {
      failures.push(`LockScreen@${vp.name}: ${JSON.stringify(lockRes)}`);
    }
    await ctx.close();
  }

  // 2. Main authenticated session across all 11 viewports x 9 pages
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => consoleErrors.push(String(e)));

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.locator('input[type="password"]').fill(DEMO_PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForSelector('.app-shell', { timeout: 10_000 });
  await page.waitForTimeout(350);

  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(480);

    // Chrome & navigation geometry check
    const shell = await page.evaluate(() => {
      const vis = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return st.display !== 'none' && st.visibility !== 'hidden' && r.width > 0 && r.height > 0
          ? { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), b: Math.round(r.bottom) }
          : null;
      };
      const main = document.querySelector('main.main');
      const sb = document.querySelector('aside.sidebar')?.getBoundingClientRect();
      return {
        mobileHeader: vis('.mobile-header'),
        mobileMenuBtn: vis('.mobile-menu-btn'),
        bottomNav: vis('.mobile-bottom-nav'),
        sidebarW: sb ? Math.round(sb.width) : 0,
        sidebarLeft: sb ? Math.round(sb.left) : 0,
        mainPadTop: parseFloat(getComputedStyle(main).paddingTop || '0'),
        mainPadBottom: parseFloat(getComputedStyle(main).paddingBottom || '0'),
      };
    });

    if (vp.kind === 'mobile-landscape') {
      if (!shell.mobileHeader || shell.mainPadTop < shell.mobileHeader.h) {
        failures.push(`${vp.name}: mainPadTop(${shell.mainPadTop}) < mobileHeader.h(${shell.mobileHeader?.h})`);
      }
      if (!shell.mobileMenuBtn || shell.mobileMenuBtn.w < 36 || shell.mobileMenuBtn.h < 36) {
        failures.push(`${vp.name}: mobileMenuBtn too small (${shell.mobileMenuBtn?.w}x${shell.mobileMenuBtn?.h})`);
      }
    }
    if (vp.name === 'ipad-768x1024') {
      if (shell.mainPadTop > 40) {
        failures.push(`${vp.name}: ghost mobile padding-top (${shell.mainPadTop}px) at 768px!`);
      }
      if (shell.sidebarW > 85) {
        failures.push(`${vp.name}: sidebar should default to 79px rail in tablet portrait, got ${shell.sidebarW}px`);
      }
    }
    if (vp.name === 'ipad-land-1024x768') {
      if (shell.sidebarW > 85) {
        failures.push(`${vp.name}: sidebar did not auto-collapse on resize to 1024px (got ${shell.sidebarW}px)`);
      }
    }

    for (const route of PAGES) {
      await page.evaluate((r) => { window.location.hash = `#/${r}`; }, route);
      await page.waitForTimeout(260);
      const probs = await auditCurrentView(page, vp.width);
      if (probs.length) {
        failures.push(`${vp.name}/${route}: ${probs.join('; ')}`);
      }
    }
  }

  // 3. Explicit 1024x768 manually expanded sidebar (240px) stress test on tightest pages
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(200);
  const toggleBtn = page.locator('.desktop-sidebar-toggle').first();
  if (await toggleBtn.isVisible()) {
    await toggleBtn.click();
    await page.waitForTimeout(260);
    for (const route of ['overview', 'signals', 'blacklist', 'learning', 'settings']) {
      await page.evaluate((r) => { window.location.hash = `#/${r}`; }, route);
      await page.waitForTimeout(240);
      const probs = await auditCurrentView(page, 1024);
      if (probs.length) {
        failures.push(`ipad-land-1024x768-expanded/${route}: ${probs.join('; ')}`);
      }
    }
    // Restore collapsed / clear preference cleanly
    await toggleBtn.click();
    await page.evaluate(() => localStorage.removeItem('charon_desktop_sidebar_collapsed'));
    await page.waitForTimeout(200);
  }

  // 4. Mobile drawer navigation test (375x812 + 844x390): verify hamburger opens all 9 nav links
  for (const vp of [VIEWPORTS[1], VIEWPORTS[2]]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(220);
    await page.locator('.mobile-menu-btn').click();
    await page.waitForTimeout(260);
    const drawerState = await page.evaluate(() => {
      const sb = document.querySelector('aside.sidebar');
      const researchBtn = Array.from(sb?.querySelectorAll('nav button') || []).find((b) => /Research/i.test(b.textContent || ''));
      const r = researchBtn ? researchBtn.getBoundingClientRect() : null;
      return {
        open: sb?.classList.contains('mobile-open'),
        researchVisible: Boolean(r && r.width > 50 && r.height >= 30 && r.left >= 0 && r.right <= window.innerWidth),
      };
    });
    if (!drawerState.open || !drawerState.researchVisible) {
      failures.push(`MobileDrawer@${vp.name}: ${JSON.stringify(drawerState)}`);
    }
    await page.locator('.mobile-close').click();
    await page.waitForTimeout(200);
  }

  // 5. History Popovers + Complete Ledger + Trade Inspect Modals
  for (const vp of [VIEWPORTS[1], VIEWPORTS[2], VIEWPORTS[3], VIEWPORTS[6], VIEWPORTS[7], VIEWPORTS[10]]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.evaluate(() => { window.location.hash = '#/history'; });
    await page.waitForTimeout(350);

    // Summary Scope Popover
    const scopeBtn = page.locator('.summary-filter-btn').first();
    await scopeBtn.click();
    await page.waitForTimeout(160);
    const popRect = await page.evaluate(() => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const el = document.querySelector('.history-summary-popover');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { vw, vh, l: r.left, r: r.right, t: r.top, b: r.bottom };
    });
    if (!popRect || popRect.l < 0 || popRect.r > popRect.vw || popRect.t < 0 || popRect.b > popRect.vh) {
      failures.push(`SummaryPopover@${vp.name}: ${JSON.stringify(popRect)}`);
    }
    await page.mouse.click(2, 2);
    await page.waitForTimeout(120);

    // PnL Card Popover
    const pnlBtn = page.locator('.pnl-card-jump').first();
    await pnlBtn.click();
    await page.waitForTimeout(160);
    const pnlRect = await page.evaluate(() => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const el = document.querySelector('.pnl-card-popover');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { vw, vh, l: r.left, r: r.right, t: r.top, b: r.bottom };
    });
    if (!pnlRect || pnlRect.l < 0 || pnlRect.r > pnlRect.vw || pnlRect.t < 0 || pnlRect.b > pnlRect.vh) {
      failures.push(`PnlCardPopover@${vp.name}: ${JSON.stringify(pnlRect)}`);
    }
    await page.mouse.click(2, 2);
    await page.waitForTimeout(120);

    // Complete Ledger Modal
    const viewAllBtn = page.locator('.pagination-view-all-btn').first();
    if (await viewAllBtn.count() && await viewAllBtn.isVisible()) {
      await viewAllBtn.click();
      await page.waitForTimeout(200);
      const modalRes = await page.evaluate(() => {
        const vw = window.innerWidth, vh = window.innerHeight;
        const m = document.querySelector('.all-trade-history-modal');
        if (!m) return null;
        const r = m.getBoundingClientRect();
        const tb = m.querySelector('.position-events-modal-toolbar');
        const tbl = m.querySelector('.all-history-table-container');
        return {
          vw, vh,
          w: Math.round(r.width), h: Math.round(r.height),
          modalOvX: Math.round(m.scrollWidth - m.clientWidth),
          fitsW: r.left >= -2 && r.right <= vw + 2,
          fitsH: r.top >= -2 && r.bottom <= vh + 2,
          toolbarH: tb ? Math.round(tb.getBoundingClientRect().height) : 0,
          tableH: tbl ? Math.round(tbl.getBoundingClientRect().height) : 0,
        };
      });
      if (!modalRes || modalRes.modalOvX > 2 || !modalRes.fitsW || !modalRes.fitsH || modalRes.tableH < 110) {
        failures.push(`CompleteLedger@${vp.name}: ${JSON.stringify(modalRes)}`);
      }
      if (vp.kind === 'mobile-landscape' && modalRes && modalRes.toolbarH > 80) {
        failures.push(`CompleteLedger@${vp.name}: toolbar too tall in landscape (${modalRes.toolbarH}px)`);
      }

      // Open Trade Inspect from inside Complete Ledger table ("Inspect" button)
      const inspectBtn = page.locator('.all-trade-history-modal .event-inspect-btn').first();
      if (await inspectBtn.count() && await inspectBtn.isVisible()) {
        await inspectBtn.click();
        await page.waitForTimeout(200);
        const inspRes = await page.evaluate(() => {
          const vw = window.innerWidth, vh = window.innerHeight;
          const m = document.querySelector('.trade-inspect-modal');
          if (!m) return null;
          const r = m.getBoundingClientRect();
          return {
            vw, vh,
            ovX: Math.round(m.scrollWidth - m.clientWidth),
            fitsW: r.left >= -2 && r.right <= vw + 2,
            fitsH: r.top >= -2 && r.bottom <= vh + 2,
          };
        });
        if (!inspRes || inspRes.ovX > 2 || !inspRes.fitsW || !inspRes.fitsH) {
          failures.push(`TradeInspect@${vp.name}: ${JSON.stringify(inspRes)}`);
        }
      }
      const closeBtn = page.locator('.trade-inspect-close').first();
      if (await closeBtn.count()) await closeBtn.click();
      await page.waitForTimeout(150);
    }
  }

  // 6. Research sub-tabs audit across mobile, iPad portrait/landscape, desktop
  for (const vp of [VIEWPORTS[1], VIEWPORTS[2], VIEWPORTS[3], VIEWPORTS[6], VIEWPORTS[10]]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.evaluate(() => { window.location.hash = '#/research'; });
    await page.waitForTimeout(300);
    const tabs = page.locator('.research-tabs button');
    const count = await tabs.count();
    for (let i = 0; i < count; i++) {
      const btn = tabs.nth(i);
      if (!(await btn.isVisible())) continue;
      const label = ((await btn.textContent()) || '').trim();
      await btn.click();
      await page.waitForTimeout(200);
      const probs = await auditCurrentView(page, vp.width);
      if (probs.length) {
        failures.push(`Research[${label}]@${vp.name}: ${probs.join('; ')}`);
      }
    }
  }

  // 7. Midnight Grass Dark Mode + Anti-FOUC + Toggle + Light-Leak & Contrast Audit
  async function auditDarkContrast(targetPage) {
    return targetPage.evaluate(() => {
      const srgbLum = (r, g, b) => {
        const f = (v) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const parseRgb = (str) => {
        const m = String(str || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (!m) return null;
        return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
      };
      const effectiveBg = (el) => {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const parsed = parseRgb(getComputedStyle(cur).backgroundColor);
          if (parsed && parsed.a > 0.35) return parsed;
          cur = cur.parentElement;
        }
        return { r: 14, g: 17, b: 23, a: 1 };
      };

      const issues = [];
      const seen = new Set();
      for (const el of document.querySelectorAll('*')) {
        if (el.closest('svg')) continue;
        const st = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        if (rect.width <= 2 || rect.height <= 2 || st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;

        const bg = parseRgb(st.backgroundColor);
        if (bg && bg.a > 0.25) {
          const isLime = bg.r >= 155 && bg.r <= 200 && bg.g >= 230 && bg.b <= 40;
          if (!isLime && bg.r > 195 && bg.g > 195 && bg.b > 195) {
            const name = `${el.tagName.toLowerCase()}.${String(el.className || '').trim().split(/\s+/).slice(0, 2).join('.')}`;
            const key = `leak:${name}`;
            if (!seen.has(key)) {
              seen.add(key);
              issues.push(`LIGHT_LEAK:${name}(rgb=${bg.r},${bg.g},${bg.b})`);
            }
          }
        }

        const hasDirectText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
        if (hasDirectText) {
          const fg = parseRgb(st.color);
          const surf = effectiveBg(el);
          if (fg && surf) {
            if (el.matches('.text-positive, .text-positive *') && !(fg.g > fg.r + 30)) {
              const name = `${el.tagName.toLowerCase()}.${String(el.className || '').trim().split(/\s+/).slice(0, 2).join('.')}`;
              const txt = el.textContent.trim().slice(0, 24);
              const key = `pos:${name}:${txt}`;
              if (!seen.has(key)) {
                seen.add(key);
                issues.push(`POS_NOT_GREEN:${name}("${txt}")`);
              }
            }
            if (el.matches('.text-negative, .text-negative *') && !(fg.r > fg.g + 30)) {
              const name = `${el.tagName.toLowerCase()}.${String(el.className || '').trim().split(/\s+/).slice(0, 2).join('.')}`;
              const txt = el.textContent.trim().slice(0, 24);
              const key = `neg:${name}:${txt}`;
              if (!seen.has(key)) {
                seen.add(key);
                issues.push(`NEG_NOT_RED:${name}("${txt}")`);
              }
            }
            const fgLum = srgbLum(fg.r, fg.g, fg.b);
            const bgLum = srgbLum(surf.r, surf.g, surf.b);
            const ratio = (Math.max(fgLum, bgLum) + 0.05) / (Math.min(fgLum, bgLum) + 0.05);
            if (bgLum < 0.12 && fgLum < 0.16 && ratio < 3.5) {
              const name = `${el.tagName.toLowerCase()}.${String(el.className || '').trim().split(/\s+/).slice(0, 2).join('.')}`;
              const txt = el.textContent.trim().slice(0, 24);
              const key = `darktxt:${name}:${txt}`;
              if (!seen.has(key)) {
                seen.add(key);
                issues.push(`DARK_ON_DARK:${name}("${txt}",cr=${ratio.toFixed(1)})`);
              }
            }
          }
        }
      }
      return issues.slice(0, 15);
    });
  }

  // Dark LockScreen auto OS theme verification
  for (const vp of [VIEWPORTS[1], VIEWPORTS[2], VIEWPORTS[3]]) {
    const dCtx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: 'dark' });
    const dp = await dCtx.newPage();
    dp.on('pageerror', (e) => consoleErrors.push(`DarkLock@${vp.name}: ${e.message}`));
    await dp.goto(baseUrl, { waitUntil: 'networkidle' });
    const lockTheme = await dp.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      pref: document.documentElement.dataset.themePref,
      meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
      ovX: Math.round(document.documentElement.scrollWidth - window.innerWidth),
    }));
    if (lockTheme.theme !== 'dark' || lockTheme.pref !== 'system' || lockTheme.meta !== '#0E1117' || lockTheme.ovX > 2) {
      failures.push(`DarkLockBoot@${vp.name}: ${JSON.stringify(lockTheme)}`);
    }
    const lockContrast = await auditDarkContrast(dp);
    if (lockContrast.length) {
      failures.push(`DarkLockContrast@${vp.name}: ${lockContrast.join('; ')}`);
    }
    await dCtx.close();
  }

  // Toggle to Dark via real UI pill on desktop overview
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => { window.location.hash = '#/overview'; });
  await page.waitForSelector('.page-overview', { timeout: 15_000 });
  await page.waitForTimeout(350);
  await page.locator('.global-status .theme-toggle-btn').first().click();
  await page.waitForFunction(() => !document.documentElement.classList.contains('theme-view-transition'), { timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(200);

  const toggledDark = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    stored: localStorage.getItem('charon_theme'),
    meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
  }));
  if (toggledDark.theme !== 'dark' || toggledDark.stored !== 'dark' || toggledDark.meta !== '#0E1117') {
    failures.push(`DarkToggleOn: ${JSON.stringify(toggledDark)}`);
  }

  // Reload to verify anti-FOUC boot persistence
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('.app-shell', { timeout: 10_000 });
  await page.waitForTimeout(350);
  const afterReload = await page.evaluate(() => document.documentElement.dataset.theme);
  if (afterReload !== 'dark') {
    failures.push(`DarkReloadPersist: expected dark, got ${afterReload}`);
  }

  const DARK_VIEWPORTS = [VIEWPORTS[10], VIEWPORTS[3], VIEWPORTS[1], VIEWPORTS[0], VIEWPORTS[2]];
  for (const vp of DARK_VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(480);
    for (const route of PAGES) {
      await page.evaluate((r) => { window.location.hash = `#/${r}`; }, route);
      await page.waitForSelector(`main.page-${route}`, { timeout: 15_000 }).catch(() => {});
      if (route === 'history') {
        await page.waitForSelector('main.page-history .history-ledger-table .table-row:not(.table-head)', { timeout: 10_000 }).catch(() => {});
      }
      await page.waitForTimeout(450);
      const probs = [
        ...(await auditCurrentView(page, vp.width)),
        ...(await auditDarkContrast(page)),
      ];
      if (probs.length) {
        failures.push(`DARK/${vp.name}/${route}: ${probs.join('; ')}`);
      }
    }
  }

  // Dark Research sub-tabs + Dark History popovers & modals
  for (const vp of [VIEWPORTS[10], VIEWPORTS[1]]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.evaluate(() => { window.location.hash = '#/research'; });
    await page.waitForSelector('main.page-research', { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(350);
    const tabs = page.locator('.research-nav-tabs button, .research-tabs button');
    const count = await tabs.count();
    for (let i = 0; i < count; i++) {
      const btn = tabs.nth(i);
      if (!(await btn.isVisible())) continue;
      const label = ((await btn.textContent()) || '').trim();
      await btn.click();
      await page.waitForTimeout(260);
      const probs = [
        ...(await auditCurrentView(page, vp.width)),
        ...(await auditDarkContrast(page)),
      ];
      if (probs.length) {
        failures.push(`DARK/Research[${label}]@${vp.name}: ${probs.join('; ')}`);
      }
    }

    if (vp.width >= 1200) {
      for (const [subRoute, tabSel, prefix] of [
        ['settings', '.settings-tabs button', 'Settings'],
        ['doctor', '.doctor-tabs button', 'Doctor'],
        ['learning', '.learning-lesson-tabs button', 'Learning'],
      ]) {
        await page.evaluate((r) => { window.location.hash = `#/${r}`; }, subRoute);
        await page.waitForSelector(`main.page-${subRoute}`, { timeout: 15_000 }).catch(() => {});
        await page.waitForTimeout(320);
        const sTabs = page.locator(tabSel);
        for (let t = 0; t < await sTabs.count(); t++) {
          const tb = sTabs.nth(t);
          if (!(await tb.isVisible())) continue;
          const tlbl = ((await tb.textContent()) || '').trim();
          await tb.click();
          await page.waitForTimeout(250);
          const sProbs = await auditDarkContrast(page);
          if (sProbs.length) failures.push(`DARK/${prefix}[${tlbl}]@${vp.name}: ${sProbs.join('; ')}`);
        }
      }
    }

    await page.evaluate(() => { window.location.hash = '#/history'; });
    await page.waitForSelector('main.page-history .history-ledger-table .table-row:not(.table-head)', { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(380);

    await page.locator('.summary-filter-btn').first().click();
    await page.waitForTimeout(160);
    const spIssues = await auditDarkContrast(page);
    if (spIssues.length) failures.push(`DARK/SummaryPopover@${vp.name}: ${spIssues.join('; ')}`);
    await page.mouse.click(2, 2);
    await page.waitForTimeout(120);

    await page.locator('.pnl-card-jump').first().click();
    await page.waitForTimeout(160);
    const pnlIssues = await auditDarkContrast(page);
    if (pnlIssues.length) failures.push(`DARK/PnlCardPopover@${vp.name}: ${pnlIssues.join('; ')}`);
    await page.mouse.click(2, 2);
    await page.waitForTimeout(120);

    const viewAllBtn = page.locator('.pagination-view-all-btn').first();
    if (await viewAllBtn.count() && await viewAllBtn.isVisible()) {
      await viewAllBtn.click();
      await page.waitForTimeout(220);
      const ledgerIssues = await auditDarkContrast(page);
      if (ledgerIssues.length) failures.push(`DARK/CompleteLedger@${vp.name}: ${ledgerIssues.join('; ')}`);

      const inspectBtn = page.locator('.all-trade-history-modal .event-inspect-btn').first();
      if (await inspectBtn.count() && await inspectBtn.isVisible()) {
        await inspectBtn.click();
        await page.waitForSelector('.trade-inspect-modal', { timeout: 10_000 }).catch(() => {});
        await page.waitForTimeout(240);
        const inspTabs = page.locator('.trade-inspect-tabs button');
        for (let k = 0; k < await inspTabs.count(); k++) {
          if (!(await inspTabs.nth(k).isVisible())) continue;
          await inspTabs.nth(k).click();
          await page.waitForTimeout(200);
          const inspIssues = await auditDarkContrast(page);
          if (inspIssues.length) failures.push(`DARK/TradeInspect[${k}]@${vp.name}: ${inspIssues.join('; ')}`);
        }
      }
      const closeBtns = page.locator('.trade-inspect-close');
      for (let guard = 0; guard < 5 && await closeBtns.count(); guard++) {
        await closeBtns.last().click();
        await page.waitForTimeout(150);
      }
    }
  }

  // Toggle back to Light via real UI pill and verify clean restore
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => { window.location.hash = '#/overview'; });
  await page.waitForTimeout(300);
  await page.locator('.global-status .theme-toggle-btn').first().click();
  await page.waitForFunction(() => !document.documentElement.classList.contains('theme-view-transition'), { timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(200);
  const toggledLight = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    stored: localStorage.getItem('charon_theme'),
    meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
  }));
  if (toggledLight.theme !== 'light' || toggledLight.stored !== 'light' || toggledLight.meta !== '#FFFFFF') {
    failures.push(`LightToggleRestore: ${JSON.stringify(toggledLight)}`);
  }

  console.log(JSON.stringify({
    viewportsTested: VIEWPORTS.length,
    pagesPerViewport: PAGES.length,
    consoleErrors: consoleErrors.length,
    totalFailures: failures.length,
    failures,
  }, null, 2));

  assert.equal(consoleErrors.length, 0, `Unexpected page errors: ${consoleErrors.join(' | ')}`);
  assert.equal(failures.length, 0, `Responsive audit failed:\n${failures.join('\n')}`);
} finally {
  await browser?.close().catch(() => {});
  if (viteProc.exitCode === null && viteProc.signalCode === null) {
    const killGroup = (sig) => {
      try {
        if (process.platform !== 'win32' && viteProc.pid) {
          process.kill(-viteProc.pid, sig);
        } else {
          viteProc.kill(sig);
        }
      } catch {}
    };
    killGroup('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        killGroup('SIGKILL');
        resolve();
      }, 3000);
      timer.unref();
      viteProc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}
