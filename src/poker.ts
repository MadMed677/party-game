// Техасский холдем: чистая логика без React и Firebase.
// Ведущий (ТВ) раз в несколько сотен миллисекунд вызывает pokerTick() и пишет результат в базу.
// Телефоны только кладут свои ходы в rooms/$code/pokerAct/$uid.

// ——— Настройки ———

export const POKER_MIN_PLAYERS = 2;
export const START_STACK = 1000;
/** Блайнды растут каждые 6 минут. */
export const LEVEL_MS = 6 * 60_000;
/** Ребаи разрешены первые 4 уровня (24 минуты). */
export const REBUY_LEVELS = 4;
/** Ход игрока, который отошёл (💤): ждём недолго. */
/** Пауза между улицами, когда все в олл-ине и карты докладываются сами. */
export const RUNOUT_MS = 3_500;
/** Сколько показываем итог раздачи. */
export const RESULT_MS = 4_000;
export const SHOWDOWN_MS = 8_000;
/** После раздачи ждём кнопку «Готов» от всех; если кто-то пропал — не дольше 5 минут. */
export const READY_WAIT_MS = 5 * 60_000;

export const BLINDS: [number, number][] = [
  [10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400],
  [300, 600], [500, 1000], [750, 1500], [1000, 2000], [1500, 3000], [2000, 4000], [3000, 6000], [5000, 10000],
];

// ——— Типы ———

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export type ActType = 'fold' | 'check' | 'call' | 'raise' | 'allin' | 'rebuy' | 'ready';

export interface PokerAct {
  type: ActType;
  /** Номер хода (PokerState.seq), на который отвечает игрок. Для ребая не важен. */
  seq: number;
  /** Для рейза: до какой суммы поднять ставку на этой улице. */
  to?: number;
}

export interface Seat {
  stack: number;
  /** Ставка на текущей улице. */
  bet: number;
  /** Всего вложено в эту раздачу (включая bet). */
  total: number;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  cards: string[];
  rebuys: number;
  /** Статистика для номинаций в конце. */
  dealt?: number;
  folds?: number;
  allins?: number;
  won?: number;
  bestPot?: number;
}

export interface HandWin {
  uid: string;
  amount: number;
  /** Название комбинации; пусто, если все сбросили. */
  hand: string;
  /** Пять карт комбинации. */
  best: string[];
}

export interface PokerState {
  startedAt: number;
  /** Номер раздачи (0 — ещё не раздавали). */
  hand: number;
  /** Порядок мест за столом. */
  order: string[];
  seats: Record<string, Seat>;
  dealer: string;
  level: number;
  sb: number;
  bb: number;
  street: Street;
  board: string[];
  deck: string[];
  /** Чей ход; пусто — никто не ходит (пауза, докладка, итог). */
  toAct: string;
  /** Номер ожидаемого хода — защищает от устаревших нажатий. */
  seq: number;
  /** Время по часам сервера, когда кончается ход или пауза. 0 — нет таймера. */
  deadline: number;
  currentBet: number;
  minRaise: number;
  /** Последнее действие для подписи на ТВ. */
  last: { uid: string; text: string } | null;
  /** Итог раздачи: пока он есть, идёт пауза перед следующей. */
  result: {
    wins: HandWin[];
    shown: string[];
    /** Комбинация каждого, кто дошёл до вскрытия. */
    hands: Record<string, string>;
    /** Кто нажал «Готов к следующей раздаче». */
    ready: string[];
    /** Раздельные банки, если их больше одного: основной первым. */
    pots?: { amount: number; winners: string[]; back?: boolean }[];
  } | null;
  /** Карты открыты: все в олл-ине или вскрытие. */
  open: boolean;
  /** Ждём, пока наберётся хотя бы двое с фишками. */
  waiting: boolean;
  /** Порядок вылета (первый — вылетел первым). */
  out: string[];
  over: boolean;
}

