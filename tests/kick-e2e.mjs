// Убрать игрока: в лобби и посреди покера (ТВ → «👥 Игроки» → «Убрать»).
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const N = 5;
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


const lobbySlots = () => tv.locator('.player-slot:not(.empty)').count();
// 1) В лобби: клик по игроку на ТВ убирает его совсем.
await tv.locator('.player-slot', { hasText: NAMES[4] }).click();
await tv.waitForFunction(() => document.querySelectorAll('.player-slot:not(.empty)').length === 4, null, { timeout: 10000 });
const lobbyKick = await phones[4].getByPlaceholder('Имя').waitFor({ timeout: 10000 }).then(() => true, () => false);
console.log('В лобби убран, телефон снова видит вход:', lobbyKick);

// Смена имени и аватарки в лобби.
await phones[1].getByRole('button', { name: /Сменить имя/ }).click();
await phones[1].locator('.profile-edit input').fill('Ксю');
await phones[1].locator('.profile-edit .avatar-option:not([disabled]):not(.selected)').last().click();
await phones[1].screenshot({ path: `${SHOTS}/profile-edit.png` });
await phones[1].getByRole('button', { name: 'Сохранить' }).click();
const renamed = await tv.locator('.player-slot', { hasText: 'Ксю' }).waitFor({ timeout: 10000 }).then(() => true, () => false);
console.log('Имя сменилось на ТВ:', renamed);
NAMES[1] = 'Ксю';

// 2) Посреди покера.
await phones[0].locator('.mode-option', { hasText: 'Покер' }).click();
await tv.locator('.mode-option.selected', { hasText: 'Покер' }).waitFor({ timeout: 10000 });
await phones[0].getByRole('button', { name: /поехали/ }).click();
await tv.locator('.poker-tv').waitFor({ timeout: 15000 });
await tv.locator('.seat.turn').waitFor({ timeout: 15000 });
const victim = NAMES[(await tv.locator('.seat.turn .seat-box').innerText()).includes(NAMES[0]) ? 1 : 0];
// Убираем того, чей сейчас ход (если это не VIP) — игра не должна его ждать.
const turnName = await tv.locator('.seat.turn .seat-box').innerText();
const target = NAMES.slice(1, 4).find((n) => turnName.includes(n)) ?? victim;
const targetPhone = phones[NAMES.indexOf(target)];
await tv.getByRole('button', { name: /Игроки/ }).click();
await tv.locator('.kick-row', { hasText: target }).getByRole('button', { name: 'Убрать' }).click();
await tv.keyboard.press('Escape');
await tv.locator('.modal-backdrop').click({ position: { x: 5, y: 5 } }).catch(() => {});
const phoneMsg = await targetPhone.getByText('Тебя убрали из игры').waitFor({ timeout: 10000 }).then(() => true, () => false);
console.log('Убранный видит сообщение:', phoneMsg);
await targetPhone.screenshot({ path: `${SHOTS}/kick-phone.png` });
const notWaiting = await tv
  .waitForFunction((t) => !document.querySelector('.seat.turn')?.textContent?.includes(t), target, { timeout: 8000 })
  .then(() => true, () => false);
console.log('Ход ушёл от убранного:', notWaiting);
// Доигрываем раздачу «пасами/чеками», следующая — уже без него.
let gone = false;
for (let i = 0; i < 200 && !gone; i++) {
  for (const p of phones.slice(0, 4)) {
    if (p === targetPhone) continue;
    const ready = p.getByRole('button', { name: /Готов к следующей/ });
    if (await ready.count()) await ready.click().catch(() => {});
    const btn = p.getByRole('button', { name: /^(Чек|Колл)/ });
    if (await btn.count()) await btn.first().click({ timeout: 1000 }).catch(() => {});
  }
  gone = (await tv.locator('.seat').count()) === 3;
  await tv.waitForTimeout(250);
}
console.log('За столом осталось 3:', gone);
await tv.screenshot({ path: `${SHOTS}/kick-tv.png` });
await tv.getByRole('button', { name: 'Закончить' }).click();
await tv.getByText('Покер окончен').waitFor({ timeout: 10000 });
await phones[0].getByRole('button', { name: /В лобби/ }).click();
await tv.locator('.lobby').waitFor({ timeout: 10000 });
await tv.waitForTimeout(1500);
const left = await lobbySlots();
console.log('В новом лобби игроков:', left);
console.log('Ошибки в консоли:', errors.length ? errors : 'нет');
await browser.close();
process.exit(renamed && lobbyKick && phoneMsg && notWaiting && gone && left === 3 && errors.length === 0 ? 0 : 1);
