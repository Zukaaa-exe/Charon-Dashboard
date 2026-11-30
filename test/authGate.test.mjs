import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createServer } from 'vite';

const dashboardRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function invokeGate(gate, { method = 'GET', url = '/', headers = {}, body = '', remoteAddress = '198.51.100.1', encrypted = false } = {}) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = { ...headers };
    req.socket = { remoteAddress, encrypted };

    let nextCalled = false;
    const response = {
      status: 200,
      headers: {},
      body: '',
      writeHead(status, hdrs = {}) {
        this.status = status;
        for (const [k, v] of Object.entries(hdrs)) {
          this.headers[k.toLowerCase()] = String(v);
        }
      },
      end(chunk = '') {
        this.body += String(chunk);
        resolve({ ...this, nextCalled });
      },
    };

    gate(req, response, () => {
      nextCalled = true;
      resolve({ status: null, headers: {}, body: '', nextCalled: true });
    });

    if (method === 'POST' && url === '/api/auth/verify') {
      queueMicrotask(() => {
        if (body) req.emit('data', Buffer.from(body, 'utf8'));
        req.emit('end');
      });
    }
  });
}

test('authGate enforces cookie-only sessions, normalizes /api paths, blocks probes, and isolates per-IP rate limits', async () => {
  const server = await createServer({
    configFile: false,
    root: dashboardRoot,
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
    logLevel: 'error',
  });

  try {
    const { createAuthGate } = await server.ssrLoadModule('/vite.config.ts');
    const gate = createAuthGate('super-secret-passphrase');

    // Unauthenticated variants of /api must return 401 and never reach next()
    for (const apiPath of ['/api', '/api/', '/API/charon/status', '//api/charon/status', '/api/charon/status', '/api%2fcharon/status']) {
      const res = await invokeGate(gate, { method: 'GET', url: apiPath });
      assert.equal(res.nextCalled, false, `${apiPath} must not bypass gate`);
      assert.equal(res.status, 401, `${apiPath} must return 401`);
      assert.equal(res.headers['cache-control'], 'no-store');
    }

    // Blocked probes must return 404
    for (const probePath of ['/.env', '/%2e%2e/.env', '/package.json']) {
      const res = await invokeGate(gate, { method: 'GET', url: probePath });
      assert.equal(res.nextCalled, false, `${probePath} must not reach next()`);
      assert.equal(res.status, 404, `${probePath} must return 404`);
    }

    // Login over forwarded HTTPS issues HttpOnly + Secure cookie only (no JSON token)
    const loginRes = await invokeGate(gate, {
      method: 'POST',
      url: '/api/auth/verify',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-proto': 'https',
        'x-forwarded-for': '198.51.100.20',
      },
      body: JSON.stringify({ password: 'super-secret-passphrase' }),
      remoteAddress: '127.0.0.1',
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.headers['cache-control'], 'no-store');
    const loginJson = JSON.parse(loginRes.body);
    assert.deepEqual(loginJson, { ok: true });
    assert.equal(loginJson.token, undefined);

    const setCookie = loginRes.headers['set-cookie'] || '';
    assert.match(setCookie, /^charon_sess=[a-f0-9]{64};/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /Secure/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.match(setCookie, /Max-Age=604800/);

    const cookiePair = setCookie.split(';')[0];
    const token = cookiePair.split('=')[1];

    // Header-only auth must fail closed (cookie-only)
    const headerOnlyCheck = await invokeGate(gate, {
      method: 'GET',
      url: '/api/auth/check',
      headers: { 'x-dashboard-token': token },
    });
    assert.equal(headerOnlyCheck.status, 401);

    // Cookie auth succeeds for check and /api/charon/status proxy pass-through
    const cookieCheck = await invokeGate(gate, {
      method: 'GET',
      url: '/api/auth/check',
      headers: { cookie: cookiePair },
    });
    assert.equal(cookieCheck.status, 200);

    const apiPass = await invokeGate(gate, {
      method: 'GET',
      url: '/api/charon/status',
      headers: { cookie: cookiePair },
    });
    assert.equal(apiPass.nextCalled, true);

    // Logout revokes session & expires cookie
    const logoutRes = await invokeGate(gate, {
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: cookiePair, 'x-forwarded-proto': 'https' },
      remoteAddress: '127.0.0.1',
    });
    assert.equal(logoutRes.status, 200);
    assert.match(logoutRes.headers['set-cookie'] || '', /^charon_sess=;/);
    assert.match(logoutRes.headers['set-cookie'] || '', /Max-Age=0/);
    assert.equal(logoutRes.headers['cache-control'], 'no-store');

    const postLogoutCheck = await invokeGate(gate, {
      method: 'GET',
      url: '/api/auth/check',
      headers: { cookie: cookiePair },
    });
    assert.equal(postLogoutCheck.status, 401);

    // Attacker IP spamming 5 wrong passwords gets 429 on 6th attempt, without locking out owner IP
    for (let i = 0; i < 5; i += 1) {
      const failRes = await invokeGate(gate, {
        method: 'POST',
        url: '/api/auth/verify',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ password: 'wrong-password' }),
        remoteAddress: '127.0.0.1',
      });
      assert.equal(failRes.status, 401);
    }

    const throttledRes = await invokeGate(gate, {
      method: 'POST',
      url: '/api/auth/verify',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ password: 'super-secret-passphrase' }),
      remoteAddress: '127.0.0.1',
    });
    assert.equal(throttledRes.status, 429);
    assert.ok(Number(throttledRes.headers['retry-after']) >= 1);

    const ownerLoginRes = await invokeGate(gate, {
      method: 'POST',
      url: '/api/auth/verify',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.20' },
      body: JSON.stringify({ password: 'super-secret-passphrase' }),
      remoteAddress: '127.0.0.1',
    });
    assert.equal(ownerLoginRes.status, 200);
  } finally {
    await server.close();
  }
});