export interface TickContext {
  now: number;
  /** Множитель таймеров (для быстрых тестов). */
  speed: number;
  /** Все игроки комнаты. */
  players: string[];
  /** Игроки на связи (включая 💤). */
  active: string[];
  /** Игроки, которые прямо сейчас открыли вкладку (без 💤). */
  online: string[];
  acts: Record<string, PokerAct>;
}

export interface TickResult {
  /** Новое состояние; null — состояние не менялось. */
  state: PokerState | null;
  /** Чьи ходы убрать из pokerAct. */
  clear: string[];
}

// ——— Карты ———

const RANKS = '23456789TJQKA';
const SUITS = 'shdc';

export function newDeck(): string[] {
  const d: string[] = [];
  for (const r of RANKS) for (const s of SUITS) d.push(r + s);
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

const rankOf = (c: string) => RANKS.indexOf(c[0]) + 2;

export const HAND_NAMES = ['Старшая карта', 'Пара', 'Две пары', 'Сет', 'Стрит', 'Флеш', 'Фулл-хаус', 'Каре', 'Стрит-флеш', 'Роял-флеш'];

/** Оценка 5 карт: [категория, ...тай-брейки]. Больше — сильнее. */
export function score5(cards: string[]): number[] {
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const uniq = [...new Set(ranks)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
    else if (ranks[0] === 14 && ranks[1] === 5) straightHigh = 5; // A-2-3-4-5
  }
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  // Группы: сначала по размеру, потом по старшинству.
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map((g) => g[0]);
  const shape = groups.map((g) => g[1]).join('');

  if (straightHigh && flush) return [straightHigh === 14 ? 9 : 8, straightHigh];
  if (shape === '41') return [7, ...byGroup];
  if (shape === '32') return [6, ...byGroup];
  if (flush) return [5, ...ranks];
  if (straightHigh) return [4, straightHigh];
  if (shape === '311') return [3, ...byGroup];
  if (shape === '221') return [2, ...byGroup];
  if (shape === '2111') return [1, ...byGroup];
  return [0, ...ranks];
}

export function compareScores(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Лучшие 5 из 5–7 карт. */
export function bestHand(cards: string[]): { score: number[]; best: string[]; name: string } {
  let top: { score: number[]; best: string[] } | null = null;
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
            const score = score5(five);
            if (!top || compareScores(score, top.score) > 0) top = { score, best: five };
          }
  if (!top) return { score: [-1], best: [], name: '' };
  return { ...top, name: HAND_NAMES[top.score[0]] };
}

// ——— Состояние ———

const ms = (ctx: TickContext, x: number) => Math.round(x * ctx.speed);

export function levelAt(p: PokerState, ctx: TickContext): number {
  return Math.min(BLINDS.length - 1, Math.floor((ctx.now - p.startedAt) / ms(ctx, LEVEL_MS)));
}

export function rebuyOpen(p: PokerState, now: number, speed: number): boolean {
  return now - p.startedAt < REBUY_LEVELS * LEVEL_MS * speed && !p.over;
}

export function potTotal(p: PokerState): number {
  return Object.values(p.seats).reduce((s, x) => s + (x.total ?? 0), 0);
}

/** Можно ли игроку взять ребай прямо сейчас. */
export function canRebuy(p: PokerState, uid: string, now: number, speed: number): boolean {
  const seat = p.seats[uid];
  if (!seat || !rebuyOpen(p, now, speed) || seat.stack > 0) return false;
  return !!p.result || !seat.inHand || seat.folded || p.waiting;
}

function emptySeat(): Seat {
  return { stack: START_STACK, bet: 0, total: 0, inHand: false, folded: false, allIn: false, acted: false, cards: [], rebuys: 0 };
}

/** Приводим данные из базы к полному виду: пустые массивы Firebase не хранит. */
export function normalizePoker(raw: Partial<PokerState> | null | undefined): PokerState | null {
  if (!raw) return null;
  const seats: Record<string, Seat> = {};
  for (const [uid, s] of Object.entries(raw.seats ?? {})) seats[uid] = { ...emptySeat(), ...s, cards: s.cards ?? [] };
  return {
    startedAt: raw.startedAt ?? 0,
    hand: raw.hand ?? 0,
    order: raw.order ?? [],
    seats,
    dealer: raw.dealer ?? '',
    level: raw.level ?? 0,
    sb: raw.sb ?? BLINDS[0][0],
    bb: raw.bb ?? BLINDS[0][1],
    street: raw.street ?? 'preflop',
    board: raw.board ?? [],
    deck: raw.deck ?? [],
    toAct: raw.toAct ?? '',
    seq: raw.seq ?? 0,
    deadline: raw.deadline ?? 0,
    currentBet: raw.currentBet ?? 0,
    minRaise: raw.minRaise ?? 0,
    last: raw.last ?? null,
    result: raw.result
      ? {
          wins: (raw.result.wins ?? []).map((w) => ({ uid: w.uid, amount: w.amount ?? 0, hand: w.hand ?? '', best: w.best ?? [] })),
          shown: raw.result.shown ?? [],
          hands: raw.result.hands ?? {},
          ready: raw.result.ready ?? [],
          ...(Array.isArray(raw.result.pots) ? { pots: raw.result.pots.map((x) => ({ amount: x.amount ?? 0, winners: x.winners ?? [], ...(x.back ? { back: true } : {}) })) } : {}),
        }
      : null,
    open: raw.open ?? false,
    waiting: raw.waiting ?? false,
    out: raw.out ?? [],
    over: raw.over ?? false,
  };
}

export function newPoker(players: string[], now: number): PokerState {
  const order = [...players].sort(() => Math.random() - 0.5);
  const seats: Record<string, Seat> = {};
  for (const uid of order) seats[uid] = emptySeat();
  return {
    startedAt: now,
    hand: 0,
    order,
    seats,
    dealer: '',
    level: 0,
    sb: BLINDS[0][0],
    bb: BLINDS[0][1],
    street: 'preflop',
    board: [],
    deck: [],
    toAct: '',
    seq: 0,
    deadline: now, // первая раздача — сразу
    currentBet: 0,
    minRaise: 0,
    last: null,
    result: null,
    open: false,
    waiting: false,
    out: [],
    over: false,
  };
}

function nextIn(list: string[], from: string, ok: (uid: string) => boolean): string {
  const i = list.indexOf(from);
  for (let k = 1; k <= list.length; k++) {
    const uid = list[(i + k + list.length) % list.length];
    if (ok(uid)) return uid;
  }
  return '';
}

const contending = (p: PokerState) => p.order.filter((u) => p.seats[u]?.inHand && !p.seats[u].folded);
const canAct = (s: Seat) => s.inHand && !s.folded && !s.allIn;

function needsAction(p: PokerState, uid: string): boolean {
  const s = p.seats[uid];
  return !!s && canAct(s) && (!s.acted || s.bet < p.currentBet);
}

/** Следующий, кто должен ходить после from. Пусто — круг ставок закончен. */
function nextActor(p: PokerState, from: string): string {
  const able = p.order.filter((u) => p.seats[u] && canAct(p.seats[u]));
  // Один с фишками против олл-инов: ставить не против кого.
  if (able.length <= 1 && able.every((u) => p.seats[u].bet >= p.currentBet)) return '';
  return nextIn(p.order, from, (u) => needsAction(p, u));
}

function put(s: Seat, amount: number) {
  const x = Math.max(0, Math.min(amount, s.stack));
  s.stack -= x;
  s.bet += x;
  s.total += x;
  if (s.stack === 0) s.allIn = true;
}

function turnDeadline(uid: string, ctx: TickContext): number {
  if (!ctx.active.includes(uid)) return ctx.now; // вышел совсем — ходим за него сразу
  // Таймера на ход нет: думаем сколько нужно. Если кто-то завис — на ТВ есть кнопка «Дальше».
  return 0;
}

function setTurn(p: PokerState, uid: string, ctx: TickContext) {
  p.toAct = uid;
  p.seq += 1;
  p.deadline = uid ? turnDeadline(uid, ctx) : p.deadline;
}

// ——— Раздача ———

function startHand(p: PokerState, ctx: TickContext): PokerState {
  const open = rebuyOpen(p, ctx.now, ctx.speed);
  // Новые игроки садятся, пока открыты ребаи.
  for (const uid of ctx.players) {
    if (!p.seats[uid] && open) {
      p.seats[uid] = emptySeat();
      p.order.push(uid);
    }
  }
  // Убранные из комнаты — уходят из-за стола.
  p.order = p.order.filter((u) => ctx.players.includes(u));
  for (const uid of p.order) {
    const s = p.seats[uid];
    s.bet = 0;
    s.total = 0;
    s.inHand = false;
    s.folded = false;
    s.allIn = false;
    s.acted = false;
    s.cards = [];
  }
  p.board = [];
  p.result = null;
  p.last = null;
  p.open = false;
  p.toAct = '';

  // После ребаев: без фишек — вылет.
  if (!open) {
    for (const uid of p.order) if (p.seats[uid].stack <= 0 && !p.out.includes(uid)) p.out.push(uid);
    const alive = p.order.filter((u) => p.seats[u].stack > 0);
    if (alive.length <= 1) {
      p.over = true;
      p.waiting = false;
      p.deadline = 0;
      return p;
    }
  }

  const dealt = p.order.filter((u) => p.seats[u].stack > 0 && ctx.active.includes(u));
  if (dealt.length < POKER_MIN_PLAYERS) {
    p.waiting = true;
    p.deadline = 0;
    return p;
  }
  p.waiting = false;

  p.level = levelAt(p, ctx);
  [p.sb, p.bb] = BLINDS[p.level];
  p.dealer = p.dealer && p.order.includes(p.dealer)
    ? nextIn(p.order, p.dealer, (u) => dealt.includes(u))
    : dealt[Math.floor(Math.random() * dealt.length)];
  p.hand += 1;
  p.street = 'preflop';
  p.deck = newDeck();
  for (const uid of dealt) {
    const s = p.seats[uid];
    s.inHand = true;
    s.cards = [p.deck.pop()!, p.deck.pop()!];
    s.dealt = (s.dealt ?? 0) + 1;
  }
  const sbUid = dealt.length === 2 ? p.dealer : nextIn(p.order, p.dealer, (u) => dealt.includes(u));
  const bbUid = nextIn(p.order, sbUid, (u) => dealt.includes(u));
  put(p.seats[sbUid], p.sb);
  put(p.seats[bbUid], p.bb);
  p.currentBet = p.bb;
  p.minRaise = p.bb;
  const first = nextActor(p, bbUid);
  if (first) setTurn(p, first, ctx);
  else runout(p, ctx);
  return p;
}

/** Ставить больше некому: открываем карты и докладываем стол с паузами. */
function runout(p: PokerState, ctx: TickContext) {
  p.toAct = '';
  p.open = true;
  p.deadline = ctx.now + ms(ctx, RUNOUT_MS);
}

function endStreet(p: PokerState, ctx: TickContext) {
  for (const uid of p.order) {
    const s = p.seats[uid];
    s.bet = 0;
    s.acted = false;
  }
  p.currentBet = 0;
  p.minRaise = p.bb;
  if (p.street === 'river') return showdown(p, ctx);
  p.deck.pop(); // сжигаем карту — как в казино
  if (p.street === 'preflop') {
    p.board.push(p.deck.pop()!, p.deck.pop()!, p.deck.pop()!);
    p.street = 'flop';
  } else if (p.street === 'flop') {
    p.board.push(p.deck.pop()!);
    p.street = 'turn';
  } else {
    p.board.push(p.deck.pop()!);
    p.street = 'river';
  }
  // Очередь не сбрасывается: новую улицу начинает следующий по часовой после того, кто ходил последним.
  // Так ход всегда идёт по кругу без скачков (в казино каждую улицу начинают слева от дилера — за столом это путает).
  const first = p.open ? '' : nextActor(p, p.last && p.seats[p.last.uid] ? p.last.uid : p.dealer);
  if (first) setTurn(p, first, ctx);
  else runout(p, ctx);
}

/**
 * Шансы на победу (0..1) у тех, кто дошёл до открытых карт: доля досок, где игрок выигрывает (ничья делится).
 * Осталось 1–2 карты — перебираем все варианты, больше — 1500 случайных досок (точность ±2%).
 */
export function equity(p: PokerState, rnd = Math.random): Record<string, number> {
  const live = contending(p);
  const out: Record<string, number> = {};
  if (live.length < 2 || p.board.length >= 5) return out;
  const known = new Set([...p.board, ...live.flatMap((u) => p.seats[u].cards)]);
  const rest: string[] = [];
  for (const r of RANKS) for (const s of SUITS) if (!known.has(r + s)) rest.push(r + s);
  const need = 5 - p.board.length;
  const wins: Record<string, number> = Object.fromEntries(live.map((u) => [u, 0]));
  let total = 0;
  const play = (extra: string[]) => {
    const board = [...p.board, ...extra];
    let top: number[] | null = null;
    let best: string[] = [];
    for (const u of live) {
      const sc = bestHand([...p.seats[u].cards, ...board]).score;
      const c = top ? compareScores(sc, top) : 1;
      if (c > 0) {
        top = sc;
        best = [u];
      } else if (c === 0) best.push(u);
    }
    for (const u of best) wins[u] += 1 / best.length;
    total++;
  };
  if (need === 1) for (const a of rest) play([a]);
  else if (need === 2) for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) play([rest[i], rest[j]]);
  else
    for (let k = 0; k < 1500; k++) {
      const pick: string[] = [];
      const used = new Set<number>();
      while (pick.length < need) {
        const i = Math.floor(rnd() * rest.length);
        if (!used.has(i)) {
          used.add(i);
          pick.push(rest[i]);
        }
      }
      play(pick);
    }
  for (const u of live) out[u] = wins[u] / total;
  return out;
}

