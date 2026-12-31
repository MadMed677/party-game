// Викторина «табло тем и стоимостей». Чистая логика без Firebase: её крутит ТВ (ведущий),
// а проверяют тесты (node --experimental-strip-types --test).
// Партия: раунды (на каждый — своё табло из случайных тем), потом финал со ставками.
import { packById, type QuizPack, type QuizQuestion } from './quizPacks.ts';
import { finalQuestion, type QuizFinal, type QuizTopic } from './quizTypes.ts';

export const QUIZ_MIN_PLAYERS = 2;

/** Секунды. Вопрос и финал заканчиваются раньше, как только все ответили. */
export const QUIZ_TIMES = {
  question: 60,
  reveal: 12,
  roundEnd: 12,
  bet: 45,
  final: 75,
  finalReveal: 15,
};

/** Минимальная ставка, которую можно сделать в финале, даже если очков мало или минус. */
export const FINAL_MIN_CAP = 500;

export type QuizStage = 'pick' | 'question' | 'reveal' | 'roundEnd' | 'bet' | 'final' | 'finalReveal' | 'over';

export interface QuizAnswer {
  /** Индекс выбранного варианта в options вопроса (не на экране). */
  c: number;
  /** Сколько мс думал. */
  ms: number;
}

export interface QuizResult {
  deltas: Record<string, number>;
  /** Кто быстрее всех ответил правильно. */
  fastest: string;
}

/** Колонка табло: тема и id её вопросов (от простого к сложному). */
export interface BoardColumn {
  tid: string;
  qids: string[];
}

export interface QuizState {
  pack: string;
  stage: QuizStage;
  /** Время конца этапа (сервер, мс); 0 — без таймера. */
  deadline: number;
  /** Номер вопроса: защищает от ответов на прошлый вопрос. */
  seq: number;
  players: string[];
  scores: Record<string, number>;
  /** Табло всех раундов. */
  boards: BoardColumn[][];
  /** Текущий раунд, с 0. */
  round: number;
  /** Финальный вопрос (id из finals пакета). */
  final: string;
  /** Сыгранные клетки текущего раунда: ключ `${тема}_${вопрос}`. */
  used: Record<string, boolean>;
  /** id всех заданных вопросов партии — чтобы в следующий раз не повторяться. */
  asked: string[];
  chooser: string;
  /** Сколько раз подряд выбирает текущий chooser. */
  streak: number;
  /** Текущая клетка; t = -1 — финал. */
  cell: { t: number; q: number } | null;
  /** Порядок вариантов на экране: perm[i] — индекс в options. */
  perm: number[];
  askedAt: number;
  answers: Record<string, QuizAnswer>;
  bets: Record<string, number>;
  result: QuizResult | null;
}

export type QuizActType = 'pick' | 'answer' | 'bet';

export interface QuizAct {
  type: QuizActType;
  seq: number;
  t?: number;
  q?: number;
  c?: number;
  bet?: number;
  /** Время ответа по часам сервера. */
  at?: number;
}

export interface QuizContext {
  now: number;
  speed: number;
  /** Все игроки комнаты по порядку входа. */
  players: string[];
  /** На связи прямо сейчас (без 💤). */
  online: string[];
  acts: Record<string, QuizAct>;
}

type Clock = { now: number; speed: number };

const cellKey = (t: number, q: number) => `${t}_${q}`;

