// Логика ведущего. Её выполняет только вкладка ТВ: функции получают текущее состояние комнаты
// и возвращают изменения для одного атомарного update() в Realtime Database.
import { POKER_MIN_PLAYERS, finishPoker, newPoker, normalizePoker, pokerTick } from './poker.ts';
import { TELE_MIN_PLAYERS, finishTele, newTele, normalizeTele, teleSkip, teleTick, type TeleTick } from './tele.ts';
import { QUIZ_MIN_PLAYERS, finishQuiz, newQuiz, normalizeQuiz, pickCell, quizSkip, quizTick } from './quiz.ts';
import { AUTO_ANSWERS, CUSTOM_PROMPTS, FINAL_PROMPTS, PROMPTS } from './prompts.ts';
import type { DuelResult, FinalResult, GameMode, GameState, Prompt, Room, RoundData } from './types.ts';

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;
export const ANSWER_MAX = 80;
export const REGULAR_ROUNDS = 2;
export const FINAL_ROUND = REGULAR_ROUNDS + 1;
export const FINAL_VOTES = 3;

/** Длительность фаз, секунды. Ответы и голосование заканчиваются раньше, как только все готовы. */
export const TIMES = {
  answer: 300,
  finalAnswer: 240,
  vote: 50,
  /** Финал: минимум, плюс время на чтение каждого ответа (их столько, сколько игроков). */
  finalVote: 60,
  finalVotePerAnswer: 10,
  reveal: 14,
  finalReveal: 25,
  scores: 15,
};

/** Очки: за все голоса в дуэли (делятся пропорционально), бонус за единогласие, за голос в финале. */
export const POINTS = { duel: 1000, bonus: 250, finalVote: 400 };

export type Updates = Record<string, unknown>;

export const roundKey = (round: number) => `r${round}`;
export const isFinal = (state: GameState) => state.round === FINAL_ROUND;

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

export function playerIds(room: Room): string[] {
  return Object.entries(room.players ?? {})
    .filter(([, p]) => !p.left)
    .sort((a, b) => a[1].joinedAt - b[1].joinedAt)
    .map(([uid]) => uid);
}

/**
 * Сколько игрок считается «в игре» после обрыва связи. Телефоны (особенно iPhone) рвут соединение,
 * как только вкладку свернули, — человек отвлёкся на мессенджер, но из игры не вышел.
 */
export const AWAY_GRACE_MS = 3 * 60_000;

export type PresenceStatus = 'online' | 'away' | 'offline';

/** online — вкладка открыта; away — связь пропала недавно (💤); offline — давно нет или вышел. */
export function presenceOf(room: Room, uid: string, now: number): PresenceStatus {
  const v = room.presence?.[uid];
  if (v === true) return 'online';
  if (typeof v === 'number' && now - v < AWAY_GRACE_MS) return 'away';
  return 'offline';
}

/** Игроки, которые участвуют в игре: в сети или отошли ненадолго. */
export function activeIds(room: Room, now: number): string[] {
  return playerIds(room).filter((uid) => presenceOf(room, uid, now) !== 'offline');
}

/** VIP — тот, кто зашёл первым из активных: он может стартовать игру с телефона. */
export function vipId(room: Room, now: number): string | undefined {
  return activeIds(room, now)[0] ?? playerIds(room)[0];
}

export function initialState(): GameState {
  return { phase: 'lobby', round: 0, rk: '', deadline: 0, duel: 0, pid: '', game: 1 };
}

function secs(room: Room, s: number, now: number): number {
  return now + Math.round(s * 1000 * (room.speed ?? 1));
}

// ——— Задания ———

interface DeckCard {
  key: string;
  text: string;
}

function deck(room: Room, final: boolean): DeckCard[] {
  const used = room.used ?? {};
  const cards: DeckCard[] = final
    ? FINAL_PROMPTS.map((text, i) => ({ key: `f${i}`, text }))
    : [
        ...CUSTOM_PROMPTS.map((text, i) => ({ key: `c${i}`, text })),
        ...PROMPTS.map((text, i) => ({ key: `p${i}`, text })),
      ];
  let fresh = cards.filter((c) => !used[c.key]);
  if (fresh.length < (final ? 1 : MAX_PLAYERS)) fresh = cards; // всё сыграно — начинаем колоду заново
  // Свои шутки идут первыми (в случайном порядке), потом остальные.
  const custom = shuffle(fresh.filter((c) => c.key.startsWith('c')));
  const rest = shuffle(fresh.filter((c) => !c.key.startsWith('c')));
  return [...custom, ...rest];
}