export function showdown(p: PokerState, ctx: TickContext) {
  p.street = 'showdown';
  p.toAct = '';
  p.open = true;
  const live = contending(p);
  const hands: Record<string, ReturnType<typeof bestHand>> = {};
  for (const uid of live) hands[uid] = bestHand([...p.seats[uid].cards, ...p.board]);
  // Раздельные банки: олл-ин на меньшую сумму может выиграть только то, во что сам вложился.
  // Каждый слой банка (до очередного олл-ина) разыгрывают те, кто вложил не меньше этого слоя.
  const fromDealer = [...p.order.slice(p.order.indexOf(p.dealer) + 1), ...p.order.slice(0, p.order.indexOf(p.dealer) + 1)];
  const levels = [...new Set(live.map((u) => p.seats[u].total))].filter((v) => v > 0).sort((a, b) => a - b);
  const pots: { amount: number; winners: string[]; back?: boolean }[] = [];
  let prev = 0;
  levels.forEach((level, i) => {
    // Последний слой забирает и то, что сбросившие вложили сверх всех живых.
    const cap = i === levels.length - 1 ? Infinity : level;
    const amount = p.order.reduce((sum, uid) => sum + Math.max(0, Math.min(p.seats[uid].total, cap) - prev), 0);
    prev = level;
    if (amount <= 0) return;
    const eligible = live.filter((u) => p.seats[u].total >= level);
    let top: number[] | null = null;
    let winners: string[] = [];
    for (const uid of eligible) {
      const c = top ? compareScores(hands[uid].score, top) : 1;
      if (c > 0) {
        top = hands[uid].score;
        winners = [uid];
      } else if (c === 0) winners.push(uid);
    }
    winners.sort((a, b) => fromDealer.indexOf(a) - fromDealer.indexOf(b));
    const last = pots[pots.length - 1];
    // Тот же победитель и в следующем слое — для показа это один банк.
    if (last && last.winners.join() === winners.join()) last.amount += amount;
    else pots.push({ amount, winners, ...(eligible.length === 1 ? { back: true } : {}) });
  });
  const won: Record<string, number> = {};
  for (const pot of pots) {
    // Лишняя фишка при делёжке — первым от дилера по часовой.
    const share = Math.floor(pot.amount / pot.winners.length);
    let rest = pot.amount - share * pot.winners.length;
    for (const uid of pot.winners) {
      const extra = rest > 0 ? 1 : 0;
      rest -= extra;
      won[uid] = (won[uid] ?? 0) + share + extra;
    }
  }
  for (const [uid, amount] of Object.entries(won)) {
    const s = p.seats[uid];
    s.stack += amount;
    // Возврат неуравненной ставки — не выигрыш.
    const real = pots.filter((x) => !x.back && x.winners.includes(uid)).length;
    if (real) {
      s.won = (s.won ?? 0) + 1;
      s.bestPot = Math.max(s.bestPot ?? 0, amount);
    }
  }
  for (const uid of p.order) {
    p.seats[uid].bet = 0;
    p.seats[uid].total = 0; // банк разыгран
  }
  p.result = {
    // Первым — победитель основного банка (его комбинацию подсвечиваем на столе).
    wins: Object.entries(won)
      .sort(([a], [b]) => (pots[0]?.winners.includes(b) ? 1 : 0) - (pots[0]?.winners.includes(a) ? 1 : 0))
      .map(([uid, amount]) => ({ uid, amount, hand: hands[uid].name, best: hands[uid].best })),
    ...(pots.length > 1 ? { pots } : {}),
    shown: live,
    hands: Object.fromEntries(live.map((uid) => [uid, hands[uid].name])),
    ready: [],
  };
  p.deadline = ctx.now + ms(ctx, READY_WAIT_MS);
}

