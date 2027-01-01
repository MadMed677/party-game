// Демо-экраны с выдуманными данными — для выбора и проверки оформления без настоящей игры.
// Адреса: #/demo/poker, #/demo/poker-result, #/demo/phone-poker, #/demo/lobby, #/demo/answer, #/demo/duel, #/demo/scores, #/demo/end, #/demo/phone-vote, #/demo/phone-answer, #/demo/phone-scores
import { useEffect, useState } from 'react';
import { CHARACTERS, Character } from '../characters';
import { serverNow } from '../firebase';
import { Avatar, Timer } from '../components';
import { AnswerPhase, DuelView, End, Lobby, Scores, TvFooter } from './Tv';
import { PhoneAnswer, PhoneScores, PhoneVote } from './Player';
import { PokerPhone, PokerTv } from './Poker';
import { applyAction, newPoker, pokerTick, type PokerState, type TickContext } from '../poker';
import type { Player, Room } from '../types';

const ALL: [string, Player][] = [
  ['u1', { name: 'Паша', avatar: '🎅', joinedAt: 1 }],
  ['u2', { name: 'Ксюша', avatar: '⛄', joinedAt: 2 }],
  ['u3', { name: 'Артём', avatar: '🎄', joinedAt: 3 }],
  ['u4', { name: 'Рита', avatar: '🤶', joinedAt: 4 }],
  ['u5', { name: 'Денис', avatar: '🐲', joinedAt: 5 }],
  ['u6', { name: 'Алина', avatar: '🍊', joinedAt: 6 }],
  ['u7', { name: 'Лёша', avatar: '🦌', joinedAt: 7 }],
  ['u8', { name: 'Маша', avatar: '🥗', joinedAt: 8 }],
  ['u9', { name: 'Оля', avatar: '🐰', joinedAt: 9 }],
  ['u10', { name: 'Ваня', avatar: '🥂', joinedAt: 10 }],
  ['u11', { name: 'Катя', avatar: '🐭', joinedAt: 11 }],
  ['u12', { name: 'Дима', avatar: '🎁', joinedAt: 12 }],
];
/** ?n=5 в адресе (до #) — сколько игроков в демо, по умолчанию 6. */
const P = ALL.slice(0, Math.min(12, Math.max(2, Number(new URLSearchParams(location.search).get('n')) || 6)));

function fixture(screen: string, deadline: number): Room {
  const players = Object.fromEntries(P);
  const presence = Object.fromEntries(P.map(([u]) => [u, true]));
  const phase = screen.includes('answer') ? 'answer' : screen.includes('vote') ? 'vote' : screen.includes('scores') ? 'scores' : screen === 'end' ? 'end' : screen === 'duel' ? 'reveal' : 'lobby';
  return {
    host: 'tv',
    createdAt: 0,
    players,
    presence,
    scores: { u1: 4250, u2: 3100, u3: 2750, u4: 2000, u5: 1250, u6: 500 },
    state: { phase, round: 1, rk: 'r1', deadline: phase === 'lobby' || phase === 'end' || phase === 'reveal' ? 0 : deadline, duel: 1, pid: 'p0', game: 1 },
    rounds: {
      r1: {
        prompts: {
          p0: { text: 'Что на самом деле лежит в мешке у Деда Мороза', a: 'u1', b: 'u2' },
          p1: { text: 'Худший подарок от Деда Мороза', a: 'u2', b: 'u3' },
          p2: { text: 'Последние слова мандарина', a: 'u3', b: 'u4' },
          p3: { text: 'Чем пахнет 1 января', a: 'u4', b: 'u5' },
          p4: { text: 'Секретное желание холодца', a: 'u5', b: 'u6' },
          p5: { text: 'Что говорит ёлка, когда её выносят на помойку', a: 'u6', b: 'u1' },
        },
        order: ['p1', 'p0', 'p2', 'p3', 'p4', 'p5'],
        authors: P.map(([u]) => u),
        answers: {
          p0: { u1: { text: 'Бывшие, которых он обещал вернуть' }, u2: { text: 'Тазик оливье на чёрный день' } },
          p1: { u2: { text: 'Абонемент в спортзал' } },
          p2: { u3: { text: '«Скажите маме, что я был сладким»' } },
          p5: { u6: { text: 'Я вам ещё припомню' } },
        },
        votes: { p0: { u3: 'u1', u4: 'u1', u5: 'u1', u6: 'u1' } },
        results: { p0: { votesA: 4, votesB: 0, pointsA: 1250, pointsB: 0, bonus: 'a' } },
      },
    },
  };
}

