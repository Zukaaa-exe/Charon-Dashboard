import test from 'node:test';
import assert from 'node:assert/strict';

// Setup Mock DOM before importing React / ReactDOM
class MockStyle {
  setProperty(key, val) { this[key] = val; }
  removeProperty(key) { delete this[key]; }
}

class MockNode extends EventTarget {
  constructor(nodeName = 'DIV', ownerDoc = null) {
    super();
    this.nodeName = nodeName;
    this.tagName = nodeName;
    this.nodeType = 1;
    this.childNodes = [];
    this.style = new MockStyle();
    this.options = [];
    this.ownerDocument = ownerDoc;
  }
  appendChild(child) { this.childNodes.push(child); return child; }
  removeChild(child) {
    const idx = this.childNodes.indexOf(child);
    if (idx !== -1) this.childNodes.splice(idx, 1);
    return child;
  }
  insertBefore(newNode, refNode) {
    const idx = this.childNodes.indexOf(refNode);
    if (idx !== -1) this.childNodes.splice(idx, 0, newNode);
    else this.childNodes.push(newNode);
    return newNode;
  }
  setAttribute() {}
  removeAttribute() {}
}

const mockEventTarget = new EventTarget();
const mockDoc = {
  createElement: (tag) => new MockNode(tag.toUpperCase(), mockDoc),
  createElementNS: (ns, tag) => new MockNode(tag.toUpperCase(), mockDoc),
  createTextNode: (text) => ({ nodeType: 3, textContent: text, style: new MockStyle(), ownerDocument: mockDoc }),
  createComment: (text) => ({ nodeType: 8, textContent: text, ownerDocument: mockDoc }),
  nodeType: 9,
  addEventListener: (t, fn, o) => mockEventTarget.addEventListener(t, fn, o),
  removeEventListener: (t, fn, o) => mockEventTarget.removeEventListener(t, fn, o),
  dispatchEvent: (e) => mockEventTarget.dispatchEvent(e),
};
mockDoc.ownerDocument = mockDoc;
mockDoc.defaultView = globalThis;
mockDoc.documentElement = new MockNode('HTML', mockDoc);
mockDoc.head = new MockNode('HEAD', mockDoc);
mockDoc.body = new MockNode('BODY', mockDoc);
mockDoc.visibilityState = 'visible';

globalThis.document = mockDoc;
globalThis.window = globalThis;
globalThis.addEventListener = (t, fn, o) => mockEventTarget.addEventListener(t, fn, o);
globalThis.removeEventListener = (t, fn, o) => mockEventTarget.removeEventListener(t, fn, o);
globalThis.dispatchEvent = (e) => mockEventTarget.dispatchEvent(e);
globalThis.location = new URL('http://localhost:3000');
globalThis.HTMLIFrameElement = class {};
globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 16);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