function fillName(text: string, room: Room, exclude: string[]): string {
  if (!text.includes('{name}')) return text;
  const ids = playerIds(room);
  const candidates = ids.filter((id) => !exclude.includes(id));
  const uid = pick(candidates.length ? candidates : ids);
  return text.split('{name}').join(room.players?.[uid]?.name ?? 'кто-то');
}

// ——— Переходы ———

function startRound(room: Room, round: number, now: number, base: Updates = {}): Updates {
  const rk = roundKey(round);
  const ids = shuffle(activeIds(room, now));
  const prompts: Record<string, Prompt> = {};
  const used: Updates = {};
  const cards = deck(room, false);
  // Каждый игрок получает 2 задания, каждое задание — ровно двум игрокам (i и i+1 по кругу).
  ids.forEach((a, i) => {
    const b = ids[(i + 1) % ids.length];
    const card = cards[i];
    prompts[`p${i}`] = { text: fillName(card.text, room, [a, b]), a, b };
    used[`used/${card.key}`] = true;
  });
  const order = shuffle(Object.keys(prompts));
  const data: RoundData = { prompts, order, authors: ids };
  return {
    ...base,
    ...used,
    [`rounds/${rk}`]: data,
    state: { ...room.state, phase: 'answer', round, rk, deadline: secs(room, TIMES.answer, now), duel: 0, pid: '' },
  };
}

function startFinal(room: Room, now: number): Updates {
  const rk = roundKey(FINAL_ROUND);
  const ids = activeIds(room, now);
  const card = deck(room, true)[0];
  const data: RoundData = {
    prompts: { final: { text: fillName(card.text, room, []) } },
    order: ['final'],
    authors: ids,
  };
  return {
    [`used/${card.key}`]: true,
    [`rounds/${rk}`]: data,
    state: {
      ...room.state,
      phase: 'answer',
      round: FINAL_ROUND,
      rk,
      deadline: secs(room, TIMES.finalAnswer, now),
      duel: 0,
      pid: '',
    },
  };
}

export function startGame(room: Room, now: number): Updates {
  const scores: Record<string, number> = {};
  for (const uid of playerIds(room)) scores[uid] = 0;
  const clear: Updates = {};
  for (let r = 2; r <= FINAL_ROUND; r++) clear[`rounds/${roundKey(r)}`] = null;
  return startRound(room, 1, now, { scores, ...clear, control: null });
}

/** «Ещё партию»: игроки остаются, очки и раунды обнуляются. Убранные посреди партии уходят совсем. */
export function resetToLobby(room: Room): Updates {
  const gone: Updates = {};
  for (const [uid, p] of Object.entries(room.players ?? {})) {
    if (p.left) {
      gone[`players/${uid}`] = null;
      gone[`presence/${uid}`] = null;
    }
  }
  return {
    ...gone,
    rounds: null,
    scores: null,
    poker: null,
    pokerAct: null,
    pokerReact: null,
    quiz: null,
    quizAct: null,
    tele: null,
    teleBook: null,
    teleAct: null,
    teleLike: null,
    teleReady: null,
    teleAlbum: null,
    control: null,
    state: { ...initialState(), game: (room.state.game ?? 1) + 1 },
  };
}

/** Кто должен ответить на задание. */
export function promptAuthors(rd: RoundData, pid: string): string[] {
  const p = rd.prompts[pid];
  if (p?.a && p?.b) return [p.a, p.b];
  return rd.authors ?? [];
}

function allAnswered(room: Room, rd: RoundData): boolean {
  const ids = playerIds(room);
  return Object.keys(rd.prompts).every((pid) =>
    promptAuthors(rd, pid).every((uid) => rd.answers?.[pid]?.[uid]?.text || !ids.includes(uid)),
  );
}

