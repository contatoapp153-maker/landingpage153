import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const owned = [];
let stopping = false;
function stop() { if (stopping) return; stopping = true; owned.forEach(child => child.kill()); }
function launch(command, args) {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit' }); owned.push(child);
  child.on('error', error => { console.error(error.message); process.exitCode = 1; stop(); });
  child.on('exit', code => { if (!stopping) { process.exitCode = code || 0; stop(); } });
  return child;
}
let running = false;
try { const response = await fetch('http://127.0.0.1:8000/api/session', { signal: AbortSignal.timeout(1500) }); const session = await response.json(); running = response.ok && typeof session.setupRequired === 'boolean'; } catch { /* O backend será iniciado abaixo. */ }
if (!running) launch('python', ['server.py']);
else console.log('Usando o catálogo e os acessos do servidor já ativo na porta 8000.');
launch(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1']);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
