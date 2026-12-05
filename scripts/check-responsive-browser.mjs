// Native Chrome DevTools smoke test. Uses temporary accounts, never the real catalog.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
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
  const output = join(root, 'artifacts', 'responsive');
  await mkdir(output, { recursive: true });
  const failures = []; const results = [];
  const widths = [320, 360, 390, 768, 820, 1024, 1440];
  const measure = async (label, width) => {
    await delay(150);
    const metrics = await evaluate(`(() => {
      const width = window.innerWidth;
      const visible = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
      const items = [...document.querySelectorAll('body *')].filter(visible);
      const overflowing = items.filter(e => {
        const r = e.getBoundingClientRect();
        if (r.right <= width + 1 && r.left >= -1) return false;
        for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
          if (['hidden', 'clip', 'auto', 'scroll'].includes(getComputedStyle(p).overflowX)) return false;
        }
        return !['svg', 'path', 'circle'].includes(e.tagName);
      }).slice(0, 8).map(e => ({tag:e.tagName,class:e.className, text:e.textContent.slice(0,60),right:Math.round(e.getBoundingClientRect().right)}));
      return {pageWidth:document.documentElement.scrollWidth, viewport:width, overflowing};
    })()`);
    results.push({label,width,...metrics});
    if (metrics.pageWidth > width + 1 || metrics.overflowing.length) failures.push({label,width,...metrics});
    if (width === 390 && ['home','login','inventory','team','editor'].includes(label)) {
      const shot = await cdp('Page.captureScreenshot', {format:'png'});
      await writeFile(join(output, label + '-390.png'), Buffer.from(shot.data,'base64'));
    }
  };
  const resize = width => cdp('Emulation.setDeviceMetricsOverride', {width,height:900,deviceScaleFactor:1,mobile:width<751});
  for (const width of widths) {
    await resize(width);
    for (const [path,label,selector] of [['/','home','.home-hero'],['/equipamentos','catalog','.product-card'],['/sistemas','systems','.system-page'],['/boraaqui','boraaqui','.system-page'],['/admin','login','.auth-form']]) {
      await navigate(path); await waitFor('!!document.querySelector(' + JSON.stringify(selector) + ')');
      await measure(label,width);
      if (label === 'catalog') {
        await evaluate(`document.querySelector('.product-photo').click()`);
        await waitFor(`!!document.querySelector('dialog[open]')`); await measure('product-detail',width);
        await evaluate(`document.querySelector('dialog[open] button[aria-label="Fechar"]').click()`);
      }
      if (label === 'login') {
        await clickText('Criar conta'); await measure('registration',width); await clickText('Voltar para o login');
        await clickText('Esqueci minha senha'); await measure('recovery',width); await clickText('Voltar para o login');
      }
    }
  }
  await fill({username:'browser.owner',password}); await clickText('Entrar no painel');
  await waitFor(`document.querySelectorAll('.inventory-row').length === 13`);
  for (const width of widths) {
    await resize(width); await measure('inventory',width);
    if (width <= 980) {
      await evaluate("document.querySelector('.admin-menu-toggle').click()");
      await measure('navigation-open',width);
      assert.equal(await evaluate("document.querySelector('.admin-menu-toggle').getAttribute('aria-expanded')"), 'true');
      await evaluate("document.querySelector('.admin-menu-toggle').click()");
    }
  }
  for (const [button,label,selector] of [['Acessos da equipe','team','.team-form'],['Categorias','categories','.category-creator'],['Segurança da conta','security','.security-grid']]) {
    await resize(390);
    await evaluate(`document.querySelector('.admin-menu-toggle').click()`);
    await clickText(button); await waitFor('!!document.querySelector(' + JSON.stringify(selector) + ')');
    assert.equal(await evaluate(`document.querySelector('.admin-menu-toggle').getAttribute('aria-expanded')`), 'false', 'Menu closes after selecting a section');
    for (const width of widths) { await resize(width); await measure(label,width); }
  }
  await clickText('Equipamentos 13'); await clickText('Novo equipamento'); await waitFor(`!!document.querySelector('dialog[open]')`);
  for (const width of widths) { await resize(width); await measure('editor',width); }
  await cdp('Emulation.setDeviceMetricsOverride', {width:844,height:390,deviceScaleFactor:1,mobile:true});
  await measure('editor-landscape',844);
  await evaluate(`document.querySelector('dialog[open] button[aria-label="Fechar"]').click()`);
  await resize(1024);
  await evaluate(`document.documentElement.style.fontSize = '200%'`);
  await measure('inventory-large-text',1024);
  await writeFile(join(output,'report.json'), JSON.stringify({results,failures,errors,violations},null,2));
  console.log(JSON.stringify({checks:results.length,failures,errors,violations},null,2));
  assert.deepEqual(failures, [], 'Responsive overflow');
  assert.deepEqual(errors, [], 'JavaScript errors');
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
