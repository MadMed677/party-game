// Тесты викторины: node --experimental-strip-types --test tests/quiz.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newQuiz, quizTick, freeCells, currentQuestion, betCap, normalizeQuiz, FINAL_MIN_CAP } from '../src/quiz.ts';
import { QUIZ_PACKS } from '../src/quizPacks.ts';

const P = ['a', 'b', 'c'];
const ctx = (now, acts = {}, online = P) => ({ now, speed: 1, players: P, online, acts });
const rnd0 = () => 0;

function wrongIdx(q) {
  const qq = currentQuestion(q);
  return (qq.answer + 1) % qq.options.length;
}

test('пакеты: у каждого вопроса 4 разных варианта и правильный в пределах', () => {
  for (const pack of QUIZ_PACKS) {
    const all = [...pack.topics.flatMap((t) => t.questions), pack.final.question];
    for (const q of all) {
      assert.equal(q.options.length, 4, q.q);
      assert.equal(new Set(q.options).size, 4, q.q);
      assert.ok(q.answer >= 0 && q.answer < 4, q.q);
      assert.ok(q.fact.length > 0);
    }
    for (const t of pack.topics) {
      const values = t.questions.map((q) => q.value);
      assert.deepEqual(values, [...values].sort((a, b) => a - b), t.title);
    }
  }
});

test('выбор клетки, ответы, очки и право выбора у самого быстрого', () => {
  let q = newQuiz('test', P, { now: 0, speed: 1 }, rnd0);
  assert.equal(q.stage, 'pick');
  assert.equal(q.chooser, 'a');
  // Чужой выбор не принимается.
  let r = quizTick(q, ctx(100, { b: { type: 'pick', seq: 0, t: 0, q: 0 } }), rnd0);
  assert.equal(r.state, null);
  assert.deepEqual(r.clear, ['b']);
  r = quizTick(q, ctx(100, { a: { type: 'pick', seq: 0, t: 1, q: 2 } }), rnd0);
  q = r.state;
  assert.equal(q.stage, 'question');
  assert.equal(q.seq, 1);
  const right = currentQuestion(q).answer;
  assert.equal(currentQuestion(q).value, 300);
  // b ответил правильно первым, c — правильно позже, a — ошибся.
  q = quizTick(q, ctx(500, { b: { type: 'answer', seq: 1, c: right, at: 400 } }), rnd0).state;
  q = quizTick(q, ctx(900, { c: { type: 'answer', seq: 1, c: right, at: 800 } }), rnd0).state;
  // Ответ на старый вопрос не засчитывается.
  assert.equal(quizTick(q, ctx(950, { a: { type: 'answer', seq: 0, c: right } }), rnd0).state, null);
  q = quizTick(q, ctx(1000, { a: { type: 'answer', seq: 1, c: wrongIdx(q) } }), rnd0).state;
  // Все ответили — сразу итог.
  assert.equal(q.stage, 'reveal');
  assert.deepEqual(q.scores, { a: -150, b: 300, c: 300 });
  assert.equal(q.result.fastest, 'b');
  assert.equal(q.chooser, 'b');
  // Второй ответ того же игрока не меняет первый.
  assert.equal(q.answers.b.c, right);
  q = quizTick(q, ctx(1000 + 12_000)).state;
  assert.equal(q.stage, 'pick');
  assert.equal(freeCells(q).length, 8);
});

test('никто не ответил правильно — выбирает тот же; молчание даёт 0', () => {
  let q = newQuiz('test', P, { now: 0, speed: 1 }, rnd0);
  q = quizTick(q, ctx(10, { a: { type: 'pick', seq: 0, t: 0, q: 0 } }), rnd0).state;
  q = quizTick(q, ctx(20, { b: { type: 'answer', seq: 1, c: wrongIdx(q) } }), rnd0).state;
  q = quizTick(q, ctx(30_000)).state;
  assert.equal(q.stage, 'reveal');
  assert.deepEqual(q.scores, { a: 0, b: -50, c: 0 });
  assert.equal(q.chooser, 'a');
});

test('выбирающий уснул — клетка выбирается сама; офлайн-игроков не ждём', () => {
  let q = newQuiz('test', P, { now: 0, speed: 1 }, rnd0);
  q = quizTick(q, ctx(25_000), rnd0).state;
  assert.equal(q.stage, 'question');
  const right = currentQuestion(q).answer;
  q = quizTick(q, ctx(25_100, { a: { type: 'answer', seq: q.seq, c: right } }, ['a']), rnd0).state;
  assert.equal(q.stage, 'reveal');
});

test('полная игра: все клетки → ставки → финал → конец', () => {
  let q = newQuiz('test', P, { now: 0, speed: 1 }, rnd0);
  let now = 0;
  let guard = 0;
  while (q.stage !== 'bet' && guard++ < 100) {
    now += 100;
    if (q.stage === 'pick') {
      const c = freeCells(q)[0];
      q = quizTick(q, ctx(now, { [q.chooser]: { type: 'pick', seq: q.seq, t: c.t, q: c.q } }), rnd0).state;
    } else if (q.stage === 'question') {
      const right = currentQuestion(q).answer;
      const acts = { a: { type: 'answer', seq: q.seq, c: right }, b: { type: 'answer', seq: q.seq, c: wrongIdx(q) }, c: { type: 'answer', seq: q.seq, c: right } };
      q = quizTick(q, ctx(now, acts), rnd0).state;
    } else if (q.stage === 'reveal') {
      now += 12_000;
      q = quizTick(q, ctx(now)).state;
    }
  }
  assert.equal(q.stage, 'bet');
  assert.equal(freeCells(q).length, 0);
  assert.equal(q.scores.a, 1800);
  assert.equal(q.scores.b, -900);
  assert.equal(betCap(q, 'b'), FINAL_MIN_CAP);
  // Ставка больше разрешённого урезается, меньше нуля — до нуля.
  q = quizTick(q, ctx(now + 1, { a: { type: 'bet', seq: q.seq, bet: 99999 }, b: { type: 'bet', seq: q.seq, bet: 400 }, c: { type: 'bet', seq: q.seq, bet: -5 } }), rnd0).state;
  assert.equal(q.stage, 'final');
  assert.deepEqual(q.bets, { a: 1800, b: 400, c: 0 });
  const right = currentQuestion(q).answer;
  q = quizTick(q, ctx(now + 2, { a: { type: 'answer', seq: q.seq, c: wrongIdx(q) }, b: { type: 'answer', seq: q.seq, c: right }, c: { type: 'answer', seq: q.seq, c: right } }), rnd0).state;
  assert.equal(q.stage, 'finalReveal');
  assert.deepEqual(q.scores, { a: 0, b: -500, c: 1800 });
  q = quizTick(q, ctx(now + 60_000)).state;
  assert.equal(q.stage, 'over');
  assert.equal(q.deadline, 0);
});

test('новый игрок посреди игры получает 0 очков; normalize переживает пустые поля', () => {
  let q = newQuiz('test', ['a', 'b'], { now: 0, speed: 1 }, rnd0);
  q = quizTick(q, ctx(10)).state;
  assert.deepEqual(q.players, ['a', 'b', 'c']);
  assert.equal(q.scores.c, 0);
  const n = normalizeQuiz({ pack: 'test', stage: 'pick', players: ['a'], scores: { a: 0 } });
  assert.deepEqual(n.used, {});
  assert.deepEqual(n.answers, {});
  assert.equal(n.result, null);
});