function winByFold(p: PokerState, uid: string, ctx: TickContext) {
  const amount = potTotal(p);
  const w = p.seats[uid];
  w.stack += amount;
  w.won = (w.won ?? 0) + 1;
  w.bestPot = Math.max(w.bestPot ?? 0, amount);
  for (const u of p.order) {
    p.seats[u].bet = 0;
    p.seats[u].total = 0; // банк разыгран
  }
  p.toAct = '';
  p.result = { wins: [{ uid, amount, hand: '', best: [] }], shown: [], hands: {}, ready: [] };
  p.deadline = ctx.now + ms(ctx, READY_WAIT_MS);
}

/** Применить ход игрока. Неправильный ход превращается в ближайший допустимый. */
export function applyAction(p: PokerState, uid: string, act: Pick<PokerAct, 'type' | 'to'>, ctx: TickContext) {
  const s = p.seats[uid];
  const toCall = p.currentBet - s.bet;
  let type = act.type;
  if (type === 'check' && toCall > 0) type = 'fold';
  if (type === 'call' && toCall <= 0) type = 'check';
  let text = '';
  const wasAllIn = s.allIn;

  if (type === 'fold') {
    s.folded = true;
    s.folds = (s.folds ?? 0) + 1;
    text = 'пас';
  } else if (type === 'check') {
    text = 'чек';
  } else if (type === 'call') {
    put(s, toCall);
    text = s.allIn ? `олл-ин ${s.bet}` : `колл ${s.bet}`;
  } else {
    const maxTo = s.bet + s.stack;
    let to = type === 'allin' ? maxTo : Math.floor(act.to ?? 0);
    to = Math.max(to, p.currentBet + p.minRaise);
    to = Math.min(to, maxTo);
    if (to <= p.currentBet) {
      // Фишек хватает только на колл (или меньше).
      put(s, toCall);
      text = s.allIn ? `олл-ин ${s.bet}` : `колл ${s.bet}`;
    } else {
      const wasBet = p.currentBet;
      const raise = to - p.currentBet;
      put(s, to - s.bet);
      if (raise >= p.minRaise) p.minRaise = raise;
      p.currentBet = to;
      // Повышение — остальные снова решают.
      for (const u of p.order) if (u !== uid && p.seats[u]) p.seats[u].acted = false;
      text = s.allIn ? `олл-ин ${to}` : wasBet > 0 ? `рейз до ${to}` : `ставка ${to}`;
    }
  }
  s.acted = true;
  if (s.allIn && !wasAllIn) s.allins = (s.allins ?? 0) + 1;
  p.last = { uid, text };

  const live = contending(p);
  if (live.length === 1) return winByFold(p, live[0], ctx);
  const next = nextActor(p, uid);
  if (next) setTurn(p, next, ctx);
  // Все в олл-ине, а стол ещё не весь: сначала открываем карты и показываем шансы, потом докладываем.
  else if (!p.open && p.board.length < 5 && live.filter((u) => !p.seats[u].allIn && p.seats[u].stack > 0).length <= 1) runout(p, ctx);
  else endStreet(p, ctx);
}

