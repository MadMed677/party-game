// Тесты логики покера: node --experimental-strip-types --test tests/poker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bestHand,
  compareScores,
  newPoker,
  pokerTick,
  applyAction,
  potTotal,
  pokerStandings,
  START_STACK,
  LEVEL_MS,
  REBUY_LEVELS,
  showdown,
  equity,
  pokerAwards,
} from '../src/poker.ts';

const h = (s) => s.split(' ');
const cmp = (a, b) => Math.sign(compareScores(bestHand(h(a)).score, bestHand(h(b)).score));

test('названия комбинаций', () => {
  const cases = [
    ['As Ks Qs Js Ts 2d 3c', 'Роял-флеш'],
    ['9h 8h 7h 6h 5h Ad Ac', 'Стрит-флеш'],
    ['7c 7d 7h 7s Kd 2c 3c', 'Каре'],
    ['Qc Qd Qh 2s 2d 9c 8c', 'Фулл-хаус'],
    ['Ac 9c 7c 4c 2c Kd Kh', 'Флеш'],
    ['Ad 2c 3h 4s 5d Kc Qc', 'Стрит'],
    ['Td 9c 8h 7s 6d 2c 2h', 'Стрит'],
    ['8c 8d 8h Ks 3d 2c 5c', 'Сет'],
    ['Jc Jd 4h 4s Ad 2c 9c', 'Две пары'],
    ['Tc Td 4h 7s Ad 2c 9c', 'Пара'],
    ['Ac Jd 4h 7s 9d 2c 3h', 'Старшая карта'],
  ];
  for (const [cards, name] of cases) assert.equal(bestHand(h(cards)).name, name, cards);
});

test('сравнение рук и кикеры', () => {
  assert.equal(cmp('Ah Ad Kc 7s 2d 3c 9h', 'As Ac Qc 7d 2s 3d 9c'), 1); // кикер K > Q
  assert.equal(cmp('2h 3d 4c 5s 6d Kc Kh', 'Ah 2d 3c 4s 5d Kd Ks'), 1); // стрит до 6 > стрит до 5
  assert.equal(cmp('Kh Kd Qc Qs 2d 3c 4h', 'Kc Ks Jc Js Ad 3h 4d'), 1); // KKQQ > KKJJ
  assert.equal(cmp('Ah Kh 2c 3d 7s 9c Jd', 'Ad Kd 2s 3h 7c 9d Jc'), 0); // одинаково — делёж
  assert.equal(cmp('9c 9d 9h 2s 2d 3c 4h', '8c 8d 8h As Ad Kc Kh'), 1); // 999-22 > 888-AA
  assert.equal(cmp('Ac 9c 7c 4c 2c', 'Kc Qc Jc 9c 8c'), 1); // флеш со старшим тузом
});

// ——— Полные раздачи ———

const players = ['p1', 'p2', 'p3', 'p4'];
function ctx(now, acts = {}, extra = {}) {
  return { now, speed: 1, players, active: players, online: players, acts, ...extra };
}
const chips = (p) => Object.values(p.seats).reduce((s, x) => s + x.stack, 0) + potTotal(p);

/** Играем, пока раздача не закончится; strategy(p, uid) → ход. */
function playHand(p, strategy, t0) {
  let now = t0;
  for (let i = 0; i < 200; i++) {
    if (p.result) return { p, now };
    const uid = p.toAct;
    const acts = uid ? { [uid]: { ...strategy(p, uid), seq: p.seq } } : {};
    if (!uid) now = Math.max(now, p.deadline);
    const r = pokerTick(p, ctx(now, acts));
    if (r.state) p = r.state;
    assert.equal(chips(p), START_STACK * players.length, 'фишки не должны появляться и исчезать');
  }
  throw new Error('раздача не закончилась');
}

function firstHand() {
  const p0 = newPoker(players, 0);
  const r = pokerTick(p0, ctx(0));
  return r.state;
}

test('первая раздача: блайнды и ход', () => {
  const p = firstHand();
  assert.equal(p.hand, 1);
  assert.equal(p.street, 'preflop');
  assert.equal(potTotal(p), 30);
  assert.ok(p.toAct);
  for (const uid of players) assert.equal(p.seats[uid].cards.length, 2);
});

test('все сбросили — банк забирает последний', () => {
  const { p } = playHand(firstHand(), () => ({ type: 'fold' }), 0);
  assert.equal(p.result.wins.length, 1);
  assert.equal(p.result.wins[0].amount, 30);
  assert.equal(p.result.wins[0].hand, '');
});

test('все чекают и коллируют до вскрытия', () => {
  const { p } = playHand(firstHand(), (p, uid) => ({ type: p.currentBet > p.seats[uid].bet ? 'call' : 'check' }), 0);
  assert.equal(p.street, 'showdown');
  assert.equal(p.board.length, 5);
  assert.equal(p.result.wins.reduce((s, w) => s + w.amount, 0), 80);
  assert.equal(p.result.shown.length, 4);
});

