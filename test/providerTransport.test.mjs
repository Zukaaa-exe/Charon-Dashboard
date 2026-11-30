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

const wait = (ms=50) => new Promise(resolve => setTimeout(resolve, ms));
async function setup() {
  sessionStorage.clear();
  const server = await createServer({configFile:false,root:new URL('../',import.meta.url).pathname,server:{middlewareMode:true,hmr:false},optimizeDeps:{noDiscovery:true},logLevel:'error'});
  const {agentApi}=await server.ssrLoadModule('./src/lib/dashboardClient.ts');
  agentApi.status=async()=>({ok:true,status:'running'});
  agentApi.summary=async()=>({totalPositions:0});
  agentApi.settings=async()=>({});
  agentApi.solPrice=async()=>({priceUsd:150});
  agentApi.closedPositionsPage=async()=>({total:0,open:0,closed:0,positions:[]});
  agentApi.progress=async()=>({});
  agentApi.decisions=async()=>({});
  agentApi.runtimeLogs=async()=>({});
  agentApi.paperEquity=async()=>({points:[]});
  const provider=await server.ssrLoadModule('./src/lib/data.tsx');
  provider.clearCriticalCache();
  let latest;
  function Consumer(){latest=provider.useDashboardData();return React.createElement('div',null,latest.positions?'ready':'waiting');}
  const root=ReactDOMClient.createRoot(mockDoc.createElement('div'));
  return {server,agentApi,root,get latest(){return latest},mount(page='positions',strict=false){const tree=React.createElement(provider.DashboardDataProvider,{page},React.createElement(Consumer));root.render(strict?React.createElement(React.StrictMode,null,tree):tree);}};
}
test('settings refresh interval arrival must not cancel first authoritative position response',async()=>{
  const h=await setup();
  const pending=createDeferred();let firstSignal;let calls=0;
  h.agentApi.positionSync=async(_ids,signal)=>{
    calls++;firstSignal=signal;
    return Promise.race([pending.promise,new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))]);
  };
  h.agentApi.settings=async()=>({settings:{dashboardRefreshSec:10}});
  try{
    h.mount();await wait(120);
    assert.equal(calls,1,'one first-load position request, not a cancelled duplicate');
    assert.equal(firstSignal.aborted,false,'settings arrival must not cancel primary data');
    pending.resolve({total:1,open:1,closed:0,positions:[{id:'one',status:'OPEN',pnlSol:.1}],transitions:[]});
    await wait();assert.equal(h.latest.positions.positions[0].id,'one');
  }finally{pending.resolve({total:0,open:0,closed:0,positions:[],transitions:[]});h.root.unmount();await h.server.close();}
});

test('slow status and summary must not hold a completed position sync hostage',async()=>{
  const h=await setup();const pending=createDeferred();let calls=0;
  h.agentApi.status=async()=>pending.promise;
  h.agentApi.summary=async()=>pending.promise;
  h.agentApi.positionSync=async()=>({total:1,open:1,closed:0,positions:[{id:'one',status:'OPEN',pnlSol:++calls/100}],transitions:[]});
  try{
    h.mount();await wait(100);assert.equal(calls,1);
    void h.latest.refresh();await wait(80);
    assert.equal(calls,2,'position refresh must run while unrelated metadata is pending');
    assert.equal(h.latest.positions.positions[0].pnlSol,.02);
  }finally{pending.resolve({ok:true});h.root.unmount();await h.server.close();}
});

test('browser reconnect recovers position data without requiring a reload button',async()=>{
  const h=await setup();let calls=0;
  h.agentApi.positionSync=async()=>{
    calls++;
    if(calls===1)throw new Error('fixture network disconnected');
    return {total:1,open:1,closed:0,positions:[{id:'recovered',status:'OPEN',pnlSol:.01}],transitions:[]};
  };
  try{
    h.mount();await wait(100);assert.match(h.latest.error,/network disconnected/);
    globalThis.dispatchEvent(new Event('online'));await wait(100);
    assert.equal(calls,2,'reconnect must immediately retry without waiting for poll');
    assert.equal(h.latest.positions.positions[0].id,'recovered');assert.equal(h.latest.error,null);
  }finally{h.root.unmount();await h.server.close();}
});

test('status timeout marks connection unavailable instead of leaving a healthy cached status',async()=>{
  const h=await setup();let calls=0;
  h.agentApi.positionSync=async()=>({total:0,open:0,closed:0,positions:[],transitions:[]});
  h.agentApi.status=async()=>{
    if(++calls===1)return {ok:true};
    throw new DOMException('fixture deadline','TimeoutError');
  };
  try{
    h.mount();await wait(100);assert.equal(h.latest.connected,true);
    await h.latest.refresh();await wait();assert.equal(h.latest.connected,false);
  }finally{h.root.unmount();await h.server.close();}
});

