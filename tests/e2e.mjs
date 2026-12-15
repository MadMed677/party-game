// Сквозной прогон игры на эмуляторах Firebase: ТВ + несколько телефонов играют партию целиком.
// Запуск: npm run emulators (в одном окне), npm run dev:emulators (во втором), потом npm run test:e2e.
// Переменные: BASE (адрес dev-сервера), PLAYERS (сколько телефонов), SHOTS (папка для скриншотов).
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const N = Number(process.env.PLAYERS ?? 4);
const SHOTS = process.env.SHOTS ?? 'tests/screenshots';
fs.mkdirSync(SHOTS, { recursive: true });

const NAMES = ['Паша', 'Ксюша', 'Рита', 'Артём', 'Алина', 'Денис', 'Гоша', 'Лена', 'Саша', 'Нина'];
const JOKES = ['Носки с оленями', 'Тазик оливье', 'Кредит', 'Совесть', 'Пельмени', 'Валенки', 'Шуба', 'Мандарин', 'Холодец', 'Ёлка'];

const browser = await chromium.launch();
const errors = [];
const watch = (page, who) => {
  // ERR_TUNNEL — в песочнице не грузятся Google Fonts, это не ошибка игры.
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('ERR_TUNNEL') && !m.text().includes('ERR_INTERNET_DISCONNECTED') && !m.text().includes('unload is not allowed') && errors.push(`${who}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
};

// ТВ
const tvCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
const tv = await tvCtx.newPage();
watch(tv, 'tv');
await tv.goto(`${BASE}?fast=0.35#/`);
await tv.getByText('Создать игру').click();
await tv.waitForURL(/#\/tv\/\d{4}/);
const code = tv.url().match(/tv\/(\d{4})/)[1];
console.log('Комната', code);

// Телефоны
const phones = [];
for (let i = 0; i < N; i++) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page, NAMES[i]);
  await page.goto(`${BASE}#/${code}`);
  await page.getByPlaceholder('Имя').fill(NAMES[i]);
  await page.locator('.avatar-option:not([disabled])').nth(i % 3).click();
  await page.getByText('Играть!').click();
  await page.getByText('Ты в игре!').waitFor();
  phones.push(page);
}
await tv
  .getByRole('button', { name: /поехали/ })
  .waitFor({ timeout: 10000 })
  .catch(async (e) => {
    await tv.screenshot({ path: `${SHOTS}/tv-fail.png` });
    console.log(errors);
    throw e;
  });
await tv.screenshot({ path: `${SHOTS}/tv-lobby.png` });
await phones[0].screenshot({ path: `${SHOTS}/phone-lobby-vip.png` });

// Последний игрок «сворачивает вкладку» (обрыв связи, как на iPhone): он должен остаться в игре со значком 💤
const awayCtx = phones[N - 1].context();
await awayCtx.setOffline(true);
const awayShown = await tv
  .locator('.player-slot.is-away')
  .waitFor({ timeout: 15000 })
  .then(() => true)
  .catch(() => false);
await tv.screenshot({ path: `${SHOTS}/tv-lobby-away.png` });
console.log('Отошедший игрок помечен 💤:', awayShown);

// VIP стартует с телефона, пока игрок ещё без связи
await phones[0].getByRole('button', { name: /поехали/ }).click();
await tv.locator('.answer-phase').waitFor();
const authorsCount = await tv.locator('.answer-phase .chip').count();
console.log('Задания получили:', authorsCount, 'из', N);
await awayCtx.setOffline(false);

const seen = new Set();
const phoneShots = new Set();
let answerN = 0;
let sawAuto = false;
const start = Date.now();
while (Date.now() - start < 240_000) {
  // Фаза на ТВ — по классу экрана
  const phase = await tv.evaluate(() => {
    const el = document.querySelector('.tv > .phase, .tv > .lobby');
    if (!el) return 'none';
    const cls = el.className.replace('phase ', '');
    const revealed = document.querySelector('.revealed') ? '-reveal' : '';
    const label = document.querySelector('.round-label')?.textContent ?? '';
    return `${cls}${revealed}|${label}`;
  });
  if (!seen.has(phase)) {
    seen.add(phase);
    console.log('ТВ:', phase);
    await tv.waitForTimeout(900); // дать доиграть анимациям появления
    await tv.screenshot({ path: `${SHOTS}/tv-${seen.size.toString().padStart(2, '0')}-${phase.split('|')[0]}.png` });
  }
  if (phase.startsWith('end')) break;
  if (!sawAuto && (await tv.getByText('автоответ').count())) sawAuto = true;

  for (const [i, p] of phones.entries()) {
    const ta = p.locator('textarea');
    // Один игрок молчит весь первый раунд — ведущий должен подставить автоответ и не зависнуть.
    if (i === N - 2 && phase.includes('Раунд 1')) continue;
    if (await ta.count()) {
      if (!phoneShots.has('answer')) {
        phoneShots.add('answer');
        await p.screenshot({ path: `${SHOTS}/phone-answer.png` });
      }
      // Иногда одинаковые ответы — проверяем «Джинкс»
      const text = answerN === 1 ? 'Одинаковый ответ' : `${JOKES[(i + answerN) % JOKES.length]} от ${NAMES[i]}`;
      answerN++;
      await ta.fill(text).catch(() => {});
      await p.getByRole('button', { name: 'Отправить' }).click().catch(() => {});
      continue;
    }
    const options = p.locator('button.vote-option');
    const n = await options.count();
    if (n) {
      const selected = await p.locator('button.vote-option.selected').count();
      const isFinal = (await p.locator('.final-num').count()) > 0;
      if (!phoneShots.has(isFinal ? 'final' : 'vote')) {
        phoneShots.add(isFinal ? 'final' : 'vote');
        await p.screenshot({ path: `${SHOTS}/phone-${isFinal ? 'final' : 'vote'}.png` });
      }
      if (isFinal) {
        const free = p.locator('button.vote-option:not(.selected):not([disabled])');
        if (await free.count()) await free.first().click().catch(() => {});
      } else if (!selected) {
        // Первые двое голосуют одинаково, чтобы иногда был бонус за единогласие
        await options.nth(i < 2 ? 0 : Math.round(Math.random())).click().catch(() => {});
      }
    }
    if (!phoneShots.has('scores') && (await p.locator('.mini-board').count())) {
      phoneShots.add('scores');
      await p.screenshot({ path: `${SHOTS}/phone-scores.png` });
    }
  }
  await tv.waitForTimeout(250);
}

await phones[1].screenshot({ path: `${SHOTS}/phone-end.png` });
const ended = [...seen].some((s) => s.startsWith('end'));

// «Ещё партию» с телефона VIP
let backToLobby = false;
if (ended) {
  await phones[0].getByRole('button', { name: /Ещё партию/ }).click();
  backToLobby = await tv
    .locator('.lobby')
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
}

await browser.close();
console.log('\nФазы на ТВ:', seen.size);
console.log('Игра дошла до конца:', ended);
console.log('Вернулись в лобби:', backToLobby);
console.log('Автоответ показан на ТВ:', sawAuto);
console.log('Ошибки в консоли:', errors.length ? errors : 'нет');
process.exit(ended && backToLobby && sawAuto && awayShown && authorsCount === N && !errors.length ? 0 : 1);
