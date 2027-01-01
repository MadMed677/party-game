// «Испорченный телефон с рисунками». Чистая логика без Firebase: крутит ТВ (ведущий), проверяют тесты.
// У каждого игрока своя цепочка: фраза → рисунок → догадка → рисунок → … На каждом шаге цепочки
// сдвигаются на одного игрока, так что никто не видит свою цепочку до показа на ТВ.

export const TELE_MIN_PLAYERS = 3;
/** Больше шагов — слишком долго и для игры, и для показа. */
export const TELE_MAX_STEPS = 7;

/** Длительность этапов, секунды. */
export const TELE_TIMES = {
  write: 120,
  draw: 240,
  guess: 100,
  /** Показ одной фразы на ТВ. */
  showText: 7,
  /** Показ одного рисунка. */
  showDraw: 9,
  /** Вся цепочка целиком в конце: ждём, пока все нажмут «Готово». Это — запас на случай, если кто-то завис. */
  chainEnd: 120,
};

export type TeleStage = 'play' | 'reveal' | 'over';
export type TeleKind = 'text' | 'draw';

export interface TeleState {
  stage: TeleStage;
  /** Время конца этапа (сервер, мс); 0 — без таймера. */
  deadline: number;
  /** Игроки по кругу; цепочка i принадлежит players[i]. */
  players: string[];
  /** Сколько шагов в цепочке (нечётное: начинается и кончается текстом). */
  steps: number;
  /** Текущий шаг игры. */
  step: number;
  /** Сдвиг на каждом шаге: цепочку c на шаге s заполняет players[(c + shift[s]) % n]. Сдвиги разные — в одну цепочку дважды не попадёшь. */
  shift?: number[];
  /** Показ: какая цепочка и сколько её элементов уже открыто (item === steps — вся цепочка целиком). */
  chain: number;
  item: number;
}

export interface TeleItem {
  by: string;
  text?: string;
  /** Рисунок в формате strokes (см. encodeDrawing). Пустая строка — не успел нарисовать. */
  draw?: string;
  auto?: boolean;
}

/** Ход с телефона: teleAct[uid]. */
export interface TeleAct {
  step: number;
  /** «Дорисовать»: забрать своё сданное обратно, пока шаг не кончился. */
  edit?: boolean;
  text?: string;
  draw?: string;
}

/** book[`c${цепочка}`][`s${шаг}`] — так Firebase не превратит ключи в массивы. */
export type TeleBook = Record<string, Record<string, TeleItem>>;

export interface TeleContext {
  now: number;
  speed: number;
  /** Кто на связи: офлайн-игроков не ждём. */
  online: string[];
  acts: Record<string, TeleAct>;
  book: TeleBook;
  /** Кто посмотрел цепочку и нажал «Готово»: ready[`c${цепочка}`][uid]. */
  ready?: Record<string, Record<string, boolean>>;
}

export interface TeleTick {
  state: TeleState;
  /** Новые записи книги: путь `c0/s1` → элемент (null — стереть: игрок забрал на доработку). */
  writes: Record<string, TeleItem | null>;
  /** Чьи ходы стереть из teleAct. */
  clear: string[];
}

export const kindOf = (step: number): TeleKind => (step % 2 === 0 ? 'text' : 'draw');
export const chainKey = (c: number) => `c${c}`;
export const stepKey = (s: number) => `s${s}`;
export const itemPath = (c: number, s: number) => `${chainKey(c)}/${stepKey(s)}`;
/** Ключ для лайков: teleLike[likeKey][uid]. */
export const likeKey = (c: number, s: number) => `c${c}s${s}`;

export function stepsFor(n: number): number {
  return Math.max(1, Math.min(TELE_MAX_STEPS, n % 2 ? n : n - 1));
}

/** Кто заполняет шаг step цепочки c. */
export function assignee(t: TeleState, c: number, step: number): string {
  const n = t.players.length;
  return t.players[(c + shiftOf(t, step)) % n];
}

const shiftOf = (t: TeleState, step: number) => t.shift?.[step] ?? step;

/**
 * Случайные сдвиги: 0 на первом шаге (свою фразу пишешь сам), дальше — разные числа 1..n-1.
 * Из нескольких вариантов берём тот, где «от кого пришло» меняется чаще всего.
 */
