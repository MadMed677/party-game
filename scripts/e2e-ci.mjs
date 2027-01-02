// Сквозной тест для CI: поднимает сайт на эмуляторах (их запускает firebase emulators:exec) и гоняет tests/e2e.mjs.
import { spawn } from 'node:child_process';

// Vite запускаем напрямую и в своей группе процессов, чтобы потом гарантированно его остановить
// (через npx останавливалась бы только обёртка, а сервер продолжал бы жить и держать CI).
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', '5173', '--host', '127.0.0.1', '--strictPort'], {
  env: { ...process.env, VITE_USE_EMULATORS: '1', GITHUB_SHA: 'e2e-v1' },
  stdio: 'inherit',
  detached: true,
});

async function waitForServer(url, ms = 60_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Сайт не поднялся: ${url}`);
}

let code = 1;
try {
  await waitForServer('http://127.0.0.1:5173/');
  const run = (file) =>
    new Promise((r) => spawn('node', [file], { stdio: 'inherit', env: { ...process.env, BASE: 'http://127.0.0.1:5173/' } }).on('exit', (c) => r(c ?? 1)));
  // Каждую игру — отдельным прогоном; падение любой — падение всего.
  const tests = process.env.E2E ? process.env.E2E.split(',') : ['tests/e2e.mjs', 'tests/poker-e2e.mjs', 'tests/quiz-e2e.mjs', 'tests/reclaim-e2e.mjs', 'tests/tele-e2e.mjs', 'tests/kick-e2e.mjs', 'tests/update-e2e.mjs'];
  code = 0;
  for (const file of tests) code ||= await run(file);
} catch (e) {
  console.error(e);
} finally {
  try {
    process.kill(-vite.pid, 'SIGTERM');
  } catch {}
}
process.exit(code);
