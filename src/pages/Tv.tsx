import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { goOffline, goOnline, onValue, ref, update } from 'firebase/database';
import { db, errorText, serverNow } from '../firebase';
import { secondsLeft, useNow, useRoom, useUser, useWakeLock } from '../hooks';
import {
  FINAL_ROUND,
  POINTS,
  MIN_PLAYERS,
  MAX_PLAYERS,
  duelVoters,
  isFinal,
  leaderboard,
  nextStep,
  applyReclaims,
  activeIds,
  isAuto,
  presenceOf,
  vipId,
  playerIds,
  promptAuthors,
  roundGains,
  skipPhase,
  resetToLobby,
  finalVoteLimit,
  MODES,
  modeOf,
  minPlayers,
  startSelected,
  endPoker,
  endQuiz,
  endTele,
  loadPlayed,
  savePlayed,
  resetPlayed,
  quizPickOnTv,
  kickPlayer,
  type Updates,
} from '../game';
import { PokerTv } from './Poker';
import { Modal } from './PokerHelp';
import { saveAlbum } from '../album';
import { useKeepAwake, type AwakeStatus } from '../wakeLock';
import { QuizTv } from './Quiz';
import { TeleTv } from './Tele';
import { QUIZ_PACKS, packQuestionCount } from '../quizPacks';
import { isMuted, setMuted, sfx, unlockAudio } from '../sound';
import { isMusicOn, setMusicMood, setMusicOn } from '../music';
import { isVoiceOn, setVoiceOn, watchVoiceClips } from '../voice';
import { Avatar, Logo, PlayerChip, Timer, plural } from '../components';
import { go } from '../App';
import type { GameMode, Room, RoundData } from '../types';

export function joinUrl(code: string) {
  return `${location.origin}${location.pathname}#/${code}`;
}

/** Стабильный «случайный» порядок: одинаковый на ТВ и телефонах. */
export function stableOrder(ids: string[], salt: string): string[] {
  const h = (s: string) => {
    let x = 2166136261;
    for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
    return x >>> 0;
  };
  return [...ids].sort((a, b) => h(a + salt) - h(b + salt));
}

