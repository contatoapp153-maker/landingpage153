import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const build = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { cwd: root, stdio: 'inherit' });
build.on('error', error => { console.error(error.message); process.exitCode = 1; });
build.on('exit', code => {
  if (code !== 0) { process.exitCode = code || 1; return; }
  const server = spawn('python', ['server.py'], { cwd: root, stdio: 'inherit' });
  server.on('error', error => { console.error('Não foi possível iniciar o Python:', error.message); process.exitCode = 1; });
  server.on('exit', code => { process.exitCode = code || 0; });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.kill(); });
});
