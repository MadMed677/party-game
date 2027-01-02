// Экран не гаснет, пока открыта игра.
// 1) Wake Lock API — телефоны (iOS 16.4+, Android Chrome) и новые браузеры.
// 2) Запасной трюк для браузеров ТВ: крошечное беззвучное видео по кругу —
//    многие телевизоры не включают заставку и энергосбережение, пока «идёт видео».
import { useEffect, useState } from 'react';

export type AwakeStatus = 'lock' | 'video' | 'waiting' | 'none';

type Sentinel = { release: () => Promise<void>; addEventListener?: (t: string, f: () => void) => void };

let sentinel: Sentinel | null = null;
let video: HTMLVideoElement | null = null;
let status: AwakeStatus = 'waiting';
const listeners = new Set<(s: AwakeStatus) => void>();

function setStatus(s: AwakeStatus) {
  status = s;
  listeners.forEach((f) => f(s));
}

async function tryLock(): Promise<boolean> {
  const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock;
  if (!wl || document.visibilityState !== 'visible') return false;
  try {
    sentinel = await wl.request('screen');
    sentinel.addEventListener?.('release', () => {
      sentinel = null;
      if (status === 'lock') setStatus('waiting');
    });
    return true;
  } catch {
    return false;
  }
}

async function tryVideo(): Promise<boolean> {
  if (!video) {
    video = document.createElement('video');
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    video.muted = true;
    video.loop = true;
    video.title = 'keep awake';
    // Не display:none — иначе некоторые браузеры не считают видео играющим.
    Object.assign(video.style, { position: 'fixed', left: '0', bottom: '0', width: '2px', height: '2px', opacity: '0.01', pointerEvents: 'none', zIndex: '-1' });
    const base = import.meta.env.BASE_URL;
    for (const [src, type] of [[`${base}keepawake.webm`, 'video/webm'], [`${base}keepawake.mp4`, 'video/mp4']]) {
      const s = document.createElement('source');
      s.src = src;
      s.type = type;
      video.appendChild(s);
    }
    document.body.appendChild(video);
  }
  try {
    await video.play();
    return !video.paused;
  } catch {
    return false;
  }
}

/** Пытаемся не дать экрану погаснуть. Зовём при загрузке и после каждого нажатия. */
async function acquire(useVideo: boolean) {
  if (sentinel) return setStatus('lock');
  if (await tryLock()) return setStatus('lock');
  if (useVideo && (await tryVideo())) return setStatus('video');
  setStatus(useVideo ? 'waiting' : 'none');
}

/** Держать экран включённым. video — включить запасной трюк с видео (для ТВ). */
export function useKeepAwake(useVideo = false): AwakeStatus {
  const [s, setS] = useState<AwakeStatus>(status);
  useEffect(() => {
    listeners.add(setS);
    acquire(useVideo);
    // Без нажатия браузер может не дать ни блокировку, ни видео — пробуем снова на любое действие.
    const again = () => {
      if (!sentinel || (useVideo && video?.paused)) acquire(useVideo);
    };
    const onVisible = () => document.visibilityState === 'visible' && acquire(useVideo);
    window.addEventListener('pointerdown', again);
    window.addEventListener('keydown', again);
    document.addEventListener('visibilitychange', onVisible);
    // Блокировку иногда снимают молча (энергосбережение, смена вкладки) — проверяем раз в минуту.
    const id = setInterval(again, 60_000);
    return () => {
      listeners.delete(setS);
      window.removeEventListener('pointerdown', again);
      window.removeEventListener('keydown', again);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(id);
    };
  }, [useVideo]);
  return s;
}
