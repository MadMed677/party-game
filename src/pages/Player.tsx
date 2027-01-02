import { unlockAudio } from '../sound';
import { useKeepAwake } from '../wakeLock';
import { setDirty } from '../update';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ref, remove, serverTimestamp, set, update } from 'firebase/database';
import { db, errorText, trackPresence } from '../firebase';
import { useNow, useRoom, useUser } from '../hooks';
import {
  ANSWER_MAX,
  FINAL_ROUND,
  MAX_PLAYERS,
  finalVoteLimit,
  isFinal,
  leaderboard,
  myPrompts,
  activeIds,
  promptAuthors,
  roundGains,
  vipId,
  MODES,
  modeOf,
  minPlayers,
  reclaimable,
  playerIds,
} from '../game';
import { PokerPhone } from './Poker';
import { QuizPhone } from './Quiz';
import { TelePhone } from './Tele';
import { QUIZ_PACKS } from '../quizPacks';
import { AVATARS, Avatar, Logo, PlayerChip, Timer, plural } from '../components';
import { go } from '../App';
import { stableOrder } from './Tv';
import { CHARACTERS, Character, characterOf } from '../characters';
import type { GameMode, Room, RoundData } from '../types';

const NAME_KEY = 'party-name';
const AVATAR_KEY = 'party-avatar';
const BODY_KEY = 'party-body';

export default function Player({ code }: { code: string }) {
  const { user, error: authError } = useUser();
  const { room, error: roomError } = useRoom(code, !!user);
  useKeepAwake(true);
  const uid = user?.uid ?? '';
  const me = room?.players?.[uid];
  const joined = !!me;

  // «В сети», пока открыта вкладка.
  useEffect(() => {
    if (!joined) return;
    return trackPresence(code, uid);
  }, [joined, code, uid]);

  // Телефон вибрирует при смене фазы — можно не смотреть в экран.
  const phaseKey = room ? `${room.state.phase}:${room.state.round}:${room.state.duel}:${room.quiz?.stage ?? ''}:${room.quiz?.seq ?? ''}:${room.tele?.stage ?? ''}:${room.tele?.step ?? ''}` : '';
  const prevKey = useRef(phaseKey);
  useEffect(() => {
    if (prevKey.current && phaseKey !== prevKey.current && joined) navigator.vibrate?.(80);
    prevKey.current = phaseKey;
  }, [phaseKey, joined]);

  if (authError || roomError) return <Message title="Упс" text={authError || roomError} />;
  if (!user || room === undefined) return <div className="screen center muted">Загрузка…</div>;
  if (room === null) return <Message title={`Комнаты ${code} нет`} text="Проверь код на экране телевизора." />;
  if (!me) return <JoinForm room={room} code={code} uid={uid} />;
  if (me.left) return <Message title="Тебя убрали из игры 👋" text="Когда партия закончится и все вернутся в лобби, сможешь зайти заново." />;

  const s = room.state;
  const score = room.scores?.[uid] ?? 0;
  return (
    <div className="screen phone" onClick={unlockAudio}>
      <header className="phone-header">
        <Avatar player={me} />
        <span className="phone-name">{me.name}</span>
        <span className="spacer" />
        {s.phase !== 'lobby' && s.phase !== 'poker' && s.phase !== 'tele' && <span className="phone-score">{s.phase === 'quiz' ? (room.quiz?.scores?.[uid] ?? 0) : score} оч.</span>}
        {s.deadline > 0 && (s.phase !== 'poker' || room.poker?.toAct === uid) && (s.phase !== 'tele' || room.tele?.stage === 'play') && <Timer deadline={s.deadline} />}
      </header>
      <main className="phone-main">
        {s.phase === 'lobby' && <PhoneLobby room={room} code={code} uid={uid} />}
        {s.phase === 'answer' && <PhoneAnswer key={s.rk + s.game} room={room} code={code} uid={uid} />}
        {s.phase === 'vote' && !isFinal(s) && <PhoneVote key={s.pid + s.rk + s.game} room={room} code={code} uid={uid} />}
        {s.phase === 'vote' && isFinal(s) && <PhoneFinalVote key={s.game} room={room} code={code} uid={uid} />}
        {s.phase === 'reveal' && <PhoneReveal room={room} uid={uid} />}
        {(s.phase === 'scores' || s.phase === 'end') && <PhoneScores room={room} code={code} uid={uid} />}
        {s.phase === 'poker' && <PokerPhone room={room} code={code} uid={uid} />}
        {s.phase === 'poker' && <BodyPicker room={room} code={code} uid={uid} />}
        {s.phase === 'tele' && <TelePhone room={room} code={code} uid={uid} />}
        {s.phase === 'quiz' && <QuizPhone key={s.game} room={room} code={code} uid={uid} />}
      </main>
    </div>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <div className="screen center">
      <div className="card">
        <h2>{title}</h2>
        <p>{text}</p>
        <button className="btn" onClick={() => go('')}>
          На главную
        </button>
      </div>
    </div>
  );
}