export function randomShifts(n: number, steps: number, rnd = Math.random): number[] {
  let best: number[] = [];
  let bestScore = -1;
  for (let k = 0; k < 40; k++) {
    const pool = [...Array(n - 1).keys()].map((i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const shift = [0, ...pool.slice(0, steps - 1)];
    const diffs = shift.slice(1).map((v, i) => (((v - shift[i]) % n) + n) % n);
    const score = new Set(diffs).size;
    if (score > bestScore) {
      best = shift;
      bestScore = score;
    }
  }
  return best;
}

/** Какую цепочку игрок заполняет на шаге step (-1 — не участвует). */
export function chainOf(t: TeleState, uid: string, step: number): number {
  const n = t.players.length;
  const i = t.players.indexOf(uid);
  return i < 0 ? -1 : (((i - shiftOf(t, step)) % n) + n) % n;
}

export const itemOf = (book: TeleBook | undefined, c: number, s: number): TeleItem | undefined => book?.[chainKey(c)]?.[stepKey(s)];

const secs = (ctx: { now: number; speed: number }, s: number) => ctx.now + Math.round(s * 1000 * (ctx.speed || 1));

function stepTime(step: number): number {
  if (step === 0) return TELE_TIMES.write;
  return kindOf(step) === 'draw' ? TELE_TIMES.draw : TELE_TIMES.guess;
}

export function newTele(players: string[], ctx: { now: number; speed: number }, rnd = Math.random): TeleState {
  const steps = stepsFor(players.length);
  return { stage: 'play', deadline: secs(ctx, TELE_TIMES.write), players, steps, step: 0, chain: 0, item: 0, shift: randomShifts(players.length, steps, rnd) };
}

export function normalizeTele(raw: unknown): TeleState | null {
  const t = raw as Partial<TeleState> | null | undefined;
  if (!t || !t.stage || !Array.isArray(t.players) || !t.players.length) return null;
  return {
    stage: t.stage,
    deadline: t.deadline ?? 0,
    players: t.players,
    steps: t.steps ?? stepsFor(t.players.length),
    step: t.step ?? 0,
    ...(Array.isArray(t.shift) ? { shift: t.shift } : {}),
    chain: t.chain ?? 0,
    item: t.item ?? 0,
  };
}

export const MAX_TEXT = 80;
/** Больше — не примет база. */
export const MAX_DRAW = 100_000;

function cleanText(s: unknown): string {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : '';
}

/** Что подставить за того, кто не успел. */
function autoItem(book: TeleBook, c: number, step: number, by: string, rnd: () => number): TeleItem {
  if (kindOf(step) === 'draw') return { by, draw: '', auto: true };
  if (step === 0) return { by, text: randomPrompt(rnd), auto: true };
  // Догадку не прислали — повторяем последнюю фразу цепочки, чтобы рисовать было что.
  const prev = itemOf(book, c, step - 2)?.text ?? randomPrompt(rnd);
  return { by, text: prev, auto: true };
}

export function teleTick(input: TeleState, ctx: TeleContext, rnd = Math.random): TeleTick {
  let t = input;
  const writes: Record<string, TeleItem | null> = {};
  const clear = Object.keys(ctx.acts ?? {});
  const timeUp = t.deadline > 0 && ctx.now >= t.deadline;

  if (t.stage === 'play') {
    const book: TeleBook = JSON.parse(JSON.stringify(ctx.book ?? {}));
    const put = (c: number, s: number, item: TeleItem) => {
      writes[itemPath(c, s)] = item;
      (book[chainKey(c)] ??= {})[stepKey(s)] = item;
    };
    const kind = kindOf(t.step);
    for (const [uid, act] of Object.entries(ctx.acts ?? {})) {
      if (!act || act.step !== t.step) continue;
      const c = chainOf(t, uid, t.step);
      if (c < 0) continue;
      const had = itemOf(book, c, t.step);
      // Сданное можно забрать и переделать, пока шаг идёт (автоответы — нет).
      if (had && (had.by !== uid || had.auto)) continue;
      if (act.edit) {
        if (had) {
          writes[itemPath(c, t.step)] = null;
          delete book[chainKey(c)]?.[stepKey(t.step)];
        }
        continue;
      }
      if (kind === 'text') {
        const text = cleanText(act.text);
        if (text) put(c, t.step, { by: uid, text });
      } else if (typeof act.draw === 'string' && act.draw.length <= MAX_DRAW) {
        put(c, t.step, { by: uid, draw: act.draw });
      }
    }
    const n = t.players.length;
    const missing = [...Array(n).keys()].filter((c) => !itemOf(book, c, t.step));
    const waiting = missing.filter((c) => ctx.online.includes(assignee(t, c, t.step)));
    if (timeUp || !waiting.length) {
      for (const c of missing) put(c, t.step, autoItem(book, c, t.step, assignee(t, c, t.step), rnd));
      t = t.step + 1 < t.steps ? { ...t, step: t.step + 1, deadline: secs(ctx, stepTime(t.step + 1)) } : startReveal(t, ctx);
    }
    return { state: t, writes, clear };
  }

  if (t.stage === 'reveal') {
    if (t.item >= t.steps) {
      // Цепочка открыта целиком — листаем дальше, только когда все, кто на связи, нажали «Готово».
      if (timeUp || readyDone(t, ctx)) t = advanceReveal(t, ctx);
    } else if (timeUp) t = advanceReveal(t, ctx);
  }
  return { state: t, writes, clear };
}

/** Кого ждём на «Готово» в конце цепочки: игроки этой игры, которые на связи. */
export function readyWaiting(t: TeleState, online: string[], ready: Record<string, Record<string, boolean>> | undefined): string[] {
  const r = ready?.[chainKey(t.chain)] ?? {};
  return t.players.filter((u) => online.includes(u) && !r[u]);
}

function readyDone(t: TeleState, ctx: TeleContext): boolean {
  return readyWaiting(t, ctx.online, ctx.ready).length === 0;
}

function showTime(t: TeleState, item: number): number {
  if (item >= t.steps) return TELE_TIMES.chainEnd;
  return kindOf(item) === 'draw' ? TELE_TIMES.showDraw : TELE_TIMES.showText;
}

function startReveal(t: TeleState, ctx: { now: number; speed: number }): TeleState {
  return { ...t, stage: 'reveal', chain: 0, item: 0, deadline: secs(ctx, showTime(t, 0)) };
}

function advanceReveal(t: TeleState, ctx: { now: number; speed: number }): TeleState {
  if (t.item < t.steps) return { ...t, item: t.item + 1, deadline: secs(ctx, showTime(t, t.item + 1)) };
  if (t.chain + 1 < t.players.length) return { ...t, chain: t.chain + 1, item: 0, deadline: secs(ctx, showTime(t, 0)) };
  return { ...t, stage: 'over', deadline: 0 };
}

/** Кнопка «Дальше» на ТВ. */
export function teleSkip(t: TeleState, ctx: TeleContext, rnd = Math.random): TeleTick {
  if (t.stage === 'over') return { state: t, writes: {}, clear: [] };
  return teleTick({ ...t, deadline: ctx.now }, ctx, rnd);
}

export function finishTele(t: TeleState): TeleState {
  return { ...t, stage: 'over', deadline: 0 };
}

/** Лайки по элементам: likes[likeKey] = число. */
export function likeCounts(raw: Record<string, Record<string, boolean>> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw ?? {})) out[k] = Object.values(v ?? {}).filter(Boolean).length;
  return out;
}

