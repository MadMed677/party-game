import { useEffect, useMemo, useRef, useState } from 'react';
import { ref, serverTimestamp, set } from 'firebase/database';
import { db, errorText, serverNow } from '../firebase';
import { dealerSays, type VoiceEvent } from '../voice';
import { secondsLeft, useNow } from '../hooks';
import { playerIds, vipId } from '../game';
import {
  BLINDS,
  LEVEL_MS,
  REBUY_LEVELS,
  RANK_LABEL,
  SUIT_SYMBOL,
  START_STACK,
  canRebuy,
  rebuyOpen,
  HAND_NAMES,
  bestHand,
  equity,
  readyNeeded,
  isRed,
  normalizePoker,
  pokerStandings,
  pokerAwards,
  potTotal,
  type ActType,
  type PokerState,
} from '../poker';
import { sfx } from '../sound';
import { PlayerChip } from '../components';
import { Character, characterOf } from '../characters';
import { HelpButtons } from './PokerHelp';
import type { Room } from '../types';

// ——— Карты ———

export function PlayingCard({ card, back, size = 'md', dim, hl, flip }: { card?: string; back?: boolean; size?: 'xs' | 'sm' | 'md' | 'lg'; dim?: boolean; hl?: boolean; flip?: number }) {
  if (back || !card) return <span className={`pcard back ${size}`} />;
  const rank = RANK_LABEL[card[0]] ?? card[0];
  // Туз в выигрышной комбинации — вонючий.
  const stink = hl && card[0] === 'A';
  return (
    <span
      className={`pcard ${size}${isRed(card) ? ' red' : ''}${dim ? ' dim' : ''}${hl ? ' hl' : ''}${stink ? ' stink' : ''}${flip !== undefined ? ' flip' : ''}`}
      style={flip ? { animationDelay: `${flip}s` } : undefined}
    >
      <b>{rank}</b>
      <i>{SUIT_SYMBOL[card[1]]}</i>
      {stink && (
        <span className="stink-waves" aria-hidden="true">
          <s><svg viewBox="0 0 12 40"><path d="M6 40 Q0 35 6 30 T6 20 T6 10 T6 0" /></svg></s>
          <s><svg viewBox="0 0 12 40"><path d="M6 40 Q0 35 6 30 T6 20 T6 10 T6 0" /></svg></s>
          <s><svg viewBox="0 0 12 40"><path d="M6 40 Q0 35 6 30 T6 20 T6 10 T6 0" /></svg></s>
        </span>
      )}
    </span>
  );
}

function Board({ p, size = 'lg', best, flip }: { p: PokerState; size?: 'sm' | 'md' | 'lg'; best?: string[]; flip?: boolean }) {
  return (
    <div className="board">
      {Array.from({ length: 5 }, (_, i) =>
        p.board[i] ? (
          <PlayingCard
            key={i}
            card={p.board[i]}
            size={size}
            hl={!!best?.includes(p.board[i])}
            dim={!!best && !best.includes(p.board[i])}
            flip={flip ? (i < 3 ? i * 0.22 : 0) : undefined}
          />
        ) : (
          <span key={i} className={`pcard slot ${size}`} />
        ),
      )}
    </div>
  );
}

const fmt = (n: number) => n.toLocaleString('ru-RU');
const STREET_NAMES: Record<string, string> = { flop: '🃏 Флоп!', turn: '🃏 Тёрн!', river: '🃏 Ривер!' };
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function useClock(room: Room, p: PokerState) {
  const now = useNow(500);
  const speed = room.speed ?? 1;
  const levelMs = LEVEL_MS * speed;
  const elapsed = now - p.startedAt;
  const nextLevel = p.level + 1 < BLINDS.length ? levelMs * (Math.floor(elapsed / levelMs) + 1) - elapsed : 0;
  const rebuyLeft = REBUY_LEVELS * levelMs - elapsed;
  return { now, speed, nextLevel, rebuyLeft };
}

// ——— ТВ ———

export function PokerTv({ room, onEnd, onAgain }: { room: Room; onEnd: () => void; onAgain: () => void }) {
  const p = normalizePoker(room.poker);
  usePokerSounds(p);
  useDealerVoice(room, p);
  if (!p) return null;
  if (p.over) return <PokerEnd room={room} p={p} onAgain={onAgain} />;
  return <PokerTable room={room} p={p} onEnd={onEnd} />;
}

// Чем выше в списке, тем важнее: из нескольких событий сразу дилер говорит про главное.
const PRIORITY: VoiceEvent[] = ['over', 'rebuyclosed', 'monster', 'allin', 'bust', 'showdown', 'rebuy', 'blinds', 'timeout', 'winfold', 'raise', 'river', 'turn', 'flop', 'fold', 'start', 'deal'];

