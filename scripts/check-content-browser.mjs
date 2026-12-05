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
  await cdp('Emulation.setDeviceMetricsOverride', {width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await navigate('/admin'); await waitFor(`!!document.querySelector('input[name="username"]')`);
  await fill({username:'browser.owner',password}); await clickText('Entrar no painel');
  await waitFor(`!!document.querySelector('.inventory-row')`);
  await clickText('Conte\u00fado do site'); await waitFor(`!!document.querySelector('.content-manager')`);
  const fillLabel = (label, value) => evaluate(`(() => {
    const field = [...document.querySelectorAll('.content-manager label')].find(e => e.firstChild?.textContent.trim() === ${JSON.stringify(label)})?.querySelector('input,textarea,select');
    if (!field) throw Error('Missing field: ' + ${JSON.stringify(label)});
    const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', {bubbles:true})); field.dispatchEvent(new Event('change', {bubbles:true}));
  })()`);
  await fillLabel('T\u00edtulo \u2014 primeira linha', 'Conteudo da empresa');
  await clickText('Salvar rascunho');
  await waitFor(`document.body.textContent.includes('Rascunho salvo. O site p\u00fablico')`);
  assert.notEqual(await evaluate(`fetch('/api/content').then(r=>r.json()).then(r=>r.content.landing.hero.line1)`), 'Conteudo da empresa');
  await clickText('V\u00eddeos de tutoriais'); await clickText('Adicionar v\u00eddeo');
  await fillLabel('T\u00edtulo do v\u00eddeo', 'Tutorial do caixa');
  await fillLabel('Link do v\u00eddeo', 'https://evil.example/iframe');
  await clickText('Salvar rascunho');
  await waitFor(`document.querySelector('.content-manager .error-message')?.textContent.includes('Use um link de v\u00eddeo')`);
  assert.equal(await evaluate(`fetch('/api/admin/content').then(r=>r.json()).then(r=>r.version)`), 1, 'Invalid content must not be stored');
  await fillLabel('Link do v\u00eddeo', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await fillLabel('Onde exibir', 'food');
  await evaluate(`document.querySelector('.resource-editor input[type=checkbox]').click()`);
  await clickText('D\u00favidas frequentes'); await clickText('Adicionar d\u00favida');
  await fillLabel('Pergunta', 'Como pedir ajuda?'); await fillLabel('Resposta', 'Fale com a equipe pelo WhatsApp. <img src=x onerror="window.cmsXss=1">');
  await evaluate(`document.querySelector('.resource-editor input[type=checkbox]').click()`);
  await clickText('Landing page'); await clickText('Adicionar se\u00e7\u00e3o');
  await evaluate(`(() => { const card = [...document.querySelectorAll('.landing-editor > article')].at(-1); const fields = card.querySelectorAll('input,textarea'); for (const [i,value] of [[0,'Novidades da empresa'],[1,'Uma nova campanha para os clientes.']]) { const f = fields[i]; const proto = f instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto,'value').set.call(f,value); f.dispatchEvent(new Event('input',{bubbles:true})); } card.querySelector('input[type=checkbox]').click(); })()`);
  await clickText('Publicar altera\u00e7\u00f5es');
  await waitFor(`document.body.textContent.includes('Conte\u00fado publicado.')`);
  assert.equal(await evaluate(`fetch('/api/content').then(r=>r.json()).then(r=>r.content.blocks.length)`), 1);
  await navigate('/admin'); await waitFor(`!!document.querySelector('.inventory-row')`);
  await clickText('Conte\u00fado do site');
  await waitFor(`document.querySelector('.content-manager input')?.value === 'TECNOLOGIA QUE APROXIMA. NEG\u00d3CIOS QUE EVOLUEM.'`);
  assert.ok(await evaluate(`document.querySelector('.content-manager').textContent.includes('Novidades da empresa')`), 'Saved block must reload from the backend');
  assert.equal(await evaluate(`document.querySelectorAll('.content-manager input')[1].value`), 'Conteudo da empresa', 'Saved landing title must reload from the backend');
  await clickText('Pr\u00e9via da landing page'); await waitFor(`!!document.querySelector('.content-preview .home-hero')`);
  assert.ok(await evaluate(`document.querySelector('.content-preview').textContent.includes('Novidades da empresa')`));
  await evaluate(`document.querySelector('dialog button[aria-label="Fechar"]').click()`);
  await clickText('V\u00eddeos de tutoriais');
  await mkdir(join(root, 'artifacts', 'responsive'), {recursive:true});
  for (const tab of ['Landing page', 'Vídeos de tutoriais', 'Dúvidas frequentes']) {
    await clickText(tab);
    for (const width of [320,390,768,1440]) {
      await cdp('Emulation.setDeviceMetricsOverride', {width,height:950,deviceScaleFactor:1,mobile:width<751});
      assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth + 1'), false, 'Content editor overflow at '+width);
      if (width === 390 && tab === 'Vídeos de tutoriais') {
        await evaluate('scrollTo(0,0)');
        const shot = await cdp('Page.captureScreenshot', {format:'png'});
        await writeFile(join(root, 'artifacts', 'responsive', 'content-390.png'), Buffer.from(shot.data,'base64'));
      }
    }
  }
  await navigate('/'); await waitFor(`document.querySelector('.home-hero h1')?.textContent.includes('Conteudo da empresa')`);
  assert.ok(await evaluate(`document.querySelector('.custom-section').textContent.includes('Novidades da empresa')`));
  assert.ok(await evaluate(`document.querySelector('.faq-list').textContent.includes('Como pedir ajuda?')`));
  await evaluate(`document.querySelector('.faq-list summary').click()`);
  assert.ok(await evaluate(`document.querySelector('.faq-list details').open`));
  assert.equal(await evaluate(`document.querySelector('.faq-list img')`), null, 'FAQ content must render as text, not HTML');
  assert.equal(await evaluate(`window.cmsXss === undefined`), true, 'Stored script must not execute');
  await navigate('/sistemas?sistema=food'); await waitFor(`!!document.querySelector('.tutorial-video-card')`);
  assert.ok(await evaluate(`document.querySelector('.tutorial-video-card').textContent.includes('Tutorial do caixa')`));
  await cdp('Network.enable');
  await cdp('Network.setBlockedURLs', {urls:['*youtube-nocookie.com*']});
  await evaluate(`document.querySelector('.tutorial-player button').click()`);
  await waitFor(`!!document.querySelector('.tutorial-player iframe')`);
  assert.equal(await evaluate(`document.querySelector('.tutorial-player iframe').src`), 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
  await navigate('/sistemas?sistema=pdv'); await waitFor(`!!document.querySelector('.system-page')`);
  await delay(300);
  assert.equal(await evaluate(`document.querySelectorAll('.tutorial-video-card').length`), 0);
  assert.deepEqual(errors, [], 'JavaScript errors');
  assert.deepEqual(violations, [], 'CSP violations');
  console.log('Content browser OK: draft, publish, landing blocks, FAQ, video by system, preview, mobile layout.');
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
