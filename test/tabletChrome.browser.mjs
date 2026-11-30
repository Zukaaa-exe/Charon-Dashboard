import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const source = path.resolve(process.env.SOURCE_ROOT || fileURLToPath(new URL('../', import.meta.url)));
const require = createRequire(path.join(source, 'package.json'));
const { build } = await import(require.resolve('vite'));
const { chromium } = require('playwright');
const root = process.env.RESULT_ROOT || fs.mkdtempSync(path.join(os.tmpdir(), 'tablet-chrome-'));
fs.mkdirSync(root, { recursive: true });
const checks = [], failures = [], results = [];
function check(ok, label, details) {
  checks.push({ label, pass: Boolean(ok), details });
  if (!ok) failures.push({ label, details });
}
// Replace the data provider only in this in-memory bundle. No live auth/API/DB is used.
const fixture = `import React from 'react';
const C=React.createContext(null);
const summary={mode:'paper',account:{mode:'paper'},scope:{fromMs:0,toMs:0},totalPnlSol:null,winRatePct:null,totalPositions:0,openCount:0,closedCount:0,winCount:0,lossCount:0};
const forbidden=async()=>{throw Error('Trading forbidden in layout fixture')};
export const agentApi=new Proxy({summaryRange:async(fromMs,toMs)=>({...summary,scope:{fromMs,toMs}})},{get:(o,k)=>o[k]||forbidden});
function state(kind='populated') {return {status:{mode:'dry_run',running:false,runnerRunning:false,entriesEnabled:false,counts:{open:0},strategy:{kind:'LAYOUT TEST FIXTURE'}},summary,positions:{positions:[]},progress:null,account:null,solPrice:null,decisions:{decisions:[]},logs:{lines:kind==='empty'?[]:Array.from({length:80},(_,i)=>({id:'fixture-'+i,at:new Date(Date.now()-(80-i)*1000).toISOString(),type:'POSITION-Q',message:'LAYOUT TEST FIXTURE '+i+' status=DEGRADED reason=QUOTE_TIMESTAMP_TOO_OLD source=jupiter_swap_executable quoteAgeMs=2697 allowedAgeMs=2000. Synthetic layout evidence only.'}))},loading:kind==='loading',connected:false,error:kind==='error'?'LAYOUT TEST FIXTURE offline':null,historyError:null,refreshedAt:null,refresh:async()=>{},applyStatus:()=>{}}}
export function DashboardDataProvider({children}){const[v,set]=React.useState(()=>state());React.useEffect(()=>{window.__layoutState=k=>set(state(k));window.__layoutAppend=()=>set(v=>({...v,logs:{lines:[...v.logs.lines,{id:'extra-'+Date.now(),at:new Date(Date.now()+1000).toISOString(),type:'SERVER',message:'LAYOUT TEST FIXTURE new event'}]}}))},[]);return React.createElement(C.Provider,{value:v},children)}
export function useDashboardData(){return React.useContext(C)}
`;
const entry = path.join(root, 'entry.tsx');
fs.writeFileSync(entry, `import React from '${source}/node_modules/react/index.js';import{createRoot}from'${source}/node_modules/react-dom/client.js';import{Shell}from'${source}/src/components/Shell.tsx';import{OverviewPage}from'${source}/src/pages/Overview.tsx';import{DashboardDataProvider}from'${source}/src/lib/data.tsx';import'${source}/src/styles.css';import'${source}/src/grass-theme.css';function App(){const[p,set]=React.useState('overview');return <DashboardDataProvider><Shell page={p} onNavigate={set}>{p==='overview'?<OverviewPage/>:<div>LAYOUT TEST FIXTURE {p}</div>}</Shell></DashboardDataProvider>}createRoot(document.getElementById('root')!).render(<App/>);`);
const output = await build({ configFile: false, root: source, logLevel: 'error', resolve: { alias: { 'react/jsx-runtime': source+'/node_modules/react/jsx-runtime.js' } }, define: { 'process.env.NODE_ENV':'"production"' }, plugins: [{ name:'isolated-layout-data', enforce:'pre', load(id) { if(id===source+'/src/lib/data.tsx') return fixture; } }], build: { write:false,lib:{entry,name:'LayoutFixture',formats:['iife']},minify:false } });
const chunks=(Array.isArray(output)?output:[output]).flatMap(x=>x.output);
const js=chunks.find(x=>x.type==='chunk').code;
const css=chunks.filter(x=>x.type==='asset'&&x.fileName.endsWith('.css')).map(x=>x.source).join('\n');
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox']});
async function measure(page) {
  return page.evaluate(()=>{
    const box=s=>{const e=document.querySelector(s);if(!e)return null;const b=e.getBoundingClientRect();return{x:b.x,y:b.y,w:b.width,h:b.height,display:getComputedStyle(e).display}};
    return {width:innerWidth,pageWidth:document.documentElement.scrollWidth,collapsed:document.querySelector('.app-shell').classList.contains('sidebar-collapsed'),main:box('.main'),rail:box('.sidebar'),avatar:box('.sidebar .brand-mark'),button:box('.sidebar nav button'),label:box('.sidebar nav .nav-label'),terminal:box('.terminal-panel')};
  });
}
const sizes=process.env.QUICK==='1'?[[1180,820],[820,1180],[1024,768],[1440,950]]:[[390,844],[767,900],[768,1024],[820,1180],[980,850],[981,850],[1024,768],[1080,820],[1081,820],[1180,820],[1280,800],[1281,900],[1440,950],[1366,490]];
try {
  for(const[width,height]of sizes){
    const mobile=width<768||height<=500;
    const context=await browser.newContext({viewport:{width,height},hasTouch:true,reducedMotion:'reduce'});
    const page=await context.newPage();const errors=[],network=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.pathname==='/__layout-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script>${js.replaceAll('</script','<\\/script')}</script></body></html>`});if(u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com')return route.fulfill({contentType:'text/css',body:''});network.push({method:route.request().method(),path:u.pathname});return route.fulfill({status:404,body:''})});
    await page.goto('http://127.0.0.1:39875/__layout-fixture');await page.locator('.terminal-event').first().waitFor();await page.waitForTimeout(100);
    const initial=await measure(page),states=[];
    await page.locator('.terminal-panel').scrollIntoViewIfNeeded();
    const scroll=await page.locator('.terminal-lines').evaluate(e=>{e.scrollTop=0;const top=e.scrollTop;e.scrollTop=300;return{top,after:e.scrollTop,height:e.clientHeight,total:e.scrollHeight}});
    check(scroll.total>scroll.height+1&&scroll.after>scroll.top,'terminal inner scroll '+width,scroll);
    if(width<=1280||height<600)check(initial.terminal.h<=600,'terminal bounded '+width,initial.terminal.h);
    check(initial.pageWidth<=width,'no page overflow '+width,initial);
    if(mobile){
      await page.locator('.mobile-menu-btn').click();await page.waitForTimeout(80);
      check(await page.locator('.sidebar').evaluate(e=>e.classList.contains('mobile-open')&&!e.hasAttribute('inert')),'mobile open '+width);
      const scrim=await page.locator('.sidebar-backdrop').evaluate(e=>({radius:getComputedStyle(e).borderTopLeftRadius,corner:document.elementFromPoint(innerWidth-2,2)===e}));
      check(parseFloat(scrim.radius)===0&&scrim.corner,'phone backdrop fills corners '+width,scrim);
      await page.locator('.sidebar-backdrop').click({position:{x:width-2,y:2}});await page.waitForTimeout(80);
      check(await page.locator('.sidebar').evaluate(e=>!e.classList.contains('mobile-open')),'phone corner tap closes '+width);
      await page.locator('.mobile-menu-btn').click();await page.waitForTimeout(80);
      await page.keyboard.press('Escape');await page.waitForTimeout(80);
      check(await page.locator('.sidebar').evaluate(e=>!e.classList.contains('mobile-open')&&e.hasAttribute('inert')),'mobile Escape close '+width);
    }else{
      for(let i=0;i<3;i++){
        const s=await measure(page);states.push(s);const a=s.avatar,b=s.button,r=s.rail;
        check(a.y+a.h<=b.y,'avatar separation '+width+' '+i,{avatarBottom:a.y+a.h,navTop:b.y});
        check(b.x>=r.x&&b.x+b.w<=r.x+r.w,'nav containment '+width+' '+i,{rail:r,button:b});
        if(!s.collapsed)check(r.w>=200&&s.label.display!=='none','expanded label room '+width+' '+i,s);
        if(!s.collapsed&&width<=1280){const card=await page.locator('.sidebar .agent-card').evaluate(e=>({display:getComputedStyle(e).display,height:e.getBoundingClientRect().height,visible:getComputedStyle(e).visibility}));check(card.display!=='none'&&card.height>100&&card.visible==='visible','expanded tablet status card '+width+' '+i,card);}
        if(width<=1080&&height>width)check(s.main.x<=80&&s.main.w>=width-80,'portrait keeps main width '+width+' '+i,s.main);
        await page.locator('.desktop-sidebar-toggle').click();await page.waitForTimeout(100);
      }
    }
    if(width>=768&&width<=1080&&height>width)await page.keyboard.press('Escape');
    const term=page.locator('.terminal-panel'),button=name=>term.getByRole('button',{name,exact:true});
    await button('Pause').click();check(await button('Resume').isVisible(),'Pause '+width);
    const paused=await page.locator('.terminal-event').count();await page.evaluate(()=>window.__layoutAppend());await page.waitForTimeout(60);
    check(await page.locator('.terminal-event').count()===paused,'Pause freezes '+width);
    await button('Resume').click();
    for(const filter of ['trades','signals','risk','system','all']){await term.locator('.terminal-filter-tabs button').filter({hasText:new RegExp('^'+filter+'$','i')}).click();check(await term.locator('.terminal-filter-tabs button.active').textContent()===filter,'filter '+filter+' '+width)}
    await button('Clear').click();check(await button('Restore').isVisible(),'Clear '+width);await button('Restore').click();check(await page.locator('.terminal-event').count()>0,'Restore '+width);
    await page.locator('.terminal-lines').evaluate(e=>{e.scrollTop=0});await page.waitForTimeout(60);
    if(!await button('Follow').evaluate(e=>e.classList.contains('active')))await button('Follow').click();
    check(await page.locator('.terminal-lines').evaluate(e=>e.scrollHeight-e.clientHeight-e.scrollTop<18),'Follow bottom '+width);
    const y=await page.evaluate(()=>scrollY);await page.evaluate(()=>window.__layoutAppend());await page.waitForTimeout(60);
    check(await page.locator('.terminal-lines').evaluate(e=>e.scrollHeight-e.clientHeight-e.scrollTop<18),'Follow new event '+width);
    check(Math.abs((await page.evaluate(()=>scrollY))-y)<2,'Follow page stays '+width);
    if([390,820,1180,1440].includes(width))await page.screenshot({path:path.join(root,'layout-'+width+'.png')});
    for(const state of ['empty','loading','error']){await page.evaluate(s=>window.__layoutState(s),state);await page.waitForTimeout(40);check(await page.locator('.app-shell').count()===1,'render '+state+' '+width)}
    check(errors.length===0&&network.length===0,'no error/network '+width,{errors,network});
    results.push({width,height,initial,states,scroll,errors,network});await context.close();
  }
}finally{await browser.close();fs.writeFileSync(path.join(root,'results.json'),JSON.stringify(results,null,2));fs.writeFileSync(path.join(root,'checks.json'),JSON.stringify({pass:!failures.length,checks,failures},null,2))}
console.log(JSON.stringify({pass:!failures.length,checks:checks.length,failures},null,2));if(failures.length)process.exitCode=1;
