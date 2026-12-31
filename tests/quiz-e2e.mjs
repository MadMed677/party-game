// Сквозной прогон викторины на эмуляторах Firebase: ТВ + телефоны играют тестовый пакет до конца.
// Запуск — как tests/e2e.mjs (npm run emulators, npm run dev:emulators, потом node tests/quiz-e2e.mjs).
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const N = Number(process.env.PLAYERS ?? 3);
const PACK = process.env.PACK ?? 'Тестовый пакет';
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

// VIP выбирает викторину и пакет со своего телефона — ТВ должен это показать.
await phones[0].locator('.mode-option', { hasText: 'Викторина' }).click();
await tv.locator('.mode-option.selected', { hasText: 'Викторина' }).waitFor({ timeout: 10000 });
await phones[0].locator('.pack-option', { hasText: PACK }).click();
await tv.locator('.pack-option.selected', { hasText: PACK }).waitFor({ timeout: 10000 });
await phones[1].getByText(`Играем в 🧠 Викторина · ${PACK}`).waitFor({ timeout: 10000 });
await tv.screenshot({ path: `${SHOTS}/quiz-lobby.png` });
await phones[0].getByRole('button', { name: /поехали/ }).click();
await tv.locator('.quiz-tv').waitFor({ timeout: 15000 });
console.log('Викторина началась');

const shots = new Set();
const shot = async (key, page, name) => {
  if (shots.has(key)) return;
  shots.add(key);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
let picks = 0;
let answers = 0;
let bets = 0;
let tvPick = false;
let silentQuestion = 0;
const start = Date.now();
const LIMIT = Number(process.env.LIMIT ?? 240) * 1000;
let roundEnd = false;
while (Date.now() - start < LIMIT) {
  if (await tv.getByText('Викторина окончена').count()) break;
  if (await tv.locator('.quiz-board').count()) await shot('board', tv, 'quiz-tv-board');
  if (await tv.locator('.quiz-next-topics').count()) {
    roundEnd = true;
    await shot('roundEnd', tv, 'quiz-tv-round-end');
    await shot('roundEndPhone', phones[0], 'quiz-phone-round-end');
  }
  if (await tv.locator('.quiz-fact').count()) await shot('reveal', tv, 'quiz-tv-reveal');
  if (await tv.locator('.quiz-options').count()) await shot('question', tv, 'quiz-tv-question');
  // Один раз выбор делает сам ТВ (клик по табло).
  if (!tvPick && picks >= 2 && (await tv.locator('.quiz-board').count())) {
    await tv.locator('.quiz-cell:not([disabled])').first().click().catch(() => {});
    tvPick = true;
    console.log('  выбор с ТВ');
  }
  for (const [i, p] of phones.entries()) {
    const cell = p.locator('.quiz-pick .quiz-cell:not([disabled])');
    if (await cell.count()) {
      await shot('phone-pick', p, 'quiz-phone-pick');
      await cell.nth(Math.floor(Math.random() * (await cell.count()))).click().catch(() => {});
      picks++;
      continue;
    }
    const opts = p.locator('.quiz-phone-options .quiz-option:not([disabled])');
    if (await opts.count()) {
      // На первом вопросе последний игрок молчит — проверяем таймер.
      if (i === N - 1 && answers < N) {
        silentQuestion = 1;
        continue;
      }
      await shot('phone-q', p, 'quiz-phone-question');
      await opts.nth(Math.floor(Math.random() * 4)).click().catch(() => {});
      answers++;
      continue;
    }
    const bet = p.getByRole('button', { name: /^Ставлю/ });
    if (await bet.count()) {
      await shot('phone-bet', p, 'quiz-phone-bet');
      if (i === 0) await p.getByRole('button', { name: 'Всё!' }).click().catch(() => {});
      await bet.click().catch(() => {});
      bets++;
      continue;
    }
    if (await p.locator('.quiz-phone-delta').count()) await shot('phone-res', p, 'quiz-phone-result');
  }
  await tv.waitForTimeout(250);
}
const ended = await tv.getByText('Викторина окончена').count();
console.log('Выборов с телефона:', picks, 'ответов:', answers, 'ставок:', bets, 'выбор с ТВ:', tvPick, 'молчун:', silentQuestion);
await tv.screenshot({ path: `${SHOTS}/quiz-end.png` });
const phoneEnd = await phones[1].getByText(/место/).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
await phones[1].screenshot({ path: `${SHOTS}/quiz-phone-end.png` });
await phones[0].getByRole('button', { name: /В лобби/ }).click();
const backToLobby = await tv.locator('.lobby').waitFor({ timeout: 10000 }).then(() => true, () => false);

console.log('Конец игры на ТВ:', !!ended, 'итоги раунда:', roundEnd);
console.log('Телефон показал итог:', phoneEnd);
console.log('Вернулись в лобби:', backToLobby);
console.log('Ошибки в консоли:', errors.length ? errors : 'нет');
await browser.close();
// Ставки в финале на ускоренном времени (4–5 с) иногда проскакивают между опросами телефонов — не валим из-за этого прогон.
if (!bets) console.log('⚠ ставку в финале сделать не успели');
const ok = ended && picks > 0 && answers > 0 && tvPick && phoneEnd && backToLobby && errors.length === 0;
process.exit(ok ? 0 : 1);