/** Дилер комментирует события за столом. */
function useDealerVoice(room: Room, p: PokerState | null) {
  const prev = useRef<PokerState | null>(null);
  const wasOpen = useRef<boolean | null>(null);
  useEffect(() => {
    const was = prev.current;
    prev.current = p;
    if (!p) return;
    const ev = new Set<VoiceEvent>();
    const now = serverNow();
    const open = rebuyOpen(p, now, room.speed ?? 1);
    if (wasOpen.current === true && !open) ev.add('rebuyclosed');
    wasOpen.current = open;
    if (!was) {
      if (p.hand <= 1 && !p.over && !p.result) ev.add('start');
    } else {
      if (p.over && !was.over) ev.add('over');
      if (p.hand > was.hand) ev.add('deal');
      if (p.level > was.level && p.hand > was.hand) ev.add('blinds');
      if (p.out.length > was.out.length) ev.add('bust');
      if (p.street !== was.street && p.hand === was.hand) {
        if (p.street === 'flop' || p.street === 'turn' || p.street === 'river') ev.add(p.street);
      }
      if (p.result && !was.result) {
        const cats = p.result.wins.map((w) => HAND_NAMES.indexOf(w.hand));
        if (Math.max(...cats) >= HAND_NAMES.indexOf('Фулл-хаус')) ev.add('monster');
        else if (cats.some((c) => c >= 0)) ev.add('showdown');
        else ev.add('winfold');
      }
      const last = p.last;
      if (last && (last.uid !== was.last?.uid || last.text !== was.last?.text || p.seq !== was.seq)) {
        if (last.text.startsWith('ребай')) ev.add('rebuy');
        else if (last.text.startsWith('олл-ин')) ev.add('allin');
        else if (/^(рейз|ставка)/.test(last.text)) ev.add('raise');
        else if (was.toAct === last.uid && was.deadline > 0 && now >= was.deadline - 300) ev.add('timeout');
        else if (last.text === 'пас') ev.add('fold');
      }
    }
    const top = PRIORITY.find((e) => ev.has(e));
    if (top) dealerSays(top);
  });
}

function usePokerSounds(p: PokerState | null) {
  const key = p ? `${p.hand}:${p.street}:${p.result ? 'r' : ''}:${p.over}` : '';
  const prev = useRef('');
  const now = useNow(1000);
  useEffect(() => {
    if (!p || prev.current === key) return;
    const first = prev.current === '';
    prev.current = key;
    if (first) return;
    if (p.over) sfx.win();
    else if (p.result) p.result.wins.some((w) => w.hand) ? sfx.reveal() : sfx.join();
    else if (p.street === 'flop') sfx.cards(3);
    else if (p.street === 'turn' || p.street === 'river') sfx.cards(1);
    else sfx.phase();
  }, [key, p]);
  // Смена хода — отдельный звук (если в тот же момент не открылись карты).
  const turnKey = p && !p.result ? `${p.hand}:${p.toAct}` : '';
  const prevTurn = useRef('');
  const prevStreet = useRef('');
  useEffect(() => {
    const streetKey = p ? `${p.hand}:${p.street}` : '';
    const streetChanged = streetKey !== prevStreet.current;
    prevStreet.current = streetKey;
    if (!turnKey || turnKey === prevTurn.current) return;
    const first = prevTurn.current === '';
    prevTurn.current = turnKey;
    if (first || !p?.toAct) return;
    if (streetChanged) setTimeout(sfx.turn, 1100);
    else sfx.turn();
  }, [turnKey, p]);
  const left = p?.toAct ? secondsLeft(p.deadline, now) : 0;
  useEffect(() => {
    if (left > 0 && left <= 5) sfx.tick();
  }, [left]);
}

// ——— Летающие фишки ———

interface Flight {
  id: number;
  from: [number, number];
  to: [number, number];
  amount: number;
  delay: number;
}

