// Публикует database.rules.json в Firebase Realtime Database (используется в .github/workflows/database-rules.yml).
// Ключ сервисного аккаунта берётся из переменной FIREBASE_SERVICE_ACCOUNT (JSON целиком).
// У Realtime Database правила меняются через REST: PUT {databaseURL}/.settings/rules.json с OAuth-токеном.
import { readFileSync } from 'node:fs';
import { cert } from 'firebase-admin/app';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) {
  console.error('FIREBASE_SERVICE_ACCOUNT не задан');
  process.exit(1);
}
const serviceAccount = JSON.parse(raw);

// Адрес базы — из конфига сайта, чтобы не хранить его в двух местах.
const config = readFileSync(new URL('../src/firebaseConfig.ts', import.meta.url), 'utf8');
const databaseURL = config.match(/databaseURL:\s*'([^']+)'/)?.[1];
if (!databaseURL || databaseURL === 'TODO') {
  console.error('Не нашёл databaseURL в src/firebaseConfig.ts');
  process.exit(1);
}

const rules = readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8');
JSON.parse(rules); // битый JSON — падаем до публикации

const { access_token } = await cert(serviceAccount).getAccessToken();
const url = `${databaseURL.replace(/\/$/, '')}/.settings/rules.json`;
const headers = { Authorization: `Bearer ${access_token}` };

const put = await fetch(url, { method: 'PUT', headers, body: rules });
if (!put.ok) {
  console.error(`Firebase не принял правила: HTTP ${put.status}\n${await put.text()}`);
  process.exit(1);
}

const live = await (await fetch(url, { headers })).text();
const same = JSON.stringify(JSON.parse(live)) === JSON.stringify(JSON.parse(rules));
console.log(`Правила опубликованы в ${databaseURL} (проект ${serviceAccount.project_id})`);
if (!same) {
  console.error('Опубликованные правила не совпадают с database.rules.json');
  process.exit(1);
}
console.log('Проверено: в Firebase сейчас именно эти правила.');