export default function Tv({ code }: { code: string }) {
  const { user, error: authError } = useUser();
  const { room, error: roomError } = useRoom(code, !!user);
  const [error, setError] = useState('');
  const isHost = !!user && room?.host === user.uid;

  // ——— Ведущий: проверяем, не пора ли к следующей фазе ———
  const roomRef = useRef(room);
  roomRef.current = room;
  const busy = useRef(false);

  // Конец «Испорченного телефона» — сохраняем альбом навсегда (в комнате он сотрётся при возврате в лобби).
  const albumSaving = useRef(false);
  const overNow = room?.state.phase === 'tele' && room?.tele?.stage === 'over' && !room?.teleAlbum;
  useEffect(() => {
    if (!isHost || !overNow || albumSaving.current || !roomRef.current || !user) return;
    albumSaving.current = true;
    saveAlbum(code, roomRef.current, user.uid)
      .catch((e) => console.error('Не удалось сохранить альбом', e))
      .finally(() => (albumSaving.current = false));
  }, [isHost, overNow, code, user]);

  // После ошибки записи ждём 3 секунды, а не повторяем несколько раз в секунду.
  const retryAt = useRef(0);

  // Связь с сервером. Браузер ТВ иногда «засыпает» соединение: запись висит без ответа, игра у всех стоит.
  // Запись не дольше 8 секунд, потом переподключаемся; нет связи 25 секунд — перезагружаем страницу.
  function write(updates: Updates): Promise<void> {
    return Promise.race([
      update(ref(db, `rooms/${code}`), updates),
      new Promise<void>((_, reject) =>
        setTimeout(() => {
          goOffline(db);
          goOnline(db);
          reject(new Error('Нет связи с сервером — переподключаемся…'));
        }, 8000),
      ),
    ]);
  }
  useEffect(() => {
    let lostAt = 0;
    let kicked = false;
    let wasConnected = false;
    const off = onValue(ref(db, '.info/connected'), (snap) => {
      if (snap.val() === true) {
        wasConnected = true;
        lostAt = 0;
        kicked = false;
      } else if (wasConnected) lostAt = Date.now();
    });
    const timer = setInterval(() => {
      if (lostAt && Date.now() - lostAt > 25000 && navigator.onLine) location.reload();
      else if (lostAt && Date.now() - lostAt > 10000 && !kicked) {
        kicked = true;
        goOffline(db);
        goOnline(db);
      }
    }, 5000);
    return () => {
      off();
      clearInterval(timer);
    };
  }, []);
  async function apply(updates: Updates | null) {
    if (!updates || busy.current || Date.now() < retryAt.current) return;
    busy.current = true;
    try {
      await write(updates);
      setError('');
    } catch (e) {
      console.error('Ведущий не смог записать ход игры', e, updates);
      setError(errorText(e));
      retryAt.current = Date.now() + 3000;
    } finally {
      busy.current = false;
      void flushClick();
    }
  }

  // Кнопки на ТВ («Закончить», «Дальше», «Ещё раз»): если ведущий сейчас пишет ход,
  // нажатие ждёт своей очереди и выполняется сразу после — на свежих данных, а не теряется.
  const pendingClick = useRef<((r: Room) => Updates | null) | null>(null);
  function click(make: (r: Room) => Updates | null) {
    pendingClick.current = make;
    void flushClick();
  }
  async function flushClick() {
    const make = pendingClick.current;
    const r = roomRef.current;
    if (!make || !r || busy.current) return;
    pendingClick.current = null;
    const updates = make(r);
    if (!updates) return;
    busy.current = true;
    try {
      await write(updates);
      setError('');
    } catch (e) {
      setError(errorText(e));
    } finally {
      busy.current = false;
    }
  }

  // Нажатия на самом ТВ пишем сразу, не дожидаясь очередного тика ведущего (иначе клик мог потеряться).
  async function act(updates: Updates | null) {
    if (!updates) return;
    try {
      await write(updates);
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    if (!isHost) return;
    const id = setInterval(() => {
      const r = roomRef.current;
      if (r) apply(applyReclaims(r, serverNow()) ?? nextStep(r, serverNow()));
    }, 300);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost]);

  useTvSounds(room);
  useWakeLock();
  useTvMusic(room);
  // Сыгранные вопросы викторины запоминаем на этом устройстве.
  const asked = room?.quiz?.asked;
  useEffect(() => {
    if (isHost && asked?.length) savePlayed(asked);
  }, [isHost, asked]);
  // Записи голоса дилера грузим заранее, ещё в лобби.
  useEffect(() => (isHost ? watchVoiceClips() : undefined), [isHost]);

  if (authError || roomError) return <ErrorScreen text={authError || roomError} />;
  if (!user || room === undefined) return <div className="screen center muted">Загрузка…</div>;
  if (room === null) return <ErrorScreen text={`Комнаты ${code} нет.`} />;
  if (!isHost)
    return (
      <div className="screen center">
        <div className="card">
          <h2>Это экран ТВ комнаты {code}</h2>
          <p className="muted">Управлять им может только устройство, на котором создали комнату.</p>
          <button className="btn primary" onClick={() => go(code)}>
            Играть с этого устройства
          </button>
        </div>
      </div>
    );

  const s = room.state;
  return (
    <div className={`screen tv${room.state.phase === 'lobby' ? ' tv-scroll' : ''}`} onClick={unlockAudio}>
      {s.phase === 'lobby' && (
        <Lobby room={room} code={code} onStart={() => click((r) => startSelected(r, serverNow()))} onMode={(mode) => act({ mode })} onPack={(quizPack) => act({ quizPack })} />
      )}
      {s.phase === 'poker' && <PokerTv room={room} onEnd={() => click(endPoker)} onAgain={() => click(resetToLobby)} />}
      {s.phase === 'quiz' && (
        <QuizTv
          room={room}
          onEnd={() => click(endQuiz)}
          onAgain={() => click(resetToLobby)}
          onPick={(t, i) => act(quizPickOnTv(room, t, i, serverNow()))}
        />
      )}
      {s.phase === 'tele' && <TeleTv room={room} onEnd={() => click(endTele)} onAgain={() => click(resetToLobby)} />}
      {s.phase === 'answer' && <AnswerPhase room={room} />}
      {(s.phase === 'vote' || s.phase === 'reveal') && !isFinal(s) && (
        <DuelView key={s.rk + s.pid} room={room} reveal={s.phase === 'reveal'} />
      )}
      {(s.phase === 'vote' || s.phase === 'reveal') && isFinal(s) && <FinalView room={room} reveal={s.phase === 'reveal'} />}
      {s.phase === 'scores' && <Scores room={room} />}
      {s.phase === 'end' && <End room={room} onAgain={() => click(resetToLobby)} />}
      {error && <p className="error toast">{error}</p>}
      <TvFooter room={room} code={code} onSkip={() => click((r) => skipPhase(r, serverNow()))} onKick={(uid) => click((r) => kickPlayer(r, uid))} />
    </div>
  );
}