let sessionStorageData = {};
globalThis.sessionStorage = {
  getItem: (key) => sessionStorageData[key] || null,
  setItem: (key, val) => { sessionStorageData[key] = String(val); },
  removeItem: (key) => { delete sessionStorageData[key]; },
  clear: () => { sessionStorageData = {}; },
};
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { createServer } = await import('vite');

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('realprovider: React.StrictMode mount lifecycle re-arms coordinator and delivers data', async () => {
  sessionStorage.clear();
  const server = await createServer({
    root: new URL('../', import.meta.url).pathname,
    server: { middlewareMode: true },
  });

  try {
    const { agentApi } = await server.ssrLoadModule('./src/lib/dashboardClient.ts');

    let statusCalls = 0;
    const statusSignals = [];
    agentApi.status = async (signal) => {
      statusCalls++;
      statusSignals.push(signal);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return { ok: true, status: 'running', trading: true };
    };

    let syncCalls = 0;
    agentApi.positionSync = async (trackedIds, signal) => {
      syncCalls++;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return {
        total: 1,
        open: 1,
        closed: 0,
        positions: [{ id: 'p1', status: 'OPEN', pnlSol: 0.1 }],
        transitions: [],
      };
    };

    agentApi.summary = async () => ({ totalPositions: 1 });
    agentApi.solPrice = async () => ({ solPriceUsd: 150 });
    agentApi.settings = async () => ({});
    agentApi.progress = async () => ({});
    agentApi.decisions = async () => [];
    agentApi.runtimeLogs = async () => [];
    agentApi.paperEquity = async () => ({ total: 1, points: [] });

    const { DashboardDataProvider, useDashboardData, clearCriticalCache } = await server.ssrLoadModule('./src/lib/data.tsx');
    clearCriticalCache();

    let latestData = null;
    function Consumer() {
      latestData = useDashboardData();
      return React.createElement('div', null, latestData?.loading ? 'loading' : 'ready');
    }

    const container = mockDoc.createElement('div');
    const root = ReactDOMClient.createRoot(container);

    root.render(
      React.createElement(
        React.StrictMode,
        null,
        React.createElement(DashboardDataProvider, { page: 'overview' }, React.createElement(Consumer))
      )
    );

    await new Promise((r) => setTimeout(r, 200));

    // Under StrictMode, initial effect runs, cleans up, and remounts.
    assert.ok(statusCalls >= 2, 'Status must be invoked across StrictMode mount cycles');
    const finalSignal = statusSignals[statusSignals.length - 1];
    assert.equal(finalSignal?.aborted, false, 'Final status signal on remount must not be aborted');
    assert.equal(latestData?.loading, false, 'Loading must resolve to false');
    assert.equal(latestData?.status?.status, 'running', 'Status must be delivered to state');
    assert.equal(latestData?.positions?.positions?.length, 1, 'Position must be delivered');

    root.unmount();
  } finally {
    await server.close();
  }
});

test('realprovider: route change aborts in-flight fetch and starts new route fetch cleanly', async () => {
  sessionStorage.clear();
  const server = await createServer({
    root: new URL('../', import.meta.url).pathname,
    server: { middlewareMode: true },
  });

  try {
    const { agentApi } = await server.ssrLoadModule('./src/lib/dashboardClient.ts');

    const slowOverviewDeferred = createDeferred();
    let overviewSignal = null;
    let historySignal = null;

    agentApi.status = async () => ({ ok: true, status: 'running' });
    agentApi.positionSync = async (trackedIds, signal) => {
      if (!overviewSignal) {
        overviewSignal = signal;
        return slowOverviewDeferred.promise;
      }
      historySignal = signal;
      return { total: 0, open: 0, closed: 0, positions: [], transitions: [] };
    };
    agentApi.summary = async () => ({ totalPositions: 0 });
    agentApi.solPrice = async () => ({ solPriceUsd: 150 });
    agentApi.settings = async () => ({});
    agentApi.closedPositionsPage = async () => ({ total: 0, open: 0, closed: 0, offset: 0, limit: 200, positions: [] });

    const { DashboardDataProvider, useDashboardData, clearCriticalCache } = await server.ssrLoadModule('./src/lib/data.tsx');
    clearCriticalCache();

    let currentData = null;
    function Consumer() {
      currentData = useDashboardData();
      return React.createElement('div', null, 'view');
    }

    const container = mockDoc.createElement('div');
    const root = ReactDOMClient.createRoot(container);

    // Mount on overview
    root.render(
      React.createElement(DashboardDataProvider, { page: 'overview' }, React.createElement(Consumer))
    );
    await new Promise((r) => setTimeout(r, 60));

    assert.ok(overviewSignal, 'Overview sync request should have been dispatched');
    assert.equal(overviewSignal.aborted, false, 'Overview signal must be active initially');

    // Switch route to history
    root.render(
      React.createElement(DashboardDataProvider, { page: 'history' }, React.createElement(Consumer))
    );
    await new Promise((r) => setTimeout(r, 60));

    // Overview fetch must be aborted with route_change
    assert.equal(overviewSignal.aborted, true, 'Overview fetch must be aborted on route change');
    assert.equal(overviewSignal.reason, 'route_change');
    assert.ok(historySignal, 'History fetch must be initiated');
    assert.equal(historySignal.aborted, false, 'History signal must be active');

    slowOverviewDeferred.resolve({ total: 0, open: 0, closed: 0, positions: [], transitions: [] });
    root.unmount();
  } finally {
    await server.close();
  }
});

