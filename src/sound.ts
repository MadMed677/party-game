// Простые звуки на Web Audio — без файлов. Играют только на ТВ.
let ctx: AudioContext | null = null;
let muted = localStorage.getItem('muted') === '1';

export function isMuted() {
  return muted;
}
export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem('muted', m ? '1' : '0');
}

/** Вызывать из обработчика клика: браузеры разрешают звук только после действия пользователя. */
export function unlockAudio() {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.15) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(vol, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

/** Короткий шум — щелчок карты о стол. */
function snap(start: number, vol = 0.35) {
  if (!ctx || muted) return;
  const len = Math.floor(ctx.sampleRate * 0.06);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 1200;
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(ctx.currentTime + start);
}

export const sfx = {
  /** Карты на столе: n щелчков подряд и аккорд. */
  cards: (n: number) => {
    for (let i = 0; i < n; i++) snap(i * 0.22);
    [659, 880].forEach((f, i) => tone(f, n * 0.22 + i * 0.08, 0.3, 'triangle', 0.12));
  },
  /** Фишки: россыпь щелчков. */
  chips: (n = 4) => {
    for (let i = 0; i < n; i++) snap(i * 0.06, 0.25);
  },
  /** Олл-ин: барабанная дробь. */
  drum: () => {
    for (let i = 0; i < 14; i++) snap(i * 0.07, 0.15 + i * 0.02);
    tone(110, 1.0, 0.5, 'sawtooth', 0.12);
  },
  /** Смена хода: «динь-дон». */
  turn: () => {
    tone(988, 0, 0.35, 'sine', 0.2);
    tone(740, 0.18, 0.5, 'sine', 0.2);
  },
  join: () => {
    tone(660, 0, 0.12, 'triangle');
    tone(990, 0.08, 0.18, 'triangle');
  },
  tick: () => tone(880, 0, 0.06, 'square', 0.05),
  phase: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.09, 0.25, 'triangle')),
  reveal: () => [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.07, 0.3, 'triangle', 0.12)),
  bonus: () => [784, 988, 1175, 1568, 1175, 1568].forEach((f, i) => tone(f, i * 0.08, 0.25, 'square', 0.07)),
  sad: () => [392, 370, 349, 330].forEach((f, i) => tone(f, i * 0.18, 0.3, 'sawtooth', 0.06)),
  win: () =>
    [523, 523, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3, 'triangle', 0.14)),
};
