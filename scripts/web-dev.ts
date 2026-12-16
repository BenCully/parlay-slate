import { spawn, type ChildProcess } from 'node:child_process';
import { envSnapshot, envValue } from '../core/env.js';

const apiPort = envValue('PORT') ?? '8787';
const webPort = '5173';
const children: ChildProcess[] = [];
let stopping = false;

function start(args: string[], extra: NodeJS.ProcessEnv = {}) {
  const child = spawn(process.execPath, args, {
    stdio: 'inherit',
    env: { ...envSnapshot(), ...extra },
  });
  children.push(child);
  child.on('exit', (code, signal) => {
    if (stopping) return;
    stopping = true;
    const status = code ?? 1;
    console.error(signal ? `A dev process stopped (${signal}).` : `A dev process exited with ${status}.`);
    for (const other of children) {
      if (other !== child && !other.killed) other.kill('SIGTERM');
    }
    process.exit(status === 0 ? 1 : status);
  });
  return child;
}

start(['--import', 'tsx', 'server/index.ts'], {
  PORT: apiPort,
  PARLAY_DEV_ORIGIN: `http://127.0.0.1:${webPort}`,
  PARLAY_RUNTIME: 'tsx',
});
start([
  'node_modules/vite/bin/vite.js',
  '--config',
  'web/vite.config.ts',
  '--host',
  '127.0.0.1',
  '--port',
  webPort,
  '--strictPort',
]);
console.log(`Parlay Slate dev is at http://127.0.0.1:${webPort}`);

function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(0), 500).unref();
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
