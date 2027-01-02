// «Испорченный телефон с рисунками»: экран ТВ, телефон игрока и рисовалка.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ref, set } from 'firebase/database';
import { db, errorText, serverNow } from '../firebase';
import { useNow } from '../hooks';
import { playerIds, vipId } from '../game';
import {
  BRUSHES, FILL, MAX_DRAW, MAX_TEXT, PALETTE, chainOf, decodeDrawing, encodeDrawing, itemOf, kindOf, likeCounts, likeKey, likesByPlayer,
  normalizeTele, randomPrompt, readyWaiting, topItems, type Stroke, type TeleItem, type TeleState,
} from '../tele';
import { Avatar, PlayerChip } from '../components';

const onlineOf = (room: Room) => playerIds(room).filter((u) => room.presence?.[u] === true);
import { sfx } from '../sound';
import { setDirty } from '../update';
import { isVoiceOn, speak } from '../voice';
import type { Room } from '../types';

const nameOf = (room: Room, uid: string) => room.players?.[uid]?.name ?? '???';

function useTele(room: Room): TeleState | null {
  return useMemo(() => normalizeTele(room.tele), [room.tele]);
}

// ——— Рисунок ———

function pathOf(pts: number[]): string {
  if (pts.length < 2) return '';
  let d = `M${pts[0]} ${pts[1]}`;
  if (pts.length === 2) return d + 'l0.1 0';
  for (let i = 2; i + 1 < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`;
  return d;
}

// ——— Отрисовка на холсте (нужна для заливки) ———

const rgbOf = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

function paintStroke(g: CanvasRenderingContext2D, s: Stroke) {
  g.strokeStyle = PALETTE[s.color] ?? '#000';
  g.lineWidth = BRUSHES[s.size] ?? 10;
  g.beginPath();
  g.moveTo(s.pts[0], s.pts[1]);
  if (s.pts.length === 2) g.lineTo(s.pts[0] + 0.1, s.pts[1]);
  for (let i = 2; i + 1 < s.pts.length; i += 2) g.lineTo(s.pts[i], s.pts[i + 1]);
  g.stroke();
}

/** Заливка области вокруг точки (x, y в координатах 0..1000) цветом hex. */
function floodFill(g: CanvasRenderingContext2D, x0: number, y0: number, hex: string) {
  const W = g.canvas.width;
  const H = g.canvas.height;
  const px = Math.min(W - 1, Math.max(0, Math.round((x0 / 1000) * W)));
  const py = Math.min(H - 1, Math.max(0, Math.round((y0 / 1000) * H)));
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  const start = (py * W + px) * 4;
  const [tr, tg, tb] = [d[start], d[start + 1], d[start + 2]];
  const [fr, fg, fb] = rgbOf(hex);
  if (Math.abs(tr - fr) + Math.abs(tg - fg) + Math.abs(tb - fb) < 30) return;
  // Похожие цвета тоже заливаем — иначе на сглаженных краях линий останется светлая каёмка.
  const like = (i: number) => Math.abs(d[i] - tr) + Math.abs(d[i + 1] - tg) + Math.abs(d[i + 2] - tb) <= 120;
  const seen = new Uint8Array(W * H);
  const stack = [py * W + px];
  const filled: number[] = [];
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p]) continue;
    seen[p] = 1;
    if (!like(p * 4)) continue;
    filled.push(p);
    const x = p % W;
    if (x > 0) stack.push(p - 1);
    if (x < W - 1) stack.push(p + 1);
    if (p >= W) stack.push(p - W);
    if (p < W * (H - 1)) stack.push(p + W);
  }
  for (const p of filled) {
    const i = p * 4;
    d[i] = fr;
    d[i + 1] = fg;
    d[i + 2] = fb;
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

/** Рисует всю картинку на холст шириной w пикселей. */
export function renderDrawing(c: HTMLCanvasElement, strokes: Stroke[], w: number) {
  if (c.width !== w) {
    c.width = w;
    c.height = w;
  }
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.setTransform(w / 1000, 0, 0, w / 1000, 0, 0);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1000, 1000);
  for (const s of strokes) {
    if (s.size === FILL) floodFill(g, s.pts[0], s.pts[1], PALETTE[s.color] ?? '#000');
    else paintStroke(g, s);
  }
  return g;
}

function CanvasDrawing({ strokes }: { strokes: Stroke[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) renderDrawing(ref.current, strokes, 600);
  }, [strokes]);
  return <canvas ref={ref} className="drawing-canvas" />;
}

export function Drawing({ data, className = '' }: { data?: string; className?: string }) {
  const strokes = useMemo(() => decodeDrawing(data), [data]);
  if (strokes.some((s) => s.size === FILL))
    return (
      <div className={`drawing ${className}`}>
        <CanvasDrawing strokes={strokes} />
      </div>
    );
  return (
    <div className={`drawing ${className}`}>
      <svg viewBox="0 0 1000 1000">
        <rect width="1000" height="1000" fill="#fff" />
        {strokes.map((s, i) => (
          <path
            key={i}
            d={pathOf(s.pts)}
            stroke={PALETTE[s.color] ?? '#000'}
            strokeWidth={BRUSHES[s.size] ?? 10}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </svg>
      {!strokes.length && <span className="drawing-empty">🙈 Тут пусто — художник не успел</span>}
    </div>
  );
}

/** Холст для пальца: штрихи в координатах 0..1000. */
function DrawPad({ strokes, setStrokes }: { strokes: Stroke[]; setStrokes: (s: Stroke[]) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef<Stroke | null>(null);
  const [color, setColor] = useState(0);
  const [size, setSize] = useState(1);
  const [fill, setFill] = useState(false);

  /** Ширина холста в пикселях: по экрану, но не больше 900 — чтобы заливка считалась быстро. */
  function width() {
    const c = canvas.current;
    return c ? Math.min(900, Math.round(c.clientWidth * (window.devicePixelRatio || 1))) : 0;
  }

  function ctx2d() {
    const c = canvas.current;
    if (!c) return null;
    const w = width();
    if (c.width !== w) {
      c.width = w;
      c.height = w;
    }
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.setTransform(w / 1000, 0, 0, w / 1000, 0, 0);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    return g;
  }

  function redraw() {
    const c = canvas.current;
    if (!c) return;
    const g = renderDrawing(c, strokes, width());
    if (current.current) paintStroke(g, current.current);
  }

  useEffect(() => {
    redraw();
    const onResize = () => redraw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });

  function point(e: React.PointerEvent): [number, number] {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 1000), Math.round(((e.clientY - r.top) / r.height) * 1000)];
  }

  function down(e: React.PointerEvent) {
    e.preventDefault();
    if (fill) {
      setStrokes([...strokes, { color, size: FILL, pts: point(e) }]);
      return;
    }
    canvas.current?.setPointerCapture(e.pointerId);
    current.current = { color, size, pts: point(e) };
    redraw();
  }
  function move(e: React.PointerEvent) {
    const s = current.current;
    if (!s) return;
    const [x, y] = point(e);
    const lx = s.pts[s.pts.length - 2];
    const ly = s.pts[s.pts.length - 1];
    if (Math.hypot(x - lx, y - ly) < 5) return;
    s.pts.push(x, y);
    const g = ctx2d();
    if (!g) return;
    g.strokeStyle = PALETTE[s.color];
    g.lineWidth = BRUSHES[s.size];
    g.beginPath();
    g.moveTo(lx, ly);
    g.lineTo(x, y);
    g.stroke();
  }
  function up() {
    const s = current.current;
    current.current = null;
    if (s) setStrokes([...strokes, s]);
  }

  return (
    <div className="drawpad">
      <canvas ref={canvas} className="drawpad-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      <div className="drawpad-colors">
        {PALETTE.map((c, i) => (
          <button
            key={c}
            type="button"
            className={`drawpad-color${i === color ? ' selected' : ''}`}
            style={{ background: c }}
            aria-label={i === PALETTE.length - 1 ? 'Ластик (белый)' : `Цвет ${i + 1}`}
            onClick={() => setColor(i)}
          >
            {i === PALETTE.length - 1 ? '🧽' : ''}
          </button>
        ))}
      </div>
      <div className="drawpad-tools">
        {BRUSHES.map((b, i) => (
          <button
            key={b}
            type="button"
            className={`drawpad-brush${!fill && i === size ? ' selected' : ''}`}
            onClick={() => {
              setSize(i);
              setFill(false);
            }}
            aria-label={`Кисть ${i + 1}`}
          >
            <span style={{ width: 6 + i * 8, height: 6 + i * 8, background: PALETTE[color] === '#ffffff' ? '#ccc' : PALETTE[color] }} />
          </button>
        ))}
        <button type="button" className={`drawpad-brush drawpad-fill${fill ? ' selected' : ''}`} onClick={() => setFill(true)} aria-label="Заливка">
          🪣
        </button>
        <span className="spacer" />
        <button type="button" className="btn small" disabled={!strokes.length} onClick={() => setStrokes(strokes.slice(0, -1))}>
          ↩︎ Назад
        </button>
        <button type="button" className="btn small" disabled={!strokes.length} onClick={() => confirm('Стереть всё?') && setStrokes([])}>
          🗑
        </button>
      </div>
    </div>
  );
}

// ——— Карточка элемента цепочки ———

function verb(room: Room, item: TeleItem, step: number): string {
  const name = nameOf(room, item.by);
  if (item.auto) return step === 0 ? `${name} не успел(а) — фраза от игры:` : kindOf(step) === 'draw' ? `${name} не успел(а) нарисовать` : `${name} не успел(а) — повторяем:`;
  if (step === 0) return `${name} загадал(а):`;
  return kindOf(step) === 'draw' ? `${name} нарисовал(а):` : `${name} думает, что это:`;
}

function ItemCard({ room, item, step, likes, size = 'md' }: { room: Room; item?: TeleItem; step: number; likes?: number; size?: 'lg' | 'md' | 'sm' }) {
  if (!item) return <div className={`tele-item ${size} pending`}>…</div>;
  return (
    <div className={`tele-item ${size}`}>
      <div className="tele-item-by">
        <Avatar player={room.players?.[item.by]} size="sm" /> <span>{verb(room, item, step)}</span>
      </div>
      {kindOf(step) === 'draw' ? <Drawing data={item.draw} /> : <div className="tele-text">{item.text}</div>}
      {!!likes && <span className="tele-likes">😂 {likes}</span>}
    </div>
  );
}

// ——— ТВ ———

export function TeleTv({ room, onEnd, onAgain }: { room: Room; onEnd: () => void; onAgain: () => void }) {
  const t = useTele(room);
  useTeleSounds(room, t);
  if (!t) return null;
  if (t.stage === 'over') return <TvOver room={room} t={t} onAgain={onAgain} />;
  return (
    <div className="phase tele-tv">
      <div className="tele-top">
        <span className="round-label">
          🎨 Испорченный телефон · {t.stage === 'play' ? `шаг ${t.step + 1} из ${t.steps}` : `цепочка ${t.chain + 1} из ${t.players.length}`}
        </span>
        <span className="spacer" />
        <button className="btn ghost small" onClick={() => confirm('Закончить игру?') && onEnd()}>
          Закончить
        </button>
      </div>
      {t.stage === 'play' && <TvPlay room={room} t={t} />}
      {t.stage === 'reveal' && <TvReveal room={room} t={t} />}
    </div>
  );
}

const STEP_TITLES = {
  write: ['✍️ Придумайте фразу', 'Её нарисует сосед. Чем абсурднее — тем смешнее.'],
  draw: ['🎨 Рисуем!', 'Каждому досталась чужая фраза. Рисуйте пальцем — буквы и цифры нельзя!'],
  guess: ['🤔 Что это нарисовано?', 'Каждому достался чужой рисунок. Напишите, что на нём.'],
};

function TvPlay({ room, t }: { room: Room; t: TeleState }) {
  const [title, hint] = STEP_TITLES[t.step === 0 ? 'write' : kindOf(t.step) === 'draw' ? 'draw' : 'guess'];
  return (
    <div className="tele-play">
      <h1>{title}</h1>
      <p className="muted tele-hint">{hint}</p>
      <div className="tele-players">
        {t.players.map((uid) => {
          const done = !!itemOf(room.teleBook, chainOf(t, uid, t.step), t.step);
          const away = room.presence?.[uid] !== true;
          return (
            <div key={uid} className={`tele-player${done ? ' done' : ''}${away ? ' tele-away' : ''}`}>
              <Avatar player={room.players?.[uid]} />
              <span>{nameOf(room, uid)}</span>
              <b>{done ? '✅' : away ? '💤' : t.step % 2 ? '🖍' : '✏️'}</b>
            </div>
          );
        })}
      </div>
      {t.step === 0 && (
        <p className="muted tele-hint">Потом фраза пойдёт по кругу: рисунок → догадка → рисунок… А в конце посмотрим, что от неё осталось.</p>
      )}
    </div>
  );
}

function TvReveal({ room, t }: { room: Room; t: TeleState }) {
  const c = t.chain;
  const owner = t.players[c];
  const likes = likeCounts(room.teleLike);
  const items = [...Array(t.steps).keys()].map((s) => itemOf(room.teleBook, c, s));
  const head = (
    <h2 className="tele-chain-title">
      <Avatar player={room.players?.[owner]} /> Цепочка {nameOf(room, owner)}
    </h2>
  );
  if (t.item >= t.steps) {
    const first = items[0]?.text ?? '';
    const last = items[t.steps - 1]?.text ?? '';
    return (
      <div className="tele-reveal">
        {head}
        <div className="tele-was">
          <span>Было: «{first}»</span> <b>→</b> <span>Стало: «{last}»</span>
        </div>
        <div className="tele-strip all chain" style={{ gridTemplateColumns: `repeat(${t.steps <= 4 ? t.steps : Math.ceil(t.steps / 2)}, minmax(0, 1fr))` }}>
          {items.map((it, s) => (
            <ItemCard key={s} room={room} item={it} step={s} likes={likes[likeKey(c, s)]} size="sm" />
          ))}
        </div>
        <div className="tele-ready">
          <span className="muted">Ставьте 😂 и жмите «Готово» на телефонах:</span>
          {t.players
            .filter((u) => room.players?.[u] && !room.players[u].left)
            .map((u) => {
              const done = !!room.teleReady?.[`c${c}`]?.[u];
              const away = !done && room.presence?.[u] !== true;
              return <PlayerChip key={u} player={room.players?.[u]} dim={!done} mark={done ? '✅' : away ? '💤' : '👀'} />;
            })}
        </div>
      </div>
    );
  }
  return (
    <div className="tele-reveal">
      {head}
      <div className="tele-current" key={`${c}-${t.item}`}>
        <ItemCard room={room} item={items[t.item]} step={t.item} likes={likes[likeKey(c, t.item)]} size="lg" />
      </div>
      {t.item > 0 && (
        <div className="tele-strip">
          {items.slice(0, t.item).map((it, s) => (
            <ItemCard key={s} room={room} item={it} step={s} likes={likes[likeKey(c, s)]} size="sm" />
          ))}
        </div>
      )}
      <p className="muted tele-hint">Смешно? Жми 😂 на телефоне!</p>
    </div>
  );
}

function TvOver({ room, t, onAgain }: { room: Room; t: TeleState; onAgain: () => void }) {
  const likes = likeCounts(room.teleLike);
  const top = topItems(t, room.teleBook, likes);
  const byPlayer = likesByPlayer(t, room.teleBook, likes);
  const best = Math.max(0, ...Object.values(byPlayer));
  const stars = best > 0 ? t.players.filter((uid) => byPlayer[uid] === best) : [];
  return (
    <div className="phase end tele-over">
      <div className="round-label">Испорченный телефон окончен</div>
      {stars.length > 0 && (
        <div className="tele-stars">
          <div>
            {stars.map((uid) => (
              <Avatar key={uid} player={room.players?.[uid]} size="lg" />
            ))}
          </div>
          <h1>
            {stars.length > 1 ? 'Самые смешные' : 'Самый смешной игрок'} — {stars.map((uid) => nameOf(room, uid)).join(', ')}! ({best} 😂)
          </h1>
        </div>
      )}
      {top.length > 0 ? (
        <>
          <h2>Хиты вечера</h2>
          <div className="tele-strip all" style={{ gridTemplateColumns: `repeat(${top.length}, minmax(0, 22em))` }}>
            {top.map((x) => (
              <ItemCard key={`${x.c}-${x.s}`} room={room} item={x.item} step={x.s} likes={x.likes} size="sm" />
            ))}
          </div>
        </>
      ) : (
        <h1>Спасибо за игру! 🎨</h1>
      )}
      {room.teleAlbum && <p className="muted">📸 Альбом партии сохранён — на главной странице сайта, кнопка «Альбомы».</p>}
      <button className="btn primary big" onClick={onAgain}>
        В лобби 🔁
      </button>
    </div>
  );
}

function useTeleSounds(room: Room, t: TeleState | null) {
  const prev = useRef('');
  const key = t ? `${t.stage}:${t.step}:${t.chain}:${t.item}` : '';
  useEffect(() => {
    if (!t || key === prev.current) return;
    const first = !prev.current;
    prev.current = key;
    if (first) return;
    if (t.stage === 'play') sfx.phase();
    if (t.stage === 'over') sfx.win();
    if (t.stage !== 'reveal') return;
    sfx.reveal();
    if (t.item < t.steps && kindOf(t.item) === 'text' && isVoiceOn()) {
      const text = itemOf(room.teleBook, t.chain, t.item)?.text;
      if (text) speak(t.item === 0 ? `Было: ${text}` : t.item === t.steps - 1 ? `Стало: ${text}` : text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

// ——— Телефон ———

export function TelePhone({ room, code, uid }: { room: Room; code: string; uid: string }) {
  const t = useTele(room);
  if (!t) return null;
  if (!t.players.includes(uid))
    return (
      <div className="phone-center">
        <h2>Игра уже идёт 🎨</h2>
        <p className="muted">Смотри на экран — в следующей партии ты тоже будешь рисовать.</p>
      </div>
    );
  if (t.stage === 'play') return <PhonePlay key={`${t.step}:${room.state.game}`} room={room} code={code} uid={uid} t={t} />;
  if (t.stage === 'reveal') return <PhoneReveal room={room} code={code} uid={uid} t={t} />;
  return <PhoneOver room={room} code={code} uid={uid} t={t} />;
}

function PhonePlay({ room, code, uid, t }: { room: Room; code: string; uid: string; t: TeleState }) {
  const step = t.step;
  const kind = kindOf(step);
  const c = chainOf(t, uid, step);
  const prev = step > 0 ? itemOf(room.teleBook, c, step - 1) : undefined;
  const [text, setText] = useState(() => (step === 0 ? randomPrompt() : ''));
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [sent, setSent] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const now = useNow(250);
  const mineIn = itemOf(room.teleBook, c, step);
  const done = sent || (!!mineIn && !editing);
  const drawData = useMemo(() => encodeDrawing(strokes), [strokes]);
  const tooBig = drawData.length > MAX_DRAW;
  // Рисунок или фраза ещё не отправлены — автообновление подождёт.
  const unsaved = !done && (kind === 'draw' ? strokes.length > 0 : step > 0 && text.trim().length > 0);
  useEffect(() => {
    setDirty('tele-play', unsaved);
    return () => setDirty('tele-play', false);
  }, [unsaved]);

  async function send(auto = false) {
    if (done) return;
    const payload = kind === 'draw' ? { step, draw: drawData } : { step, text: text.trim().slice(0, MAX_TEXT) };
    if (kind === 'text' && !payload.text) return;
    if (kind === 'draw' && (tooBig || (!auto && !strokes.length))) return;
    setSent(true);
    setEditing(false);
    try {
      setError('');
      await set(ref(db, `rooms/${code}/teleAct/${uid}`), payload);
    } catch (e) {
      setSent(false);
      setError(errorText(e));
    }
  }

  // За полторы секунды до конца отправляем то, что есть: недорисованное лучше, чем ничего.
  const deadline = t.deadline;
  useEffect(() => {
    if (!done && deadline > 0 && serverNow() >= deadline - 1500 && (kind === 'draw' ? strokes.length > 0 : text.trim())) void send(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  if (done) {
    const ready = t.players.filter((p) => itemOf(room.teleBook, chainOf(t, p, step), step)).length;
    return (
      <div className="phone-center">
        <h2>Готово! 👍</h2>
        <p className="muted">
          Ждём остальных: готово {ready} из {t.players.length}
        </p>
        {kind === 'draw' && strokes.length > 0 && <Drawing data={drawData} className="tele-mine" />}
        {mineIn && !mineIn.auto && mineIn.by === uid && (kind === 'text' ? !!text : strokes.length > 0) && (
          <button
            type="button"
            className="btn"
            onClick={async () => {
              setEditing(true);
              setSent(false);
              try {
                await set(ref(db, `rooms/${code}/teleAct/${uid}`), { step, edit: true });
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            {kind === 'draw' ? '✏️ Дорисовать' : '✏️ Исправить'}
          </button>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  return (
    <div className="phone-center tele-phone">
      {step === 0 && (
        <>
          <h2>✍️ Придумай фразу</h2>
          <p className="muted">Её нарисует сосед. Смешно, но чтобы можно было нарисовать. Можно взять подсказку.</p>
          <div className="field tele-field">
            <input maxLength={MAX_TEXT} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
          </div>
          <button type="button" className="btn small" onClick={() => setText(randomPrompt())}>
            🎲 Другая подсказка
          </button>
        </>
      )}
      {kind === 'draw' && (
        <>
          <p className="tele-task">
            Нарисуй:
            <br />
            <b>{prev?.text ?? '…'}</b>
          </p>
          <DrawPad strokes={strokes} setStrokes={setStrokes} />
          {tooBig && <p className="error">Слишком сложный рисунок — убери пару штрихов.</p>}
        </>
      )}
      {kind === 'text' && step > 0 && (
        <>
          <h2>🤔 Что тут нарисовано?</h2>
          <Drawing data={prev?.draw} className="tele-guess" />
          <div className="field tele-field">
            <input maxLength={MAX_TEXT} placeholder="Это…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
          </div>
        </>
      )}
      <button className="btn primary big" disabled={kind === 'draw' ? !strokes.length || tooBig : !text.trim()} onClick={() => send()}>
        {kind === 'draw' ? 'Готово ✅' : 'Отправить'}
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function LikeButton({ room, code, uid, c, s }: { room: Room; code: string; uid: string; c: number; s: number }) {
  const key = likeKey(c, s);
  const on = !!room.teleLike?.[key]?.[uid];
  const count = Object.values(room.teleLike?.[key] ?? {}).filter(Boolean).length;
  return (
    <button
      type="button"
      className={`btn small tele-like${on ? ' on' : ''}`}
      onClick={() => {
        navigator.vibrate?.(20);
        void set(ref(db, `rooms/${code}/teleLike/${key}/${uid}`), on ? null : true);
      }}
    >
      😂 {count || ''}
    </button>
  );
}

function PhoneReveal({ room, code, uid, t }: { room: Room; code: string; uid: string; t: TeleState }) {
  const c = t.chain;
  const open = Math.min(t.item, t.steps - 1);
  const rows = [...Array(open + 1).keys()].reverse();
  return (
    <div className="phone-center tele-phone">
      <h2>
        Цепочка {nameOf(room, t.players[c])}
        {t.players[c] === uid && ' (твоя!)'}
      </h2>
      <p className="muted">Жми 😂 на том, что рассмешило.</p>
      {t.item >= t.steps && <ReadyButton room={room} code={code} uid={uid} t={t} />}
      <div className="tele-phone-list">
        {rows.map((s) => {
          const item = itemOf(room.teleBook, c, s);
          if (!item) return null;
          return (
            <div key={s} className="tele-phone-row">
              <ItemCard room={room} item={item} step={s} size="sm" />
              {item.by !== uid && !item.auto && <LikeButton room={room} code={code} uid={uid} c={c} s={s} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ReadyButton({ room, code, uid, t }: { room: Room; code: string; uid: string; t: TeleState }) {
  const key = `c${t.chain}`;
  const done = !!room.teleReady?.[key]?.[uid];
  if (!t.players.includes(uid)) return null;
  if (done) {
    const left = readyWaiting(t, onlineOf(room), room.teleReady).length;
    return <p className="tele-ready-wait">✅ Ждём остальных{left ? `: ещё ${left}` : '…'}</p>;
  }
  return (
    <button
      type="button"
      className="btn primary big tele-ready-btn"
      onClick={() => {
        navigator.vibrate?.(30);
        void set(ref(db, `rooms/${code}/teleReady/${key}/${uid}`), true);
      }}
    >
      Готово ➡️
    </button>
  );
}

function PhoneOver({ room, code, uid, t }: { room: Room; code: string; uid: string; t: TeleState }) {
  const now = useNow(1000);
  const isVip = vipId(room, now) === uid;
  const mine = likesByPlayer(t, room.teleBook, likeCounts(room.teleLike))[uid] ?? 0;
  return (
    <div className="phone-center">
      <h2>Игра окончена 🎨</h2>
      <p className="big-number">{mine} 😂</p>
      <p className="muted">Столько 😂 собрали твои фразы и рисунки. Смотри хиты на экране!</p>
      {room.teleAlbum && (
        <a className="btn big" href={`#/album/${room.teleAlbum}`} target="_blank" rel="noreferrer">
          📸 Альбом партии
        </a>
      )}
      {isVip ? (
        <button className="btn primary big" onClick={() => set(ref(db, `rooms/${code}/control`), { action: 'again', by: uid })}>
          В лобби 🔁
        </button>
      ) : (
        <p className="muted">VIP может вернуть всех в лобби.</p>
      )}
    </div>
  );
}
