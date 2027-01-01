// Сквозной прогон «Испорченного телефона» на эмуляторах Firebase: ТВ + 4 телефона, от лобби до итогов.
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const N = Number(process.env.PLAYERS ?? 4);
const SHOTS = process.env.SHOTS ?? 'tests/screenshots';
fs.mkdirSync(SHOTS, { recursive: true });

const NAMES = ['Паша', 'Ксюша', 'Рита', 'Артём', 'Алина', 'Денис', 'Лёша', 'Маша', 'Оля', 'Ваня', 'Катя', 'Дима'];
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

const tv = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
watch(tv, 'tv');
tv.on('dialog', (d) => d.accept());
await tv.goto(`${BASE}?fast=${process.env.FAST ?? 0.3}#/`);
await tv.getByText('Создать игру').click();
await tv.waitForURL(/#\/tv\/\d{4}/);
const code = tv.url().match(/tv\/(\d{4})/)[1];
console.log('Комната', code);

const phones = [];
for (let i = 0; i < N; i++) {
  const page = await (await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })).newPage();
  watch(page, NAMES[i]);
  page.on('dialog', (d) => d.accept());
  await page.goto(`${BASE}#/${code}`);
  await page.getByPlaceholder('Имя').fill(NAMES[i]);
  await page.locator('.avatar-option:not([disabled])').nth(i % 3).click();
  await page.getByText('Играть!').click();
  await page.getByText('Ты в игре!').waitFor();
  phones.push(page);
}

await phones[0].locator('.mode-option', { hasText: 'Испорченный телефон' }).click();
await tv.locator('.mode-option.selected', { hasText: 'Испорченный телефон' }).waitFor({ timeout: 10000 });
await tv.screenshot({ path: `${SHOTS}/tele-lobby.png` });
const modeBox = await tv.locator('.mode-option').last().boundingBox();
const footBox = await tv.locator('.tv-footer').boundingBox();
const lobbyFits = modeBox.y + modeBox.height <= footBox.y + 2;
console.log('Лобби влезает в экран:', lobbyFits);
await phones[0].getByRole('button', { name: /поехали/ }).click();
await tv.locator('.tele-tv').waitFor({ timeout: 15000 });
console.log('Игра началась');

const shots = new Set();
const shot = async (key, page, name) => {
  if (shots.has(key)) return;
  shots.add(key);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

async function scribble(page, seed) {
  const box = await page.locator('.drawpad-canvas').boundingBox();
  const colors = page.locator('.drawpad-color');
  for (let k = 0; k < 3; k++) {
    await colors.nth((seed + k) % 8).click();
    const cx = box.x + box.width * (0.25 + 0.25 * k);
    const cy = box.y + box.height * (0.3 + 0.15 * ((seed + k) % 3));
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let a = 0; a <= 20; a++) {
      const r = box.width * 0.12;
      await page.mouse.move(cx + r * Math.cos(a / 3), cy + r * Math.sin(a / 3));
    }
    await page.mouse.up();
  }
  // Заливка: ведро, жёлтый цвет, тап в центр первого круга.
  await page.getByRole('button', { name: 'Заливка' }).click();
  await colors.nth(4).click();
  await page.mouse.click(box.x + box.width * (0.25 - 0.06), box.y + box.height * (0.3 + 0.15 * (seed % 3)) - box.width * 0.04);
}