/** Один «тик» ведущего. */
export function pokerTick(input: PokerState, ctx: TickContext): TickResult {
  const p: PokerState = structuredClone(input);
  let changed = false;
  const clear: string[] = [];

  // «Готов к следующей раздаче».
  for (const [uid, act] of Object.entries(ctx.acts)) {
    if (act?.type !== 'ready') continue;
    clear.push(uid);
    if (p.result && act.seq === p.hand && !p.result.ready.includes(uid)) {
      p.result.ready.push(uid);
      changed = true;
    }
  }

  // Ребаи — в любой момент, когда можно.
  for (const [uid, act] of Object.entries(ctx.acts)) {
    if (act?.type !== 'rebuy') continue;
    clear.push(uid);
    if (canRebuy(p, uid, ctx.now, ctx.speed)) {
      p.seats[uid].stack += START_STACK;
      p.seats[uid].rebuys += 1;
      p.last = { uid, text: `ребай +${START_STACK}` };
      changed = true;
    }
  }

  if (p.over) return { state: changed ? p : null, clear: clearStale(p, ctx, clear) };

  if (p.waiting) {
    // Ждём игроков: пробуем раздать, если что-то поменялось.
    const before = JSON.stringify(p);
    startHand(p, ctx);
    if (JSON.stringify(p) !== before) changed = true;
  } else if (p.result || (!p.toAct && p.hand === 0)) {
    if (ctx.now >= p.deadline || (p.result && allReady(p, ctx))) {
      startHand(p, ctx);
      changed = true;
    }
  } else if (!p.toAct) {
    if (ctx.now >= p.deadline) {
      endStreet(p, ctx);
      changed = true;
    }
  } else {
    const uid = p.toAct;
    const act = ctx.acts[uid];
    if (act && act.type !== 'rebuy' && act.type !== 'ready' && act.seq === p.seq) {
      applyAction(p, uid, act, ctx);
      clear.push(uid);
      changed = true;
    } else if (!p.seats[uid] || !ctx.players.includes(uid) || p.deadline < 0 || (p.deadline > 0 && ctx.now >= p.deadline)) {
      // Время вышло, нажали «Дальше» (deadline < 0) или игрок ушёл: чек, если можно, иначе пас.
      const gone = !ctx.players.includes(uid);
      if (!p.seats[uid]) p.toAct = '';
      else applyAction(p, uid, { type: gone || p.currentBet > p.seats[uid].bet ? 'fold' : 'check' }, ctx);
      changed = true;
    }
  }
  return { state: changed ? p : null, clear: clearStale(p, ctx, clear) };
}