for (const page of ['positions', 'overview', 'history']) {
  test(`${page} dispatches its visible data before heavy status metadata without deferring other panels`, async () => {
    const h = await setup();
    const first = createDeferred();
    const order = [];
    const sync = { total: 1, open: 1, closed: 0, positions: [{ id: 'primary', status: 'OPEN', pnlSol: .01 }], transitions: [] };
    h.agentApi.status = async () => { order.push('status'); return { ok: true }; };
    h.agentApi.summary = async () => { order.push('summary'); return { totalPositions: 1 }; };
    h.agentApi.positionSync = async () => { order.push('sync'); return page === 'history' ? sync : first.promise; };
    h.agentApi.closedPositionsPage = async () => {
      order.push('history');
      return page === 'history' ? first.promise : { total: 0, open: 0, closed: 0, positions: [] };
    };
    h.agentApi.settings = async () => { order.push('settings'); return { settings: { dashboardRefreshSec: 10 } }; };
    try {
      h.mount(page);
      await wait(100);
      assert.equal(order[0], page === 'history' ? 'history' : 'sync', 'route-visible data must be dispatched first');
      assert.equal(order.filter(name => name === 'sync').length, 1, 'one initial sync');
      for (const name of ['status', 'summary', 'settings']) assert.ok(order.includes(name), `${name} still starts while primary is pending`);
      if (page === 'overview') assert.ok(order.includes('history'), 'history hydration is not removed or deferred behind sync');
      first.resolve(page === 'history'
        ? { total: 1, open: 0, closed: 1, positions: [{ id: 'closed', status: 'CLOSED', pnlSol: .02 }] }
        : sync);
      await wait(100);
      assert.ok(h.latest.positions.positions.some(position => position.id === (page === 'history' ? 'closed' : 'primary')));
    } finally {
      first.resolve(page === 'history' ? { total: 0, open: 0, closed: 0, positions: [] } : sync);
      h.root.unmount();
      await h.server.close();
    }
  });
}

test('StrictMode replay preserves first-data priority and later automatic refresh', async () => {
  const h = await setup();
  const order = [];
  let generation = 0;
  h.agentApi.positionSync = async (_ids, signal) => {
    order.push('sync');
    await wait(10);
    signal.throwIfAborted();
    return { total: 1, open: 1, closed: 0, positions: [{ id: 'strict', status: 'OPEN', pnlSol: ++generation / 100 }], transitions: [] };
  };
  h.agentApi.status = async () => { order.push('status'); return { ok: true }; };
  try {
    h.mount('positions', true);
    await wait(150);
    assert.equal(order[0], 'sync');
    assert.equal(h.latest.positions.positions[0].id, 'strict');
    const firstPnl = h.latest.positions.positions[0].pnlSol;
    globalThis.dispatchEvent(new Event('online'));
    await wait(100);
    assert.ok(h.latest.positions.positions[0].pnlSol > firstPnl, 'later refresh remains live after effect replay');
  } finally {
    h.root.unmount();
    await h.server.close();
  }
});

function nodeText(node) {
  return String(node?.textContent||'')+(node?.childNodes||[]).map(nodeText).join('');
}
test('data failure keeps one compact stale notice, no manual reload button, and clears on automatic recovery',async()=>{
  const h=await setup();let valid=false;
  const {DashboardLoadNotice}=await h.server.ssrLoadModule('./src/components/DashboardLoadNotice.tsx');
  const {DashboardDataProvider}=await h.server.ssrLoadModule('./src/lib/data.tsx');
  const container=mockDoc.createElement('div');const noticeRoot=ReactDOMClient.createRoot(container);
  h.agentApi.positionSync=async()=>{
    if(!valid)throw new Error('fixture disconnected');
    return {total:0,open:0,closed:0,positions:[],transitions:[]};
  };
  try{
    noticeRoot.render(React.createElement(DashboardDataProvider,{page:'positions'},React.createElement(DashboardLoadNotice)));
    await wait(120);
    const walk=n=>[n,...(n.childNodes||[]).flatMap(walk)];
    assert.equal(walk(container).filter(n=>n.nodeName==='BUTTON').length,0,'no reload button on routine fetch failures');
    assert.match(nodeText(container),/otomatis/i,'stale data remains explicitly identified');
    valid=true;globalThis.dispatchEvent(new Event('online'));await wait(100);
    assert.equal(container.childNodes.length,0,'notice disappears on recovery');
  }finally{noticeRoot.unmount();h.root.unmount();await h.server.close();}
});