test('realprovider: server rejection does not cause perpetual loading and preserves existing open positions', async () => {
  sessionStorage.clear();
  const server = await createServer({
    root: new URL('../', import.meta.url).pathname,
    server: { middlewareMode: true },
  });

  try {
    const { agentApi } = await server.ssrLoadModule('./src/lib/dashboardClient.ts');

    agentApi.status = async () => ({ ok: true, status: 'running' });
    let syncCallCount = 0;
    agentApi.positionSync = async () => {
      syncCallCount++;
      if (syncCallCount === 1) {
        return {
          total: 1,
          open: 1,
          closed: 0,
          positions: [{ id: 'p-initial', status: 'OPEN', pnlSol: 0.4, entryPrice: 1.0 }],
          transitions: [],
        };
      }
      throw new Error('500 Database locked');
    };
    agentApi.summary = async () => ({ totalPositions: 1 });
    agentApi.solPrice = async () => ({ solPriceUsd: 150 });
    agentApi.settings = async () => ({});

    const { DashboardDataProvider, useDashboardData, clearCriticalCache } = await server.ssrLoadModule('./src/lib/data.tsx');
    clearCriticalCache();

    let currentData = null;
    function Consumer() {
      currentData = useDashboardData();
      return React.createElement('div', null, 'view');
    }

    const container = mockDoc.createElement('div');
    const root = ReactDOMClient.createRoot(container);

    root.render(
      React.createElement(DashboardDataProvider, { page: 'positions' }, React.createElement(Consumer))
    );
    await new Promise((r) => setTimeout(r, 60));

    assert.equal(currentData?.loading, false);
    assert.equal(currentData?.positions?.positions?.length, 1);
    assert.equal(currentData?.positions?.positions[0].id, 'p-initial');

    // Trigger refresh which will fail
    await currentData.refresh();
    await new Promise((r) => setTimeout(r, 60));

    // Loading MUST NOT be perpetual
    assert.equal(currentData?.loading, false, 'Loading must be false after error');
    // Existing position MUST NOT be dropped or fabricated closed
    assert.equal(currentData?.positions?.positions?.length, 1, 'Previous position must be retained');
    assert.equal(currentData?.positions?.positions[0].status, 'OPEN', 'Must not fabricate close');
    assert.equal(currentData?.positions?.positions[0].pnlSol, 0.4, 'Original pnl preserved');

    root.unmount();
  } finally {
    await server.close();
  }
});

test('realprovider: late history response after reset does not overwrite reset account balance', async () => {
  sessionStorage.clear();
  const server = await createServer({
    root: new URL('../', import.meta.url).pathname,
    server: { middlewareMode: true },
  });

  try {
    const { agentApi } = await server.ssrLoadModule('./src/lib/dashboardClient.ts');

    const slowHistoryDeferred = createDeferred();

    agentApi.status = async () => ({ ok: true, status: 'running' });
    agentApi.positionSync = async () => ({
      total: 0,
      open: 0,
      closed: 0,
      account: { balanceSol: 20.0, equitySol: 20.0 },
      positions: [],
      transitions: [],
    });
    agentApi.summary = async () => ({ totalPositions: 0 });
    agentApi.solPrice = async () => ({ solPriceUsd: 150 });
    agentApi.settings = async () => ({});
    agentApi.closedPositionsPage = async () => slowHistoryDeferred.promise;

    const { DashboardDataProvider, useDashboardData, clearCriticalCache } = await server.ssrLoadModule('./src/lib/data.tsx');
    clearCriticalCache();

    let currentData = null;
    function Consumer() {
      currentData = useDashboardData();
      return React.createElement('div', null, 'view');
    }

    const container = mockDoc.createElement('div');
    const root = ReactDOMClient.createRoot(container);

    root.render(
      React.createElement(DashboardDataProvider, { page: 'history' }, React.createElement(Consumer))
    );
    await new Promise((r) => setTimeout(r, 60));

    // Reset paper data with new balance
    currentData.clearPaperData({ balanceSol: 50.0, equitySol: 50.0 });
    await new Promise((r) => setTimeout(r, 30));

    // Late history response arrives with stale balance 5.0 and stale closed items
    slowHistoryDeferred.resolve({
      total: 100,
      open: 0,
      closed: 100,
      account: { balanceSol: 5.0, equitySol: 5.0 },
      offset: 0,
      limit: 200,
      positions: [{ id: 'old-1', status: 'CLOSED' }],
    });
    await new Promise((r) => setTimeout(r, 60));

    // The reset account balance must NOT be overwritten!
    assert.equal(currentData?.account?.balanceSol, 50.0, 'Balance must remain 50.0 after reset');
    assert.equal(currentData?.positions, null, 'Positions must remain null after reset');

    root.unmount();
  } finally {
    await server.close();
  }
});