function ErrorScreen({ text }: { text: string }) {
  return (
    <div className="screen center">
      <div className="card">
        <h2>Упс</h2>
        <p>{text}</p>
        <button className="btn" onClick={() => go('')}>
          На главную
        </button>
      </div>
    </div>
  );
}

/** Фоновая музыка: в лобби — новогодняя, в играх — своя для каждой. */
function useTvMusic(room: Room | null | undefined) {
  const phase = room?.state?.phase;
  const mood = !phase ? 'off' : phase === 'lobby' ? 'lobby' : phase === 'poker' ? 'poker' : phase === 'quiz' ? 'quiz' : 'quip';
  useEffect(() => setMusicMood(mood), [mood]);
  useEffect(() => () => setMusicMood('off'), []);
}

function useTvSounds(room: Room | null | undefined) {
  const s = room?.state;
  const key = s ? `${s.phase}:${s.round}:${s.duel}` : '';
  const prev = useRef('');
  const playersCount = Object.keys(room?.players ?? {}).length;
  const prevPlayers = useRef(playersCount);
  const now = useNow(1000);

  useEffect(() => {
    if (!s || !key || prev.current === key) return;
    const first = prev.current === '';
    prev.current = key;
    if (first) return;
    if (s.phase === 'answer' || s.phase === 'vote' || s.phase === 'scores') sfx.phase();
    if (s.phase === 'end') sfx.win();
    if (s.phase === 'reveal') {
      const r = room?.rounds?.[s.rk]?.results?.[s.pid];
      if (r?.jinx) sfx.sad();
      else if (r?.bonus) sfx.bonus();
      else sfx.reveal();
    }
  }, [key, s, room]);

  useEffect(() => {
    if (playersCount > prevPlayers.current) sfx.join();
    prevPlayers.current = playersCount;
  }, [playersCount]);

  const left = s ? secondsLeft(s.deadline, now) : 0;
  useEffect(() => {
    if ((s?.phase === 'answer' || s?.phase === 'vote') && left > 0 && left <= 5) sfx.tick();
  }, [left, s?.phase]);
}

const AWAKE_TEXT: Record<AwakeStatus, [string, string]> = {
  lock: ['🔆', 'Экран не гаснет: браузер держит его включённым (Wake Lock)'],
  video: ['🎞️', 'Экран держим фоновым видео: браузер ТВ не умеет Wake Lock'],
  waiting: ['⏳', 'Нажми любую кнопку пульта/экрана, чтобы экран не гас'],
  none: ['⚠️', 'Браузер не даёт держать экран включённым — выключи заставку в настройках ТВ'],
};

function AwakeBadge({ s }: { s: AwakeStatus }) {
  const [icon, text] = AWAKE_TEXT[s];
  return (
    <span className={`awake-badge awake-${s}`} title={text}>
      {icon}
      {s !== 'lock' && s !== 'video' && <small> {s === 'waiting' ? 'Нажми что-нибудь, чтобы экран не гас' : 'Экран может погаснуть'}</small>}
    </span>
  );
}