/** Ответ подставлен ведущим, потому что игрок не успел. */
export function isAuto(rd: RoundData, pid: string, uid: string): boolean {
  return !!rd.autos?.[pid]?.[uid] || !!rd.answers?.[pid]?.[uid]?.auto;
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, '');

/** Голосуют все активные, кроме авторов дуэли. */
export function duelVoters(room: Room, rd: RoundData, pid: string, now: number): string[] {
  const authors = promptAuthors(rd, pid);
  return activeIds(room, now).filter((uid) => !authors.includes(uid));
}

/** Сколько голосов в финале у игрока: не больше, чем есть чужих ответов. */
export function finalVoteLimit(rd: RoundData, uid: string): number {
  const others = Object.keys(rd.answers?.final ?? {}).filter((a) => a !== uid).length;
  return Math.min(FINAL_VOTES, others);
}

function isJinx(rd: RoundData, pid: string): boolean {
  const p = rd.prompts[pid];
  const a = rd.answers?.[pid]?.[p.a!];
  const b = rd.answers?.[pid]?.[p.b!];
  if (!a || !b || isAuto(rd, pid, p.a!) || isAuto(rd, pid, p.b!)) return false;
  return normalize(a.text) !== '' && normalize(a.text) === normalize(b.text);
}

/** Переход к дуэли номер duel (или к результатам, если дуэли кончились). */
function gotoDuel(room: Room, rd: RoundData, duel: number, now: number): Updates {
  const pid = rd.order[duel];
  const state = room.state;
  if (isJinx(rd, pid)) {
    const result: DuelResult = { votesA: 0, votesB: 0, pointsA: 0, pointsB: 0, jinx: true };
    return {
      [`rounds/${state.rk}/results/${pid}`]: result,
      state: { ...state, phase: 'reveal', duel, pid, deadline: secs(room, TIMES.reveal, now) },
    };
  }
  return {
    state: { ...state, phase: 'vote', duel, pid, deadline: secs(room, TIMES.vote, now) },
  };
}

function finishAnswers(room: Room, rd: RoundData, now: number): Updates {
  const state = room.state;
  const updates: Updates = {};
  // Кто не успел — получает смешной автоответ.
  const autos = shuffle(AUTO_ANSWERS);
  let n = 0;
  const answers: Record<string, Record<string, { text: string; auto?: boolean }>> = {};
  for (const pid of Object.keys(rd.prompts)) {
    answers[pid] = { ...(rd.answers?.[pid] ?? {}) };
    for (const uid of promptAuthors(rd, pid)) {
      if (!answers[pid][uid]?.text) {
        // Сам ответ — обычный { text } (так его пропускают правила базы), пометка «автоответ» — отдельно.
        const auto = { text: autos[n++ % autos.length] };
        answers[pid][uid] = auto;
        updates[`rounds/${state.rk}/answers/${pid}/${uid}`] = auto;
        updates[`rounds/${state.rk}/autos/${pid}/${uid}`] = true;
      }
    }
  }
  const autoFlags: Record<string, Record<string, boolean>> = {};
  for (const key of Object.keys(updates)) {
    const m = key.match(/autos\/([^/]+)\/([^/]+)$/);
    if (m) (autoFlags[m[1]] ??= {})[m[2]] = true;
  }
  const filled: RoundData = { ...rd, answers, autos: autoFlags };
  if (isFinal(state)) {
    return {
      ...updates,
      state: { ...state, phase: 'vote', pid: 'final', duel: 0, deadline: secs(room, Math.max(TIMES.finalVote, 30 + TIMES.finalVotePerAnswer * Object.keys(answers.final ?? {}).length), now) },
    };
  }
  return { ...updates, ...gotoDuel(room, filled, 0, now) };
}