test('realprovider: SSE bootstrap connects before REST and route abort cancels REST fetch', async () => {
  sessionStorage.clear();
  const server = await createServer({
    root: new URL('../', import.meta.url).pathname,
    server: { middlewareMode: true },
  });

  try {
    const { agentApi } = await server.ssrLoadModule('./src/lib/dashboardClient.ts');

    let restSignalsCalls = 0;
    let restSignalPassed = null;
    let sseConnected = false;

    agentApi.status = async () => ({ ok: true, status: 'running' });
    agentApi.positionSync = async () => ({ total: 0, open: 0, closed: 0, positions: [], transitions: [] });
    agentApi.summary = async () => ({ totalPositions: 0 });
    agentApi.solPrice = async () => ({ solPriceUsd: 150 });
    agentApi.settings = async () => ({});
    agentApi.signals = async (signal) => {
      restSignalsCalls++;
      restSignalPassed = signal;
      return { total: 0, signals: [] };
    };

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/charon/signals/stream')) {
        sseConnected = true;
        return new Response(new ReadableStream({ start() {} }), {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }
      return origFetch(url, init);
    };

    const { DashboardDataProvider, useDashboardData, clearCriticalCache } = await server.ssrLoadModule('./src/lib/data.tsx');
    clearCriticalCache();

    let currentData = null;
    function Consumer() {
      currentData = useDashboardData();
      return React.createElement('div', null, 'view');
    }

    const container = mockDoc.createElement('div');
    const root = ReactDOMClient.createRoot(container);

    root.render(
      React.createElement(DashboardDataProvider, { page: 'signals' }, React.createElement(Consumer))
    );
    await new Promise((r) => setTimeout(r, 80));

    // 1. Verify SSE connected and REST signals was NOT called concurrently on initial mount
    assert.equal(sseConnected, true, 'SSE must connect on signals page mount');
    assert.equal(restSignalsCalls, 0, 'REST signals must NOT fire concurrently with initial SSE connection');

    // 2. Now force REST refresh
    await currentData.refresh();
    await new Promise((r) => setTimeout(r, 30));

    assert.ok(restSignalPassed, 'Forced refresh should call REST signals with a signal');
    assert.equal(restSignalPassed.aborted, false, 'Signal must be active initially');

    // 3. Navigate away to positions
    root.render(
      React.createElement(DashboardDataProvider, { page: 'positions' }, React.createElement(Consumer))
    );
    await new Promise((r) => setTimeout(r, 30));

    // Verify REST signal was aborted by route change (NOT bypassed via direct AbortSignal.timeout)
    assert.equal(restSignalPassed.aborted, true, 'REST signal must be aborted on route change');

    root.unmount();
    globalThis.fetch = origFetch;
  } finally {
    await server.close();
  }
});