test('все в олл-ин: стол докладывается сам, фишки сходятся', () => {
  for (let k = 0; k < 30; k++) {
    const { p } = playHand(firstHand(), () => ({ type: 'allin' }), 0);
    assert.equal(p.street, 'showdown');
    assert.equal(p.board.length, 5);
    assert.equal(p.result.wins.reduce((s, w) => s + w.amount, 0), START_STACK * 4);
  }
});

test('большой блайнд получает право хода, если все заколлировали', () => {
  let p = firstHand();
  const bbUid = players.find((u) => p.seats[u].bet === 20);
  let guard = 0;
  while (p.toAct !== bbUid && guard++ < 10) {
    const r = pokerTick(p, ctx(1, { [p.toAct]: { type: 'call', seq: p.seq } }));
    p = r.state;
  }
  assert.equal(p.toAct, bbUid);
  assert.equal(p.street, 'preflop');
});

test('рейз ниже минимального поднимается до минимума', () => {
  let p = firstHand();
  const uid = p.toAct;
  p = pokerTick(p, ctx(1, { [uid]: { type: 'raise', to: 25, seq: p.seq } })).state;
  assert.equal(p.seats[uid].bet, 40);
  assert.equal(p.currentBet, 40);
});

test('таймера на ход нет; «Дальше» на ТВ — чек или пас за игрока', () => {
  let p = firstHand();
  const uid = p.toAct;
  assert.equal(p.deadline, 0);
  assert.equal(pokerTick(p, ctx(10 * 60_000)).state, null);
  // Даже отвалившегося игрока не торопим.
  assert.equal(pokerTick(p, ctx(10 * 60_000, {}, { online: players.filter((u) => u !== uid) })).state, null);
  // Кнопка «Дальше» на ТВ ставит deadline = -1: ходим за игрока сразу.
  p = pokerTick({ ...p, deadline: -1 }, ctx(4000)).state;
  assert.equal(p.seats[uid].folded, true);
});

test('устаревший ход не срабатывает', () => {
  let p = firstHand();
  const r = pokerTick(p, ctx(1, { [p.toAct]: { type: 'fold', seq: p.seq - 1 } }));
  assert.equal(r.state, null);
  assert.deepEqual(r.clear, [p.toAct]);
});

test('ребай и вылет', () => {
  let p = firstHand();
  // p1 проиграл всё.
  p = structuredClone(p);
  const total = potTotal(p);
  for (const u of players) {
    p.seats[u].stack += p.seats[u].total;
    p.seats[u].total = 0;
    p.seats[u].bet = 0;
  }
  assert.equal(total, 30);
  p.seats.p2.stack += p.seats.p1.stack;
  p.seats.p1.stack = 0;
  p.result = { wins: [], shown: [] };
  p.deadline = 10;
  // Ребай в паузе после раздачи.
  let r = pokerTick(p, ctx(5, { p1: { type: 'rebuy', seq: 0 } }));
  assert.equal(r.state.seats.p1.stack, START_STACK);
  assert.equal(r.state.seats.p1.rebuys, 1);
  // После окна ребаев — вылет.
  p.seats.p3.stack += p.seats.p1.stack;
  p.seats.p1.stack = 0;
  const late = REBUY_LEVELS * LEVEL_MS + 1;
  r = pokerTick(p, ctx(late, { p1: { type: 'rebuy', seq: 0 } }));
  assert.equal(r.state.seats.p1.stack, 0);
  assert.deepEqual(r.state.out, ['p1']);
  assert.equal(r.state.seats.p1.inHand, false);
});

test('игра до последнего с фишками', () => {
  let p = firstHand();
  let now = REBUY_LEVELS * LEVEL_MS + 1; // ребаи закрыты
  for (let hand = 0; hand < 500 && !p.over; hand++) {
    const res = playHand(p, () => ({ type: 'allin' }), now);
    p = res.p;
    now = Math.max(res.now, p.deadline);
    const r = pokerTick(p, ctx(now));
    if (r.state) p = r.state;
  }
  assert.equal(p.over, true);
  const st = pokerStandings(p);
  assert.equal(st[0].stack, START_STACK * 4);
  assert.equal(st.length, 4);
  assert.equal(p.out.length, 3);
});

test('applyAction: колл больше стека — олл-ин', () => {
  const p = firstHand();
  const uid = p.toAct;
  p.seats[uid].stack = 5;
  applyAction(p, uid, { type: 'call' }, ctx(1));
  assert.equal(p.seats[uid].allIn, true);
  assert.equal(p.seats[uid].bet, 5);
});