let writes = 0;
let draws = 0;
let guesses = 0;
let likes = 0;
let readies = 0;
let redrawn = false;
let silentSeen = false;
const start = Date.now();
const LIMIT = Number(process.env.LIMIT ?? 300) * 1000;
while (Date.now() - start < LIMIT) {
  if (await tv.getByText('Испорченный телефон окончен').count()) break;
  if (await tv.locator('.tele-play').count()) await shot('play', tv, 'tele-tv-play');
  if (await tv.locator('.tele-current').count()) await shot('reveal', tv, 'tele-tv-reveal');
  if (await tv.locator('.tele-was').count()) await shot('chain', tv, 'tele-tv-chain');
  for (let i = 0; i < phones.length; i++) {
    const p = phones[i];
    try {
      if (await p.locator('.drawpad-canvas').count()) {
        // Артём молчит на первом рисунке — проверяем «не успел».
        if (i === 3 && !silentSeen) {
          silentSeen = true;
          continue;
        }
        if (i === 3 && (await p.getByText('Нарисуй:').count()) && draws < 3) continue;
        await scribble(p, i);
        await shot('draw', p, 'tele-phone-draw');
        await p.getByRole('button', { name: 'Готово ✅' }).click();
        draws++;
        // Паша один раз передумал: «Дорисовать», ещё штрих, снова «Готово».
        if (i === 0 && !redrawn) {
          const again = p.getByRole('button', { name: /Дорисовать/ });
          if (await again.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
            await again.click();
            await p.locator('.drawpad-canvas').waitFor({ timeout: 3000 });
            await scribble(p, 5);
            await shot('redraw', p, 'tele-phone-redraw');
            await p.getByRole('button', { name: 'Готово ✅' }).click();
            redrawn = true;
          }
        }
      } else if (await p.getByText('Придумай фразу').count()) {
        await shot('write', p, 'tele-phone-write');
        await p.getByRole('button', { name: 'Отправить' }).click();
        writes++;
      } else if (await p.getByText('Что тут нарисовано?').count()) {
        await shot('guess', p, 'tele-phone-guess');
        await p.getByPlaceholder('Это…').fill(['кот на велосипеде', 'дед мороз', 'пицца', 'ёлка', 'три колобка', 'снеговик в бане', 'светофор'][i % 7]);
        await p.getByRole('button', { name: 'Отправить' }).click();
        guesses++;
      } else {
        const like = p.locator('.tele-like:not(.on)').first();
        if (await like.count()) {
          await like.click();
          likes++;
          await shot('phoneReveal', p, 'tele-phone-reveal');
        }
        const ready = p.getByRole('button', { name: /Готово ➡️/ });
        if (await ready.count()) {
          await shot('chainEnd', tv, 'tele-tv-chain-wait');
          await shot('phoneReady', p, 'tele-phone-ready');
          await ready.click();
          readies++;
        }
      }
    } catch {
      // экран сменился посреди клика — попробуем на следующем круге
    }
  }
  await tv.waitForTimeout(300);
}

const over = (await tv.getByText('Испорченный телефон окончен').count()) > 0;
await tv.waitForTimeout(800);
await tv.screenshot({ path: `${SHOTS}/tele-tv-over.png` });
const hits = (await tv.getByText('Хиты вечера').count()) > 0;
console.log('Фраз:', writes, 'рисунков:', draws, 'догадок:', guesses, 'лайков:', likes, '«Готово»:', readies, 'дорисовал:', redrawn);
console.log('Конец игры на ТВ:', over, 'хиты:', hits);
// Альбом: сохранён, открывается и скачивается.
let albumOk = false;
if (over) {
  await tv.getByText('Альбом партии сохранён').waitFor({ timeout: 10000 }).catch(() => {});
  const link = phones[1].getByRole('link', { name: /Альбом партии/ });
  if (await link.waitFor({ timeout: 10000 }).then(() => true, () => false)) {
    const href = await link.getAttribute('href');
    const page = await phones[1].context().newPage();
    await page.goto(`${BASE}${href}`);
    await page.locator('.album-chain').first().waitFor({ timeout: 15000 });
    const chains = await page.locator('.album-chain').count();
    await page.screenshot({ path: `${SHOTS}/tele-album.png`, fullPage: false });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Скачать альбом/ }).click()]);
    const file = `${SHOTS}/tele-album.html`;
    await dl.saveAs(file);
    const html = fs.readFileSync(file, 'utf8');
    albumOk = chains === N && (html.match(/<img src="data:image\/png/g) ?? []).length > 0;
    await page.goto(`${BASE}#/albums`);
    albumOk = albumOk && (await page.locator('.album-entry').first().waitFor({ timeout: 10000 }).then(() => true, () => false));
    await page.close();
  }
}
console.log('Альбом сохранён и скачивается:', albumOk);
let back = false;
if (over) {
  await phones[0].getByRole('button', { name: /В лобби/ }).click();
  back = await tv.locator('.mode-option').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
}
console.log('Вернулись в лобби:', back);
console.log('Ошибки в консоли:', errors.length ? errors : 'нет');
await browser.close();
process.exit(lobbyFits && over && hits && back && writes >= N && draws > 0 && guesses > 0 && readies >= N && redrawn && albumOk && !errors.length ? 0 : 1);