test('realprovider: isolated backend close reaches rendered History state without waiting for bulk history', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'dashboard-close-visible-'));
  process.env.DB_PATH = path.join(dir, 'isolated.sqlite');
  process.env.API_PORT = '39872';
  const { db, initDb } = await import('../../src/db/connection.js');
  const { ensurePaperTables } = await import('../../src/paper/account.js');
  const { startCharonApi } = await import('../../src/api/server.js');
  initDb(); ensurePaperTables();
  db.prepare(`INSERT INTO dry_run_positions
    (id,mint,status,opened_at_ms,size_sol,entry_price,current_price,tp_percent,sl_percent,trailing_enabled,trailing_percent,execution_mode,snapshot_json)
    VALUES (1,'ISOLATED_FIXTURE','open',?,.01,1,1,30,-35,0,8,'dry_run','{}')`).run(Date.now()-10000);
  const api = startCharonApi();
  const server = await createServer({root:new URL('../',import.meta.url).pathname,server:{middlewareMode:true}});
  let root;
  try {
    sessionStorage.clear();
    const { agentApi } = await server.ssrLoadModule('./src/lib/dashboardClient.ts');
    agentApi.status = async () => ({ok:true,status:'running'});
    agentApi.summary = async () => ({totalPositions:1});
    agentApi.solPrice = async () => ({solPriceUsd:150});
    agentApi.settings = async () => ({});
    let historyResolved = false;
    agentApi.closedPositionsPage = async () => new Promise(() => {});
    agentApi.positionSync = async (trackedIds,signal) => {
      const response = await fetch(`http://127.0.0.1:39872/api/charon/paper/position-sync?trackedIds=${encodeURIComponent(JSON.stringify(trackedIds))}`,{signal});
      assert.equal(response.status,200);
      return (await response.json()).data;
    };
    const {DashboardDataProvider,useDashboardData,clearCriticalCache}=await server.ssrLoadModule('./src/lib/data.tsx');
    clearCriticalCache();
    let latest;
    function Consumer(){
      latest=useDashboardData();
      return React.createElement('div',null,(latest.positions?.positions||[]).map(p=>`${p.id}:${p.status}`).join('|'));
    }
    const container=mockDoc.createElement('div');root=ReactDOMClient.createRoot(container);
    root.render(React.createElement(DashboardDataProvider,{page:'history'},React.createElement(Consumer)));
    const until=async predicate=>{const deadline=Date.now()+6500;while(!predicate()){assert.ok(Date.now()<deadline,'timed out waiting for provider');await new Promise(r=>setTimeout(r,20));}};
    await until(()=>latest?.positions?.positions?.some(p=>p.id==='1'&&p.status==='OPEN'));
    const commitAt=performance.now();
    db.prepare("UPDATE dry_run_positions SET status='closed',closed_at_ms=?,pnl_sol=.002,pnl_percent=20,exit_reason='TP' WHERE id=1").run(Date.now());
    await until(()=>latest?.positions?.positions?.some(p=>p.id==='1'&&p.status==='CLOSED'));
    const closeToVisibleMs=performance.now()-commitAt;
    assert.equal(historyResolved,false,'bulk hydration must not be required for transition');
    assert.equal(latest.positions.positions.filter(p=>p.id==='1').length,1);
    assert.equal(latest.positions.positions[0].pnlSol,.002);
    assert.equal(latest.positions.open,0);
    assert.equal(latest.positions.closed,1);
    assert.equal(container.childNodes[0].textContent,'1:CLOSED','rendered consumer must reflect authoritative close');
    console.log(JSON.stringify({scope:'isolated backend HTTP plus actual provider, mock DOM, default poll',closeToVisibleMs:Number(closeToVisibleMs.toFixed(2)),bulkHistoryResolved:historyResolved}));
  } finally {
    root?.unmount();await server.close();await new Promise(resolve=>api.close(resolve));db.close();rmSync(dir,{recursive:true,force:true});
  }
});

