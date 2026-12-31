// node --experimental-strip-types --test tests/reclaim.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyReclaims } from '../src/game.ts';

const OLD = 'oldUid_aaaaaaaaaaaaaaaaaaaaaa';
const NEW = 'newUid_bbbbbbbbbbbbbbbbbbbbbb';

const room = (presence) => ({
  host: 'tv',
  state: { phase: 'poker', round: 0, rk: '', deadline: 0, duel: 0, pid: '' },
  players: { [OLD]: { name: 'Паша', avatar: '🎅', joinedAt: 1 }, other: { name: 'Рита', avatar: '🤶', joinedAt: 2 } },
  presence: { [OLD]: presence, other: true },
  scores: { [OLD]: 500, other: 100 },
  poker: { order: [OLD, 'other'], toAct: OLD, seats: { [OLD]: { stack: 900 }, other: { stack: 1100 } } },
  reclaim: { [NEW]: { from: OLD } },
});

test('вылетевший игрок возвращается с нового входа со всеми очками и местом', () => {
  const u = applyReclaims(room(1), 10);
  assert.equal(u[`reclaim/${NEW}`], null);
  assert.deepEqual(Object.keys(u.players).sort(), [NEW, 'other'].sort());
  assert.equal(u.scores[NEW], 500);
  assert.deepEqual(u.poker.order, [NEW, 'other']);
  assert.equal(u.poker.toAct, NEW);
  assert.equal(u.poker.seats[NEW].stack, 900);
  assert.equal(u.presence[OLD], undefined);
  assert.equal(u.host, undefined); // ведущего не трогаем
});

test('игрока, который сейчас в сети, забрать нельзя — запрос просто стирается', () => {
  const u = applyReclaims(room(true), 10);
  assert.deepEqual(u, { [`reclaim/${NEW}`]: null });
});