/** Самые залайканные элементы (без автоподстановок). */
export function topItems(t: TeleState, book: TeleBook | undefined, likes: Record<string, number>, limit = 3) {
  const all: { c: number; s: number; item: TeleItem; likes: number }[] = [];
  for (let c = 0; c < t.players.length; c++)
    for (let s = 0; s < t.steps; s++) {
      const item = itemOf(book, c, s);
      const n = likes[likeKey(c, s)] ?? 0;
      if (item && !item.auto && n > 0) all.push({ c, s, item, likes: n });
    }
  return all.sort((a, b) => b.likes - a.likes || b.s - a.s).slice(0, limit);
}

/** Сколько лайков собрал каждый игрок. */
export function likesByPlayer(t: TeleState, book: TeleBook | undefined, likes: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const uid of t.players) out[uid] = 0;
  for (let c = 0; c < t.players.length; c++)
    for (let s = 0; s < t.steps; s++) {
      const item = itemOf(book, c, s);
      if (item && !item.auto) out[item.by] = (out[item.by] ?? 0) + (likes[likeKey(c, s)] ?? 0);
    }
  return out;
}

// ——— Рисунки ———

export const PALETTE = ['#1d1d1f', '#e53935', '#1e88e5', '#43a047', '#fdd835', '#fb8c00', '#8e24aa', '#6d4c41', '#f4a9c4', '#ffffff'];
export const BRUSHES = [7, 16, 40];
/** «Кисть» с этим номером — заливка: штрих из одной точки, откуда льётся краска. */
export const FILL = 9;