/** Фишки летят от игрока в банк, когда он ставит, и из банка к победителю. Координаты — проценты стола. */
function useChipFlights(p: PokerState, pos: Record<string, [number, number]>, potAt: () => [number, number]) {
  const [flights, setFlights] = useState<Flight[]>([]);
  const prev = useRef<{ hand: number; totals: Record<string, number>; result: boolean } | null>(null);
  const nextId = useRef(1);
  useEffect(() => {
    const totals = Object.fromEntries(p.order.map((u) => [u, p.seats[u]?.total ?? 0]));
    const was = prev.current;
    prev.current = { hand: p.hand, totals, result: !!p.result };
    if (!was) return;
    const add: Flight[] = [];
    const pot = potAt();
    if (was.hand === p.hand) {
      for (const u of p.order) {
        const diff = (totals[u] ?? 0) - (was.totals[u] ?? 0);
        if (diff > 0 && pos[u]) add.push({ id: nextId.current++, from: pos[u], to: pot, amount: diff, delay: 0 });
      }
    }
    if (p.result && !was.result) {
      for (const w of p.result.wins) if (pos[w.uid] && w.amount > 0) add.push({ id: nextId.current++, from: pot, to: pos[w.uid], amount: w.amount, delay: 700 });
    }
    if (!add.length) return;
    setFlights((f) => [...f, ...add]);
    add.forEach((f) => setTimeout(() => sfx.chips(f.delay ? 6 : 3), f.delay));
  }, [p, pos, potAt]);
  const done = (id: number) => setFlights((f) => f.filter((x) => x.id !== id));
  return { flights, done };
}

// ——— Реакции с телефонов ———

export const REACTIONS = ['😂', '😱', '🤡', '🔥', '👏', '😭', '💩', '🙈'];

/** Новые реакции из pokerReact: каждая живёт 2,6 секунды над местом игрока. */
function useReactions(room: Room) {
  const [list, setList] = useState<{ id: number; uid: string; e: string; dx: number }[]>([]);
  const seen = useRef<Record<string, number> | null>(null);
  const nextId = useRef(1);
  const data = room.pokerReact;
  useEffect(() => {
    const cur = Object.fromEntries(Object.entries(data ?? {}).map(([u, r]) => [u, r?.t ?? 0]));
    const was = seen.current;
    seen.current = cur;
    if (!was) return;
    const add = Object.entries(data ?? {})
      .filter(([u, r]) => r?.e && REACTIONS.includes(r.e) && r.t !== was[u])
      .map(([uid, r]) => ({ id: nextId.current++, uid, e: r.e, dx: Math.round(Math.random() * 6 - 3) }));
    if (!add.length) return;
    setList((l) => [...l.slice(-20), ...add]);
    const ids = add.map((a) => a.id);
    setTimeout(() => setList((l) => l.filter((x) => !ids.includes(x.id))), 2600);
  }, [data]);
  return list;
}

function ReactBar({ code, uid }: { code: string; uid: string }) {
  const [cool, setCool] = useState(false);
  function send(e: string) {
    if (cool) return;
    setCool(true);
    setTimeout(() => setCool(false), 1200);
    set(ref(db, `rooms/${code}/pokerReact/${uid}`), { e, t: serverTimestamp() }).catch(() => {});
  }
  return (
    <div className={`react-bar${cool ? ' cool' : ''}`}>
      {REACTIONS.map((e) => (
        <button key={e} type="button" onClick={() => send(e)} aria-label={`Реакция ${e}`}>
          {e}
        </button>
      ))}
    </div>
  );
}

function ChipFlight({ f, onDone }: { f: Flight; onDone: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !el.animate) return onDone(f.id);
    const a = el.animate(
      [
        { left: `${f.from[0]}%`, top: `${f.from[1]}%`, opacity: 0 },
        { opacity: 1, offset: 0.1 },
        { opacity: 1, offset: 0.85 },
        { left: `${f.to[0]}%`, top: `${f.to[1]}%`, opacity: 0 },
      ],
      { duration: 900, delay: f.delay, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'both' },
    );
    a.onfinish = () => onDone(f.id);
    return () => a.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="chip-fly">
      <span className="chip-stack">
        <i />
        <i />
        <i />
      </span>
      <b>{fmt(f.amount)}</b>
    </div>
  );
}

