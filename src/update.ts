// Автообновление: CI после выкладки пишет номер версии в meta/version.
// Открытые страницы видят новую версию и перезагружаются сами — в момент, когда ничего не потеряется:
// никто не печатает и не рисует, и пару секунд не было касаний. Всё состояние игры в базе,
// так что после перезагрузки ТВ и телефоны продолжают с того же места.
import { useEffect, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import { db } from './firebase';

export const APP_VERSION = __APP_VERSION__;

const dirty = new Set<string>();
/** Отметить, что на экране есть несохранённое (рисунок, ответ) — перезагрузку отложим. */
export function setDirty(key: string, on: boolean) {
  if (on) dirty.add(key);
  else dirty.delete(key);
}

let lastInput = Date.now();
const QUIET_MS = 4000;

function safeNow(): boolean {
  if (dirty.size) return false;
  if (Date.now() - lastInput < QUIET_MS) return false;
  const el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.value.trim()) return false;
  return true;
}

const TRIED_KEY = 'update-tried';

/** Подписка на новую версию. Возвращает true, пока ждём удобного момента для перезагрузки. */
export function useAutoUpdate(): boolean {
  const [latest, setLatest] = useState('');
  useEffect(() => {
    if (APP_VERSION === 'dev') return;
    const mark = () => (lastInput = Date.now());
    window.addEventListener('pointerdown', mark, true);
    window.addEventListener('keydown', mark, true);
    let off = () => {};
    let retry = 0;
    const subscribe = () => {
      off = onValue(
        ref(db, 'meta/version'),
        (s) => setLatest(typeof s.val() === 'string' ? s.val() : ''),
        // Нет доступа (правила ещё не опубликованы) — попробуем позже.
        () => (retry = window.setTimeout(subscribe, 60_000)),
      );
    };
    subscribe();
    return () => {
      off();
      clearTimeout(retry);
      window.removeEventListener('pointerdown', mark, true);
      window.removeEventListener('keydown', mark, true);
    };
  }, []);

  const pending = !!latest && latest !== APP_VERSION;
  useEffect(() => {
    if (!pending) return;
    // Защита от бесконечных перезагрузок: если кэш ещё отдаёт старую страницу — не больше раза в 2 минуты.
    const tried = JSON.parse(sessionStorage.getItem(TRIED_KEY) ?? '{}') as { v?: string; at?: number; n?: number };
    const sameTarget = tried.v === latest;
    if (sameTarget && (tried.n ?? 0) >= 5) return;
    const wait = sameTarget ? Math.max(0, (tried.at ?? 0) + 120_000 - Date.now()) : 0;
    let id = 0;
    const start = window.setTimeout(() => {
      id = window.setInterval(() => {
        if (!safeNow()) return;
        sessionStorage.setItem(TRIED_KEY, JSON.stringify({ v: latest, at: Date.now(), n: sameTarget ? (tried.n ?? 0) + 1 : 1 }));
        location.reload();
      }, 1000);
    }, wait);
    return () => {
      clearTimeout(start);
      clearInterval(id);
    };
  }, [pending, latest]);
  return pending;
}