test('realprovider: invalid history retains rendered data, surfaces load error and supports retry', async () => {
  sessionStorage.clear();
  const server = await createServer({root:new URL('../',import.meta.url).pathname,server:{middlewareMode:true}});
  let root;
  try {
    const {agentApi}=await server.ssrLoadModule('./src/lib/dashboardClient.ts');
    const initial={total:1,open:0,closed:1,account:{currentBalanceSol:.123},positions:[],transitions:[{id:'kept',status:'CLOSED',pnlSol:.002,pnlPct:20}]};
    agentApi.status=async()=>({ok:true,status:'running'});
    agentApi.positionSync=async()=>initial;
    agentApi.summary=async()=>({account:initial.account});
    agentApi.solPrice=async()=>({});agentApi.settings=async()=>({});
    let valid=false;
    agentApi.closedPositionsPage=async()=>valid?{...initial,positions:initial.transitions}:null;
    const {DashboardDataProvider,useDashboardData,clearCriticalCache}=await server.ssrLoadModule('./src/lib/data.tsx');clearCriticalCache();
    let latest;let crash=null;
    function Consumer(){latest=useDashboardData();return React.createElement('div',null,(latest.positions?.positions||[]).map(p=>p.id).join(','));}
    root=ReactDOMClient.createRoot(mockDoc.createElement('div'),{onUncaughtError:e=>{crash=e;}});
    root.render(React.createElement(DashboardDataProvider,{page:'history'},React.createElement(Consumer)));
    await new Promise(r=>setTimeout(r,180));
    assert.equal(crash,null,'invalid history must never crash React state processing');
    assert.match(latest.historyError,/posisi|position|respons|response/i);
    assert.equal(latest.positions.positions[0].id,'kept');
    assert.equal(latest.positions.account.currentBalanceSol,.123);
    assert.equal(latest.historyLoading,false);
    valid=true;await latest.refresh();await new Promise(r=>setTimeout(r,80));
    assert.equal(latest.historyError,null);assert.equal(latest.positions.positions[0].pnlSol,.002);
  } finally {root?.unmount();await server.close();}
});

test('realprovider: SSE connection failure triggers immediate REST fallback without stalling', async () => {
  sessionStorage.clear();
  const server = await createServer({
    root: new URL('../', import.meta.url).pathname,
    server: { middlewareMode: true },
  });
  let root;
  const origFetch = globalThis.fetch;

  try {
    const { agentApi } = await server.ssrLoadModule('./src/lib/dashboardClient.ts');

    let restSignalsCalls = 0;

    agentApi.status = async () => ({ ok: true, status: 'running' });
    agentApi.positionSync = async () => ({ total: 0, open: 0, closed: 0, positions: [], transitions: [] });
    agentApi.summary = async () => ({ totalPositions: 0 });
    agentApi.solPrice = async () => ({ solPriceUsd: 150 });
    agentApi.settings = async () => ({});
    agentApi.doctorReport = async () => new Promise((r) => setTimeout(() => r({}), 120));
    agentApi.signals = async () => {
      restSignalsCalls++;
      return { total: 2, signals: [{ id: 's1' }, { id: 's2' }] };
    };

    // Simulate SSE failure (e.g. 502 or stream error)
    globalThis.fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/charon/signals/stream')) {
        return new Response('Stream unavailable', { status: 502 });
      }
      return origFetch(url, init);
    };

    const { DashboardDataProvider, useDashboardData, clearCriticalCache } = await server.ssrLoadModule('./src/lib/data.tsx');
    clearCriticalCache();

    let currentData = null;
    function Consumer() {
      currentData = useDashboardData();
      return React.createElement('div', null, currentData?.signalsLoading ? 'loading' : 'ready');
    }

    const container = mockDoc.createElement('div');
    root = ReactDOMClient.createRoot(container);

    root.render(
      React.createElement(DashboardDataProvider, { page: 'signals' }, React.createElement(Consumer))
    );
    // Allow SSE error to bubble and REST fallback to complete
    await new Promise((r) => setTimeout(r, 200));

    // REST fallback should have fired immediately upon SSE error
    assert.ok(restSignalsCalls >= 1, 'REST fallback must fire on SSE failure');
    assert.equal(currentData?.signals?.signals?.length, 2, 'Signals data must be delivered via REST fallback');
    assert.equal(currentData?.signalsLoading, false, 'signalsLoading must resolve to false without stalling');
  } finally {
    root?.unmount();
    globalThis.fetch = origFetch;
    await server.close();
  }
});