// ——— Вход ———

export function JoinForm({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const taken = new Set(Object.values(room.players ?? {}).map((p) => p.avatar));
  const [name, setName] = useState(localStorage.getItem(NAME_KEY) ?? '');
  const [avatar, setAvatar] = useState(() => {
    const saved = localStorage.getItem(AVATAR_KEY);
    if (saved && !taken.has(saved)) return saved;
    return AVATARS.find((a) => !taken.has(a)) ?? AVATARS[0];
  });
  const [body, setBody] = useState(() => localStorage.getItem(BODY_KEY) ?? CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)].id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const full = playerIds(room).length >= MAX_PLAYERS;
  const now = useNow(2000);
  const lost = reclaimable(room, now);
  const [claiming, setClaiming] = useState('');
  const claimedAt = useRef(0);
  // ТВ отклонил запрос (игрок снова в сети или уже вернулся) — снимаем ожидание.
  const pending = !!room.reclaim?.[uid];
  useEffect(() => {
    if (claiming && !pending && now - claimedAt.current > 4000) {
      setClaiming('');
      setError('Не получилось вернуться — возможно, этот игрок снова в сети.');
    }
  }, [claiming, pending, now]);

  async function reclaim(from: string) {
    claimedAt.current = Date.now();
    setClaiming(from);
    setError('');
    try {
      const p = room.players?.[from];
      if (p) {
        localStorage.setItem(NAME_KEY, p.name);
        localStorage.setItem(AVATAR_KEY, p.avatar);
      }
      await set(ref(db, `rooms/${code}/reclaim/${uid}`), { from });
    } catch (err) {
      setError(errorText(err));
      setClaiming('');
    }
  }

  if (claiming)
    return (
      <Message
        title="Возвращаем тебя в игру…"
        text={`${room.players?.[claiming]?.name ?? ''}, телевизор переносит твои очки и место — пара секунд.`}
      />
    );

  async function join(e: React.FormEvent) {
    e.preventDefault();
    const n = name.trim().slice(0, 16);
    if (!n) return;
    setBusy(true);
    setError('');
    try {
      localStorage.setItem(NAME_KEY, n);
      localStorage.setItem(AVATAR_KEY, avatar);
      localStorage.setItem(BODY_KEY, body);
      await set(ref(db, `rooms/${code}/players/${uid}`), { name: n, avatar, body, joinedAt: serverTimestamp() });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const comeback =
    lost.length > 0 ? (
      <div className="field reclaim">
        <span>Вылетел(а) из игры? Нажми на себя:</span>
        <div className="reclaim-list">
          {lost.map((u) => (
            <button type="button" key={u} className="btn" onClick={() => reclaim(u)}>
              <Avatar player={room.players?.[u]} /> Это я — {room.players?.[u]?.name}
            </button>
          ))}
        </div>
      </div>
    ) : null;

  if (full && !comeback) return <Message title="Комната заполнена" text={`В игре уже ${MAX_PLAYERS} человек.`} />;
  if (full)
    return (
      <div className="screen phone">
        <div className="join-form">
          <Logo small />
          {comeback}
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    );

  return (
    <div className="screen phone">
      <form className="join-form" onSubmit={join}>
        <Logo small />
        <p className="muted">Комната {code}</p>
        {comeback}
        {room.state.phase === 'poker' && <p className="note">Идёт покер — пока открыты ребаи, сядешь за стол со следующей раздачи.</p>}
        {room.state.phase === 'quiz' && <p className="note">Идёт викторина — подключишься сразу, с нуля очков.</p>}
        {room.state.phase !== 'lobby' && room.state.phase !== 'poker' && room.state.phase !== 'quiz' && <p className="note">Игра уже идёт — ты сможешь голосовать, а задания получишь со следующего раунда.</p>}
        <label className="field">
          <span>Как тебя зовут?</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} placeholder="Имя" autoFocus />
        </label>
        <div className="field">
          <span>Выбери аватарку</span>
          <div className="avatar-picker">
            {AVATARS.map((a) => (
              <button
                type="button"
                key={a}
                className={`avatar-option${a === avatar ? ' selected' : ''}`}
                disabled={taken.has(a)}
                onClick={() => setAvatar(a)}
              >
                {a}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Кто ты за покерным столом?</span>
          <div className="character-picker">
            {CHARACTERS.map((c) => (
              <button type="button" key={c.id} title={c.title} aria-label={c.title} className={`character-option${c.id === body ? ' selected' : ''}`} onClick={() => setBody(c.id)}>
                <Character c={c} />
              </button>
            ))}
          </div>
        </div>
        <button className="btn primary big" disabled={!name.trim() || busy}>
          Играть!
        </button>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}

// ——— Лобби ———

function PhoneLobby({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const now = useNow(1000);
  const isVip = vipId(room, now) === uid;
  const online = activeIds(room, now);
  const [error, setError] = useState('');
  const mode = modeOf(room);
  const min = minPlayers(room);
  const pack = room.quizPack ?? 'main';
  async function control(action: 'start' | 'mode', m: GameMode = mode, p: string = pack) {
    try {
      await set(ref(db, `rooms/${code}/control`), { action, by: uid, mode: m, ...(m === 'quiz' ? { pack: p } : {}) });
    } catch (e) {
      setError(errorText(e));
    }
  }
  const current = MODES.find((m) => m.id === mode)!;
  return (
    <div className="phone-center">
      <h2>Ты в игре! 🎉</h2>
      <p className="muted">Смотри на телевизор. Ждём остальных…</p>
      <div className="status-row">
        {online.map((id) => (
          <PlayerChip key={id} player={room.players?.[id]} />
        ))}
      </div>
      <BodyPicker room={room} code={code} uid={uid} />
      {isVip ? (
        <>
          <p className="note">Ты VIP — выбери игру и начни, когда все соберутся.</p>
          <div className="mode-picker phone">
            {MODES.map((m) => (
              <button key={m.id} className={`mode-option${m.id === mode ? ' selected' : ''}`} onClick={() => control('mode', m.id)}>
                <span className="mode-emoji">{m.emoji}</span>
                <b>{m.title}</b>
              </button>
            ))}
          </div>
          {mode === 'quiz' && (
            <div className="pack-picker phone">
              {QUIZ_PACKS.map((p) => (
                <button key={p.id} className={`pack-option${p.id === pack ? ' selected' : ''}`} onClick={() => control('mode', 'quiz', p.id)}>
                  <b>{p.title}</b>
                </button>
              ))}
            </div>
          )}
          <button className="btn primary big" disabled={online.length < min} onClick={() => control('start')}>
            {online.length < min ? `Нужно минимум ${min} ${plural(min, 'игрок', 'игрока', 'игроков')}` : 'Все в сборе — поехали! 🚀'}
          </button>
        </>
      ) : (
        <p className="note">
          Играем в {current.emoji} {current.title}
          {mode === 'quiz' && ` · ${QUIZ_PACKS.find((p) => p.id === pack)?.title ?? ''}`}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <button className="btn ghost small" onClick={() => remove(ref(db, `rooms/${code}/players/${uid}`)).then(() => go(''))}>
        Выйти из комнаты
      </button>
    </div>
  );
}

// ——— Ответы ———

export function PhoneAnswer({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const s = room.state;
  const rd = room.rounds?.[s.rk];
  const mine = rd ? myPrompts(room, uid) : [];
  const pending = mine.filter((pid) => !rd?.answers?.[pid]?.[uid]?.text);
  const current = pending[0];
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const unsaved = !!current && text.trim().length > 0;
  useEffect(() => {
    setDirty('quip-answer', unsaved);
    return () => setDirty('quip-answer', false);
  }, [unsaved]);

  if (!rd) return null;
  if (mine.length === 0)
    return (
      <div className="phone-center">
        <h2>Ты зритель в этом раунде 🍿</h2>
        <p className="muted">Задания получишь в следующем, а пока — готовься голосовать.</p>
      </div>
    );
  if (!current)
    return (
      <div className="phone-center">
        <h2>Готово! ✅</h2>
        <p className="muted">Ждём, пока допишут остальные.</p>
      </div>
    );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim().replace(/\s+/g, ' ').slice(0, ANSWER_MAX);
    if (!t) return;
    setBusy(true);
    setError('');
    try {
      await set(ref(db, `rooms/${code}/rounds/${s.rk}/answers/${current}/${uid}`), { text: t });
      setText('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const idx = mine.indexOf(current) + 1;
  return (
    <form className="answer-form" onSubmit={submit}>
      {!isFinal(s) && (
        <div className="muted">
          Задание {idx} из {mine.length}
        </div>
      )}
      {isFinal(s) && <div className="round-label">ФИНАЛ</div>}
      <div className="prompt-card">{rd.prompts[current].text}</div>
      <textarea
        key={current}
        value={text}
        onChange={(e) => setText(e.target.value.slice(0, ANSWER_MAX))}
        placeholder="Твой смешной ответ…"
        maxLength={ANSWER_MAX}
        rows={3}
        autoFocus
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            (e.currentTarget.form as HTMLFormElement).requestSubmit();
          }
        }}
      />
      <div className="answer-footer">
        <span className="muted">
          {text.length}/{ANSWER_MAX}
        </span>
        <button className="btn primary" disabled={!text.trim() || busy}>
          Отправить
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

// ——— Голосование ———

export function PhoneVote({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const s = room.state;
  const rd = room.rounds?.[s.rk] as RoundData;
  const p = rd.prompts[s.pid];
  const myVote = rd.votes?.[s.pid]?.[uid];
  const [error, setError] = useState('');

  if (promptAuthors(rd, s.pid).includes(uid))
    return (
      <div className="phone-center">
        <h2>Это твоя дуэль! 😏</h2>
        <p className="muted">Сиди и не подавай виду.</p>
        <div className="prompt-card">{p.text}</div>
      </div>
    );

  async function vote(target: string) {
    setError('');
    try {
      await set(ref(db, `rooms/${code}/rounds/${s.rk}/votes/${s.pid}/${uid}`), target);
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="vote">
      <div className="prompt-card">{p.text}</div>
      <p className="muted">Какой ответ смешнее?</p>
      {[p.a!, p.b!].map((author) => (
        <button key={author} className={`vote-option${myVote === author ? ' selected' : ''}`} onClick={() => vote(author)}>
          {rd.answers?.[s.pid]?.[author]?.text}
        </button>
      ))}
      {myVote && <p className="note">Голос принят ✅ Можно передумать, пока идёт таймер.</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function PhoneFinalVote({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const s = room.state;
  const rd = room.rounds?.[s.rk] as RoundData;
  const answers = rd.answers?.final ?? {};
  const ids = useMemo(() => stableOrder(Object.keys(answers), s.rk + s.game), [answers, s.rk, s.game]);
  const raw = rd.votes?.final?.[uid];
  const chosen = raw && typeof raw === 'object' ? Object.keys(raw).filter((k) => raw[k]) : [];
  const limit = finalVoteLimit(rd, uid);
  const [error, setError] = useState('');

  async function toggle(target: string) {
    const next = chosen.includes(target) ? chosen.filter((c) => c !== target) : [...chosen, target];
    if (next.length > limit) return;
    setError('');
    try {
      await set(
        ref(db, `rooms/${code}/rounds/${s.rk}/votes/final/${uid}`),
        next.length ? Object.fromEntries(next.map((n) => [n, true])) : null,
      );
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="vote">
      <div className="prompt-card">{rd.prompts.final.text}</div>
      <p className="muted">
        {limit - chosen.length > 0
          ? `Осталось ${limit - chosen.length} ${plural(limit - chosen.length, 'голос', 'голоса', 'голосов')}`
          : 'Все голоса отданы ✅'}
      </p>
      {ids.map((author, i) =>
        author === uid ? (
          <div key={author} className="vote-option mine">
            <span className="final-num">{i + 1}</span> {answers[author]?.text} <small>(это ты)</small>
          </div>
        ) : (
          <button
            key={author}
            className={`vote-option${chosen.includes(author) ? ' selected' : ''}`}
            onClick={() => toggle(author)}
            disabled={!chosen.includes(author) && chosen.length >= limit}
          >
            <span className="final-num">{i + 1}</span> {answers[author]?.text}
          </button>
        ),
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

// ——— Результаты ———

function PhoneReveal({ room, uid }: { room: Room; uid: string }) {
  const s = room.state;
  const rd = room.rounds?.[s.rk] as RoundData;
  if (isFinal(s)) {
    const pts = rd.final?.points[uid];
    const votes = rd.final?.votes[uid] ?? 0;
    return (
      <div className="phone-center">
        <h2>Смотри на ТВ! 📺</h2>
        {pts !== undefined && (
          <p className="big-number">
            {votes} {plural(votes, 'голос', 'голоса', 'голосов')} · +{pts}
          </p>
        )}
      </div>
    );
  }
  const p = rd.prompts[s.pid];
  const r = rd.results?.[s.pid];
  const mine = p.a === uid ? 'a' : p.b === uid ? 'b' : null;
  return (
    <div className="phone-center">
      <h2>Смотри на ТВ! 📺</h2>
      {r?.jinx && <p className="big-number">Джинкс! 🤝</p>}
      {mine && r && !r.jinx && (
        <>
          <p className="big-number">+{mine === 'a' ? r.pointsA : r.pointsB}</p>
          {r.bonus === mine && <p className="bonus-badge">МОРДОЙ В ОЛИВЬЕ! 🥗</p>}
        </>
      )}
    </div>
  );
}

export function PhoneScores({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const s = room.state;
  const board = leaderboard(room);
  const place = board.findIndex((b) => b.uid === uid) + 1;
  const gains = roundGains(room, s.phase === 'end' ? FINAL_ROUND : s.round);
  const now = useNow(1000);
  const isVip = vipId(room, now) === uid;
  return (
    <div className="phone-center">
      <h2>{s.phase === 'end' ? (place === 1 ? 'Ты победил(а)! 🏆' : 'Игра окончена') : 'Таблица'}</h2>
      <p className="big-number">{place} место</p>
      <div className="mini-board">
        {board.map((b, i) => (
          <div key={b.uid} className={`mini-row${b.uid === uid ? ' me' : ''}`}>
            <span>{i + 1}.</span>
            <Avatar player={room.players?.[b.uid]} size="sm" />
            <span className="score-name">{room.players?.[b.uid]?.name}</span>
            <span className="score">{b.score}</span>
            {gains[b.uid] ? <span className="gain">+{gains[b.uid]}</span> : <span className="gain" />}
          </div>
        ))}
      </div>
      {s.phase === 'end' &&
        (isVip ? (
          <button className="btn primary big" onClick={() => set(ref(db, `rooms/${code}/control`), { action: 'again', by: uid })}>
            Ещё партию 🔁
          </button>
        ) : (
          <p className="muted">VIP может запустить ещё партию.</p>
        ))}
    </div>
  );
}

/** Сменить имя, аватарку и человечка за покерным столом — в лобби и прямо во время покера. */
function BodyPicker({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const me = room.players?.[uid];
  const mine = characterOf(me, uid);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(me?.name ?? '');
  const [avatar, setAvatar] = useState(me?.avatar ?? AVATARS[0]);
  const [body, setBody] = useState(mine.id);
  const [error, setError] = useState('');
  const taken = new Set(Object.entries(room.players ?? {}).filter(([u]) => u !== uid).map(([, p]) => p.avatar));

  function start() {
    setName(me?.name ?? '');
    setAvatar(me?.avatar ?? AVATARS[0]);
    setBody(mine.id);
    setError('');
    setOpen(true);
  }
  async function save() {
    const n = name.trim().slice(0, 16);
    if (!n) return;
    if (taken.has(avatar)) return setError('Эту аватарку уже кто-то взял — выбери другую.');
    localStorage.setItem(NAME_KEY, n);
    localStorage.setItem(AVATAR_KEY, avatar);
    localStorage.setItem(BODY_KEY, body);
    try {
      await update(ref(db, `rooms/${code}/players/${uid}`), { name: n, avatar, body });
      setOpen(false);
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (!open)
    return (
      <div className="body-picker">
        <button type="button" className="btn small" onClick={start}>
          <span className="body-mini-avatar">{me?.avatar}</span>
          <Character c={mine} className="body-mini" /> Сменить имя и аватарку
        </button>
      </div>
    );
  return (
    <div className="body-picker profile-edit">
      <label className="field">
        <span>Имя</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={16} placeholder="Имя" />
      </label>
      <div className="field">
        <span>Аватарка</span>
        <div className="avatar-picker">
          {AVATARS.map((a) => (
            <button type="button" key={a} className={`avatar-option${a === avatar ? ' selected' : ''}`} disabled={taken.has(a)} onClick={() => setAvatar(a)}>
              {a}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Человечек за покерным столом</span>
        <div className="character-picker">
          {CHARACTERS.map((c) => (
            <button type="button" key={c.id} title={c.title} aria-label={c.title} className={`character-option${c.id === body ? ' selected' : ''}`} onClick={() => setBody(c.id)}>
              <Character c={c} />
            </button>
          ))}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="profile-actions">
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Отмена
        </button>
        <button type="button" className="btn primary" disabled={!name.trim()} onClick={save}>
          Сохранить
        </button>
      </div>
    </div>
  );
}
