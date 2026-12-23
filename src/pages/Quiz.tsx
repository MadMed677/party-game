// Викторина «табло тем и стоимостей»: экран ТВ и телефон игрока.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ref, set } from 'firebase/database';
import { db, errorText, serverNow } from '../firebase';
import { useNow } from '../hooks';
import { vipId } from '../game';
import { betCap, board, cellValue, currentQuestion, finalOf, isUsed, normalizeQuiz, quizPack, quizStandings, topicById, type QuizAct, type QuizState } from '../quiz';
import { Avatar, Timer } from '../components';
import { sfx } from '../sound';
import type { Room } from '../types';

const LETTERS = ['А', 'Б', 'В', 'Г'];
const fmt = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

function useQuiz(room: Room): QuizState | null {
  return useMemo(() => normalizeQuiz(room.quiz), [room.quiz]);
}

const nameOf = (room: Room, uid: string) => room.players?.[uid]?.name ?? '???';

// ——— ТВ ———

export function QuizTv({ room, onEnd, onAgain, onPick }: { room: Room; onEnd: () => void; onAgain: () => void; onPick: (t: number, q: number) => void }) {
  const q = useQuiz(room);
  useQuizSounds(q);
  if (!q) return null;
  const pack = quizPack(q);
  if (q.stage === 'over') return <QuizEnd room={room} q={q} onAgain={onAgain} />;
  return (
    <div className="phase quiz-tv">
      <div className="quiz-top">
        <span className="round-label">
          🧠 {pack.title}
          {q.boards.length > 1 && q.stage !== 'bet' && q.stage !== 'final' && q.stage !== 'finalReveal' && ` · Раунд ${q.round + 1} из ${q.boards.length}`}
        </span>
        <span className="spacer" />
        <button className="btn ghost small" onClick={() => confirm('Закончить игру и показать итоги?') && onEnd()}>
          Закончить
        </button>
      </div>
      {q.stage === 'pick' && <TvBoard room={room} q={q} onPick={onPick} />}
      {(q.stage === 'question' || q.stage === 'reveal' || q.stage === 'final' || q.stage === 'finalReveal') && <TvQuestion room={room} q={q} />}
      {q.stage === 'roundEnd' && <TvRoundEnd q={q} />}
      {q.stage === 'bet' && <TvBets room={room} q={q} />}
      <TvScores room={room} q={q} />
    </div>
  );
}

