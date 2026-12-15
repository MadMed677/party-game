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