function finishDuel(room: Room, rd: RoundData, now: number): Updates {
  const state = room.state;
  const pid = state.pid;
  const p = rd.prompts[pid];
  const votes = rd.votes?.[pid] ?? {};
  let votesA = 0;
  let votesB = 0;
  for (const target of Object.values(votes)) {
    if (target === p.a) votesA++;
    else if (target === p.b) votesB++;
  }
  const total = votesA + votesB;
  const mult = state.round;
  const result: DuelResult = {
    votesA,
    votesB,
    pointsA: total ? Math.round((POINTS.duel * votesA) / total) * mult : 0,
    pointsB: total ? Math.round((POINTS.duel * votesB) / total) * mult : 0,
  };
  if (total >= 2 && votesA === total) result.bonus = 'a';
  if (total >= 2 && votesB === total) result.bonus = 'b';
  if (result.bonus === 'a') result.pointsA += POINTS.bonus * mult;
  if (result.bonus === 'b') result.pointsB += POINTS.bonus * mult;

  return {
    [`rounds/${state.rk}/results/${pid}`]: result,
    [`scores/${p.a}`]: (room.scores?.[p.a!] ?? 0) + result.pointsA,
    [`scores/${p.b}`]: (room.scores?.[p.b!] ?? 0) + result.pointsB,
    state: { ...state, phase: 'reveal', deadline: secs(room, TIMES.reveal, now) },
  };
}

function finishFinal(room: Room, rd: RoundData, now: number): Updates {
  const state = room.state;
  const votes: Record<string, number> = {};
  const points: Record<string, number> = {};
  for (const uid of Object.keys(rd.answers?.final ?? {})) votes[uid] = 0;
  for (const [voter, targets] of Object.entries(rd.votes?.final ?? {})) {
    if (typeof targets !== 'object') continue;
    const chosen = Object.keys(targets)
      .filter((t) => targets[t] && t !== voter && t in votes)
      .slice(0, FINAL_VOTES);
    for (const t of chosen) votes[t]++;
  }
  const updates: Updates = {};
  for (const [uid, v] of Object.entries(votes)) {
    points[uid] = v * POINTS.finalVote;
    updates[`scores/${uid}`] = (room.scores?.[uid] ?? 0) + points[uid];
  }
  const final: FinalResult = { votes, points };
  return {
    ...updates,
    [`rounds/${state.rk}/final`]: final,
    state: { ...state, phase: 'reveal', deadline: secs(room, TIMES.finalReveal, now) },
  };
}

/**
 * Один «тик» ведущего: если пора — возвращает изменения для перехода к следующей фазе.
 * Вызывается несколько раз в секунду; если ничего делать не надо — возвращает null.
 */
export function nextStep(room: Room, now: number): Updates | null {
  const state = room.state;
  const control = room.control;
  const timeUp = state.deadline > 0 && now >= state.deadline;

  switch (state.phase) {
    case 'lobby': {
      if (control?.action === 'mode') {
        const mode = MODES.some((m) => m.id === control.mode) ? control.mode! : 'quip';
        return { mode, ...(control.pack ? { quizPack: control.pack } : {}), control: null };
      }
      if (control?.action === 'start') {
        if (control.mode) room = { ...room, mode: control.mode };
        if (control.pack) room = { ...room, quizPack: control.pack };
        if (activeIds(room, now).length >= minPlayers(room)) return startSelected(room, now);
        return { control: null };
      }
      if (control) return { control: null };
      return null;
    }
    case 'end': {
      if (control?.action === 'again') return resetToLobby(room);
      if (control) return { control: null };
      return null;
    }
    case 'poker': {
      if (control?.action === 'again' && room.poker?.over) return resetToLobby(room);
      if (control) return { control: null };
      return pokerStep(room, now);
    }
    case 'quiz': {
      if (control?.action === 'again' && room.quiz?.stage === 'over') return resetToLobby(room);
      if (control) return { control: null };
      return quizStep(room, now);
    }
    case 'tele': {
      if (control?.action === 'again' && room.tele?.stage === 'over') return resetToLobby(room);
      if (control) return { control: null };
      return teleStep(room, now);
    }
  }

  if (control) return { control: null };
  const rd = room.rounds?.[state.rk];
  if (!rd) return { state: initialState() }; // данные раунда пропали — назад в лобби

  switch (state.phase) {
    case 'answer':
      if (timeUp || allAnswered(room, rd)) return finishAnswers(room, rd, now);
      return null;

    case 'vote': {
      if (isFinal(state)) {
        const voters = activeIds(room, now);
        const done = voters.every((uid) => {
          const v = rd.votes?.final?.[uid];
          const count = v && typeof v === 'object' ? Object.values(v).filter(Boolean).length : 0;
          return count >= finalVoteLimit(rd, uid);
        });
        if (timeUp || done) return finishFinal(room, rd, now);
        return null;
      }
      const voters = duelVoters(room, rd, state.pid, now);
      const done = voters.length > 0 && voters.every((uid) => rd.votes?.[state.pid]?.[uid]);
      if (timeUp || done) return finishDuel(room, rd, now);
      return null;
    }

    case 'reveal':
      if (!timeUp) return null;
      if (isFinal(state)) return { state: { ...state, phase: 'end', deadline: 0 } };
      if (state.duel + 1 < rd.order.length) return gotoDuel(room, rd, state.duel + 1, now);
      return { state: { ...state, phase: 'scores', deadline: secs(room, TIMES.scores, now) } };

    case 'scores':
      if (!timeUp) return null;
      if (state.round < REGULAR_ROUNDS) return startRound(room, state.round + 1, now);
      return startFinal(room, now);
  }
  return null;
}

