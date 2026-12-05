// Native Chrome DevTools smoke test. Uses temporary accounts, never the real catalog.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const browserPath = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
if (!browserPath) throw new Error('Defina CHROME_PATH para um navegador Chromium instalado.');
const password = randomBytes(18).toString('hex');
const newPassword = randomBytes(18).toString('hex');
const fixture = spawn('python', ['-u', 'scripts/security-browser-fixture.py'], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, CATALOG_PRODUCTION: '0', CATALOG_SECURE_COOKIE: '0', CATALOG_SMTP_HOST: '', CATALOG_PUBLIC_URL: '' } });
const lines = []; const readers = [];
createInterface({ input: fixture.stdout }).on('line', line => { const value = JSON.parse(line); const reader = readers.shift(); if (reader) reader(value); else lines.push(value); });
const next = () => lines.length ? Promise.resolve(lines.shift()) : new Promise(resolve => readers.push(resolve));
let fixtureError = ''; fixture.stderr.on('data', data => { fixtureError += data.toString(); });
const profile = await mkdtemp(join(tmpdir(), '153-browser-security-'));
let browser; let socket;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const timeout = (promise, label) => Promise.race([promise, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error(`Timeout: ${label}`)), 20000); timer.unref(); })]);
try {
  fixture.stdin.write(JSON.stringify({ password }) + '\n');
  const { url } = await timeout(next(), 'backend');
  browser = spawn(browserPath, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let port;
  for (let i = 0; i < 80; i++) { try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); break; } catch { await delay(200); } }
  if (!port) throw new Error('Chrome não iniciou o DevTools.');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0; const pending = new Map(); const errors = []; const violations = [];
  socket.onmessage = ({ data }) => { const message = JSON.parse(data); if (message.id) { const item = pending.get(message.id); pending.delete(message.id); if (message.error) item.reject(new Error(message.error.message)); else item.resolve(message.result); } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text); else if (message.method === 'Log.entryAdded' && message.params.entry.source === 'security') violations.push(message.params.entry.text); };
  const cdp = (method, params = {}) => timeout(new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); }), method);
  const evaluate = async expression => {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result.value;
  };
  const waitFor = async expression => { for (let i = 0; i < 80; i++) { if (await evaluate(expression)) return; await delay(150); } const body = await evaluate('document.body.innerText.slice(0, 600)'); throw new Error(`UI não apresentou o estado esperado: ${expression}; tela: ${body}; erros: ${JSON.stringify(errors)}; CSP: ${JSON.stringify(violations)}`); };
  const clickText = text => evaluate(`(() => { const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}); if (!button) throw Error('Botão ausente'); button.click(); })()`);
  const fill = values => evaluate(`(() => { const values = ${JSON.stringify(values)}; for (const [name, value] of Object.entries(values)) { const input = document.querySelector('input[name="' + name + '"],textarea[name="' + name + '"],select[name="' + name + '"]'); if (!input) throw Error('Campo ausente: '+ name); const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', {bubbles: true})); input.dispatchEvent(new Event('change', {bubbles: true})); } })()`);
  const navigate = async path => { await cdp('Page.navigate', { url: url + path }); };

  await cdp('Runtime.enable'); await cdp('Log.enable');
  await cdp('Emulation.setEmulatedMedia', {features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  const geometryRequests=[]; const receive=socket.onmessage;
  socket.onmessage=event => {
    const message=JSON.parse(event.data);
    if (message.method==='Fetch.requestPaused') geometryRequests.push(message.params.requestId);
    else receive(event);
  };
  await cdp('Fetch.enable', {patterns:[{urlPattern:'*servicodados.ibge.gov.br*'}]});
  const setViewport=async (width,mobile) => {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile});
    await cdp('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:2});
    await evaluate(`document.querySelector('.atlas-canvas').scrollIntoView({block:'center'})`);
    await delay(250);
  };
  const state=() => evaluate(`(() => {
    const markers=[...document.querySelectorAll('.region-marker')].slice(0,2).map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y}});
    const r=document.querySelector('.atlas-canvas').getBoundingClientRect();
    return {x:r.x+r.width*.5,y:r.y+r.height*.65,span:Math.hypot(markers[1].x-markers[0].x,markers[1].y-markers[0].y),marker:markers[0],scrollY:window.scrollY};
  })()`);
  const wheel=async (delta,count=1) => {
    const point=await state();
    for(let i=0;i<count;i++) await cdp('Input.dispatchMouseEvent',{type:'mouseWheel',x:point.x,y:point.y,deltaX:0,deltaY:delta});
    await delay(650);
  };
  const drag=async touch => {
    const point=await state();
    if(touch) {
      const finger=(x,y)=>[{x,y,id:0,radiusX:4,radiusY:4,force:1}];
      await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:finger(point.x,point.y)});
      for(let i=1;i<=8;i++) { await cdp('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:finger(point.x+8*i,point.y-4*i)}); await delay(25); }
      await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    } else {
      await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x,y:point.y});
      await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',buttons:1,clickCount:1});
      for(let i=1;i<=8;i++) { await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x+8*i,y:point.y-4*i,button:'left',buttons:1}); await delay(25); }
      await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x+64,y:point.y-32,button:'left',clickCount:1});
    }
    await delay(700);
    const after=await state();
    assert.ok(Math.hypot(after.marker.x-point.marker.x,after.marker.y-point.marker.y)>35,touch?'Touch pan':'Mouse drag');
    assert.ok(Math.abs(after.scrollY-point.scrollY)<2,'Panning must not scroll the page');
  };
  await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await navigate('/'); await waitFor(`document.querySelectorAll('.region-marker').length === 18`);
  await setViewport(1440,false);
  let before=await state(); await wheel(-180);
  let after=await state(); assert.ok(after.span>before.span*1.1,'Mouse wheel zoom');
  await drag(false);
  before=await state();
  await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:before.x-100,y:before.y-70}); await delay(300);
  after=await state(); assert.ok(Math.hypot(after.marker.x-before.marker.x,after.marker.y-before.marker.y)<1,'Hover must not move or reset the map');
  before=await state(); await wheel(-8,10); after=await state();
  assert.ok(after.span>before.span*1.05,'Small trackpad deltas zoom');
  await waitFor(`document.querySelector('.atlas-loading') !== null`);
  assert.equal(geometryRequests.length,2,'Both geometry requests intercepted');
  before=await state();
  const data={type:'FeatureCollection',features:[{type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[[[-41,-8],[-37,-8],[-37,-3],[-41,-3],[-41,-8]]]}}]};
  for(const requestId of geometryRequests) await cdp('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:Buffer.from(JSON.stringify(data)).toString('base64')});
  await waitFor(`!document.querySelector('.atlas-loading')`);
  after=await state(); assert.ok(Math.abs(after.span-before.span)<1,'Late geometry must preserve user zoom');
  assert.ok(Math.hypot(after.marker.x-before.marker.x,after.marker.y-before.marker.y)<1,'Late geometry must preserve user position');
  await cdp('Fetch.disable');
  await evaluate(`document.querySelector('button[aria-label="Ver todo o Cear\u00e1"]').click()`); await delay(300);
  before=await state(); await evaluate(`document.querySelector('button[aria-label="Aproximar mapa"]').click()`); await delay(350);
  after=await state(); assert.ok(after.span>before.span*1.1,'Zoom button');
  await setViewport(390,true);
  await drag(true);
  before=await state();
  const fingers=d=>[{x:before.x-d,y:before.y,id:0,radiusX:4,radiusY:4,force:1},{x:before.x+d,y:before.y,id:1,radiusX:4,radiusY:4,force:1}];
  await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:fingers(35)});
  for(let i=1;i<=8;i++) { await cdp('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:fingers(35+i*7)}); await delay(25); }
  await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); await delay(500);
  after=await state(); assert.ok(after.span>before.span*1.2,'Two-finger pinch zoom');
  assert.ok(Math.abs(after.scrollY-before.scrollY)<2,'Pinch stays inside the map');
  await evaluate(`(() => {const select=document.getElementById('map-city');select.selectedIndex=1;select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await waitFor(`!!document.querySelector('.region-pin.is-selected')`);
  await evaluate(`document.querySelector('button[aria-label="Ver todo o Cear\u00e1"]').click()`);
  await waitFor(`!document.querySelector('.region-pin.is-selected')`);
  assert.equal(await evaluate('document.documentElement.scrollWidth > window.innerWidth'),false,'Mobile overflow');
  assert.deepEqual(errors,[],'JavaScript errors');
  assert.deepEqual(violations,[],'CSP violations');
  console.log('Map OK: mouse drag, hover stability, wheel, trackpad, touch pan, pinch zoom, controls, city selection and late geometry preserve navigation.');
} finally {
  socket?.close();
  if (browser) { browser.kill(); await delay(500); }
  fixture.stdin.write(JSON.stringify({ action: 'stop' }) + '\n'); fixture.stdin.end();
  await Promise.race([new Promise(resolve => fixture.once('exit', resolve)), delay(3000)]);
  if (fixture.exitCode === null) fixture.kill();
  // Verify the resolved deletion target is the temporary browser profile we created.
  const target = resolve(profile); const tempRoot = resolve(tmpdir());
  if (target.startsWith(tempRoot + '\\') || target.startsWith(tempRoot + '/')) await rm(target, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  if (fixtureError) console.error('O backend temporário registrou uma falha.');
}
