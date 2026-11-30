import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';

const server=await createServer({configFile:false,root:new URL('../',import.meta.url).pathname,server:{middlewareMode:true},logLevel:'error'});
const {dashboardRequest,agentApi}=await server.ssrLoadModule('/src/lib/dashboardClient.ts');
const originalFetch=globalThis.fetch;
test.after(async()=>{globalThis.fetch=originalFetch;await server.close()});
const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});

test('aborted response body remains rejected, never successful null',async()=>{
 const abort=new DOMException('body read aborted','AbortError');
 globalThis.fetch=async()=>({ok:true,status:200,json:async()=>{throw abort}});
 await assert.rejects(()=>dashboardRequest('/api/charon/paper/positions'),e=>e===abort);
});

test('malformed JSON on HTTP 200 is a load error, not successful null',async()=>{
 globalThis.fetch=async()=>({ok:true,status:200,json:async()=>{throw new SyntaxError('truncated JSON')}});
 await assert.rejects(()=>dashboardRequest('/api/charon/paper/positions'),/JSON|respons|response/i);
});

test('null JSON document is rejected',async()=>{
 globalThis.fetch=async()=>response(null);
 await assert.rejects(()=>dashboardRequest('/api/charon/status'),/respons|response/i);
});

test('status request rejects null envelope before status renderer',async()=>{
 globalThis.fetch=async()=>response({ok:true,data:null});
 await assert.rejects(()=>agentApi.status(),/respons|response/i);
});

test('closed position request rejects null envelope before state merge',async()=>{
 globalThis.fetch=async()=>response({ok:true,data:null});
 await assert.rejects(()=>agentApi.closedPositionsPage(),/posisi|position|respons|response/i);
});

test('closed position request rejects malformed row array without fabricating empty history',async()=>{
 for(const positions of [null,{},[null],[{id:'1',status:'OPEN'}],[{id:'1',status:'CLOSED',pnlSol:Infinity}]]) {
  globalThis.fetch=async()=>response({ok:true,data:{positions,open:0,closed:1,total:1}});
  await assert.rejects(()=>agentApi.closedPositionsPage(),/posisi|position|respons|response/i);
 }
});

test('sync rejects malformed terminal transitions instead of corrupting state',async()=>{
 for(const transitions of [undefined,null,{},[null],[{id:'1',status:'OPEN'}]]) {
  globalThis.fetch=async()=>response({ok:true,data:{positions:[],transitions,open:0,closed:1,total:1}});
  await assert.rejects(()=>agentApi.positionSync(['1']),/posisi|position|respons|response/i);
 }
});

test('valid response values including zero and unknown PnL are preserved exactly',async()=>{
 const body={positions:[{id:'1',status:'CLOSED',pnlSol:null,pnlPct:null},{id:'2',status:'CLOSED',pnlSol:0,pnlPct:0}],open:0,closed:2,total:2,account:{currentBalanceSol:.123}};
 globalThis.fetch=async()=>response({ok:true,data:body});
 assert.deepEqual(await agentApi.closedPositionsPage(),body);
});

test('valid empty list stays a confirmed empty response',async()=>{
 const body={positions:[],transitions:[],open:0,closed:0,total:0};
 globalThis.fetch=async()=>response({ok:true,data:body});
 assert.deepEqual(await agentApi.positionSync(),body);
});

test('HTTP and auth failures remain rejected with original error message',async()=>{
 globalThis.fetch=async()=>response({ok:false,error:'fixture access denied'},401);
 await assert.rejects(()=>dashboardRequest('/api/charon/status'),/fixture access denied/);
});

test('sync accepts FAILED transition alongside CLOSED/EXPIRED and preserves payload',async()=>{
 const body={
  positions:[],
  transitions:[
   {id:'5919',status:'FAILED',entryStatus:'SIMULATED_FAILED',pnlSol:null,pnlPct:null},
   {id:'5918',status:'CLOSED',pnlSol:0.01,pnlPct:12},
   {id:'5917',status:'EXPIRED',pnlSol:null,pnlPct:null},
  ],
  open:0,
  closed:2,
  total:2,
 };
 globalThis.fetch=async()=>response({ok:true,data:body});
 assert.deepEqual(await agentApi.positionSync(['5919']),body);
});

test('sync rejects FAILED inside open positions and rejects invalid transition statuses, and closedOnly rejects FAILED',async()=>{
 globalThis.fetch=async()=>response({ok:true,data:{positions:[{id:'5919',status:'FAILED'}],transitions:[],open:0,closed:0,total:0}});
 await assert.rejects(()=>agentApi.positionSync(['5919']),/posisi|position|respons|response/i);

 for(const status of ['OPEN','BOGUS']) {
  globalThis.fetch=async()=>response({ok:true,data:{positions:[],transitions:[{id:'5919',status}],open:0,closed:0,total:0}});
  await assert.rejects(()=>agentApi.positionSync(['5919']),/posisi|position|respons|response/i);
 }

 globalThis.fetch=async()=>response({ok:true,data:{positions:[{id:'5919',status:'FAILED'}],open:0,closed:0,total:0}});
 await assert.rejects(()=>agentApi.closedPositionsPage(),/posisi|position|respons|response/i);
});