/** Кнопка «Дальше» на ТВ: закончить текущую фазу прямо сейчас. */
export function skipPhase(room: Room, now: number): Updates | null {
  if (room.state.phase === 'poker' && room.poker) {
    if (room.state.deadline <= 0 && !room.poker.toAct) return null;
    return pokerStep({ ...room, poker: { ...room.poker, deadline: room.poker.toAct ? -1 : now } }, now);
  }
  if (room.state.deadline <= 0) return null;
  if (room.state.phase === 'tele') {
    const t = normalizeTele(room.tele);
    return t ? teleUpdates(room, teleSkip(t, teleCtx(room, now))) : null;
  }
  if (room.state.phase === 'quiz') {
    const q = normalizeQuiz(room.quiz);
    return q ? quizUpdates(room, quizSkip(q, quizCtx(room, now)).state) : null;
  }
  return nextStep({ ...room, state: { ...room.state, deadline: now } }, now);
}

/** Очки, набранные в раунде (для таблицы после раунда). */
export function roundGains(room: Room, round: number): Record<string, number> {
  const rd = room.rounds?.[roundKey(round)];
  const gains: Record<string, number> = {};
  if (!rd) return gains;
  if (round === FINAL_ROUND) return { ...(rd.final?.points ?? {}) };
  for (const [pid, r] of Object.entries(rd.results ?? {})) {
    const p = rd.prompts[pid];
    gains[p.a!] = (gains[p.a!] ?? 0) + r.pointsA;
    gains[p.b!] = (gains[p.b!] ?? 0) + r.pointsB;
  }
  return gains;
}

/** Игроки по убыванию очков. */
export function leaderboard(room: Room): { uid: string; score: number }[] {
  return playerIds(room)
    .map((uid) => ({ uid, score: room.scores?.[uid] ?? 0 }))
    .sort((a, b) => b.score - a.score);
}

/** Мои задания в текущем раунде (обычный раунд — два, финал — одно). */
export function myPrompts(room: Room, uid: string): string[] {
  const rd = room.rounds?.[room.state.rk];
  if (!rd) return [];
  return Object.keys(rd.prompts).filter((pid) => promptAuthors(rd, pid).includes(uid));
}

/** Свободный код комнаты из 4 цифр. */
export function randomCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

// ——— Выбор игры и покер ———

export const MODES: { id: GameMode; title: string; emoji: string; min: number; about: string }[] = [
  { id: 'quip', title: 'Мордой в оливье', emoji: '🥗', min: MIN_PLAYERS, about: 'Смешные ответы и голосование' },
  { id: 'poker', title: 'Покер', emoji: '🃏', min: POKER_MIN_PLAYERS, about: 'Техасский холдем на фишки' },
  { id: 'quiz', title: 'Викторина', emoji: '🧠', min: QUIZ_MIN_PLAYERS, about: 'Табло тем и стоимостей' },
  { id: 'tele', title: 'Испорченный телефон', emoji: '🎨', min: TELE_MIN_PLAYERS, about: 'Рисуем и угадываем по цепочке' },
];

export const modeOf = (room: Room): GameMode => room.mode ?? 'quip';
export const minPlayers = (room: Room) => MODES.find((m) => m.id === modeOf(room))!.min;