test('случайные игры: фишки сходятся, ничего не зависает', () => {
  const types = ['fold', 'check', 'call', 'raise', 'raise', 'allin', 'call', 'check'];
  for (let game = 0; game < 40; game++) {
    let p = firstHand();
    let now = REBUY_LEVELS * LEVEL_MS + 1;
    for (let hand = 0; hand < 400 && !p.over; hand++) {
      const res = playHand(
        p,
        (p) => {
          const type = types[Math.floor(Math.random() * types.length)];
          return { type, to: p.currentBet + Math.floor(Math.random() * 300) };
        },
        now,
      );
      p = res.p;
      for (const w of p.result.wins) assert.ok(w.amount > 0);
      now = Math.max(res.now, p.deadline);
      const r = pokerTick(p, ctx(now));
      if (r.state) p = r.state;
    }
    assert.equal(p.over, true, 'игра должна закончиться');
  }
});

test('следующая раздача — когда все нажали «Готов»', () => {
  const { p: done } = playHand(firstHand(), () => ({ type: 'fold' }), 0);
  let p = done;
  assert.ok(p.result);
  // Без «Готов» — ждём.
  assert.equal(pokerTick(p, ctx(1000)).state, null);
  // Трое из четырёх готовы — всё ещё ждём.
  for (const uid of players.slice(0, 3)) p = pokerTick(p, ctx(1000, { [uid]: { type: 'ready', seq: p.hand } })).state;
  assert.equal(p.result.ready.length, 3);
  assert.equal(p.hand, 1);
  // Четвёртый — новая раздача.
  p = pokerTick(p, ctx(1000, { p4: { type: 'ready', seq: p.hand } })).state;
  assert.equal(p.hand, 2);
  assert.equal(p.result, null);
});

test('«Готов» не ждём от тех, кто не на связи', () => {
  const { p: done } = playHand(firstHand(), () => ({ type: 'fold' }), 0);
  const online = ['p1', 'p2'];
  let p = pokerTick(done, ctx(1000, { p1: { type: 'ready', seq: done.hand } }, { online })).state;
  assert.equal(p.hand, 1);
  p = pokerTick(p, ctx(1000, { p2: { type: 'ready', seq: p.hand } }, { online })).state;
  assert.equal(p.hand, 2);
});

test('на вскрытии подписаны комбинации всех', () => {
  const { p } = playHand(firstHand(), (p, uid) => ({ type: p.currentBet > p.seats[uid].bet ? 'call' : 'check' }), 0);
  assert.equal(Object.keys(p.result.hands).length, 4);
});

test('раздельные банки: олл-ин со стритом берёт только основной банк, побочный — следующий', () => {
  let p = firstHand();
  // p1 — стрит, но вложил меньше; p2 — две пары; p3 — пара; p4 сбросил.
  p.board = ['Js', '8s', '9s', '4h', 'Ac'];
  p.seats.p1.cards = ['Qd', 'Th'];
  p.seats.p2.cards = ['4d', 'Jd'];
  p.seats.p3.cards = ['8d', '2s'];
  for (const u of players) Object.assign(p.seats[u], { inHand: true, folded: false, allIn: false, bet: 0, stack: 0 });
  p.seats.p1.total = 500;
  p.seats.p2.total = 1000;
  p.seats.p3.total = 1000;
  Object.assign(p.seats.p4, { folded: true, total: 100 });
  showdown(p, ctx(1));
  // Основной: 500 × 3 + 100 от сбросившего = 1600 → p1. Побочный: 500 + 500 → p2.
  assert.deepEqual(p.result.wins.map((w) => [w.uid, w.amount, w.hand]), [['p1', 1600, 'Стрит'], ['p2', 1000, 'Две пары']]);
  assert.deepEqual(p.result.pots, [{ amount: 1600, winners: ['p1'] }, { amount: 1000, winners: ['p2'] }]);
  assert.equal(p.seats.p1.stack, 1600);
  assert.equal(p.seats.p2.stack, 1000);
});

test('раздельные банки: лишнее, что никто не уравнял, возвращается; сбросившие над всеми — в последний банк', () => {
  let p = firstHand();
  p.board = ['Js', '8s', '9s', '4h', 'Ac'];
  p.seats.p1.cards = ['Qd', 'Th'];
  p.seats.p2.cards = ['4d', 'Jd'];
  for (const u of players) Object.assign(p.seats[u], { inHand: true, folded: false, allIn: false, bet: 0, stack: 0 });
  p.seats.p1.total = 300;
  p.seats.p2.total = 900;
  Object.assign(p.seats.p3, { folded: true, total: 1200 });
  Object.assign(p.seats.p4, { folded: true, total: 0 });
  showdown(p, ctx(1));
  const total = Object.values(p.seats).reduce((s, x) => s + x.stack, 0);
  assert.equal(total, 2400);
  assert.equal(p.seats.p1.stack, 900); // 300 × 3
  assert.equal(p.seats.p2.stack, 1500);
});

