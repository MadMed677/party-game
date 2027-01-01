// Тесты «Испорченного телефона»: node --experimental-strip-types --test tests/tele.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newTele, teleTick, teleSkip, assignee, chainOf, stepsFor, itemOf, kindOf, encodeDrawing, decodeDrawing, topItems, likeCounts, likesByPlayer, TELE_TIMES, readyWaiting, randomShifts } from '../src/tele.ts';

const apply = (book, writes) => {
  for (const [path, item] of Object.entries(writes)) {
    const [c, s] = path.split('/');
    if (item === null) delete book[c]?.[s];
    else (book[c] ??= {})[s] = item;
  }
  return book;
};

test('длина цепочки: нечётная и не больше 7', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8, 12].map(stepsFor), [3, 3, 5, 5, 7, 7, 7]);
});

test('на каждом шаге каждый игрок заполняет ровно одну цепочку и никогда не свою дважды', () => {
  for (const n of [3, 4, 6, 7, 12]) {
    const P = [...Array(n).keys()].map((i) => 'p' + i);
    const t = newTele(P, { now: 0, speed: 1 });
    for (let s = 0; s < t.steps; s++) {
      const who = [...Array(n).keys()].map((c) => assignee(t, c, s));
      assert.equal(new Set(who).size, n);
      for (const uid of P) assert.equal(assignee(t, chainOf(t, uid, s), s), uid);
    }
    for (let c = 0; c < n; c++) {
      const who = [...Array(t.steps).keys()].map((s) => assignee(t, c, s));
      assert.equal(new Set(who).size, t.steps, 'в цепочке все разные');
      assert.equal(who[0], P[c], 'цепочку начинает её владелец');
    }
  }
});

test('полная партия: ответы всех → следующий шаг сразу, потом показ и конец', () => {
  const P = ['a', 'b', 'c'];
  let t = newTele(P, { now: 0, speed: 1 });
  const book = {};
  let now = 1000;
  for (let s = 0; s < t.steps; s++) {
    assert.equal(t.step, s);
    const acts = {};
    for (const uid of P) acts[uid] = kindOf(s) === 'text' ? { step: s, text: `  фраза ${uid}${s}  ` } : { step: s, draw: '0,1,10,10,20,20' };
    const r = teleTick(t, { now, speed: 1, online: P, acts, book });
    assert.equal(r.clear.length, 3);
    apply(book, r.writes);
    t = r.state;
  }
  assert.equal(t.stage, 'reveal');
  assert.equal(itemOf(book, 0, 0).text, 'фраза a0');
  assert.equal(itemOf(book, 0, 1).by, assignee(t, 0, 1));
  assert.equal(itemOf(book, 0, 2).by, assignee(t, 0, 2));
  assert.notEqual(assignee(t, 0, 1), 'a');
  // показ: 3 цепочки × (3 элемента + цепочка целиком)
  let ticks = 0;
  while (t.stage === 'reveal') {
    t = teleSkip(t, { now: (now += 100), speed: 1, online: P, acts: {}, book }).state;
    ticks++;
  }
  assert.equal(ticks, 3 * 4);
  assert.equal(t.stage, 'over');
});

test('не успели: фраза — случайная, рисунок — пустой, догадка — повтор прошлой фразы; офлайн не ждём', () => {
  const P = ['a', 'b', 'c'];
  let t = newTele(P, { now: 0, speed: 1 });
  const book = {};
  // c офлайн, a и b ответили — шаг заканчивается без таймера.
  let r = teleTick(t, { now: 100, speed: 1, online: ['a', 'b'], acts: { a: { step: 0, text: 'кот' }, b: { step: 0, text: 'пёс' } }, book });
  apply(book, r.writes);
  assert.equal(r.state.step, 1);
  assert.ok(itemOf(book, 2, 0).auto && itemOf(book, 2, 0).text);
  t = r.state;
  // Рисунок: никто не прислал, ждём до таймера.
  r = teleTick(t, { now: 200, speed: 1, online: P, acts: {}, book });
  assert.equal(r.state.step, 1);
  r = teleTick(t, { now: t.deadline, speed: 1, online: P, acts: {}, book });
  apply(book, r.writes);
  assert.equal(itemOf(book, 0, 1).draw, '');
  t = r.state;
  assert.equal(t.deadline, t.deadline);
  r = teleSkip(t, { now: 5000, speed: 1, online: P, acts: {}, book });
  apply(book, r.writes);
  assert.equal(itemOf(book, 0, 2).text, 'кот');
  assert.equal(r.state.stage, 'reveal');
});

test('чужой шаг, пустой текст и длинная строка не принимаются', () => {
  const P = ['a', 'b', 'c'];
  const t = newTele(P, { now: 0, speed: 1 });
  const r = teleTick(t, { now: 1, speed: 1, online: P, acts: { a: { step: 1, text: 'x' }, b: { step: 0, text: '   ' }, c: { step: 0, text: 'я'.repeat(200) } }, book: {} });
  assert.equal(Object.keys(r.writes).length, 1);
  assert.equal(itemOf({ c2: { s0: r.writes['c2/s0'] } }, 2, 0).text.length, 80);
  assert.equal(r.state.step, 0);
});