export function startSelected(room: Room, now: number): Updates {
  const mode = modeOf(room);
  if (mode === 'poker') return startPoker(room, now);
  if (mode === 'quiz') return startQuiz(room, now);
  if (mode === 'tele') return startTele(room, now);
  return startGame(room, now);
}

export function startPoker(room: Room, now: number): Updates {
  const poker = newPoker(activeIds(room, now), now);
  return clean({
    mode: 'poker',
    poker,
    pokerAct: null,
    pokerReact: null,
    control: null,
    rounds: null,
    scores: null,
    state: { ...room.state, phase: 'poker', round: 0, rk: '', pid: '', duel: 0, deadline: 0 },
  });
}

/** Сколько игроков на связи прямо сейчас (без 💤). */
function onlineIds(room: Room): string[] {
  return playerIds(room).filter((uid) => room.presence?.[uid] === true);
}

export function pokerStep(room: Room, now: number): Updates | null {
  const p = normalizePoker(room.poker);
  if (!p) return { state: initialState() };
  const res = pokerTick(p, {
    now,
    speed: room.speed ?? 1,
    players: playerIds(room),
    active: activeIds(room, now),
    online: onlineIds(room),
    acts: room.pokerAct ?? {},
  });
  const u: Updates = {};
  if (res.state) {
    u.poker = clean(res.state);
    if (res.state.deadline !== room.state.deadline) u['state/deadline'] = res.state.deadline;
  }
  for (const uid of res.clear) u[`pokerAct/${uid}`] = null;
  return Object.keys(u).length ? u : null;
}

export function endPoker(room: Room): Updates | null {
  const p = normalizePoker(room.poker);
  if (!p) return null;
  return { poker: clean(finishPoker(p)), 'state/deadline': 0, pokerAct: null };
}

// ——— Викторина ———

// Какие вопросы уже сыгрывали — хранится на устройстве ТВ, чтобы следующая партия собиралась из новых.
const PLAYED_KEY = 'quiz-played';