test('ход всегда по кругу: новая улица начинается со следующего после последнего походившего', () => {
  let p = firstHand();
  let now = 0;
  const seen = [];
  // Все коллируют/чекают; записываем порядок ходов через префлоп и флоп.
  while (p.street === 'preflop' || p.street === 'flop') {
    if (p.toAct) {
      seen.push(p.toAct);
      const s = p.seats[p.toAct];
      const type = p.currentBet > s.bet ? 'call' : 'check';
      p = pokerTick(p, ctx(now, { [p.toAct]: { type, seq: p.seq } })).state;
    } else {
      now = Math.max(now + 1, p.deadline);
      p = pokerTick(p, ctx(now)).state ?? p;
    }
  }
  // Каждый следующий ход — следующий игрок по кругу, без скачков.
  for (let i = 1; i < seen.length; i++) {
    const prev = p.order.indexOf(seen[i - 1]);
    assert.equal(seen[i], p.order[(prev + 1) % p.order.length], `ход ${i}: ${seen.join(',')} / места: ${p.order.join(',')}`);
  }
  assert.ok(seen.length >= 8);
});

test('олл-ин: сначала пауза с открытыми картами и шансами, потом докладка', () => {
  const ids = ['a', 'b'];
  let now = 1e6;
  const ctx = () => ({ now, speed: 1, players: ids, active: ids, online: ids, acts: {} });
  let p = pokerTick(newPoker(ids, now), ctx()).state;
  while (p.toAct) applyAction(p, p.toAct, { type: 'raise', to: p.seats[p.toAct].bet + p.seats[p.toAct].stack }, ctx());
  assert.equal(p.street, 'preflop');
  assert.equal(p.board.length, 0);
  assert.equal(p.open, true);
  const eq = equity(p);
  assert.ok(Math.abs(eq.a + eq.b - 1) < 1e-9);
  const lens = [];
  for (let k = 0; k < 6 && !p.result; k++) {
    now += 10_000;
    p = pokerTick(p, ctx()).state ?? p;
    lens.push(p.board.length);
  }
  assert.deepEqual(lens, [3, 4, 5, 5]);
  assert.ok(p.result);
});

test('шансы: тузы против королей ~82%, на тёрне — точный перебор', () => {
  const p = newPoker(['a', 'b'], 0);
  Object.assign(p.seats.a, { inHand: true, folded: false, cards: ['As', 'Ad'] });
  Object.assign(p.seats.b, { inHand: true, folded: false, cards: ['Ks', 'Kd'] });
  p.board = [];
  const pre = equity(p);
  assert.ok(pre.a > 0.76 && pre.a < 0.88, String(pre.a));
  p.board = ['2c', '7h', 'Kh', '9d'];
  const turn = equity(p);
  assert.equal(Math.round(turn.a * 44), 2); // только два туза спасают
});

test('номинации: считаются по статистике раздач', () => {
  const p = newPoker(['a', 'b', 'c'], 0);
  Object.assign(p.seats.a, { allins: 3, won: 1, bestPot: 900, dealt: 10, folds: 1 });
  Object.assign(p.seats.b, { allins: 1, won: 4, bestPot: 2500, dealt: 10, folds: 7, rebuys: 2 });
  Object.assign(p.seats.c, { allins: 3, won: 0, bestPot: 0, dealt: 10, folds: 2 });
  const by = Object.fromEntries(pokerAwards(p).map((x) => [x.title, [[...x.uids].sort(), x.why]]));
  assert.deepEqual(by['Самый рисковый'], [['a', 'c'], 'олл-ин 3 раза']);
  assert.deepEqual(by['Банк вечера'][0], ['b']);
  assert.deepEqual(by['Везунчик'], [['b'], 'выиграл(а) 4 раздачи']);
  assert.deepEqual(by['Камень'], [['b'], 'сбрасывал(а) 70% раздач']);
  assert.deepEqual(by['Феникс'], [['b'], '2 ребая — и снова в игре']);
});

test('статистика: олл-ин и пас считаются, выигрыш записывается', () => {
  const ids = ['a', 'b'];
  let now = 1e6;
  const ctx = () => ({ now, speed: 1, players: ids, active: ids, online: ids, acts: {} });
  const p = pokerTick(newPoker(ids, now), ctx()).state;
  const first = p.toAct;
  applyAction(p, first, { type: 'fold' }, ctx());
  const other = ids.find((u) => u !== first);
  assert.equal(p.seats[first].folds, 1);
  assert.equal(p.seats[other].won, 1);
  assert.ok(p.seats[other].bestPot > 0);
  assert.equal(p.seats.a.dealt, 1);
});
