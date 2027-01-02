// Объявляет новую версию сайта для автообновления (используется в .github/workflows/database-rules.yml).
// Ждёт, пока GitHub Pages начнёт раздавать сборку этого коммита (version.json), и пишет meta/version в базу.
// Открытые страницы увидят это и перезагрузятся сами в удобный момент.
import { readFileSync } from 'node:fs';
import { cert } from 'firebase-admin/app';

const version = process.env.GITHUB_SHA;
const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!version || !raw) {
  console.error('Нужны GITHUB_SHA и FIREBASE_SERVICE_ACCOUNT');
  process.exit(1);
}
const site = process.env.SITE_URL ?? 'https://madmed677.github.io/party-game/';
const config = readFileSync(new URL('../src/firebaseConfig.ts', import.meta.url), 'utf8');
const databaseURL = config.match(/databaseURL:\s*'([^']+)'/)?.[1];

// Ждём до 15 минут: Pages выкладывается параллельно с этим процессом.
let live = '';
for (let i = 0; i < 90; i++) {
  try {
    const r = await fetch(`${site}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (r.ok) live = (await r.json()).version;
  } catch {}
  if (live === version) break;
  await new Promise((res) => setTimeout(res, 10_000));
}
if (live !== version) {
  // Уже вышла версия новее (новый коммит) или Pages не успел — не объявляем устаревшее.
  console.log(`Сайт отдаёт ${live || 'ничего'}, а не ${version} — версию не объявляю.`);
  process.exit(0);
}

const { access_token } = await cert(JSON.parse(raw)).getAccessToken();
const res = await fetch(`${databaseURL.replace(/\/$/, '')}/meta/version.json`, {
  method: 'PUT',
  headers: { Authorization: `Bearer ${access_token}` },
  body: JSON.stringify(version),
});
if (!res.ok) {
  console.error(`Не смог записать версию: HTTP ${res.status} ${await res.text()}`);
  process.exit(1);
}
console.log(`Объявлена версия ${version} — открытые страницы обновятся сами.`);
