// Тесты викторины: node --experimental-strip-types --test tests/quiz.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newQuiz, quizTick, quizSkip, freeCells, currentQuestion, betCap, normalizeQuiz, buildBoards, FINAL_MIN_CAP } from '../src/quiz.ts';
import { QUIZ_PACKS, packById } from '../src/quizPacks.ts';

const P = ['a', 'b', 'c'];
const ctx = (now, acts = {}, online = P) => ({ now, speed: 1, players: P, online, acts });
const rnd0 = () => 0;
const wrongIdx = (q) => (currentQuestion(q).answer + 1) % 4;

test('пакеты: 4 разных варианта, уникальные id, тем хватает на все раунды', () => {
  for (const pack of QUIZ_PACKS) {
    const all = [...pack.topics.flatMap((t) => t.questions), ...pack.finals.map((f) => ({ id: f.id, ...f.question, answer: 0 }))];
    const ids = new Set();
    for (const q of all) {
      assert.equal(q.options.length, 4, q.q);
      assert.equal(new Set(q.options).size, 4, q.q);
      assert.ok(q.fact.length > 0, q.q);
      assert.ok(!ids.has(q.id), q.id);
      ids.add(q.id);
    }
    assert.ok(pack.topics.length >= pack.rounds * pack.topicsPerRound, pack.id);
    for (const t of pack.topics) assert.ok(t.questions.length >= pack.perTopic, t.id);
    assert.ok(pack.finals.length > 0);
  }
});

test('табло: разные темы в раундах, вопросы по порядку сложности, сыгранные не повторяются', () => {
  const pack = packById('main');
  const { boards, final } = buildBoards(pack, new Set());
  assert.equal(boards.length, 2);
  const tids = boards.flat().map((c) => c.tid);
  assert.equal(new Set(tids).size, 10);
  for (const c of boards.flat()) {
    assert.equal(c.qids.length, 5);
    const nums = c.qids.map((id) => Number(id.split('-').pop()));
    assert.deepEqual(nums, [...nums].sort((x, y) => x - y));
  }
  assert.ok(final);
  // Сыграли всё из первой партии — вторая берёт новое, пока хватает.
  const played = new Set([...boards.flat().flatMap((c) => c.qids), final]);
  const second = buildBoards(pack, played);
  const fresh = second.boards.flat().flatMap((c) => c.qids).filter((id) => !played.has(id)).length;
  const total = pack.topics.reduce((n, t) => n + t.questions.length, 0);
  assert.ok(fresh >= Math.min(50, total - played.size) - 5, `новых ${fresh}`);
  assert.notEqual(second.final, final);
});

test('выбор клетки, ответы, очки и право выбора у самого быстрого', () => {
  let q = newQuiz('test', P, { now: 0, speed: 1 }, [], rnd0);
  assert.equal(q.stage, 'pick');
  assert.equal(q.chooser, 'a');
  let r = quizTick(q, ctx(100, { b: { type: 'pick', seq: 0, t: 0, q: 0 } }), rnd0);
  assert.equal(r.state, null);
  assert.deepEqual(r.clear, ['b']);
  q = quizTick(q, ctx(100, { a: { type: 'pick', seq: 0, t: 1, q: 2 } }), rnd0).state;
  assert.equal(q.stage, 'question');
  assert.equal(currentQuestion(q).value, 300);
  assert.equal(q.asked.length, 1);
  const right = currentQuestion(q).answer;
  q = quizTick(q, ctx(500, { b: { type: 'answer', seq: 1, c: right, at: 400 } }), rnd0).state;
  q = quizTick(q, ctx(900, { c: { type: 'answer', seq: 1, c: right, at: 800 } }), rnd0).state;
  assert.equal(quizTick(q, ctx(950, { a: { type: 'answer', seq: 0, c: right } }), rnd0).state, null);
  q = quizTick(q, ctx(1000, { a: { type: 'answer', seq: 1, c: wrongIdx(q) } }), rnd0).state;
  assert.equal(q.stage, 'reveal');
  assert.deepEqual(q.scores, { a: -150, b: 300, c: 300 });
  assert.equal(q.chooser, 'b');
  q = quizTick(q, ctx(1000 + 12_000)).state;
  assert.equal(q.stage, 'pick');
  assert.equal(freeCells(q).length, 8);
});

test('выбор без таймера; «Дальше» выбирает случайную клетку; офлайн-игроков не ждём', () => {
  let q = newQuiz('test', P, { now: 0, speed: 1 }, [], rnd0);
  assert.equal(q.deadline, 0);
  assert.equal(quizTick(q, ctx(600_000), rnd0).state, null);
  q = quizSkip(q, ctx(25_000), rnd0).state;
  assert.equal(q.stage, 'question');
  q = quizTick(q, ctx(25_100, { a: { type: 'answer', seq: q.seq, c: currentQuestion(q).answer } }, ['a']), rnd0).state;
  assert.equal(q.stage, 'reveal');
});

/** Сыграть табло до конца: a всегда прав, b всегда ошибается, c молчит. */
function playBoard(q, now) {
  let guard = 0;
  while (q.stage !== 'bet' && q.stage !== 'roundEnd' && guard++ < 500) {
    now += 100;
    if (q.stage === 'pick') {
      const c = freeCells(q)[0];
      q = quizTick(q, ctx(now, { [q.chooser]: { type: 'pick', seq: q.seq, t: c.t, q: c.q } }), rnd0).state;
    } else if (q.stage === 'question') {
      const acts = { a: { type: 'answer', seq: q.seq, c: currentQuestion(q).answer }, b: { type: 'answer', seq: q.seq, c: wrongIdx(q) } };
      q = quizTick(q, ctx(now, acts, ['a', 'b']), rnd0).state;
    } else if (q.stage === 'reveal') {
      now += 12_000;
      q = quizTick(q, ctx(now)).state;
    }
  }
  return [q, now];
}