function shuffle<T>(arr: T[], rnd = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const secs = (ctx: Clock, s: number) => ctx.now + Math.round(s * 1000 * ctx.speed);

export function quizPack(q: QuizState | null | undefined): QuizPack {
  return packById(q?.pack);
}

const QUESTIONS = new Map<string, QuizQuestion>();
function questionById(pack: QuizPack, id: string): QuizQuestion | null {
  if (!QUESTIONS.size)
    for (const p of [pack, packById('main'), packById('test')])
      for (const t of p.topics) for (const qq of t.questions) QUESTIONS.set(qq.id, qq);
  return QUESTIONS.get(id) ?? pack.topics.flatMap((t) => t.questions).find((x) => x.id === id) ?? null;
}

export function topicById(pack: QuizPack, id: string): QuizTopic | undefined {
  return pack.topics.find((t) => t.id === id);
}

export function finalOf(q: QuizState): QuizFinal {
  const pack = quizPack(q);
  return pack.finals.find((f) => f.id === q.final) ?? pack.finals[0];
}

/** Табло текущего раунда. */
export const board = (q: QuizState): BoardColumn[] => q.boards[q.round] ?? [];

/** Стоимость клетки: 100, 200… в первом раунде, ×2 во втором. */
export const cellValue = (q: QuizState, qi: number) => (qi + 1) * 100 * (q.round + 1);

/** Вопрос текущей клетки (или финальный) вместе со стоимостью. */
export function currentQuestion(q: QuizState): (QuizQuestion & { value: number }) | null {
  if (!q.cell) return null;
  if (q.cell.t < 0) return { ...finalQuestion(finalOf(q)), value: 0 };
  const id = board(q)[q.cell.t]?.qids[q.cell.q];
  const question = id ? questionById(quizPack(q), id) : null;
  return question ? { ...question, value: cellValue(q, q.cell.q) } : null;
}

/** Firebase выкидывает пустые объекты и массивы — возвращаем их на место. */
export function normalizeQuiz(raw: unknown): QuizState | null {
  if (!raw || typeof raw !== 'object') return null;
  const q = raw as Partial<QuizState>;
  return {
    pack: q.pack ?? 'main',
    stage: q.stage ?? 'pick',
    deadline: q.deadline ?? 0,
    seq: q.seq ?? 0,
    players: q.players ?? [],
    scores: q.scores ?? {},
    boards: (q.boards ?? []).map((b) => (b ?? []).map((c) => ({ tid: c?.tid ?? '', qids: c?.qids ?? [] }))),
    round: q.round ?? 0,
    final: q.final ?? '',
    used: q.used ?? {},
    asked: q.asked ?? [],
    chooser: q.chooser ?? '',
    streak: q.streak ?? 1,
    cell: q.cell ?? null,
    perm: q.perm ?? [],
    askedAt: q.askedAt ?? 0,
    answers: q.answers ?? {},
    bets: q.bets ?? {},
    result: q.result ? { deltas: q.result.deltas ?? {}, fastest: q.result.fastest ?? '' } : null,
  };
}

/**
 * Собрать табло партии: случайные темы (сначала те, где больше несыгранных вопросов),
 * в каждой — несыгранные вопросы, расставленные от простого к сложному.
 */
export function buildBoards(pack: QuizPack, played: Set<string>, rnd = Math.random): { boards: BoardColumn[][]; final: string } {
  const fresh = (t: QuizTopic) => t.questions.filter((x) => !played.has(x.id)).length;
  const need = pack.rounds * pack.topicsPerRound;
  // Перемешиваем, потом стабильно сортируем: темы, где осталось хотя бы perTopic новых, — вперёд.
  const topics = shuffle(pack.topics, rnd).sort((a, b) => Number(fresh(b) >= pack.perTopic) - Number(fresh(a) >= pack.perTopic) || fresh(b) - fresh(a));
  const chosen: QuizTopic[] = [];
  while (chosen.length < need && pack.topics.length) chosen.push(topics[chosen.length % topics.length]);
  const columns = chosen.map((t) => {
    const idx = t.questions.map((_, i) => i);
    const unplayed = shuffle(idx.filter((i) => !played.has(t.questions[i].id)), rnd);
    const old = shuffle(idx.filter((i) => played.has(t.questions[i].id)), rnd);
    const pick = [...unplayed, ...old].slice(0, pack.perTopic).sort((a, b) => a - b);
    return { tid: t.id, qids: pick.map((i) => t.questions[i].id) };
  });
  // Во втором раунде — темы, где вопросы посложнее, но это уже как повезёт; порядок тем в раунде — случайный.
  const boards: BoardColumn[][] = [];
  for (let r = 0; r < pack.rounds; r++) boards.push(columns.slice(r * pack.topicsPerRound, (r + 1) * pack.topicsPerRound));
  const finals = pack.finals.filter((f) => !played.has(f.id));
  const finalPool = finals.length ? finals : pack.finals;
  return { boards, final: finalPool[Math.floor(rnd() * finalPool.length)]?.id ?? '' };
}

export function newQuiz(packId: string, players: string[], _ctx: Clock, played: string[] = [], rnd = Math.random): QuizState {
  const pack = packById(packId);
  const scores: Record<string, number> = {};
  for (const uid of players) scores[uid] = 0;
  const { boards, final } = buildBoards(pack, new Set(played), rnd);
  return {
    pack: pack.id,
    stage: 'pick',
    deadline: 0, // выбор клетки — без таймера
    seq: 0,
    players: [...players],
    scores,
    boards,
    round: 0,
    final,
    used: {},
    asked: [],
    chooser: players[Math.floor(rnd() * players.length)] ?? '',
    streak: 1,
    cell: null,
    perm: [],
    askedAt: 0,
    answers: {},
    bets: {},
    result: null,
  };
}

/** Свободные клетки табло текущего раунда. */
export function freeCells(q: QuizState): { t: number; q: number }[] {
  const out: { t: number; q: number }[] = [];
  board(q).forEach((col, t) =>
    col.qids.forEach((_, i) => {
      if (!q.used[cellKey(t, i)]) out.push({ t, q: i });
    }),
  );
  return out;
}

export const isUsed = (q: QuizState, t: number, i: number) => !!q.used[cellKey(t, i)];

/** Сколько можно поставить в финале. */
export function betCap(q: QuizState, uid: string): number {
  return Math.max(q.scores[uid] ?? 0, FINAL_MIN_CAP);
}

/** Открыть вопрос из клетки. */
export function pickCell(q: QuizState, t: number, i: number, ctx: Clock, rnd = Math.random): QuizState {
  const id = board(q)[t]?.qids[i];
  const question = id ? questionById(quizPack(q), id) : null;
  if (q.stage !== 'pick' || !question || isUsed(q, t, i)) return q;
  return {
    ...q,
    stage: 'question',
    seq: q.seq + 1,
    cell: { t, q: i },
    used: { ...q.used, [cellKey(t, i)]: true },
    asked: [...q.asked, question.id],
    perm: shuffle(question.options.map((_, k) => k), rnd),
    askedAt: ctx.now,
    deadline: secs(ctx, QUIZ_TIMES.question),
    answers: {},
    result: null,
  };
}

function scoreQuestion(q: QuizState, ctx: Clock): QuizState {
  const question = currentQuestion(q)!;
  const final = q.cell!.t < 0;
  const deltas: Record<string, number> = {};
  let fastest = '';
  let best = Infinity;
  for (const uid of q.players) {
    const a = q.answers[uid];
    const stake = final ? (q.bets[uid] ?? 0) : question.value;
    if (!a) {
      deltas[uid] = 0;
      continue;
    }
    if (a.c === question.answer) {
      deltas[uid] = stake;
      if (a.ms < best) {
        best = a.ms;
        fastest = uid;
      }
    } else {
      // Ошибся — минус половина стоимости (в финале — вся ставка).
      deltas[uid] = final ? -stake : -Math.round(question.value / 2);
    }
  }
  const scores = { ...q.scores };
  for (const [uid, d] of Object.entries(deltas)) scores[uid] = (scores[uid] ?? 0) + d;
  return {
    ...q,
    stage: final ? 'finalReveal' : 'reveal',
    scores,
    result: { deltas, fastest },
    ...(final ? {} : nextChooser(q, deltas)),
    deadline: secs(ctx, final ? QUIZ_TIMES.finalReveal : QUIZ_TIMES.reveal),
  };
}

/** Один человек выбирает не больше стольких вопросов подряд. */
export const MAX_PICKS_IN_ROW = 2;

/**
 * Кто выбирает следующий вопрос: самый быстрый из ответивших верно,
 * но если он выбирал уже MAX_PICKS_IN_ROW раз подряд — следующий по скорости, а если таких нет — следующий по кругу.
 */
function nextChooser(q: QuizState, deltas: Record<string, number>): { chooser: string; streak: number } {
  const right = q.players.filter((uid) => (deltas[uid] ?? 0) > 0).sort((a, b) => q.answers[a].ms - q.answers[b].ms);
  const tired = q.streak >= MAX_PICKS_IN_ROW;
  let next = right.find((uid) => !(tired && uid === q.chooser));
  if (!next) {
    if (!tired) next = q.chooser;
    else {
      const i = q.players.indexOf(q.chooser);
      next = q.players[(i + 1) % q.players.length] ?? q.chooser;
    }
  }
  return { chooser: next, streak: next === q.chooser ? q.streak + 1 : 1 };
}

function startBets(q: QuizState, ctx: Clock): QuizState {
  return { ...q, stage: 'bet', cell: null, bets: {}, result: null, deadline: secs(ctx, QUIZ_TIMES.bet) };
}

function startFinal(q: QuizState, ctx: Clock, rnd = Math.random): QuizState {
  const question = finalQuestion(finalOf(q));
  return {
    ...q,
    stage: 'final',
    seq: q.seq + 1,
    cell: { t: -1, q: 0 },
    asked: [...q.asked, question.id],
    perm: shuffle(question.options.map((_, k) => k), rnd),
    askedAt: ctx.now,
    deadline: secs(ctx, QUIZ_TIMES.final),
    answers: {},
    result: null,
  };
}

/** Новый раунд: чистое табло, выбирает тот, у кого меньше всех очков. */
function nextRound(q: QuizState): QuizState {
  const last = [...q.players].sort((a, b) => (q.scores[a] ?? 0) - (q.scores[b] ?? 0))[0] ?? q.chooser;
  return { ...q, stage: 'pick', round: q.round + 1, used: {}, cell: null, result: null, chooser: last, streak: 1, deadline: 0 };
}

/** Есть ли ещё раунды после текущего. */
export const hasNextRound = (q: QuizState) => q.round + 1 < q.boards.length;

export interface QuizTick {
  state: QuizState | null;
  clear: string[];
}

/**
 * Один «тик» ведущего: применяет ходы игроков и переводит этапы по таймеру.
 * state: null — ничего не поменялось.
 */
export function quizTick(input: QuizState, ctx: QuizContext, rnd = Math.random): QuizTick {
  let q = input;
  let changed = false;
  const clear: string[] = [];
  const timeUp = q.deadline > 0 && ctx.now >= q.deadline;

  // Новые игроки и те, кого убрали из комнаты.
  const known = q.players.filter((uid) => ctx.players.includes(uid));
  const fresh = ctx.players.filter((uid) => !q.players.includes(uid));
  if (fresh.length || known.length !== q.players.length) {
    const scores = { ...q.scores };
    for (const uid of fresh) scores[uid] ??= 0;
    q = { ...q, players: [...known, ...fresh], scores };
    if (!q.players.includes(q.chooser)) q = { ...q, chooser: q.players[0] ?? '', streak: 1 };
    changed = true;
  }

  for (const [uid, act] of Object.entries(ctx.acts)) {
    clear.push(uid);
    if (!q.players.includes(uid) || !act) continue;
    if (act.type === 'pick' && q.stage === 'pick' && uid === q.chooser && typeof act.t === 'number' && typeof act.q === 'number') {
      const next = pickCell(q, act.t, act.q, ctx, rnd);
      if (next !== q) {
        q = next;
        changed = true;
      }
    } else if (act.type === 'answer' && (q.stage === 'question' || q.stage === 'final') && act.seq === q.seq && !q.answers[uid] && typeof act.c === 'number') {
      const at = typeof act.at === 'number' ? Math.min(Math.max(act.at, q.askedAt), ctx.now) : ctx.now;
      q = { ...q, answers: { ...q.answers, [uid]: { c: act.c, ms: at - q.askedAt } } };
      changed = true;
    } else if (act.type === 'bet' && q.stage === 'bet' && typeof act.bet === 'number' && !(uid in q.bets)) {
      const bet = Math.max(0, Math.min(Math.round(act.bet), betCap(q, uid)));
      q = { ...q, bets: { ...q.bets, [uid]: bet } };
      changed = true;
    }
  }

  const waiting = q.players.filter((uid) => ctx.online.includes(uid));
  const endOfBoard = (s: QuizState) =>
    hasNextRound(s) ? { ...s, stage: 'roundEnd' as const, cell: null, deadline: secs(ctx, QUIZ_TIMES.roundEnd) } : startBets(s, ctx);
  switch (q.stage) {
    case 'pick':
      if (timeUp) {
        // Таймера на выбор нет; сюда попадаем только по кнопке «Дальше» — берём случайную клетку.
        const cells = freeCells(q);
        const c = cells[Math.floor(rnd() * cells.length)];
        q = c ? pickCell(q, c.t, c.q, ctx, rnd) : endOfBoard(q);
        changed = true;
      }
      break;
    case 'question':
    case 'final': {
      const all = waiting.length > 0 && waiting.every((uid) => q.answers[uid]);
      if (timeUp || all) {
        q = scoreQuestion(q, ctx);
        changed = true;
      }
      break;
    }
    case 'reveal':
      if (timeUp) {
        q = freeCells(q).length ? { ...q, stage: 'pick', cell: null, deadline: 0 } : endOfBoard(q);
        changed = true;
      }
      break;
    case 'roundEnd':
      if (timeUp) {
        q = nextRound(q);
        changed = true;
      }
      break;
    case 'bet': {
      const all = waiting.length > 0 && waiting.every((uid) => uid in q.bets);
      if (timeUp || all) {
        q = startFinal(q, ctx, rnd);
        changed = true;
      }
      break;
    }
    case 'finalReveal':
      if (timeUp) {
        q = { ...q, stage: 'over', deadline: 0 };
        changed = true;
      }
      break;
  }
  return { state: changed ? q : null, clear };
}

/** Кнопка «Дальше» на ТВ: закончить этап сейчас. */
export function quizSkip(q: QuizState, ctx: QuizContext, rnd = Math.random): QuizTick {
  return quizTick({ ...q, deadline: ctx.now }, { ...ctx, acts: {} }, rnd);
}

/** Закончить игру досрочно. */
export function finishQuiz(q: QuizState): QuizState {
  return { ...q, stage: 'over', deadline: 0, cell: null };
}

export function quizStandings(q: QuizState): { uid: string; score: number }[] {
  return q.players.map((uid) => ({ uid, score: q.scores[uid] ?? 0 })).sort((a, b) => b.score - a.score);
}