export function loadPlayed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(PLAYED_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function savePlayed(ids: string[]) {
  const all = new Set([...loadPlayed(), ...ids]);
  localStorage.setItem(PLAYED_KEY, JSON.stringify([...all]));
}

export function resetPlayed() {
  localStorage.removeItem(PLAYED_KEY);
}

export function startQuiz(room: Room, now: number): Updates {
  const played = typeof localStorage === 'undefined' ? [] : loadPlayed();
  const quiz = newQuiz(room.quizPack ?? 'main', activeIds(room, now), { now, speed: room.speed ?? 1 }, played);
  return clean({
    mode: 'quiz',
    quiz,
    quizAct: null,
    control: null,
    rounds: null,
    scores: null,
    state: { ...room.state, phase: 'quiz', round: 0, rk: '', pid: '', duel: 0, deadline: quiz.deadline },
  });
}

function quizCtx(room: Room, now: number) {
  return { now, speed: room.speed ?? 1, players: playerIds(room), online: onlineIds(room), acts: room.quizAct ?? {} };
}

function quizUpdates(room: Room, state: ReturnType<typeof normalizeQuiz>, clear: string[] = []): Updates | null {
  const u: Updates = {};
  if (state) {
    u.quiz = clean(state);
    if (state.deadline !== room.state.deadline) u['state/deadline'] = state.deadline;
  }
  for (const uid of clear) u[`quizAct/${uid}`] = null;
  return Object.keys(u).length ? u : null;
}

export function quizStep(room: Room, now: number): Updates | null {
  const q = normalizeQuiz(room.quiz);
  if (!q) return { state: initialState() };
  const res = quizTick(q, quizCtx(room, now));
  return quizUpdates(room, res.state, res.clear);
}

/** Клик по клетке табло на самом ТВ — за того, кто выбирает. */
export function quizPickOnTv(room: Room, t: number, i: number, now: number): Updates | null {
  const q = normalizeQuiz(room.quiz);
  if (!q) return null;
  const next = pickCell(q, t, i, { now, speed: room.speed ?? 1 });
  return next === q ? null : quizUpdates(room, next);
}

export function endQuiz(room: Room): Updates | null {
  const q = normalizeQuiz(room.quiz);
  return q ? quizUpdates(room, finishQuiz(q)) : null;
}

// ——— Испорченный телефон ———

export function startTele(room: Room, now: number): Updates {
  const players = activeIds(room, now);
  const tele = newTele(players, { now, speed: room.speed ?? 1 });
  return clean({
    mode: 'tele',
    tele,
    teleBook: null,
    teleAct: null,
    teleLike: null,
    teleReady: null,
    teleAlbum: null,
    control: null,
    rounds: null,
    scores: null,
    state: { ...room.state, phase: 'tele', round: 0, rk: '', pid: '', duel: 0, deadline: tele.deadline },
  });
}

function teleCtx(room: Room, now: number) {
  return { now, speed: room.speed ?? 1, online: onlineIds(room), acts: room.teleAct ?? {}, book: room.teleBook ?? {}, ready: room.teleReady ?? {} };
}

function teleUpdates(room: Room, res: TeleTick): Updates | null {
  const u: Updates = {};
  if (JSON.stringify(res.state) !== JSON.stringify(normalizeTele(room.tele))) u.tele = clean(res.state);
  if (res.state.deadline !== room.state.deadline) u['state/deadline'] = res.state.deadline;
  for (const [path, item] of Object.entries(res.writes)) u[`teleBook/${path}`] = item ? clean(item) : null;
  for (const uid of res.clear) u[`teleAct/${uid}`] = null;
  return Object.keys(u).length ? u : null;
}

export function teleStep(room: Room, now: number): Updates | null {
  const t = normalizeTele(room.tele);
  if (!t) return { state: initialState() };
  return teleUpdates(room, teleTick(t, teleCtx(room, now)));
}

export function endTele(room: Room): Updates | null {
  const t = normalizeTele(room.tele);
  return t ? { tele: clean(finishTele(t)), 'state/deadline': 0, teleAct: null } : null;
}

/** Firebase не принимает undefined — убираем. */
function clean<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

// ——— Убрать игрока ———

/**
 * В лобби — просто удаляем. Посреди игры — помечаем «ушёл»: игры его больше не ждут и не раздают ему,
 * а имя остаётся в уже сыгранном (ответы, цепочки, таблица). В следующем лобби он исчезнет совсем.
 */
export function kickPlayer(room: Room, uid: string): Updates | null {
  if (!room.players?.[uid]) return null;
  const u: Updates = { [`presence/${uid}`]: null, [`pokerAct/${uid}`]: null, [`quizAct/${uid}`]: null, [`teleAct/${uid}`]: null };
  if (room.state.phase === 'lobby') u[`players/${uid}`] = null;
  else u[`players/${uid}/left`] = true;
  return u;
}

// ——— Возврат игрока после вылета ———

/** Кого можно «забрать» себе: игроки, которые сейчас не в сети. */
export function reclaimable(room: Room, now: number): string[] {
  return playerIds(room).filter((uid) => presenceOf(room, uid, now) !== 'online');
}

/**
 * Обработать запросы «Это я — вернуться»: переписать всё, что было у старого uid (очки, место за столом,
 * ответы, карты), на новый. uid — длинные случайные строки, поэтому достаточно заменить их в данных комнаты.
 */
export function applyReclaims(room: Room, now: number): Updates | null {
  const reqs = Object.entries(room.reclaim ?? {});
  if (!reqs.length) return null;
  const u: Updates = {};
  let data: Record<string, unknown> = { ...room };
  delete data.reclaim;
  delete data.host;
  for (const [to, req] of reqs) {
    u[`reclaim/${to}`] = null;
    const from = req?.from;
    if (!from || from === to || !room.players?.[from] || room.players?.[to] || !reclaimable(room, now).includes(from)) continue;
    const presence = { ...(data.presence as Record<string, unknown> | undefined) };
    delete presence[from];
    data = JSON.parse(JSON.stringify({ ...data, presence }).split(from).join(to));
  }
  for (const [key, value] of Object.entries(data)) {
    if (JSON.stringify(value) !== JSON.stringify((room as unknown as Record<string, unknown>)[key])) u[key] = value ?? null;
  }
  return u;
}