export function TvFooter({ room, code, onSkip, onKick }: { room: Room; code: string; onSkip: () => void; onKick?: (uid: string) => void }) {
  const [players, setPlayers] = useState(false);
  const [muted, setM] = useState(isMuted());
  const [music, setMusic] = useState(isMusicOn());
  const [voice, setVoice] = useState(isVoiceOn());
  const awake = useKeepAwake(true);
  return (
    <footer className="tv-footer">
      <Logo small />
      {room.state.phase !== 'lobby' && (
        <span className="muted">
          Комната <b>{code}</b>
        </span>
      )}
      {room.state.phase === 'lobby' && music && (
        <span className="muted small-note" title="Creative Commons Attribution 4.0">
          Музыка: Kevin MacLeod (incompetech.com), CC BY 4.0
        </span>
      )}
      <span className="spacer" />
      <AwakeBadge s={awake} />
      {room.state.phase !== 'lobby' && onKick && (
        <button className="btn ghost" onClick={() => setPlayers(true)} title="Убрать игрока из партии">
          👥 Игроки
        </button>
      )}
      {players && onKick && <KickModal room={room} onKick={onKick} onClose={() => setPlayers(false)} />}
      {(room.state.deadline > 0 || (room.state.phase === 'poker' && !!room.poker?.toAct)) && (
        <button className="btn ghost" onClick={onSkip} title="Закончить фазу сейчас">
          Дальше ⏭
        </button>
      )}
      {modeOf(room) === 'poker' && (
        <button
          className="btn ghost"
          onClick={() => {
            setVoiceOn(!voice);
            setVoice(!voice);
          }}
          title="Голос дилера"
        >
          {voice ? '🎙 Дилер' : '🎙 Дилер выкл.'}
        </button>
      )}
      <button
        className="btn ghost"
        onClick={() => {
          setMusicOn(!music);
          setMusic(!music);
        }}
        title="Фоновая музыка"
      >
        {music ? '🎵' : '🎵 выкл.'}
      </button>
      <button
        className="btn ghost"
        onClick={() => {
          setMuted(!muted);
          setM(!muted);
        }}
        title="Звук"
      >
        {muted ? '🔇' : '🔊'}
      </button>
      <button
        className="btn ghost"
        onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}
        title="На весь экран"
      >
        ⛶
      </button>
    </footer>
  );
}

