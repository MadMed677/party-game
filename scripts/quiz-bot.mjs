// Боты для викторины: заходят в комнату как обычные игроки и отвечают на вопросы.
// Запуск: node --experimental-strip-types scripts/quiz-bot.mjs 1234
// Переменные: BOTS — сколько ботов (по умолчанию 2), BASE — адрес сайта, MINUTES — сколько ждать,
// SMART — с какой вероятностью бот знает ответ (по умолчанию 0.55).
import { createRequire } from 'node:module';
import { QUIZ_PACKS } from '../src/quizPacks.ts';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const CODE = process.argv[2];
if (!/^\d{4}$/.test(CODE ?? '')) {
  console.error('Укажи код комнаты: node --experimental-strip-types scripts/quiz-bot.mjs 1234');
  process.exit(1);
}
const BASE = process.env.BASE ?? 'https://madmed677.github.io/party-game/';
const BOTS = Number(process.env.BOTS ?? 2);
const MINUTES = Number(process.env.MINUTES ?? 120);
const SMART = Number(process.env.SMART ?? 0.55);
const NAMES = ['Клод', 'Ботаник Боб', 'Тётя Эрудит', 'Бот Валера'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (who, msg) => console.log(`${new Date().toLocaleTimeString('ru-RU')} ${who}: ${msg}`);

const ALL = QUIZ_PACKS.flatMap((p) => [...p.topics.flatMap((t) => t.questions), ...p.finals.map((f) => ({ ...f.question, answer: 0 }))]);
const rightOption = (text) => {
  const q = ALL.find((x) => x.q === text.trim());
  return q ? q.options[q.answer] : null;
};

async function runBot(browser, i) {
  const name = NAMES[i] ?? `Бот ${i + 1}`;
  const page = await (await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })).newPage();
  await page.goto(`${BASE}#/${CODE}`);
  await page.getByPlaceholder('Имя').fill(name);
  await page.locator('.avatar-option:not([disabled])').nth(5 + i).click();
  await page.getByText('Играть!').click();
  await page.getByText(/Ты в игре!|Подключаемся|Выбирает|Твой выбор/).first().waitFor({ timeout: 20000 });
  log(name, 'в игре');
  const until = Date.now() + MINUTES * 60_000;
  const done = new Set();
  while (Date.now() < until) {
    try {
      // Мой выбор клетки.
      const cells = page.locator('.quiz-pick .quiz-cell:not([disabled])');
      if (await cells.count()) {
        await sleep(2000 + Math.random() * 3000);
        const n = await cells.count();
        if (n) {
          const c = cells.nth(Math.floor(Math.random() * n));
          const label = await c.textContent();
          const topic = await c.locator('xpath=ancestor::div[contains(@class,"quiz-pick-row")]//div[contains(@class,"quiz-pick-topic")]').textContent();
          await c.click();
          log(name, `выбираю «${topic?.trim()}» за ${label}`);
          await sleep(1500);
        }
      }
      // Вопрос.
      const opts = page.locator('.quiz-phone-options .quiz-option:not([disabled])');
      const qText = (await page.locator('.quiz-phone-q').textContent({ timeout: 100 }).catch(() => '')) ?? '';
      if (qText && !done.has(qText) && (await opts.count())) {
        done.add(qText);
        await sleep(2500 + Math.random() * 7000); // «думает»
        const texts = await opts.locator('.quiz-option-text').allTextContents();
        const right = rightOption(qText);
        const knows = right && Math.random() < SMART;
        const pick = knows ? texts.indexOf(right) : Math.floor(Math.random() * texts.length);
        if (Math.random() < 0.08 && !knows) {
          log(name, `«${qText}» — не знаю, промолчу 🤐`);
        } else if (pick >= 0 && (await opts.count())) {
          await opts.nth(pick).click().catch(() => {});
          log(name, `«${qText}» → ${texts[pick]}${knows ? ' (знаю!)' : ' (наугад)'}`);
        }
      }
      // Ставка в финале.
      const bet = page.getByRole('button', { name: /^Ставлю/ });
      if (!done.has('bet') && (await bet.count())) {
        done.add('bet');
        await sleep(2000 + Math.random() * 4000);
        const preset = ['0', 'Половина', 'Всё!'][Math.floor(Math.random() * 3)];
        await page.getByRole('button', { name: preset, exact: true }).click().catch(() => {});
        const label = await bet.textContent();
        await bet.click();
        log(name, `${label} 🎲`);
      }
      // Итог вопроса.
      const delta = await page.locator('.quiz-phone-delta').textContent({ timeout: 100 }).catch(() => '');
      const key = `res:${qText}`;
      if (delta && !done.has(key)) {
        done.add(key);
        const score = await page.locator('.phone-score').textContent().catch(() => '');
        log(name, `${delta} → ${score}`);
      }
      if (await page.getByText('Викторина окончена').or(page.getByText('Ты победил')).count()) {
        if (!done.has('end')) {
          done.add('end');
          const place = await page.locator('.big-number').textContent().catch(() => '');
          log(name, `игра окончена, ${place}`);
          done.clear();
          done.add('end');
        }
      } else if (done.has('end') && (await page.getByText('Ты в игре!').count())) {
        done.clear(); // вернулись в лобби — готовы к новой партии
      }
    } catch (e) {
      log(name, `ошибка: ${e.message.split('\n')[0]}`);
    }
    await sleep(400);
  }
}

const browser = await chromium.launch();
console.log(`Комната ${CODE}, ботов: ${BOTS}, сайт ${BASE}`);
await Promise.all(Array.from({ length: BOTS }, (_, i) => runBot(browser, i)));
await browser.close();
