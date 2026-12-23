// Викторина «табло тем и стоимостей». Чистая логика без Firebase: её крутит ТВ (ведущий),
// а проверяют тесты (node --experimental-strip-types --test).
import { packById, type QuizPack, type QuizQuestion } from './quizPacks.ts';

export const QUIZ_MIN_PLAYERS = 2;

/** Длительность этапов, секунды. */
export const QUIZ_TIMES = {
  pick: 25,
  question: 25,
  reveal: 12,
  bet: 30,
  final: 35,
  finalReveal: 15,
};

/** Минимальная ставка, которую можно сделать в финале, даже если очков мало или минус. */
export const FINAL_MIN_CAP = 500;

export type QuizStage = 'pick' | 'question' | 'reveal' | 'bet' | 'final' | 'finalReveal' | 'over';

export interface QuizAnswer {
  /** Индекс выбранного варианта в options вопроса (не на экране). */
  c: number;
  /** Сколько мс думал. */
  ms: number;
}

export interface QuizResult {
  /** Изменение очков по игрокам. */
  deltas: Record<string, number>;
  /** Кто быстрее всех ответил правильно. */
  fastest: string;
}

export interface QuizState {
  pack: string;
  stage: QuizStage;
  /** Время конца этапа (сервер, мс); 0 — без таймера. */
  deadline: number;
  /** Номер вопроса: защищает от ответов на прошлый вопрос. */
  seq: number;
  /** Кто играет (порядок входа). */
  players: string[];
  scores: Record<string, number>;
  /** Сыгранные клетки: ключ `${тема}_${вопрос}`. */
  used: Record<string, boolean>;
  /** Кто выбирает следующий вопрос. */
  chooser: string;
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

const cellKey = (t: number, q: number) => `${t}_${q}`;

function shuffle<T>(arr: T[], rnd = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const secs = (ctx: { now: number; speed: number }, s: number) => ctx.now + Math.round(s * 1000 * ctx.speed);

export function quizPack(q: QuizState | null | undefined): QuizPack {
  return packById(q?.pack);
}

/** Вопрос текущей клетки (или финальный). */
export function currentQuestion(q: QuizState): QuizQuestion | null {
  if (!q.cell) return null;
  const pack = quizPack(q);
  if (q.cell.t < 0) return pack.final.question;
  return pack.topics[q.cell.t]?.questions[q.cell.q] ?? null;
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
    used: q.used ?? {},
    chooser: q.chooser ?? '',
    cell: q.cell ?? null,
    perm: q.perm ?? [],
    askedAt: q.askedAt ?? 0,
    answers: q.answers ?? {},
    bets: q.bets ?? {},
    result: q.result ? { deltas: q.result.deltas ?? {}, fastest: q.result.fastest ?? '' } : null,
  };
}

export function newQuiz(pack: string, players: string[], ctx: { now: number; speed: number }, rnd = Math.random): QuizState {
  const scores: Record<string, number> = {};
  for (const uid of players) scores[uid] = 0;
  return {
    pack: packById(pack).id,
    stage: 'pick',
    deadline: secs(ctx, QUIZ_TIMES.pick),
    seq: 0,
    players: [...players],
    scores,
    used: {},
    chooser: players[Math.floor(rnd() * players.length)] ?? '',
    cell: null,
    perm: [],
    askedAt: 0,
    answers: {},
    bets: {},
    result: null,
  };
}

/** Свободные клетки табло. */
export function freeCells(q: QuizState): { t: number; q: number }[] {
  const out: { t: number; q: number }[] = [];
  quizPack(q).topics.forEach((topic, t) =>
    topic.questions.forEach((_, i) => {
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
export function pickCell(q: QuizState, t: number, i: number, ctx: { now: number; speed: number }, rnd = Math.random): QuizState {
  const pack = quizPack(q);
  const question = pack.topics[t]?.questions[i];
  if (q.stage !== 'pick' || !question || isUsed(q, t, i)) return q;
  return {
    ...q,
    stage: 'question',
    seq: q.seq + 1,
    cell: { t, q: i },
    used: { ...q.used, [cellKey(t, i)]: true },
    perm: shuffle(question.options.map((_, k) => k), rnd),
    askedAt: ctx.now,
    deadline: secs(ctx, QUIZ_TIMES.question),
    answers: {},
    result: null,
  };
}

function scoreQuestion(q: QuizState, ctx: QuizContext): QuizState {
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
    chooser: !final && fastest ? fastest : q.chooser,
    deadline: secs(ctx, final ? QUIZ_TIMES.finalReveal : QUIZ_TIMES.reveal),
  };
}

function startFinal(q: QuizState, ctx: QuizContext, rnd = Math.random): QuizState {
  const question = quizPack(q).final.question;
  return {
    ...q,
    stage: 'final',
    seq: q.seq + 1,
    cell: { t: -1, q: 0 },
    perm: shuffle(question.options.map((_, k) => k), rnd),
    askedAt: ctx.now,
    deadline: secs(ctx, QUIZ_TIMES.final),
    answers: {},
    result: null,
  };
}

/** Кто из играющих сейчас на связи — их ответов и ждём. */
function waitingFor(q: QuizState, ctx: QuizContext): string[] {
  return q.players.filter((uid) => ctx.online.includes(uid));
}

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
    if (!q.players.includes(q.chooser)) q.chooser = q.players[0] ?? '';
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

  const waiting = waitingFor(q, ctx);
  switch (q.stage) {
    case 'pick':
      if (timeUp) {
        // Выбирающий уснул — берём случайную клетку.
        const cells = freeCells(q);
        const c = cells[Math.floor(rnd() * cells.length)];
        q = c ? pickCell(q, c.t, c.q, ctx, rnd) : startBets(q, ctx);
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
        q = freeCells(q).length ? { ...q, stage: 'pick', cell: null, deadline: secs(ctx, QUIZ_TIMES.pick) } : startBets(q, ctx);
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

function startBets(q: QuizState, ctx: { now: number; speed: number }): QuizState {
  return { ...q, stage: 'bet', cell: null, bets: {}, result: null, deadline: secs(ctx, QUIZ_TIMES.bet) };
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
