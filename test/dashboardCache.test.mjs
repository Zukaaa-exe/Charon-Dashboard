import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  root: new URL('../', import.meta.url).pathname,
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error',
});

const { dashboardRequest, clearDashboardEtagCache } = await server.ssrLoadModule('/src/lib/dashboardClient.ts');

const originalFetch = globalThis.fetch;
test.after(async () => {
  globalThis.fetch = originalFetch;
  await server.close();
});

test('dashboardRequest caches ETag, sends If-None-Match, reuses payload on 304, and invalidates on mutations', async () => {
  clearDashboardEtagCache();
  const requests = [];
  let serverPayload = { ok: true, data: { total: 2, open: 0, closed: 2, positions: [{ id: '1', status: 'CLOSED' }, { id: '2', status: 'CLOSED' }] } };
  let return304 = false;

  globalThis.fetch = async (url, init = {}) => {
    const hdrs = new Headers(init.headers || {});
    requests.push({ url: String(url), method: init.method || 'GET', ifNoneMatch: hdrs.get('if-none-match') });
    if (String(init.method || 'GET').toUpperCase() !== 'GET') {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ ok: true, data: { status: 'PAUSED' } }),
      };
    }
    if (return304 && hdrs.get('if-none-match') === 'W/"closed-v1"') {
      return {
        ok: false,
        status: 304,
        headers: new Headers({ etag: 'W/"closed-v1"' }),
        json: async () => { throw new Error('304 response has no JSON body'); },
      };
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers({ etag: 'W/"closed-v1"' }),
      json: async () => serverPayload,
    };
  };

  const first = await dashboardRequest('/api/charon/paper/positions?status=closed&limit=200&offset=0&compact=1');
  assert.equal(first.closed, 2);
  assert.equal(requests[0].ifNoneMatch, null);

  return304 = true;
  const second = await dashboardRequest('/api/charon/paper/positions?status=closed&limit=200&offset=0&compact=1');
  assert.equal(requests[1].ifNoneMatch, 'W/"closed-v1"');
  assert.equal(second.closed, 2);
  assert.equal(second.positions[0].id, '1');

  // Non-GET mutation clears ETag cache so subsequent GET starts fresh
  await dashboardRequest('/api/charon/actions/pause', { method: 'POST' });
  return304 = false;
  await dashboardRequest('/api/charon/paper/positions?status=closed&limit=200&offset=0&compact=1');
  assert.equal(requests[3].ifNoneMatch, null);

  // Explicit clear works cleanly
  clearDashboardEtagCache();
  await dashboardRequest('/api/charon/paper/positions?status=closed&limit=200&offset=0&compact=1');
  assert.equal(requests[4].ifNoneMatch, null);
});

test('dashboardRequest handles mock responses without headers cleanly', async () => {
  clearDashboardEtagCache();
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, data: { status: 'RUNNING' } }),
  });
  const res = await dashboardRequest('/api/charon/status');
  assert.equal(res.status, 'RUNNING');
});