/** Список игроков: кого-то можно убрать прямо посреди партии. */
function KickModal({ room, onKick, onClose }: { room: Room; onKick: (uid: string) => void; onClose: () => void }) {
  const now = useNow(2000);
  const ids = playerIds(room);
  return (
    <Modal title="👥 Игроки" onClose={onClose}>
      <p className="muted">Убранный игрок выходит из партии: его больше не ждут и ему не раздают. Вернуться он сможет в следующей партии.</p>
      <div className="kick-list">
        {ids.map((uid) => {
          const st = presenceOf(room, uid, now);
          return (
            <div key={uid} className="kick-row">
              <Avatar player={room.players?.[uid]} />
              <b>{room.players?.[uid]?.name}</b>
              <span className="muted">{st === 'online' ? '' : st === 'away' ? '💤' : 'не в сети'}</span>
              <span className="spacer" />
              <button
                className="btn ghost small"
                onClick={() => {
                  if (confirm(`Убрать игрока ${room.players?.[uid]?.name} из партии?`)) onKick(uid);
                }}
              >
                Убрать
              </button>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

// ——— Лобби ———

export function Lobby({
  room,
  code,
  onStart,
  onMode,
  onPack,
}: {
  room: Room;
  code: string;
  onStart: () => void;
  onMode?: (m: GameMode) => void;
  onPack?: (id: string) => void;
}) {
  const [qr, setQr] = useState('');
  const url = joinUrl(code);
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: '#0b1530', light: '#ffffff' } }).then(setQr);
  }, [url]);
  const now = useNow(1000);
  const ids = playerIds(room);
  const min = minPlayers(room);
  const canStart = activeIds(room, now).length >= min;
  const mode = modeOf(room);
  const vip = vipId(room, now);

  async function kick(uid: string) {
    if (!confirm(`Убрать игрока ${room.players?.[uid]?.name}?`)) return;
    await update(ref(db, `rooms/${code}`), kickPlayer(room, uid) ?? {});
  }

  return (
    <div className="lobby">
      <div className="lobby-join">
        <Logo />
        <div className="qr-box">{qr && <img src={qr} alt="QR-код для входа" />}</div>
        <p className="join-hint">
          Наведи камеру на QR-код
          <br />
          или открой <b>{url.replace(/^https?:\/\//, '').replace(/#\/\d+$/, '')}</b> и введи код
        </p>
        <div className="room-code">{code}</div>
      </div>
      <div className="lobby-players">
        <h2>
          Игроки {ids.length}/{MAX_PLAYERS}
        </h2>
        <div className={`player-grid${ids.length > 10 ? ' crowded' : ids.length > 5 ? ' busy' : ''}`}>
          {Array.from({ length: Math.max(ids.length, MIN_PLAYERS) }, (_, i) => {
            const uid = ids[i];
            const p = uid ? room.players?.[uid] : undefined;
            const status = uid ? presenceOf(room, uid, now) : 'offline';
            return p ? (
              <button key={uid} className={`player-slot pop${status === 'away' ? ' is-away' : status === 'offline' ? ' dim' : ''}`} onClick={() => kick(uid)} title="Убрать">
                <Avatar player={p} size="lg" />
                <span>{p.name}</span>
                {uid === vip && <small className="vip">VIP</small>}
                {status === 'away' && <small className="away">💤</small>}
                {status === 'offline' && <small className="away">не в сети</small>}
              </button>
            ) : (
              <div key={`empty${i}`} className="player-slot empty">
                <span className="avatar lg">❔</span>
                <span className="muted">ждём…</span>
              </div>
            );
          })}
        </div>
        <div className="mode-picker">
          {MODES.map((m) => (
            <button key={m.id} className={`mode-option${m.id === mode ? ' selected' : ''}`} onClick={() => onMode?.(m.id)}>
              <span className="mode-emoji">{m.emoji}</span>
              <b>{m.title}</b>
              <small>{m.about}</small>
            </button>
          ))}
        </div>
        {mode === 'quiz' && (
          <div className="pack-picker">
            {QUIZ_PACKS.map((p) => (
              <button key={p.id} className={`pack-option${p.id === (room.quizPack ?? 'main') ? ' selected' : ''}`} onClick={() => onPack?.(p.id)}>
                <b>{p.title}</b>
                <small>{p.about}</small>
              </button>
            ))}
          </div>
        )}
        {mode === 'quiz' && <PlayedNote />}
        <button className="btn primary big" disabled={!canStart} onClick={onStart}>
          {canStart ? 'Все в сборе — поехали! 🚀' : `Нужно минимум ${min} ${plural(min, 'игрок', 'игрока', 'игроков')}`}
        </button>
        <p className="muted small-note">VIP тоже может начать игру со своего телефона.</p>
      </div>
    </div>
  );
}

// ——— Ответы ———

export function AnswerPhase({ room }: { room: Room }) {
  const s = room.state;
  const rd = room.rounds?.[s.rk];
  if (!rd) return null;
  const final = isFinal(s);
  return <AnswerPhaseView room={room} rd={rd} final={final} />;
}

function AnswerPhaseView({ room, rd, final }: { room: Room; rd: RoundData; final: boolean }) {
  const s = room.state;
  const now = useNow(1000);
  return (
    <div className="phase answer-phase">
      <div className="round-label">{final ? 'ФИНАЛ' : `Раунд ${s.round}`}</div>
      <h1>{final ? 'Одно задание на всех' : 'Пишите ответы на телефонах!'}</h1>
      {final ? (
        <div className="prompt-card big">{rd.prompts.final.text}</div>
      ) : (
        <p className="muted">
          У каждого два задания. {s.round > 1 && <b>Очки в этом раунде ×{s.round}!</b>}
        </p>
      )}
      <Timer deadline={s.deadline} big />
      <div className="status-row">
        {rd.authors.map((uid) => {
          const mine = Object.keys(rd.prompts).filter((pid) => promptAuthors(rd, pid).includes(uid));
          const done = mine.every((pid) => rd.answers?.[pid]?.[uid]?.text);
          const away = presenceOf(room, uid, now) !== 'online';
          return <PlayerChip key={uid} player={room.players?.[uid]} dim={!done} mark={done ? '✅' : away ? '💤' : '✍️'} />;
        })}
      </div>
    </div>
  );
}

// ——— Дуэль ———

export function DuelView({ room, reveal }: { room: Room; reveal?: boolean }) {
  const s = room.state;
  const rd = room.rounds?.[s.rk] as RoundData;
  const p = rd.prompts[s.pid];
  const answers = rd.answers?.[s.pid] ?? {};
  const result = rd.results?.[s.pid];
  const votes = rd.votes?.[s.pid] ?? {};
  const now = useNow(1000);
  const voters = duelVoters(room, rd, s.pid, now);

  const side = (uid: string, key: 'a' | 'b') => {
    const ans = answers[uid];
    const v = key === 'a' ? result?.votesA : result?.votesB;
    const pts = key === 'a' ? result?.pointsA : result?.pointsB;
    const total = (result?.votesA ?? 0) + (result?.votesB ?? 0);
    const winner = reveal && result && !result.jinx && v! > (key === 'a' ? result.votesB : result.votesA);
    return (
      <div className={`answer-card ${key}${reveal ? ' revealed' : ''}${winner ? ' winner' : ''}`}>
        <div className="answer-text">{ans?.text ?? '…'}</div>
        {reveal && result && (
          <div className="answer-meta">
            <PlayerChip player={room.players?.[uid]} mark={isAuto(rd, s.pid, uid) ? '🤖 автоответ' : undefined} />
            {!result.jinx && (
              <>
                <div className="votes">
                  {v} {plural(v ?? 0, 'голос', 'голоса', 'голосов')}
                  {total > 0 && <span className="muted"> · {Math.round(((v ?? 0) * 100) / total)}%</span>}
                </div>
                <div className="points">+{pts}</div>
              </>
            )}
            {result.bonus === key && <div className="bonus-badge">МОРДОЙ В ОЛИВЬЕ! 🥗</div>}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="phase duel">
      <div className="round-label">
        {`Раунд ${s.round}`} · дуэль {s.duel + 1} из {rd.order.length}
      </div>
      <div className="prompt-card">{p.text}</div>
      <div className="duel-row">
        {side(p.a!, 'a')}
        <div className="vs">VS</div>
        {side(p.b!, 'b')}
      </div>
      {reveal && result?.jinx && <div className="jinx">ДЖИНКС! 🤝 Одинаковые ответы — никому ни очка</div>}
      {!reveal && (
        <div className="vote-status">
          <Timer deadline={s.deadline} />
          <span>Голосуйте на телефонах!</span>
          <div className="status-row">
            {voters.map((uid) => (
              <PlayerChip key={uid} player={room.players?.[uid]} dim={!votes[uid]} mark={votes[uid] ? '✅' : presenceOf(room, uid, now) === 'away' ? '💤' : '🤔'} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ——— Финал ———

export function FinalView({ room, reveal }: { room: Room; reveal: boolean }) {
  const s = room.state;
  const rd = room.rounds?.[s.rk] as RoundData;
  const answers = rd.answers?.final ?? {};
  const result = rd.final;
  const order = useMemo(() => {
    const ids = stableOrder(Object.keys(answers), s.rk + s.game);
    if (reveal && result) return [...ids].sort((a, b) => (result.votes[b] ?? 0) - (result.votes[a] ?? 0));
    return ids;
  }, [answers, reveal, result, s.rk, s.game]);
  const now = useNow(1000);
  const voters = activeIds(room, now);
  const maxVotes = Math.max(0, ...Object.values(result?.votes ?? {}));
  const doneCount = (uid: string) => {
    const v = rd.votes?.final?.[uid];
    return v && typeof v === 'object' ? Object.values(v).filter(Boolean).length : 0;
  };

  return (
    <div className="phase final">
      <div className="round-label">ФИНАЛ · каждый голос — {POINTS.finalVote} очков</div>
      <div className="prompt-card">{rd.prompts.final.text}</div>
      <div className="final-grid">
        {order.map((uid, i) => (
          <div key={uid} className={`final-card${reveal ? ' revealed' : ''}${reveal && (result?.votes[uid] ?? 0) > 0 && result?.votes[uid] === maxVotes ? ' winner' : ''}`}>
            {!reveal && <span className="final-num">{i + 1}</span>}
            <div className="answer-text">{answers[uid]?.text}</div>
            {reveal && result && (
              <div className="answer-meta">
                <PlayerChip player={room.players?.[uid]} mark={isAuto(rd, 'final', uid) ? '🤖' : undefined} />
                <span className="votes">{'🥗'.repeat(result.votes[uid] ?? 0) || '—'}</span>
                <span className="points">+{result.points[uid] ?? 0}</span>
              </div>
            )}
          </div>
        ))}
      </div>
      {!reveal && (
        <div className="vote-status">
          <Timer deadline={s.deadline} />
          <span>У каждого до трёх голосов. За себя нельзя!</span>
          <div className="status-row">
            {voters.map((uid) => {
              const done = doneCount(uid) >= finalVoteLimit(rd, uid);
              return <PlayerChip key={uid} player={room.players?.[uid]} dim={!done} mark={done ? '✅' : `${doneCount(uid)}/${finalVoteLimit(rd, uid)}`} />;
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ——— Таблица ———

function Scoreboard({ room, gains }: { room: Room; gains?: Record<string, number> }) {
  const board = leaderboard(room);
  const max = Math.max(1, ...board.map((b) => b.score));
  return (
    <div className="scoreboard">
      {board.map(({ uid, score }, i) => (
        <div key={uid} className="score-row" style={{ animationDelay: `${i * 0.12}s` }}>
          <span className="place">{i + 1}</span>
          <Avatar player={room.players?.[uid]} />
          <span className="score-name">{room.players?.[uid]?.name}</span>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${(score / max) * 100}%` }} />
          </div>
          <span className="score">{score}</span>
          {gains && <span className="gain">{gains[uid] ? `+${gains[uid]}` : ''}</span>}
        </div>
      ))}
    </div>
  );
}

export function Scores({ room }: { room: Room }) {
  const s = room.state;
  return (
    <div className="phase scores-phase">
      <h1>{s.round < 2 ? `Итоги раунда ${s.round}` : 'Перед финалом'}</h1>
      <Scoreboard room={room} gains={roundGains(room, s.round)} />
      <p className="muted">
        {s.round + 1 < FINAL_ROUND ? `Дальше раунд ${s.round + 1} — очки ×${s.round + 1}` : 'Дальше финал: одно задание на всех!'}
      </p>
    </div>
  );
}

export function End({ room, onAgain }: { room: Room; onAgain: () => void }) {
  const board = leaderboard(room);
  const top = board[0];
  const winners = board.filter((b) => b.score === top?.score);
  return (
    <div className="phase end">
      <Confetti />
      <div className="round-label">Игра окончена</div>
      <div className="winner">
        {winners.map((w) => (
          <Avatar key={w.uid} player={room.players?.[w.uid]} size="lg" />
        ))}
        <h1>
          {winners.length > 1 ? 'Ничья! Победили ' : 'Победил(а) '}
          {winners.map((w) => room.players?.[w.uid]?.name).join(' и ')}
        </h1>
        <p className="muted">и получает право первым нырнуть в оливье 🥗</p>
      </div>
      <Scoreboard room={room} gains={roundGains(room, FINAL_ROUND)} />
      <button className="btn primary big" onClick={onAgain}>
        Ещё партию 🔁
      </button>
    </div>
  );
}

function Confetti() {
  const bits = useMemo(
    () =>
      Array.from({ length: 80 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        delay: Math.random() * 3,
        dur: 3 + Math.random() * 3,
        char: ['🎉', '✨', '🎊', '🥗', '🍊', '❄️', '🥂'][i % 7],
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden>
      {bits.map((b) => (
        <span key={b.id} style={{ left: `${b.left}%`, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s` }}>
          {b.char}
        </span>
      ))}
    </div>
  );
}

/** «Сыграно X из Y вопросов» и сброс истории. */
function PlayedNote() {
  const [, bump] = useState(0);
  const main = QUIZ_PACKS[0];
  const ids = new Set(main.topics.flatMap((t) => t.questions.map((q) => q.id)));
  const played = loadPlayed().filter((id) => ids.has(id)).length;
  const total = packQuestionCount(main);
  return (
    <p className="muted small-note played-note">
      Основной пакет: сыграно {played} из {total} вопросов — новые партии собираются из несыгранных.
      {played > 0 && (
        <button
          className="btn ghost small"
          onClick={() => {
            if (!confirm('Забыть, какие вопросы уже были?')) return;
            resetPlayed();
            bump((n) => n + 1);
          }}
        >
          Начать заново
        </button>
      )}
    </p>
  );
}