test('основной пакет: два раунда (второй ×2), итоги раунда, финал', () => {
  let q = newQuiz('main', P, { now: 0, speed: 1 }, [], rnd0);
  let now = 0;
  [q, now] = playBoard(q, now);
  assert.equal(q.stage, 'roundEnd');
  assert.equal(q.scores.a, 5 * 1500);
  assert.equal(q.asked.length, 25);
  now += 12_000;
  q = quizTick(q, ctx(now)).state;
  assert.equal(q.stage, 'pick');
  assert.equal(q.round, 1);
  assert.equal(q.chooser, 'b'); // у кого меньше всех
  assert.equal(freeCells(q).length, 25);
  [q, now] = playBoard(q, now);
  assert.equal(q.stage, 'bet');
  assert.equal(q.scores.a, 5 * 1500 * 3);
  assert.equal(q.scores.c, 0);
  assert.equal(new Set(q.asked).size, 50);
  q = quizTick(q, ctx(now + 1, { a: { type: 'bet', seq: q.seq, bet: 1000 }, b: { type: 'bet', seq: q.seq, bet: 99999 }, c: { type: 'bet', seq: q.seq, bet: -5 } }), rnd0).state;
  assert.equal(q.stage, 'final');
  assert.deepEqual(q.bets, { a: 1000, b: FINAL_MIN_CAP, c: 0 });
  assert.equal(betCap(q, 'c'), FINAL_MIN_CAP);
  const right = currentQuestion(q).answer;
  q = quizTick(q, ctx(now + 2, { a: { type: 'answer', seq: q.seq, c: wrongIdx(q) }, b: { type: 'answer', seq: q.seq, c: right }, c: { type: 'answer', seq: q.seq, c: right } }), rnd0).state;
  assert.equal(q.stage, 'finalReveal');
  assert.equal(q.scores.a, 22_500 - 1000);
  q = quizTick(q, ctx(now + 60_000)).state;
  assert.equal(q.stage, 'over');
  assert.equal(q.asked.length, 51);
});

test('тестовый пакет: один раунд и сразу финал', () => {
  let q = newQuiz('test', P, { now: 0, speed: 1 }, [], rnd0);
  [q] = playBoard(q, 0);
  assert.equal(q.stage, 'bet');
  assert.equal(q.scores.a, 1800);
  assert.equal(q.scores.b, -900);
});

test('новый игрок посреди игры получает 0 очков; normalize переживает пустые поля', () => {
  let q = newQuiz('test', ['a', 'b'], { now: 0, speed: 1 }, [], rnd0);
  q = quizTick(q, ctx(10)).state;
  assert.deepEqual(q.players, ['a', 'b', 'c']);
  assert.equal(q.scores.c, 0);
  const n = normalizeQuiz({ pack: 'test', stage: 'pick', players: ['a'], scores: { a: 0 }, boards: [[{ tid: 'x' }]] });
  assert.deepEqual(n.used, {});
  assert.deepEqual(n.asked, []);
  assert.deepEqual(n.boards[0][0].qids, []);
  assert.equal(n.result, null);
});

test('один человек выбирает не больше двух раз подряд', () => {
  let q = newQuiz('main', P, { now: 0, speed: 1 }, [], rnd0); // выбирает a
  const choosers = [q.chooser];
  let now = 0;
  for (let i = 0; i < 6; i++) {
    now += 100;
    const c = freeCells(q)[0];
    q = quizTick(q, ctx(now, { [q.chooser]: { type: 'pick', seq: q.seq, t: c.t, q: c.q } }), rnd0).state;
    const right = currentQuestion(q).answer;
    // a всегда отвечает первым и верно, c — верно, но позже, b ошибается.
    q = quizTick(q, ctx(now + 1, { a: { type: 'answer', seq: q.seq, c: right, at: now }, c: { type: 'answer', seq: q.seq, c: right, at: now + 1 }, b: { type: 'answer', seq: q.seq, c: wrongIdx(q) } }), rnd0).state;
    choosers.push(q.chooser);
    now += 13_000;
    q = (quizTick(q, ctx(now), rnd0).state ?? q);
  }
  assert.deepEqual(choosers, ['a', 'a', 'c', 'a', 'a', 'c', 'a']);
  // Если верно ответил только «уставший» — право уходит следующему по кругу.
  let r = newQuiz('main', P, { now: 0, speed: 1 }, [], rnd0);
  r = { ...r, streak: 2 };
  r = quizTick(r, ctx(1, { a: { type: 'pick', seq: 0, t: 0, q: 0 } }), rnd0).state;
  r = quizTick(r, ctx(2, { a: { type: 'answer', seq: r.seq, c: currentQuestion(r).answer } }, ['a']), rnd0).state;
  assert.equal(r.chooser, 'b');
  assert.equal(r.streak, 1);
});

test('верный ответ не выдаёт себя длиной', () => {
  const main = QUIZ_PACKS[0];
  const qs = [...main.topics.flatMap((t) => t.questions), ...(main.finals ?? []).map((f) => f.question)];
  let longest = 0;
  for (const q of qs) {
    const [right, ...wrong] = q.options.map((o) => o.length);
    if (right >= Math.max(...wrong)) longest++;
    // Верный не должен быть заметно длиннее всех остальных.
    assert.ok(right <= Math.max(...wrong) * 1.3 || right - Math.max(...wrong) < 6, `слишком длинный верный ответ: ${q.id ?? q.q}`);
  }
  // При случайной длине самым длинным верный был бы в ~25% случаев.
  assert.ok(longest / qs.length < 0.35, `верный ответ самый длинный в ${longest} из ${qs.length}`);
});
