// Демо-экраны с выдуманными данными — для выбора и проверки оформления без настоящей игры.
// Адреса: #/demo/lobby, #/demo/answer, #/demo/duel, #/demo/scores, #/demo/end, #/demo/phone-vote, #/demo/phone-answer, #/demo/phone-scores
import { useState } from 'react';
import { serverNow } from '../firebase';
import { Avatar, Timer } from '../components';
import { AnswerPhase, DuelView, End, Lobby, Scores, TvFooter } from './Tv';
import { PhoneAnswer, PhoneScores, PhoneVote } from './Player';
import type { Player, Room } from '../types';

const P: [string, Player][] = [
  ['u1', { name: 'Паша', avatar: '🎅', joinedAt: 1 }],
  ['u2', { name: 'Ксюша', avatar: '⛄', joinedAt: 2 }],
  ['u3', { name: 'Артём', avatar: '🎄', joinedAt: 3 }],
  ['u4', { name: 'Рита', avatar: '🤶', joinedAt: 4 }],
  ['u5', { name: 'Денис', avatar: '🐲', joinedAt: 5 }],
  ['u6', { name: 'Алина', avatar: '🍊', joinedAt: 6 }],
];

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
  const room = fixture(screen, deadline);
  const noop = () => {};
  switch (screen) {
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
      {screen === 'answer' && <AnswerPhase room={room} />}
      {screen === 'duel' && <DuelView room={room} reveal />}
      {screen === 'scores' && <Scores room={room} />}
      {screen === 'end' && <End room={room} onAgain={noop} />}
      <TvFooter room={room} code="4821" onSkip={noop} />
    </div>
  );
}
