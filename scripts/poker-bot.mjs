// Боты для покера: заходят в комнату как обычные игроки (через телефонный интерфейс сайта) и играют.
// Запуск: node --experimental-strip-types scripts/poker-bot.mjs 1234
// Переменные: BOTS — сколько ботов (по умолчанию 2), BASE — адрес сайта, MINUTES — сколько ждать.
import { createRequire } from 'node:module';
import { bestHand } from '../src/poker.ts';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const CODE = process.argv[2];
if (!/^\d{4}$/.test(CODE ?? '')) {
  console.error('Укажи код комнаты: node --experimental-strip-types scripts/poker-bot.mjs 1234');
  process.exit(1);
}
const BASE = process.env.BASE ?? 'https://madmed677.github.io/party-game/';
const BOTS = Number(process.env.BOTS ?? 2);
const MINUTES = Number(process.env.MINUTES ?? 120);
const NAMES = ['Клод', 'Шулер Боб', 'Тётя Фишка', 'Бот Валера'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (who, msg) => console.log(`${new Date().toLocaleTimeString('ru-RU')} ${who}: ${msg}`);

const SUIT = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' };
const toCard = (t) => {
  const m = t.replace(/\s/g, '').match(/^(10|[2-9JQKA])([♠♥♦♣])$/);
  return m ? (m[1] === '10' ? 'T' : m[1]) + SUIT[m[2]] : null;
};
const num = (t) => Number((t ?? '').replace(/[^\d]/g, '')) || 0;
const RANKS = '23456789TJQKA';
const rank = (c) => RANKS.indexOf(c[0]) + 2;

/** Сила руки 0..1: грубо, но по-человечески. */
function strength(hole, board) {
  if (board.length === 0) {
    const [a, b] = hole.map(rank).sort((x, y) => y - x);
    if (a === b) return 0.55 + a / 40; // пара
    let s = (a + b) / 32;
    if (hole[0][1] === hole[1][1]) s += 0.05;
    if (a - b === 1) s += 0.04;
    if (a === 14) s += 0.08;
    return Math.min(0.85, s);
  }
  const best = bestHand([...hole, ...board]);
  const cat = best.score[0];
  const onBoard = board.length >= 5 ? bestHand(board).score[0] : -1;
  if (cat <= onBoard) return 0.2; // комбинация целиком на столе — она у всех
  const base = [0.15, 0.42, 0.68, 0.8, 0.86, 0.9, 0.95, 0.98, 0.99, 1][cat];
  if (cat === 1) {
    const pair = best.score[1];
    const top = Math.max(...board.map(rank));
    return base + (pair >= top ? 0.12 : 0) + (pair >= 11 ? 0.05 : 0);
  }
  return base;
}

async function readState(page) {
  return page.evaluate(() => {
    const cards = (sel) => [...document.querySelectorAll(sel)].map((el) => el.textContent ?? '');
    return {
      hole: cards('.my-cards .pcard:not(.back)'),
      board: cards('.poker-phone .board .pcard:not(.slot)'),
      pot: document.querySelector('.pp-pot')?.textContent ?? '',
      stack: document.querySelector('.pp-stack b')?.textContent ?? '',
      call: document.querySelector('.pp-row .btn.primary')?.textContent ?? '',
      myTurn: !!document.querySelector('.pp-actions'),
      rebuy: [...document.querySelectorAll('button')].some((b) => b.textContent?.includes('Ребай')),
    };
  });
}

async function act(page, name) {
  const st = await readState(page);
  const hole = st.hole.map(toCard).filter(Boolean);
  const board = st.board.map(toCard).filter(Boolean);
  if (hole.length < 2) return;
  const toCall = /Колл|Олл-ин/.test(st.call) ? num(st.call) : 0;
  const pot = num(st.pot.split('·')[0]);
  const s = strength(hole, board) + (Math.random() - 0.5) * 0.15;
  const odds = toCall / Math.max(1, pot + toCall);
  const handName = board.length ? bestHand([...hole, ...board]).name.toLowerCase() : `${hole.join(' ')}`;

  await sleep(1500 + Math.random() * 2500); // «думает»
  const raiseBtn = page.locator('.btn.raise');
  const canRaise = (await raiseBtn.count()) > 0;
  const bluff = Math.random() < 0.1;

  if (canRaise && (s > 0.78 || (bluff && toCall === 0))) {
    const preset = s > 0.95 && Math.random() < 0.4 ? 'Всё' : s > 0.85 ? 'Банк' : bluff ? 'Мин' : '½ банка';
    await page.locator('.pp-presets .btn', { hasText: preset }).first().click().catch(() => {});
    const label = await raiseBtn.textContent();
    await raiseBtn.click();
    log(name, `${label} (${bluff && s <= 0.78 ? 'блефую 😏' : handName})`);
  } else if (toCall === 0) {
    await page.locator('.pp-row .btn.primary').click();
    log(name, `чек (${handName})`);
  } else if (s > odds + 0.12 || (toCall <= pot * 0.15 && s > 0.3)) {
    await page.locator('.pp-row .btn.primary').click();
    log(name, `${st.call.toLowerCase()} (${handName})`);
  } else {
    await page.getByRole('button', { name: 'Пас', exact: true }).click();
    log(name, `пас (${handName})`);
  }
}

async function runBot(browser, i) {
  const name = NAMES[i] ?? `Бот ${i + 1}`;
  const page = await (await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })).newPage();
  await page.goto(`${BASE}#/${CODE}`);
  await page.getByPlaceholder('Имя').fill(name);
  await page.locator('.avatar-option:not([disabled])').nth(5 + i).click();
  await page.getByText('Играть!').click();
  await page.getByText('Ты в игре!').waitFor({ timeout: 20000 });
  log(name, 'сел за стол');
  const until = Date.now() + MINUTES * 60_000;
  let lastSeen = '';
  while (Date.now() < until) {
    try {
      const st = await readState(page);
      const ready = page.getByRole('button', { name: /Готов к следующей/ });
      if (await ready.count()) {
        await sleep(2000 + Math.random() * 3000); // посмотреть на итог
        await ready.click().catch(() => {});
        log(name, 'готов ✋');
      } else if (st.rebuy) {
        await page.getByRole('button', { name: /Ребай/ }).click();
        log(name, 'беру ребай 💸');
      } else if (st.myTurn) {
        const key = `${st.board.join()}|${st.call}|${st.pot}`;
        if (key !== lastSeen) {
          lastSeen = key;
          await act(page, name);
        }
      }
      const win = await page.locator('.win-note').textContent({ timeout: 100 }).catch(() => '');
      if (win && win !== lastSeen) {
        lastSeen = win;
        log(name, win.trim());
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