test('рисунок кодируется и раскодируется', () => {
  const s = [{ color: 2, size: 1, pts: [0, 0, 500.4, 1200] }, { color: 0, size: 0, pts: [1] }];
  const enc = encodeDrawing(s);
  assert.equal(enc, '2,1,0,0,500,1000');
  assert.deepEqual(decodeDrawing(enc), [{ color: 2, size: 1, pts: [0, 0, 500, 1000] }]);
  assert.deepEqual(decodeDrawing(''), []);
});

test('хиты и лайки по игрокам', () => {
  const t = newTele(['a', 'b', 'c'], { now: 0, speed: 1 });
  const book = { c0: { s0: { by: 'a', text: 'x' }, s1: { by: 'b', draw: '' } }, c1: { s0: { by: 'b', text: 'y', auto: true } } };
  const likes = likeCounts({ c0s1: { a: true, c: true }, c0s0: { b: true }, c1s0: { a: true } });
  const top = topItems(t, book, likes);
  assert.deepEqual(top.map((x) => [x.c, x.s, x.likes]), [[0, 1, 2], [0, 0, 1]]);
  assert.deepEqual(likesByPlayer(t, book, likes), { a: 1, b: 2, c: 0 });
  assert.ok(TELE_TIMES.draw > TELE_TIMES.guess);
});

test('конец цепочки ждёт «Готово» от всех, кто на связи', () => {
  let t = newTele(['a', 'b', 'c'], { now: 0, speed: 1 });
  t = { ...t, stage: 'reveal', chain: 0, item: t.steps, deadline: 1000 };
  const ctx = (ready, now = 10) => ({ now, speed: 1, online: ['a', 'b', 'c'], acts: {}, book: {}, ready });
  assert.equal(teleTick(t, ctx({ c0: { a: true } })).state.chain, 0);
  assert.deepEqual(readyWaiting(t, ['a', 'b', 'c'], { c0: { a: true } }), ['b', 'c']);
  assert.equal(teleTick(t, ctx({ c0: { a: true, b: true, c: true } })).state.chain, 1);
  // офлайн не ждём
  assert.equal(teleTick(t, { ...ctx({ c0: { a: true, b: true } }), online: ['a', 'b'] }).state.chain, 1);
  // запасной таймер
  assert.equal(teleTick(t, ctx({}, 2000)).state.chain, 1);
  // шаги внутри цепочки — по таймеру, «Готово» не нужно
  const mid = { ...t, item: 1, deadline: 1000 };
  assert.equal(teleTick(mid, ctx({}, 10)).state.item, 1);
  assert.equal(teleTick(mid, ctx({}, 2000)).state.item, 2);
});

test('«Дорисовать»: сданное можно забрать и переделать, пока шаг идёт', () => {
  const P = ['a', 'b', 'c'];
  let t = { ...newTele(P, { now: 0, speed: 1 }), step: 1, deadline: 100000 };
  const book = { c0: { s0: { by: 'a', text: 'x' } }, c1: { s0: { by: 'b', text: 'y' } }, c2: { s0: { by: 'c', text: 'z' } } };
  const ctx = (acts) => ({ now: 10, speed: 1, online: P, acts, book });
  const a = chainOf(t, 'a', 1);
  let r = teleTick(t, ctx({ a: { step: 1, draw: '0,0,1,1' } }));
  apply(book, r.writes);
  assert.equal(itemOf(book, a, 1).draw, '0,0,1,1');
  // забрал на доработку — запись стёрта, шаг ждёт
  r = teleTick(t, ctx({ a: { step: 1, edit: true } }));
  assert.equal(r.writes[`c${a}/s1`], null);
  apply(book, r.writes);
  assert.equal(itemOf(book, a, 1), undefined);
  // сдал заново
  r = teleTick(t, ctx({ a: { step: 1, draw: '1,1,2,2' } }));
  apply(book, r.writes);
  assert.equal(itemOf(book, a, 1).draw, '1,1,2,2');
  // сдал повторно без «Дорисовать» — тоже заменяется
  r = teleTick(t, ctx({ a: { step: 1, draw: '2,2,3,3' } }));
  apply(book, r.writes);
  assert.equal(itemOf(book, a, 1).draw, '2,2,3,3');
  // чужое забрать нельзя
  const b = chainOf(t, 'b', 1);
  book[`c${b}`].s1 = { by: 'b', draw: '' };
  r = teleTick(t, ctx({ a: { step: 1, edit: true }, c: { step: 1, edit: true } }));
  assert.equal(r.writes[`c${b}/s1`], undefined);
});

test('раздача случайная: сдвиги разные, от кого приходит — меняется', () => {
  for (const n of [3, 5, 8, 12]) {
    const steps = stepsFor(n);
    const seen = new Set();
    for (let k = 0; k < 20; k++) {
      const sh = randomShifts(n, steps);
      assert.equal(sh.length, steps);
      assert.equal(sh[0], 0);
      assert.equal(new Set(sh).size, steps);
      assert.ok(sh.every((v) => v >= 0 && v < n));
      seen.add(sh.join(','));
    }
    if (n >= 5) assert.ok(seen.size > 1, 'раздачи должны отличаться');
  }
  // 12 игроков: «сосед, от которого пришло» почти всегда разный
  const sh = randomShifts(12, stepsFor(12));
  const diffs = sh.slice(1).map((v, i) => (v - sh[i] + 12) % 12);
  assert.ok(new Set(diffs).size >= diffs.length - 1);
});
