import { spawn } from 'node:child_process';

const api = spawn('node', ['--watch', 'server/index.ts'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.API_PORT ?? '3001', NODE_ENV: 'development' },
});

const web = spawn('npx', ['vite', '--host'], {
  stdio: 'inherit',
  env: process.env,
});

function shutdown(signal) {
  api.kill(signal);
  web.kill(signal);
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

api.on('exit', (code) => {
  if (code && code !== 0) {
    web.kill('SIGTERM');
    process.exit(code);
  }
});

web.on('exit', (code) => {
  api.kill('SIGTERM');
  process.exit(code ?? 0);
});
