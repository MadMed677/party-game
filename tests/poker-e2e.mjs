// Сквозной прогон покера на эмуляторах Firebase: ТВ + телефоны играют несколько раздач.
// Запуск — как tests/e2e.mjs (npm run emulators, npm run dev:emulators, потом node tests/poker-e2e.mjs).
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const N = Number(process.env.PLAYERS ?? 3);
const HANDS = Number(process.env.HANDS ?? 6);
const SHOTS = process.env.SHOTS ?? 'tests/screenshots';
fs.mkdirSync(SHOTS, { recursive: true });

const NAMES = ['Паша', 'Ксюша', 'Рита', 'Артём', 'Алина', 'Денис'];
const browser = await chromium.launch();
const errors = [];
const watch = (page, who) => {
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() !== 'error' || /ERR_TUNNEL|ERR_INTERNET_DISCONNECTED|unload is not allowed|navigator\.vibrate/.test(t)) return;
    errors.push(`${who}: ${t}`);
  });
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
};

const tv = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
watch(tv, 'tv');
tv.on('dialog', (d) => d.accept());
await tv.goto(`${BASE}?fast=0.15#/`);
await tv.getByText('Создать игру').click();
await tv.waitForURL(/#\/tv\/\d{4}/);
const code = tv.url().match(/tv\/(\d{4})/)[1];
console.log('Комната', code);

const phones = [];
for (let i = 0; i < N; i++) {
  const page = await (await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })).newPage();
  watch(page, NAMES[i]);
  await page.goto(`${BASE}#/${code}`);
  await page.getByPlaceholder('Имя').fill(NAMES[i]);
  await page.locator('.avatar-option:not([disabled])').nth(i % 3).click();
  await page.getByText('Играть!').click();
  await page.getByText('Ты в игре!').waitFor();
  phones.push(page);
}

// VIP выбирает покер со своего телефона — ТВ должен это показать.
await phones[0].locator('.mode-option', { hasText: 'Покер' }).click();
await tv.locator('.mode-option.selected', { hasText: 'Покер' }).waitFor({ timeout: 10000 });
const modeShown = true;
await phones[1].getByText('Играем в 🃏 Покер').waitFor({ timeout: 10000 });
await tv.screenshot({ path: `${SHOTS}/poker-lobby.png` });
await phones[0].getByRole('button', { name: /поехали/ }).click();
await tv.locator('.poker-tv').waitFor({ timeout: 15000 });
console.log('Покер начался');

let maxHand = 0;
let actions = 0;
let timeouts = 0;
let silentSince = 0;
let showdowns = 0;
const shots = new Set();
const start = Date.now();
while (Date.now() - start < 240_000 && maxHand < HANDS) {
  const label = (await tv.locator('.poker-top .round-label').textContent().catch(() => '')) ?? '';
  const hand = Number(label.match(/\d+/)?.[0] ?? 0);
  if (hand > maxHand) {
    maxHand = hand;
    console.log('ТВ: раздача', hand);
  }
  if (await tv.locator('.poker-msg.big').count()) {
    const msg = await tv.locator('.poker-msg.big').textContent();
    if (/—/.test(msg) && !shots.has(msg)) {
      shots.add(msg);
      if (!/сбросили/.test(msg)) showdowns++;
      console.log('  итог:', msg);
      if (shots.size <= 2) await tv.screenshot({ path: `${SHOTS}/poker-tv-result-${shots.size}.png` });
    }
  }
  for (const [i, p] of phones.entries()) {
    const ready = p.getByRole('button', { name: /Готов к следующей/ });
    if (await ready.count()) {
      if (!shots.has('ready')) {
        shots.add('ready');
        await p.screenshot({ path: `${SHOTS}/poker-phone-ready.png` });
      }
      await ready.click().catch(() => {});
      continue;
    }
    const rebuy = p.getByRole('button', { name: /Ребай/ });
    if (await rebuy.count()) {
      await rebuy.click().catch(() => {});
      console.log(`  ${NAMES[i]}: ребай`);
      continue;
    }
    if (!(await p.getByText('Твой ход!').count())) continue;
    // Последний игрок в первой раздаче молчит: таймера нет, через 3 с жмём «Дальше» на ТВ — за него чек или пас.
    if (i === N - 1 && maxHand <= 1) {
      silentSince ||= Date.now();
      if (Date.now() - silentSince > 3000) {
        await tv.getByRole('button', { name: /Дальше/ }).click().catch(() => {});
        silentSince = 0;
      }
      continue;
    }
    if (!shots.has('phone')) {
      shots.add('phone');
      await p.screenshot({ path: `${SHOTS}/poker-phone-turn.png` });
      await tv.screenshot({ path: `${SHOTS}/poker-tv-turn.png` });
    }
    const r = Math.random();
    const btn =
      r < 0.1
        ? p.getByRole('button', { name: 'Пас', exact: true })
        : r < 0.75
          ? p.locator('.pp-row .btn.primary')
          : p.locator('.btn.raise');
    const target = (await btn.count()) ? btn : p.locator('.pp-row .btn.primary');
    await target.first().click({ timeout: 2000 }).then(() => actions++).catch(() => {});
  }
  if (maxHand <= 1 && (await tv.getByText(/: (пас|чек)$/).count())) timeouts++;
  await tv.waitForTimeout(250);
}
console.log('Раздач сыграно:', maxHand, 'ходов с телефонов:', actions, 'вскрытий:', showdowns);

// Реакции: эмодзи с телефона вылетает над местом на ТВ.
await phones[1].getByRole('button', { name: 'Реакция 😂' }).click();
await phones[2].getByRole('button', { name: 'Реакция 🔥' }).click();
const reacted = await tv.locator('.react-fly').first().waitFor({ timeout: 5000 }).then(() => true, () => false);
await tv.waitForTimeout(300);
await tv.screenshot({ path: `${SHOTS}/poker-tv-react.png` });
console.log('Реакции на ТВ:', reacted);

// Досрочный конец и возврат в лобби.
await tv.getByRole('button', { name: 'Закончить' }).click();
await tv.getByText('Покер окончен').waitFor({ timeout: 10000 });
const awards = await tv.locator('.award').count();
await tv.waitForTimeout(3000);
await tv.screenshot({ path: `${SHOTS}/poker-end.png` });
console.log('Номинаций:', awards);
const phoneEnd = await phones[1].getByText(/Твоё место|Ты победил/).waitFor({ timeout: 10000 }).then(() => true, () => false);
await phones[1].screenshot({ path: `${SHOTS}/poker-phone-end.png` });
await phones[0].getByRole('button', { name: /В лобби/ }).click();
const backToLobby = await tv.locator('.lobby').waitFor({ timeout: 10000 }).then(() => true, () => false);

console.log('Выбор игры виден на ТВ:', modeShown);
console.log('Телефон показал итог:', phoneEnd);
console.log('Вернулись в лобби:', backToLobby);
console.log('Ошибки в консоли:', errors.length ? errors : 'нет');
await browser.close();
const ok = maxHand >= HANDS && actions > 0 && phoneEnd && backToLobby && errors.length === 0;
process.exit(ok ? 0 : 1);