export interface Stroke {
  color: number;
  size: number;
  /** x, y, x, y… в координатах 0..1000. */
  pts: number[];
}

/** Штрихи → строка «цвет,кисть,x,y,x,y…;…». */
export function encodeDrawing(strokes: Stroke[]): string {
  return strokes
    .filter((s) => s.pts.length >= 2)
    .map((s) => [s.color, s.size, ...s.pts.map((v) => Math.round(Math.max(0, Math.min(1000, v))))].join(','))
    .join(';');
}

export function decodeDrawing(data: string | undefined): Stroke[] {
  if (!data) return [];
  const out: Stroke[] = [];
  for (const part of data.split(';')) {
    const nums = part.split(',').map(Number);
    if (nums.length < 4 || nums.some((n) => !Number.isFinite(n))) continue;
    const [color, size, ...pts] = nums;
    out.push({ color, size, pts: pts.length % 2 ? pts.slice(0, -1) : pts });
  }
  return out;
}

// ——— Фразы-подсказки для первого шага ———

export function randomPrompt(rnd = Math.random): string {
  return TELE_PROMPTS[Math.floor(rnd() * TELE_PROMPTS.length)];
}

export const TELE_PROMPTS = [
  'Дед Мороз застрял в дымоходе',
  'Снеговик загорает на пляже',
  'Кот уронил ёлку',
  'Оливье в тазике размером с бассейн',
  'Пингвин катается на коньках',
  'Мандарин с усами',
  'Ёлка в солнечных очках',
  'Олень на самокате',
  'Бабушка играет в приставку',
  'Собака ест торт',
  'Космонавт пьёт шампанское',
  'Акула в новогодней шапке',
  'Курица несёт золотое яйцо',
  'Человек спит лицом в салате',
  'Снегурочка за рулём трактора',
  'Медведь в бане',
  'Гусь в смокинге',
  'Хомяк поднимает штангу',
  'Призрак ест пельмени',
  'Динозавр наряжает ёлку',
  'Рыба на велосипеде',
  'Торт со свечками горит',
  'Петарда в руке у деда',
  'Корова прыгает с парашютом',
  'Дед Мороз на диете',
  'Холодильник полный шампанского',
  'Морж в шапке-ушанке',
  'Курица переходит дорогу',
  'Танцующий кактус',
  'Ленивец на работе',
  'Пьяный снеговик',
  'Зомби в очереди за подарками',
  'Утка с пистолетом',
  'Слон в лифте',
  'Свинья в бикини',
  'Робот целует тостер',
  'Человек-паук моет окна',
  'Бутерброд с икрой падает маслом вниз',
  'Похмельный олень',
  'Кот в коробке',
  'Йети катается на лыжах',
  'Пират с попугаем',
  'Улитка на скейтборде',
  'Крокодил чистит зубы',
  'Дракон жарит шашлык',
  'Мама нашла подарки в шкафу',
  'Огурец в костюме',
  'Холодец дрожит от страха',
  'Бобёр грызёт ёлку',
  'Ниндзя-пенсионер',
  'Жираф в шарфе',
  'Инопланетянин ворует ёлку',
  'Санта застрял в окне',
  'Пингвин на северном полюсе в шубе',
  'Мышь пугает слона',
  'Ракета из мандаринов',
  'Мужик в трусах на морозе',
  'Кролик фокусник',
  'Вампир у стоматолога',
  'Ёжик в тумане',
  'Корги на троне',
  'Тигр в тапочках',
  'Дед спит под ёлкой',
  'Курица-зомби',
  'Свадьба двух снеговиков',
  'Котик рулит самолётом',
  'Человек обнимает унитаз',
  'Шампанское стреляет в люстру',
  'Белка ворует орехи из банка',
  'Медуза в шляпе',
  'Ёлка убегает от лесоруба',
  'Попугай ругается матом',
  'Бегемот на балете',
  'Кальмар играет на пианино',
  'Ковбой на черепахе',
];
