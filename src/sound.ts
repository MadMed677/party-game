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

export const sfx = {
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
