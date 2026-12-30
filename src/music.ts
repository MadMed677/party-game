// Фоновая музыка на ТВ. Треки — Kevin MacLeod (incompetech.com), лицензия CC BY 4.0, см. public/music/CREDITS.txt.
import { isMuted } from './sound';
import { voiceBusy } from './voice';

export type MusicMood = 'lobby' | 'quip' | 'quiz' | 'poker' | 'off';

const PLAYLISTS: Record<Exclude<MusicMood, 'off'>, string[]> = {
  lobby: ['jingle-bells', 'carefree', 'deck-the-halls-b', 'local-forecast-elevator'],
  quip: ['monkeys-spinning-monkeys', 'fluffing-a-duck', 'sneaky-snitch'],
  quiz: ['investigations', 'sneaky-snitch', 'fluffing-a-duck'],
  poker: ['wallpaper', 'local-forecast-elevator'],
};

/** Громкость: в лобби погромче, во время игры — фоном, под голос дилера — почти не слышно. */
const VOLUME = { lobby: 0.35, game: 0.13, ducked: 0.04 };

const KEY = 'music';
export const isMusicOn = () => localStorage.getItem(KEY) !== '0';
export function setMusicOn(on: boolean) {
  localStorage.setItem(KEY, on ? '1' : '0');
  update();
}

let audio: HTMLAudioElement | null = null;
let mood: MusicMood = 'off';
let index = 0;
let timer = 0;

const url = (name: string) => `${import.meta.env.BASE_URL}music/${name}.mp3`;

function playNext() {
  if (mood === 'off') return;
  const list = PLAYLISTS[mood];
  const name = list[index++ % list.length];
  audio ??= new Audio();
  audio.src = url(name);
  audio.volume = target();
  audio.onended = playNext;
  audio.play().catch(() => {});
}

function target() {
  if (mood === 'lobby') return VOLUME.lobby;
  return voiceBusy() ? VOLUME.ducked : VOLUME.game;
}

function update() {
  const on = isMusicOn() && !isMuted() && mood !== 'off';
  if (!on) {
    audio?.pause();
    return;
  }
  if (!audio || !audio.src) return playNext();
  if (audio.paused) audio.play().catch(() => {});
  // Плавно подводим громкость к нужной.
  const t = target();
  const v = audio.volume;
  audio.volume = Math.abs(t - v) < 0.02 ? t : v + (t - v) * 0.3;
}

/** Сменить настроение: новый плейлист начинается со случайного трека. */
export function setMusicMood(next: MusicMood) {
  if (next === mood) return;
  mood = next;
  if (next !== 'off') {
    index = Math.floor(Math.random() * PLAYLISTS[next].length);
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
    }
  }
  if (!timer) {
    timer = window.setInterval(update, 250);
    // Браузер не даёт играть звук до первого клика — пробуем снова после него.
    window.addEventListener('pointerdown', () => update());
  }
  update();
}
