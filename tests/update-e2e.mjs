// Автообновление: CI пишет meta/version — открытая страница сама перезагружается,
// но не пока человек что-то печатает, и не зацикливается, если кэш отдаёт старую версию.
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const DB = 'http://127.0.0.1:9000';
const setVersion = (v) =>
  fetch(`${DB}/meta/version.json?ns=demo-party`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let loads = 0;
page.on('load', () => loads++);

await setVersion('e2e-v1'); // та же версия, что у сайта — ничего не происходит
await page.goto(BASE);
await page.waitForTimeout(3000);
const quiet = loads === 1 && !(await page.locator('.update-toast').count());

// Человек печатает код комнаты — перезагрузка ждёт.
const input = page.locator('input').first();
await input.click();
await input.fill('12');
await setVersion('e2e-v2');
const toast = await page.locator('.update-toast').waitFor({ timeout: 10000 }).then(() => true, () => false);
await page.waitForTimeout(7000);
const waitedForTyping = loads === 1;

// Перестал печатать (очистил поле) — через пару секунд тишины страница обновляется сама.
await input.fill('');
await page.locator('body').click({ position: { x: 5, y: 5 } });
const t0 = Date.now();
while (loads < 2 && Date.now() - t0 < 20000) await page.waitForTimeout(300);
const reloaded = loads === 2;

// Сайт всё ещё «старый» (e2e-v1 ≠ e2e-v2), как при кэше, — повторно сразу не перезагружаемся.
await page.waitForTimeout(10000);
const noLoop = loads === 2;

console.log('Та же версия — тихо:', quiet);
console.log('Показали «Есть обновление»:', toast);
console.log('Ждали, пока печатают:', waitedForTyping);
console.log('Перезагрузились сами:', reloaded);
console.log('Без зацикливания:', noLoop);
console.log('Ошибки в консоли:', errors.length ? errors : 'нет');
await setVersion(null);
await browser.close();
process.exit(quiet && toast && waitedForTyping && reloaded && noLoop && !errors.length ? 0 : 1);