/** Стол покера в середине раздачи (flop) или на вскрытии. */
function pokerFixture(showdown: boolean): PokerState {
  const ids = P.map(([u]) => u);
  const now = serverNow();
  const ctx = (acts = {}): TickContext => ({ now, speed: 1, players: ids, active: ids, online: ids, acts });
  let p = newPoker(ids, now - 7 * 60_000);
  p.order = ids;
  [1350, 820, 1000, 2100, 430, 1300].forEach((v, i) => ids[i] && (p.seats[ids[i]].stack = v));
  if (p.seats.u5) p.seats.u5.rebuys = 1;
  p = pokerTick(p, ctx()).state!;
  const step = (type: 'fold' | 'check' | 'call' | 'raise', to?: number) => applyAction(p, p.toAct, { type, to }, ctx());
  step('raise', 100);
  step('call');
  step('fold');
  while (p.street === 'preflop' && p.toAct) step('call');
  if (!showdown) {
    step('check');
    step('raise', 150);
    return p;
  }
  while (!p.result && p.toAct) step(p.currentBet > p.seats[p.toAct].bet ? 'call' : 'check');
  return p;
}

/** Живой стол: на флопе все по очереди идут ва-банк, стол докладывается, банк уезжает к победителю. */
function useAllinDemo(enabled: boolean): PokerState | undefined {
  const [p, setP] = useState<PokerState | undefined>(() => (enabled ? pokerFixture(false) : undefined));
  useEffect(() => {
    if (!enabled) return;
    const ids = P.map(([u]) => u);
    const id = setInterval(() => {
      setP((cur) => {
        if (!cur) return cur;
        const now = serverNow();
        const ctx: TickContext = { now, speed: 1, players: ids, active: ids, online: ids, acts: {} };
        const next = structuredClone(cur);
        if (next.toAct) {
          const s = next.seats[next.toAct];
          const type = next.currentBet > s.bet + s.stack || next.currentBet === 0 || ids.indexOf(next.toAct) % 3 !== 2 ? 'raise' : 'fold';
          applyAction(next, next.toAct, type === 'raise' ? { type: 'raise', to: s.bet + s.stack } : { type: 'fold' }, ctx);
          return next;
        }
        if (next.result) return cur;
        return pokerTick(next, ctx).state ?? cur;
      });
    }, 1300);
    return () => clearInterval(id);
  }, [enabled]);
  return p;
}

function PhoneFrame({ room, uid, children }: { room: Room; uid: string; children: React.ReactNode }) {
  const me = room.players![uid];
  return (
    <div className="screen phone">
      <header className="phone-header">
        <Avatar player={me} />
        <span className="phone-name">{me.name}</span>
        <span className="spacer" />
        <span className="phone-score">{room.scores?.[uid]} оч.</span>
        {room.state.deadline > 0 && <Timer deadline={room.state.deadline} />}
      </header>
      <main className="phone-main">{children}</main>
    </div>
  );
}

export default function Demo({ screen }: { screen: string }) {
  const [deadline] = useState(() => serverNow() + 47_500);
  const [fixed] = useState(() => (screen.includes('poker') && screen !== 'poker-allin' ? pokerFixture(screen.endsWith('poker-result')) : undefined));
  const live = useAllinDemo(screen === 'poker-allin');
  const poker = live ?? fixed;
  const room = fixture(screen, deadline);
  const noop = () => {};
  if (poker) {
    room.poker = poker;
    room.state = { ...room.state, phase: 'poker', deadline: poker.deadline };
  }
  if (screen === 'bodies')
    return (
      <div className="screen" style={{ display: 'flex', flexWrap: 'wrap', gap: 16, padding: 16 }}>
        {CHARACTERS.map((c) => (
          <div key={c.id} style={{ width: 150, textAlign: 'center' }}>
            <Character c={c} />
            <small>{c.title}</small>
          </div>
        ))}
      </div>
    );
  switch (screen) {
    case 'phone-poker-result':
      return (
        <PhoneFrame room={room} uid={poker!.result!.shown[0]}>
          <PokerPhone room={room} code="4821" uid={poker!.result!.shown[0]} />
        </PhoneFrame>
      );
    case 'phone-poker':
      return (
        <PhoneFrame room={room} uid={poker!.toAct}>
          <PokerPhone room={room} code="4821" uid={poker!.toAct} />
        </PhoneFrame>
      );
    case 'phone-vote':
      return (
        <PhoneFrame room={room} uid="u3">
          <PhoneVote room={room} code="4821" uid="u3" />
        </PhoneFrame>
      );
    case 'phone-answer':
      return (
        <PhoneFrame room={room} uid="u4">
          <PhoneAnswer room={room} code="4821" uid="u4" />
        </PhoneFrame>
      );
    case 'phone-scores':
      return (
        <PhoneFrame room={room} uid="u3">
          <PhoneScores room={room} code="4821" uid="u3" />
        </PhoneFrame>
      );
  }
  return (
    <div className="screen tv">
      {screen === 'lobby' && <Lobby room={room} code="4821" onStart={noop} />}
      {screen.startsWith('poker') && <PokerTv room={room} onEnd={noop} onAgain={noop} />}
      {screen === 'answer' && <AnswerPhase room={room} />}
      {screen === 'duel' && <DuelView room={room} reveal />}
      {screen === 'scores' && <Scores room={room} />}
      {screen === 'end' && <End room={room} onAgain={noop} />}
      <TvFooter room={room} code="4821" onSkip={noop} />
    </div>
  );
}