function PokerTable({ room, p, onEnd }: { room: Room; p: PokerState; onEnd: () => void }) {
  const { now, speed, nextLevel, rebuyLeft } = useClock(room, p);
  const seats = p.order.filter((u) => room.players?.[u]);
  const n = seats.length;
  const seatPos = (i: number): [number, number] => {
    const angle = Math.PI / 2 + (2 * Math.PI * i) / n;
    return [50 + 47 * Math.cos(angle), 50 + 48 * Math.sin(angle)];
  };
  const posKey = seats.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pos = useMemo(() => Object.fromEntries(seats.map((u, i) => [u, seatPos(i)])) as Record<string, [number, number]>, [posKey]);
  const feltRef = useRef<HTMLDivElement>(null);
  const potRef = useRef<HTMLDivElement>(null);
  const potAt = useMemo(
    () => (): [number, number] => {
      const f = feltRef.current?.getBoundingClientRect();
      const b = potRef.current?.getBoundingClientRect();
      if (!f || !b || !f.width) return [50, 55];
      return [((b.left + b.width / 2 - f.left) / f.width) * 100, ((b.top + b.height / 2 - f.top) / f.height) * 100];
    },
    [],
  );
  const { flights, done } = useChipFlights(p, pos, potAt);
  const reactions = useReactions(room);
  // У кого меньше всех фишек — у того горит 🔥 (пока за столом хотя бы двое с фишками и стеки не равны).
  const alive = seats.filter((u) => (p.seats[u]?.stack ?? 0) + (p.seats[u]?.total ?? 0) > 0);
  const chips = (u: string) => p.seats[u].stack + (p.result ? 0 : p.seats[u].total);
  const low = alive.length >= 2 ? Math.min(...alive.map(chips)) : 0;
  const burning = new Set(alive.length >= 2 && alive.some((u) => chips(u) !== low) ? alive.filter((u) => chips(u) === low) : []);
  // Шансы на победу, когда карты открыты (все в олл-ине), а стол ещё докладывается.
  const showOdds = p.open && !p.result && p.board.length < 5;
  const odds = useMemo(() => (showOdds ? equity(p) : {}), [showOdds, p.hand, p.board.join(','), p.order.map((u) => p.seats[u]?.cards.join('')).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const allinKey = p.open && !p.result ? `allin-${p.hand}` : '';
  useEffect(() => {
    if (allinKey) sfx.drum();
  }, [allinKey]);
  const winners = new Set(p.result?.wins.map((w) => w.uid));
  const topWin = p.result?.wins[0];
  const pot = p.result ? p.result.wins.reduce((s, w) => s + w.amount, 0) : potTotal(p);

  let message = '';
  if (p.waiting) message = rebuyLeft > 0 ? 'Ждём игроков: нужны хотя бы двое с фишками. Можно взять ребай!' : 'Ждём игроков…';
  else if (p.result?.pots && p.result.pots.length > 1) {
    message = p.result.pots
      .map((pot, i) => {
        const who = pot.winners.map((u) => room.players?.[u]?.name).join(' и ');
        const hand = p.result!.hands[pot.winners[0]];
        if (pot.back) return `${who}: ${fmt(pot.amount)} вернулось — никто не уравнял`;
        return `${i === 0 ? 'Основной банк' : `${i + 1}-й банк`} ${fmt(pot.amount)} — ${who}${hand ? ` (${hand})` : ''}`;
      })
      .join(' · ');
  } else if (p.result && topWin) {
    const names = p.result.wins.map((w) => room.players?.[w.uid]?.name).join(' и ');
    message = topWin.hand
      ? `${names} ${p.result.wins.length > 1 ? 'делят' : 'забирает'} ${fmt(pot)} — ${topWin.hand}!`
      : `${names} забирает ${fmt(pot)} — все сбросили`;
  } else if (p.last) message = `${room.players?.[p.last.uid]?.name}: ${p.last.text}`;

  return (
    <div className="phase poker-tv">
      <div className="poker-top">
        <span className="round-label">Раздача {p.hand || '—'}</span>
        <span>
          Блайнды <b>{fmt(p.sb)}/{fmt(p.bb)}</b>
        </span>
        {nextLevel > 0 && <span className="muted">↑ через {mmss(nextLevel)}</span>}
        <span className={rebuyLeft > 0 ? 'rebuy-open' : 'muted'}>{rebuyLeft > 0 ? `Ребаи ещё ${mmss(rebuyLeft)}` : 'Ребаи закрыты — до последнего!'}</span>
        <span className="spacer" />
        <HelpButtons />
        <button
          className="btn ghost small"
          onClick={() => {
            if (confirm('Закончить покер сейчас? Победит тот, у кого больше фишек.')) onEnd();
          }}
        >
          Закончить
        </button>
      </div>
      <div className="felt-wrap">
        <div ref={feltRef} className={`felt${n >= 11 ? ' crowded' : n >= 8 ? ' busy' : ''}`}>
          <div className="felt-center">
            <Board p={p} flip best={p.result?.wins[0]?.best.length ? p.result.wins[0].best : undefined} />
            {allinKey && (
              <div key={allinKey} className="street-banner allin-banner">
                🔥 Олл-ин!
              </div>
            )}
            {!p.result && STREET_NAMES[p.street] && (
              <div key={`${p.hand}:${p.street}`} className="street-banner">
                {STREET_NAMES[p.street]}
              </div>
            )}
            {p.result?.wins[0]?.best.some((c) => c[0] === 'A') && <div className="stinky">🤢 Вонючий туз!</div>}
            <div ref={potRef} className="pot">
              Банк <b>{fmt(pot)}</b>
            </div>
            <div key={message} className={`poker-msg${p.result ? ' big' : ''}`}>
              {message}
            </div>
            {p.result && <ReadyCount room={room} p={p} />}
          </div>
          {seats.map((uid, i) => {
            const [x, y] = seatPos(i);
            return (
              <TvSeat
                key={uid}
                room={room}
                p={p}
                uid={uid}
                now={now}
                speed={speed}
                win={winners.has(uid)}
                odds={odds[uid]}
                burning={burning.has(uid)}
                top={y < 25}
                style={{ left: `${x}%`, top: `${y}%` }}
              />
            );
          })}
          <div className="chip-layer">
            {flights.map((f) => (
              <ChipFlight key={f.id} f={f} onDone={done} />
            ))}
            {reactions.map((r) =>
              pos[r.uid] ? (
                <span key={r.id} className="react-fly" style={{ left: `${pos[r.uid][0] + r.dx}%`, top: `${pos[r.uid][1]}%` }}>
                  {r.e}
                </span>
              ) : null,
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function ReadyCount({ room, p }: { room: Room; p: PokerState }) {
  const online = playerIds(room).filter((u) => room.presence?.[u] === true);
  const need = readyNeeded(p, online, playerIds(room));
  const ready = need.filter((u) => p.result!.ready.includes(u)).length;
  return (
    <div className="ready-count">
      Готовы к следующей раздаче: <b>{ready} из {need.length}</b> — жмите «Готов» на телефонах
    </div>
  );
}

function TvSeat({ room, p, uid, now, speed, win, odds, burning, top, style }: { room: Room; p: PokerState; uid: string; now: number; speed: number; win: boolean; odds?: number; burning?: boolean; top: boolean; style: React.CSSProperties }) {
  const s = p.seats[uid];
  const player = room.players?.[uid];
  const turn = p.toAct === uid;
  const shown = (p.open || p.result?.shown.includes(uid)) && s.inHand && !s.folded;
  const best = p.result?.wins.find((w) => w.uid === uid)?.best;
  const status = !s.inHand
    ? s.stack <= 0
      ? p.out.includes(uid)
        ? 'вылетел'
        : canRebuy(p, uid, now, speed)
          ? 'нужен ребай'
          : 'без фишек'
      : 'ждёт'
    : s.folded
      ? 'пас'
      : s.allIn
        ? 'олл-ин'
        : '';
  return (
    <div className={`seat${top ? ' top' : ''}${turn ? ' turn' : ''}${win ? ' win' : ''}${!s.inHand || s.folded ? ' out' : ''}`} style={style}>
      {/* Человечек и карты — над плашкой, но не сдвигают её: место за столом задаёт сама плашка. */}
      <div className="seat-top">
        {turn && <span className="seat-think">💭 думает…</span>}
        <Character c={characterOf(player, uid)} className="seat-person" />
        {burning && (
          <span className="seat-fire" title="Меньше всех фишек — горит!" aria-label="Горит!">
            <i>🔥</i>
            <i>🔥</i>
            <i>🔥</i>
          </span>
        )}
        {s.inHand && (
          <div className={`seat-cards${shown ? ' open' : ''}`}>
            {shown ? s.cards.map((c) => <PlayingCard key={c} card={c} size="sm" hl={!!best?.includes(c)} />) : s.folded ? null : <><PlayingCard back size="sm" /><PlayingCard back size="sm" /></>}
          </div>
        )}
      </div>
      <div className="seat-box">
        <div className="seat-info">
          <span className="seat-name">{player?.name}</span>
          {odds !== undefined ? (
            <span key={Math.round(odds * 100)} className={`seat-odds${odds >= 0.5 ? ' lead' : ''}`} title="Шансы на победу">
              {Math.round(odds * 100)}%
            </span>
          ) : (
            <span className="seat-stack">{fmt(s.stack)}</span>
          )}
        </div>
        {p.dealer === uid && s.inHand && <span className="dealer">D</span>}
        {s.rebuys > 0 && <span className="rebuys" title="Ребаи">×{s.rebuys + 1}</span>}
      </div>
      <div className="seat-under">
        {p.result?.hands[uid] && <span className={`seat-hand${win ? ' win' : ''}`}>{p.result.hands[uid]}</span>}
        {p.result && p.result.ready.includes(uid) && <span className="seat-ready">✅ готов</span>}
        {status && !p.result?.hands[uid] && <span className="seat-status">{status}</span>}
        {s.bet > 0 && <span className="seat-bet">{fmt(s.bet)}</span>}
      </div>
    </div>
  );
}

function Standings({ room, p }: { room: Room; p: PokerState }) {
  return (
    <div className="scoreboard">
      {pokerStandings(p).map(({ uid, stack, rebuys, place }, i) => (
        <div key={uid} className="score-row" style={{ animationDelay: `${i * 0.12}s` }}>
          <span className="place">{place}</span>
          <Character c={characterOf(room.players?.[uid], uid)} className="standing-person" />
          <span className="score-name">{room.players?.[uid]?.name ?? '???'}</span>
          <span className="muted">{rebuys > 0 ? `ребаев: ${rebuys}` : ''}</span>
          <span className="score">{stack > 0 ? fmt(stack) : '—'}</span>
        </div>
      ))}
    </div>
  );
}

function PokerEnd({ room, p, onAgain }: { room: Room; p: PokerState; onAgain: () => void }) {
  const top = pokerStandings(p)[0];
  return (
    <div className="phase end">
      <div className="round-label">Покер окончен</div>
      <div className="winner">
        <Character c={characterOf(room.players?.[top?.uid ?? ''], top?.uid ?? '')} className="winner-person" />
        <h1>
          {room.players?.[top?.uid ?? '']?.name ?? '???'} {p.out.length >= p.order.length - 1 ? 'забирает все фишки!' : '— больше всех фишек!'} 🃏
        </h1>
      </div>
      <Awards room={room} p={p} />
      <Standings room={room} p={p} />
      <button className="btn primary big" onClick={onAgain}>
        В лобби 🔁
      </button>
    </div>
  );
}

function Awards({ room, p }: { room: Room; p: PokerState }) {
  const awards = pokerAwards(p);
  if (!awards.length) return null;
  return (
    <div className="poker-awards">
      {awards.map((a, i) => (
        <div key={a.title} className="award" style={{ animationDelay: `${0.4 + i * 0.5}s` }}>
          <div className="award-emoji">{a.emoji}</div>
          <b>{a.title}</b>
          <div className="award-who">
            {a.uids.map((u) => (
              <span key={u}>
                <Character c={characterOf(room.players?.[u], u)} className="award-person" />
                {room.players?.[u]?.name ?? '???'}
              </span>
            ))}
          </div>
          <small>{a.why}</small>
        </div>
      ))}
    </div>
  );
}

// ——— Телефон ———

const HIDE_KEY = 'poker-hide';

export function PokerPhone({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const p = normalizePoker(room.poker);
  const now = useNow(500);
  const myTurn = p?.toAct === uid;
  const [error, setError] = useState('');

  // Твой ход: звук, вибрация и вспышка; пока не походил — напоминаем каждые 8 секунд.
  useEffect(() => {
    if (!myTurn) return;
    const ping = () => {
      navigator.vibrate?.([200, 80, 200, 80, 300]);
      sfx.turn();
    };
    ping();
    const id = setInterval(ping, 8000);
    return () => clearInterval(id);
  }, [myTurn, p?.seq]);
  // Раздача кончилась, а «Готов» не нажат — напоминаем (сразу и потом каждые 15 секунд).
  const needReady = !!p?.result && !!p.seats[uid] && !p.result.ready.includes(uid) && !p.over;
  useEffect(() => {
    if (!needReady) return;
    const ping = () => {
      navigator.vibrate?.([150, 100, 150]);
      sfx.turn();
    };
    const first = setTimeout(ping, 2500);
    const id = setInterval(ping, 15000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [needReady, p?.hand]);

  if (!p) return null;
  const seat = p.seats[uid];

  async function send(type: ActType, to?: number) {
    setError('');
    try {
      const seq = type === 'ready' ? p!.hand : p!.seq;
      await set(ref(db, `rooms/${code}/pokerAct/${uid}`), to === undefined ? { type, seq } : { type, seq, to });
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (p.over) return <PhonePokerEnd room={room} p={p} code={code} uid={uid} />;
  if (!seat)
    return (
      <div className="phone-center">
        <h2>Идёт покер 🃏</h2>
        <p className="muted">Ребаи уже закрыты, так что ты пока зритель. Смотри на ТВ!</p>
      </div>
    );

  const speed = room.speed ?? 1;
  const mine = p.result?.wins.find((w) => w.uid === uid);
  const toCall = Math.max(0, p.currentBet - seat.bet);
  const pot = p.result ? p.result.wins.reduce((s, w) => s + w.amount, 0) : potTotal(p);
  const current = seat.inHand && !seat.folded ? currentHand(seat.cards, p.board) : '';

  return (
    <div className="poker-phone">
      {myTurn && <div key={`flash-${p.seq}`} className="turn-flash" aria-hidden="true" />}
      {needReady && <div key={`rflash-${p.hand}`} className="turn-flash ready" aria-hidden="true" />}
      <HelpButtons mine={current || undefined} />
      <div className="pp-stack">
        Фишки <b>{fmt(seat.stack)}</b>
        {seat.bet > 0 && <span className="muted"> · в ставке {fmt(seat.bet)}</span>}
      </div>
      {seat.inHand ? <MyCards p={p} uid={uid} /> : null}
      {current && <div className="my-hand">У тебя сейчас: <b>{current}</b></div>}
      {p.board.length > 0 && <Board p={p} size="sm" />}
      <div className="pp-pot">
        Банк {fmt(pot)} · блайнды {fmt(p.sb)}/{fmt(p.bb)}
      </div>

      {mine ? (
        <div className="note win-note">
          Ты забираешь {fmt(mine.amount)}
          {mine.hand ? ` — ${mine.hand}` : ''}! 🎉
        </div>
      ) : null}
      {p.result && <ReadyBlock room={room} p={p} uid={uid} onReady={() => send('ready')} />}

      {seat.stack <= 0 && !(seat.inHand && !seat.folded && !p.result) ? (
        canRebuy(p, uid, now, speed) ? (
          <button className="btn primary big" onClick={() => send('rebuy')}>
            Ребай +{fmt(START_STACK)} 💸
          </button>
        ) : p.out.includes(uid) ? (
          <div className="note">Ты вылетел. Болей за остальных 🍿</div>
        ) : null
      ) : myTurn ? (
        <Actions key={p.seq} p={p} uid={uid} toCall={toCall} onAct={send} />
      ) : !p.result && seat.inHand && !seat.folded ? (
        <p className="muted">{p.toAct ? `Ходит ${room.players?.[p.toAct]?.name ?? '…'}` : seat.allIn ? 'Ты в олл-ине. Держись!' : 'Раскладываем карты…'}</p>
      ) : !p.result && seat.folded ? (
        <p className="muted">Ты сбросил. Ждём конца раздачи.</p>
      ) : p.waiting ? (
        <p className="muted">Ждём хотя бы двух игроков с фишками…</p>
      ) : null}
      {error && <p className="error">{error}</p>}
      <ReactBar code={code} uid={uid} />
    </div>
  );
}

/** Текущая комбинация игрока: на префлопе — пара или старшая карта. */
function currentHand(cards: string[], board: string[]): string {
  if (cards.length < 2) return '';
  if (board.length === 0) return cards[0][0] === cards[1][0] ? 'Пара' : 'Старшая карта';
  return bestHand([...cards, ...board]).name;
}

function ReadyBlock({ room, p, uid, onReady }: { room: Room; p: PokerState; uid: string; onReady: () => void }) {
  const [pressed, setPressed] = useState(false);
  const r = p.result!;
  const online = playerIds(room).filter((u) => room.presence?.[u] === true);
  const need = readyNeeded(p, online, playerIds(room));
  const waiting = need.filter((u) => !r.ready.includes(u));
  const iAmReady = r.ready.includes(uid) || pressed;
  return (
    <div className="ready-block">
      {need.includes(uid) && !iAmReady ? (
        <button
          className="btn primary big"
          onClick={() => {
            setPressed(true);
            onReady();
          }}
        >
          Готов к следующей раздаче ✋
        </button>
      ) : (
        <p className="muted">
          {waiting.length ? `Ждём: ${waiting.map((u) => room.players?.[u]?.name).join(', ')}` : 'Раздаём…'}
        </p>
      )}
    </div>
  );
}

function MyCards({ p, uid }: { p: PokerState; uid: string }) {
  const [hide, setHide] = useState(localStorage.getItem(HIDE_KEY) === '1');
  const [peek, setPeek] = useState(false);
  const seat = p.seats[uid];
  const visible = !hide || peek;
  const best = p.result?.wins.find((w) => w.uid === uid)?.best;
  return (
    <div className="my-cards-wrap">
      <div
        className={`my-cards${seat.folded ? ' folded' : ''}`}
        onPointerDown={() => setPeek(true)}
        onPointerUp={() => setPeek(false)}
        onPointerLeave={() => setPeek(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        {seat.cards.map((c) => (
          <PlayingCard key={c} card={c} back={!visible} size="lg" hl={!!best?.includes(c)} />
        ))}
      </div>
      <button
        className="btn ghost small"
        onClick={() => {
          localStorage.setItem(HIDE_KEY, hide ? '0' : '1');
          setHide(!hide);
        }}
      >
        {hide ? '👀 Показывать карты' : '🙈 Прятать карты (смотреть — зажать)'}
      </button>
    </div>
  );
}

function Actions({ p, uid, toCall, onAct }: { p: PokerState; uid: string; toCall: number; onAct: (t: ActType, to?: number) => void }) {
  const seat = p.seats[uid];
  const maxTo = seat.bet + seat.stack;
  const minTo = Math.min(maxTo, p.currentBet + p.minRaise);
  const canRaise = maxTo > p.currentBet;
  const pot = potTotal(p);
  const [text, setText] = useState(String(minTo));
  const typed = Number(text.replace(/\D/g, '')) || 0;
  const to = Math.max(minTo, Math.min(maxTo, typed));
  const setTo = (v: number) => setText(String(v));
  const step = Math.max(1, p.bb);
  const [sent, setSent] = useState(false);
  const act = (t: ActType, x?: number) => {
    setSent(true);
    onAct(t, x);
  };
  const presets = [
    { label: 'Мин', v: minTo },
    { label: '½ банка', v: p.currentBet + Math.round((pot + toCall) / 2) },
    { label: 'Банк', v: p.currentBet + pot + toCall },
  ]
    .map((x) => ({ ...x, v: Math.max(minTo, Math.min(maxTo, x.v)) }))
    .filter((x, i, arr) => arr.findIndex((y) => y.v === x.v) === i);
  if (sent) return <p className="muted">Отправлено…</p>;
  return (
    <div className="pp-actions">
      <div className="note">Твой ход!</div>
      <div className="pp-row">
        <button className="btn big fold" onClick={() => act('fold')}>
          Пас
        </button>
        {toCall > 0 ? (
          <button className="btn big primary" onClick={() => act('call')}>
            {toCall >= seat.stack ? `Олл-ин ${fmt(seat.stack)}` : `Колл ${fmt(toCall)}`}
          </button>
        ) : (
          <button className="btn big primary" onClick={() => act('check')}>
            Чек
          </button>
        )}
      </div>
      {canRaise && toCall < seat.stack && (
        <div className="pp-raise">
          {minTo < maxTo && (
            <>
              <div className="pp-amount">
                <button className="btn" onClick={() => setTo(Math.max(minTo, to - step))} aria-label="Меньше">
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={text}
                  onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 7))}
                  onBlur={() => setTo(to)}
                  aria-label="Сумма ставки"
                />
                <button className="btn" onClick={() => setTo(Math.min(maxTo, to + step))} aria-label="Больше">
                  +
                </button>
              </div>
              {typed > 0 && typed !== to && <small className="muted">{typed < to ? `Минимум ${fmt(minTo)}` : `Максимум ${fmt(maxTo)}`}</small>}
              <div className="pp-presets">
                {presets.map((x) => (
                  <button key={x.label} className={`btn small${to === x.v ? ' selected' : ''}`} onClick={() => setTo(x.v)}>
                    {x.label}
                  </button>
                ))}
                <button className={`btn small${to === maxTo ? ' selected' : ''}`} onClick={() => setTo(maxTo)}>
                  Всё
                </button>
              </div>
            </>
          )}
          <button className="btn big raise" onClick={() => (to >= maxTo || minTo >= maxTo ? act('allin') : act('raise', to))}>
            {to >= maxTo || minTo >= maxTo ? `Олл-ин ${fmt(maxTo)}` : p.currentBet > 0 ? `Рейз до ${fmt(to)}` : `Ставка ${fmt(to)}`}
          </button>
        </div>
      )}
    </div>
  );
}

function PhonePokerEnd({ room, p, code, uid }: { room: Room; p: PokerState; code: string; uid: string }) {
  const now = useNow(1000);
  const st = pokerStandings(p);
  const me = st.find((x) => x.uid === uid);
  const isVip = vipId(room, now) === uid;
  return (
    <div className="phone-center">
      <h2>{me?.place === 1 ? 'Ты победил! 🏆' : me ? `Твоё место: ${me.place}` : 'Покер окончен'}</h2>
      <div className="status-row">
        {st.slice(0, 3).map((x) => (
          <PlayerChip key={x.uid} player={room.players?.[x.uid]} mark={['🥇', '🥈', '🥉'][x.place - 1]} />
        ))}
      </div>
      {isVip && (
        <button className="btn primary big" onClick={() => set(ref(db, `rooms/${code}/control`), { action: 'again', by: uid })}>
          В лобби 🔁
        </button>
      )}
    </div>
  );
}