/** Кого ждём перед следующей раздачей: всех на связи, у кого есть фишки. */
export function readyNeeded(p: PokerState, online: string[], players: string[]): string[] {
  return p.order.filter((u) => players.includes(u) && online.includes(u) && (p.seats[u]?.stack ?? 0) > 0);
}

function allReady(p: PokerState, ctx: TickContext): boolean {
  const ready = p.result?.ready ?? [];
  return readyNeeded(p, ctx.online, ctx.players).every((u) => ready.includes(u));
}

/** Убираем устаревшие нажатия, чтобы они не сработали в следующем ходе. */
function clearStale(p: PokerState, ctx: TickContext, clear: string[]): string[] {
  for (const [uid, act] of Object.entries(ctx.acts)) {
    if (!act || clear.includes(uid)) continue;
    if (act.type === 'rebuy' || act.type === 'ready') continue;
    if (act.seq !== p.seq || uid !== p.toAct) clear.push(uid);
  }
  return clear;
}

/** Закончить игру досрочно (кнопка на ТВ). */
export function finishPoker(input: PokerState): PokerState {
  const p: PokerState = structuredClone(input);
  // Деньги на кону возвращаем владельцам.
  if (!p.result) for (const uid of p.order) p.seats[uid].stack += p.seats[uid].total;
  for (const uid of p.order) {
    p.seats[uid].total = 0;
    p.seats[uid].bet = 0;
  }
  p.over = true;
  p.toAct = '';
  p.deadline = 0;
  return p;
}