function TvBoard({ room, q, onPick }: { room: Room; q: QuizState; onPick: (t: number, q: number) => void }) {
  const pack = quizPack(q);
  const chooser = room.players?.[q.chooser];
  return (
    <>
      <div className="quiz-msg">
        <Avatar player={chooser} /> Выбирает <b>{chooser?.name}</b>
        <Timer deadline={q.deadline} />
      </div>
      <div className="quiz-board" style={{ gridTemplateColumns: `repeat(${board(q).length}, 1fr)` }}>
        {board(q).map((col, ti) => {
          const t = topicById(pack, col.tid);
          return (
            <div key={ti} className="quiz-col">
              <div className="quiz-topic">
                <span className="quiz-topic-emoji">{t?.emoji}</span>
                {t?.title}
              </div>
              {col.qids.map((_, qi) => {
                const used = isUsed(q, ti, qi);
                return (
                  <button key={qi} className={`quiz-cell${used ? ' used' : ''}`} disabled={used} onClick={() => onPick(ti, qi)}>
                    {used ? '' : cellValue(q, qi)}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </>
  );
}

function TvQuestion({ room, q }: { room: Room; q: QuizState }) {
  const question = currentQuestion(q);
  const pack = quizPack(q);
  if (!question || !q.cell) return null;
  const final = q.cell.t < 0;
  const reveal = q.stage === 'reveal' || q.stage === 'finalReveal';
  const f = finalOf(q);
  const topic = (final ? { emoji: f.emoji, title: f.topic } : topicById(pack, board(q)[q.cell.t]?.tid ?? '')) ?? { emoji: '', title: '' };
  const answered = Object.keys(q.answers);
  const fastest = q.result?.fastest;
  return (
    <div className="quiz-question">
      <div className="quiz-q-head">
        <span className="quiz-q-topic">
          {topic.emoji} {topic.title}
        </span>
        <span className="quiz-q-value">{final ? 'ФИНАЛ' : question.value}</span>
        {!reveal && <Timer deadline={q.deadline} big />}
      </div>
      <h1 className="quiz-q-text">{question.q}</h1>
      <div className="quiz-options">
        {q.perm.map((oi, k) => {
          const who = reveal ? q.players.filter((uid) => q.answers[uid]?.c === oi) : [];
          const right = oi === question.answer;
          return (
            <div key={oi} className={`quiz-option opt-${k}${reveal ? (right ? ' right' : ' wrong') : ''}`}>
              <span className="quiz-letter">{LETTERS[k]}</span>
              <span className="quiz-option-text">{question.options[oi]}</span>
              {reveal && (
                <span className="quiz-who">
                  {who.map((uid) => (
                    <Avatar key={uid} player={room.players?.[uid]} size="sm" />
                  ))}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {!reveal && (
        <div className="quiz-answered">
          Ответили: {answered.length} из {q.players.length}
          <span className="quiz-who">
            {answered.map((uid) => (
              <Avatar key={uid} player={room.players?.[uid]} size="sm" />
            ))}
          </span>
        </div>
      )}
      {reveal && (
        <div className="quiz-fact pop">
          <p>💡 {question.fact}</p>
          {fastest && !final && (
            <p className="muted">
              ⚡ Быстрее всех — <b>{nameOf(room, fastest)}</b>, следующий вопрос выбирает он(а)
            </p>
          )}
          {!fastest && !final && <p className="muted">Никто не угадал — выбирает снова {nameOf(room, q.chooser)}</p>}
        </div>
      )}
    </div>
  );
}

function TvRoundEnd({ q }: { q: QuizState }) {
  const pack = quizPack(q);
  const next = q.boards[q.round + 1] ?? [];
  return (
    <div className="quiz-question">
      <div className="round-label">Раунд {q.round + 1} окончен</div>
      <h1 className="quiz-q-text">Раунд {q.round + 2}: цены ×{q.round + 2}!</h1>
      <p className="quiz-bet-hint">Новые темы:</p>
      <div className="quiz-next-topics">
        {next.map((c) => {
          const t = topicById(pack, c.tid);
          return (
            <span key={c.tid} className="quiz-topic small">
              {t?.emoji} {t?.title}
            </span>
          );
        })}
      </div>
      <p className="muted">Первым выбирает тот, у кого меньше всех очков.</p>
      <Timer deadline={q.deadline} big />
    </div>
  );
}

function TvBets({ room, q }: { room: Room; q: QuizState }) {
  const fin = finalOf(q);
  return (
    <div className="quiz-question">
      <div className="round-label">Финал</div>
      <h1 className="quiz-q-text">
        Тема: {fin.emoji} {fin.topic}
      </h1>
      <p className="quiz-bet-hint">Делайте ставки на телефонах! Угадал — ставка прибавится, ошибся — сгорит.</p>
      <Timer deadline={q.deadline} big />
      <div className="quiz-answered">
        Поставили: {Object.keys(q.bets).length} из {q.players.length}
        <span className="quiz-who">
          {Object.keys(q.bets).map((uid) => (
            <Avatar key={uid} player={room.players?.[uid]} size="sm" />
          ))}
        </span>
      </div>
    </div>
  );
}

function TvScores({ room, q }: { room: Room; q: QuizState }) {
  const rows = quizStandings(q);
  const reveal = (q.stage === 'reveal' || q.stage === 'finalReveal') && q.result;
  return (
    <div className="quiz-scores">
      {rows.map(({ uid, score }) => {
        const d = reveal ? (q.result!.deltas[uid] ?? 0) : 0;
        return (
          <div key={uid} className={`quiz-score${uid === q.chooser && q.stage === 'pick' ? ' chooser' : ''}`}>
            <Avatar player={room.players?.[uid]} size="sm" />
            <span className="quiz-score-name">{nameOf(room, uid)}</span>
            <b className={score < 0 ? 'neg' : ''}>{score}</b>
            {reveal && <span className={`quiz-delta ${d > 0 ? 'up' : d < 0 ? 'down' : 'zero'}`}>{fmt(d)}</span>}
            {q.stage === 'final' || q.stage === 'finalReveal' ? <small className="muted">ставка {q.bets[uid] ?? 0}</small> : null}
          </div>
        );
      })}
    </div>
  );
}

function QuizEnd({ room, q, onAgain }: { room: Room; q: QuizState; onAgain: () => void }) {
  const rows = quizStandings(q);
  const top = rows[0];
  const winners = rows.filter((r) => r.score === top?.score);
  return (
    <div className="phase end">
      <div className="round-label">Викторина окончена</div>
      <div className="winner">
        {winners.map((w) => (
          <Avatar key={w.uid} player={room.players?.[w.uid]} size="lg" />
        ))}
        <h1>
          {winners.length > 1 ? 'Ничья! Умнее всех — ' : 'Умнее всех за столом — '}
          {winners.map((w) => nameOf(room, w.uid)).join(' и ')}!
        </h1>
      </div>
      <div className="quiz-scores final">
        {rows.map(({ uid, score }, i) => (
          <div key={uid} className="quiz-score">
            <span className="quiz-place">{i + 1}</span>
            <Avatar player={room.players?.[uid]} size="sm" />
            <span className="quiz-score-name">{nameOf(room, uid)}</span>
            <b className={score < 0 ? 'neg' : ''}>{score}</b>
          </div>
        ))}
      </div>
      <button className="btn primary big" onClick={onAgain}>
        В лобби 🔁
      </button>
    </div>
  );
}

function useQuizSounds(q: QuizState | null) {
  const prev = useRef('');
  const key = q ? `${q.stage}:${q.seq}` : '';
  useEffect(() => {
    if (!q || key === prev.current) return;
    prev.current = key;
    if (q.stage === 'question' || q.stage === 'final' || q.stage === 'bet') sfx.phase();
    if (q.stage === 'reveal' || q.stage === 'finalReveal') {
      const gains = Object.values(q.result?.deltas ?? {});
      if (gains.some((d) => d > 0)) sfx.reveal();
      else sfx.sad();
    }
    if (q.stage === 'over') sfx.win();
  }, [key, q]);
  const now = useNow(1000);
  const left = q && q.deadline ? Math.ceil((q.deadline - now) / 1000) : 0;
  const ticking = q && (q.stage === 'question' || q.stage === 'final');
  useEffect(() => {
    if (ticking && left > 0 && left <= 5) sfx.tick();
  }, [left, ticking]);
}

// ——— Телефон ———

export function QuizPhone({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const q = useQuiz(room);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ seq: number; stage: string; c?: number; bet?: number } | null>(null);
  if (!q) return null;
  const mine = sent && sent.seq === q.seq && sent.stage === q.stage ? sent : null;

  async function send(act: Omit<QuizAct, 'seq'>) {
    try {
      setError('');
      setSent({ seq: q!.seq, stage: q!.stage, c: act.c, bet: act.bet });
      await set(ref(db, `rooms/${code}/quizAct/${uid}`), { ...act, seq: q!.seq });
    } catch (e) {
      setSent(null);
      setError(errorText(e));
    }
  }

  if (!q.players.includes(uid)) return <p className="phone-center muted">Подключаемся к игре…</p>;
  return (
    <div className="phone-center quiz-phone">
      {q.stage === 'pick' && <PhonePick room={room} q={q} uid={uid} onPick={(t, i) => send({ type: 'pick', t, q: i })} />}
      {(q.stage === 'question' || q.stage === 'final') && (
        <PhoneAnswer q={q} chosen={q.answers[uid]?.c ?? mine?.c} onAnswer={(c) => send({ type: 'answer', c, at: serverNow() })} />
      )}
      {(q.stage === 'reveal' || q.stage === 'finalReveal') && <PhoneResult room={room} q={q} uid={uid} />}
      {q.stage === 'roundEnd' && <PhoneRoundEnd q={q} uid={uid} />}
      {q.stage === 'bet' && <PhoneBet q={q} uid={uid} placed={q.bets[uid] ?? mine?.bet} onBet={(bet) => send({ type: 'bet', bet })} />}
      {q.stage === 'over' && <PhoneEnd room={room} q={q} code={code} uid={uid} />}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function PhonePick({ room, q, uid, onPick }: { room: Room; q: QuizState; uid: string; onPick: (t: number, i: number) => void }) {
  const pack = quizPack(q);
  if (q.chooser !== uid)
    return (
      <>
        <h2>
          Выбирает <Avatar player={room.players?.[q.chooser]} /> {nameOf(room, q.chooser)}
        </h2>
        <p className="muted">Смотри на экран и готовься жать!</p>
      </>
    );
  return (
    <>
      <h2>Твой выбор! 👆</h2>
      <div className="quiz-pick">
        {board(q).map((col, ti) => (
          <div key={ti} className="quiz-pick-row">
            <div className="quiz-pick-topic">
              {topicById(pack, col.tid)?.emoji} {topicById(pack, col.tid)?.title}
            </div>
            <div className="quiz-pick-cells">
              {col.qids.map((_, qi) => (
                <button key={qi} className="quiz-cell small" disabled={isUsed(q, ti, qi)} onClick={() => onPick(ti, qi)}>
                  {isUsed(q, ti, qi) ? '·' : cellValue(q, qi)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function PhoneAnswer({ q, chosen, onAnswer }: { q: QuizState; chosen?: number; onAnswer: (c: number) => void }) {
  const question = currentQuestion(q);
  if (!question) return null;
  const final = q.cell!.t < 0;
  return (
    <>
      <p className="quiz-phone-q">{question.q}</p>
      <p className="muted small-note">{final ? 'Финал — на кону твоя ставка' : `За ${question.value} · ошибка −${Math.round(question.value / 2)}`}</p>
      <div className="quiz-phone-options">
        {q.perm.map((oi, k) => (
          <button
            key={oi}
            className={`quiz-option opt-${k}${chosen === oi ? ' chosen' : ''}${chosen !== undefined && chosen !== oi ? ' faded' : ''}`}
            disabled={chosen !== undefined}
            onClick={() => onAnswer(oi)}
          >
            <span className="quiz-letter">{LETTERS[k]}</span>
            <span className="quiz-option-text">{question.options[oi]}</span>
          </button>
        ))}
      </div>
      {chosen !== undefined ? <p className="note">Ответ принят! Ждём остальных…</p> : <p className="muted small-note">Не знаешь — можно не отвечать, будет 0.</p>}
    </>
  );
}

function PhoneResult({ room, q, uid }: { room: Room; q: QuizState; uid: string }) {
  const question = currentQuestion(q);
  const d = q.result?.deltas[uid] ?? 0;
  const a = q.answers[uid];
  if (!question) return null;
  return (
    <>
      <div className={`quiz-phone-delta ${d > 0 ? 'up' : d < 0 ? 'down' : 'zero'}`}>{fmt(d)}</div>
      <h2>{!a ? '😶 Без ответа' : a.c === question.answer ? '✅ Верно!' : '❌ Мимо'}</h2>
      <p>
        Правильно: <b>{question.options[question.answer]}</b>
      </p>
      <div className="quiz-fact quiz-phone-fact">💡 {question.fact}</div>
      {q.result?.fastest === uid && q.stage === 'reveal' && <p className="note">⚡ Ты быстрее всех — выбираешь следующий вопрос!</p>}
      <p className="muted">Счёт: {q.scores[uid] ?? 0}</p>
      {q.stage === 'reveal' && q.result?.fastest && q.result.fastest !== uid && <p className="muted small-note">Дальше выбирает {nameOf(room, q.result.fastest)}</p>}
    </>
  );
}

function PhoneRoundEnd({ q, uid }: { q: QuizState; uid: string }) {
  const place = quizStandings(q).findIndex((r) => r.uid === uid) + 1;
  return (
    <>
      <h2>Раунд {q.round + 1} окончен!</h2>
      <p className="big-number">{place} место</p>
      <p className="muted">Счёт: {q.scores[uid] ?? 0}</p>
      <p className="note">Дальше раунд {q.round + 2} — цены ×{q.round + 2}, новые темы.</p>
    </>
  );
}

function PhoneBet({ q, uid, placed, onBet }: { q: QuizState; uid: string; placed?: number; onBet: (bet: number) => void }) {
  const cap = betCap(q, uid);
  const [bet, setBet] = useState(Math.round(cap / 2 / 100) * 100);
  if (placed !== undefined)
    return (
      <>
        <h2>Ставка принята: {placed}</h2>
        <p className="muted">Ждём остальных…</p>
      </>
    );
  return (
    <>
      <h2>Финал!</h2>
      <p>
        Тема: <b>{finalOf(q).emoji} {finalOf(q).topic}</b>
      </p>
      <p className="muted small-note">
        У тебя {q.scores[uid] ?? 0}. Можно поставить до {cap}. Угадаешь — прибавится, нет — сгорит.
      </p>
      <div className="quiz-bet-value">{bet}</div>
      <input type="range" min={0} max={cap} step={50} value={bet} onChange={(e) => setBet(Number(e.target.value))} className="quiz-bet-range" />
      <div className="quiz-bet-presets">
        <button className="btn small" onClick={() => setBet(0)}>
          0
        </button>
        <button className="btn small" onClick={() => setBet(Math.round(cap / 2))}>
          Половина
        </button>
        <button className="btn small" onClick={() => setBet(cap)}>
          Всё!
        </button>
      </div>
      <button className="btn primary big" onClick={() => onBet(bet)}>
        Ставлю {bet}
      </button>
    </>
  );
}

function PhoneEnd({ room, q, code, uid }: { room: Room; q: QuizState; code: string; uid: string }) {
  const rows = quizStandings(q);
  const place = rows.findIndex((r) => r.uid === uid) + 1;
  const now = useNow(1000);
  const isVip = vipId(room, now) === uid;
  return (
    <>
      <h2>{place === 1 ? 'Ты победил(а)! 🏆' : 'Викторина окончена'}</h2>
      <p className="big-number">{place} место</p>
      <div className="mini-board">
        {rows.map((r, i) => (
          <div key={r.uid} className={`mini-row${r.uid === uid ? ' me' : ''}`}>
            <span>{i + 1}.</span>
            <Avatar player={room.players?.[r.uid]} size="sm" />
            <span className="score-name">{nameOf(room, r.uid)}</span>
            <span className="score">{r.score}</span>
            <span className="gain" />
          </div>
        ))}
      </div>
      {isVip ? (
        <button className="btn primary big" onClick={() => set(ref(db, `rooms/${code}/control`), { action: 'again', by: uid })}>
          В лобби 🔁
        </button>
      ) : (
        <p className="muted">VIP может вернуть всех в лобби.</p>
      )}
    </>
  );
}
