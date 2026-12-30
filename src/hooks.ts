import { useEffect, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import type { User } from 'firebase/auth';
import { db, ensureUser, errorText, serverNow } from './firebase';
import type { Room } from './types';

export function useUser(): { user: User | null; error: string } {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    ensureUser().then(setUser, (e) => setError(errorText(e)));
  }, []);
  return { user, error };
}

/** Подписка на комнату. undefined — грузится, null — комнаты нет. */
export function useRoom(code: string, enabled = true): { room: Room | null | undefined; error: string } {
  const [room, setRoom] = useState<Room | null | undefined>(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!enabled) return;
    return onValue(
      ref(db, `rooms/${code}`),
      (s) => setRoom((s.val() as Room) ?? null),
      (e) => setError(errorText(e)),
    );
  }, [code, enabled]);
  return { room, error };
}

/** Текущее время по часам сервера, обновляется несколько раз в секунду. */
export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(serverNow());
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function secondsLeft(deadline: number, now: number): number {
  if (!deadline) return 0;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/**
 * Не даём экрану гаснуть, пока страница открыта (Screen Wake Lock API).
 * Браузер снимает блокировку, когда вкладка скрыта, — при возвращении берём её снова.
 */
export function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void>; released: boolean };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock;
    if (!wl) return;
    let lock: Sentinel | null = null;
    let alive = true;
    const grab = () => {
      if (!alive || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      wl.request('screen').then(
        (l) => {
          if (alive) lock = l;
          else l.release().catch(() => {});
        },
        () => {},
      );
    };
    grab();
    document.addEventListener('visibilitychange', grab);
    // Некоторые браузеры разрешают блокировку только после клика.
    window.addEventListener('pointerdown', grab);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', grab);
      window.removeEventListener('pointerdown', grab);
      lock?.release().catch(() => {});
    };
  }, []);
}