/** Места: живые по фишкам, потом вылетевшие с конца. */
export function pokerStandings(p: PokerState): { uid: string; stack: number; rebuys: number; place: number }[] {
  const alive = p.order.filter((u) => !p.out.includes(u)).sort((a, b) => p.seats[b].stack - p.seats[a].stack);
  const gone = [...p.out].reverse().filter((u) => p.seats[u]);
  return [...alive, ...gone].map((uid, i) => ({ uid, stack: p.seats[uid].stack, rebuys: p.seats[uid].rebuys, place: i + 1 }));
}

// ——— Для экрана ———

export const SUIT_SYMBOL: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
export const RANK_LABEL: Record<string, string> = { T: '10' };
export const isRed = (card: string) => card[1] === 'h' || card[1] === 'd';

export interface PokerAward {
  emoji: string;
  title: string;
  /** Подпись: за что. */
  why: string;
  uids: string[];
}

/** Номинации в конце покера. У каждой — лучшие по своему показателю (ничья — все). */
export function pokerAwards(p: PokerState): PokerAward[] {
  const ids = p.order.filter((u) => p.seats[u]);
  const pick = (score: (u: string) => number, min: number) => {
    const best = Math.max(...ids.map(score));
    if (!(best >= min)) return { best: 0, uids: [] as string[] };
    return { best, uids: ids.filter((u) => score(u) === best) };
  };
  const out: PokerAward[] = [];
  const add = (emoji: string, title: string, r: { best: number; uids: string[] }, why: (n: number) => string) => {
    if (r.uids.length && r.uids.length < ids.length) out.push({ emoji, title, why: why(r.best), uids: r.uids });
  };
  const s = (u: string) => p.seats[u];
  add('💰', 'Банк вечера', pick((u) => s(u).bestPot ?? 0, 1), (n) => `самый большой выигранный банк — ${n.toLocaleString('ru-RU')}`);
  add('🎰', 'Самый рисковый', pick((u) => s(u).allins ?? 0, 1), (n) => `олл-ин ${n} ${plural(n, 'раз', 'раза', 'раз')}`);
  add('🍀', 'Везунчик', pick((u) => s(u).won ?? 0, 1), (n) => `выиграл(а) ${n} ${plural(n, 'раздачу', 'раздачи', 'раздач')}`);
  add('🗿', 'Камень', pick((u) => ((s(u).dealt ?? 0) >= 3 ? (s(u).folds ?? 0) / (s(u).dealt ?? 1) : 0), 0.01), (n) => `сбрасывал(а) ${Math.round(n * 100)}% раздач`);
  add('🔥', 'Феникс', pick((u) => s(u).rebuys, 1), (n) => `${n} ${plural(n, 'ребай', 'ребая', 'ребаев')} — и снова в игре`);
  return out;
}

function plural(n: number, one: string, few: string, many: string): string {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
}
