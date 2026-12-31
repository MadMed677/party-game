// Вылет и возврат: игрок теряет вход посреди викторины, заходит с «нового телефона» и забирает себя обратно.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const NAMES = ['Паша', 'Ксюша', 'Рита'];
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
const phone = async (who) => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page, who);
  return { ctx, page };
};

const tv = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();
watch(tv, 'tv');
await tv.goto(`${BASE}?fast=0.15#/`);
await tv.getByText('Создать игру').click();
await tv.waitForURL(/#\/tv\/\d{4}/);
const code = tv.url().match(/tv\/(\d{4})/)[1];
console.log('Комната', code);

const phones = [];
for (const [i, name] of NAMES.entries()) {
  const p = await phone(name);
  await p.page.goto(`${BASE}#/${code}`);
  await p.page.getByPlaceholder('Имя').fill(name);
  await p.page.locator('.avatar-option:not([disabled])').nth(i).click();
  await p.page.getByText('Играть!').click();
  await p.page.getByText('Ты в игре!').waitFor();
  phones.push(p);
}
// Смена человечка (в окне «Сменить имя и аватарку») записывается в базу.
await phones[0].page.getByRole('button', { name: /Сменить имя/ }).click();
await phones[0].page.getByRole('button', { name: 'Дед Мороз' }).click();
await phones[0].page.getByRole('button', { name: 'Сохранить' }).click();
const bodyOk = await phones[0].page.getByRole('button', { name: /Сменить имя/ }).waitFor({ timeout: 5000 }).then(() => true, () => false);
await phones[0].page.locator('.mode-option', { hasText: 'Викторина' }).click();
await phones[0].page.locator('.pack-option', { hasText: 'Тестовый пакет' }).click();
await tv.locator('.pack-option.selected', { hasText: 'Тестовый пакет' }).waitFor({ timeout: 10000 });
await phones[0].page.getByRole('button', { name: /поехали/ }).click();
await tv.locator('.quiz-tv').waitFor({ timeout: 15000 });

// Рита «вылетает»: браузер закрыт, вход потерян.
await phones[2].ctx.close();
await tv.waitForTimeout(2000);

// Заходит с нового браузера — видит себя в списке и жмёт.
const back = await phone('Рита-2');
await back.page.goto(`${BASE}#/${code}`);
const me = back.page.getByRole('button', { name: /Это я — Рита/ });
const offered = await me.waitFor({ timeout: 10000 }).then(() => true, () => false);
if (process.env.SHOTS) await back.page.screenshot({ path: `${process.env.SHOTS}/join-form.png`, fullPage: true });
const others = await back.page.getByRole('button', { name: /Это я — (Паша|Ксюша)/ }).count();
await me.click();
const inGame = await back.page.locator('.quiz-phone, .phone-header').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
const header = (await back.page.locator('body').textContent()) ?? '';
const tvPlayers = await tv.locator('.quiz-score').count();
await back.page.screenshot({ path: 'tests/screenshots/reclaim-phone.png' }).catch(() => {});

console.log('Предложили вернуться:', offered, 'чужих в списке:', others);
console.log('Вернулась в игру:', inGame, 'имя на телефоне:', header.includes('Рита'));
console.log('Игроков на табло ТВ:', tvPlayers);
console.log('Человечек сменился:', bodyOk);
console.log('Ошибки в консоли:', errors.length ? errors : 'нет');
await browser.close();
process.exit(bodyOk && offered && others === 0 && inGame && header.includes('Рита') && tvPlayers === 3 && errors.length === 0 ? 0 : 1);
