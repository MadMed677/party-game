import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously, type User } from 'firebase/auth';
import {
  connectDatabaseEmulator,
  getDatabase,
  goOffline,
  goOnline,
  onDisconnect,
  onValue,
  ref,
  remove,
  serverTimestamp,
  set,
} from 'firebase/database';
import { firebaseConfig } from './firebaseConfig';

const useEmulators = import.meta.env.VITE_USE_EMULATORS === '1';

export const isFirebaseConfigured =
  useEmulators || !Object.values(firebaseConfig).some((v) => v.includes('TODO'));

export const app = initializeApp(
  useEmulators
    ? {
        apiKey: 'demo-key',
        authDomain: 'localhost',
        projectId: 'demo-party',
        databaseURL: `http://${location.hostname}:9000?ns=demo-party`,
        appId: 'demo',
      }
    : firebaseConfig,
);
export const auth = getAuth(app);
export const db = getDatabase(app);

if (useEmulators) {
  connectAuthEmulator(auth, `http://${location.hostname}:9099`, { disableWarnings: true });
  connectDatabaseEmulator(db, location.hostname, 9000);
}

/** Незаметный анонимный вход: uid живёт в браузере, поэтому после перезагрузки игрок возвращается в игру.
 *  Один общий промис: иначе два одновременных вызова создадут двух разных анонимов. */
let userPromise: Promise<User> | null = null;
export function ensureUser(): Promise<User> {
  userPromise ??= (async () => {
    await auth.authStateReady();
    if (auth.currentUser) return auth.currentUser;
    return (await signInAnonymously(auth)).user;
  })();
  userPromise.catch(() => {
    userPromise = null;
  });
  return userPromise;
}

// Разница между часами сервера и телефона: таймеры у всех показывают одно и то же.
let serverOffset = 0;
onValue(ref(db, '.info/serverTimeOffset'), (s) => {
  serverOffset = Number(s.val()) || 0;
});
export function serverNow(): number {
  return Date.now() + serverOffset;
}

/** Отмечает игрока «в сети», пока открыта вкладка. */
export function trackPresence(code: string, uid: string): () => void {
  const presenceRef = ref(db, `rooms/${code}/presence/${uid}`);
  const unsub = onValue(ref(db, '.info/connected'), (s) => {
    if (s.val() !== true) return;
    // При обрыве сервер запишет время — игрок ещё несколько минут считается «отошёл», а не «вышел».
    // Если в базе старые правила (только true), откатываемся на удаление.
    onDisconnect(presenceRef)
      .set(serverTimestamp())
      .catch(() => onDisconnect(presenceRef).remove())
      .then(() => set(presenceRef, true))
      .catch(() => {});
  });
  return () => {
    unsub();
    remove(presenceRef).catch(() => {});
  };
}

// Телефоны «усыпляют» фоновые вкладки — при возвращении переподключаемся сразу.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 3000) {
    goOffline(db);
    goOnline(db);
  }
});

export function errorText(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (code.includes('PERMISSION_DENIED') || code === 'permission-denied') return 'Нет прав на это действие.';
  if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation')
    return 'В Firebase не включён анонимный вход (Authentication → Sign-in method → Anonymous).';
  if (code === 'auth/network-request-failed') return 'Нет связи с сервером. Проверь интернет.';
  return (e as Error)?.message || 'Что-то пошло не так.';
}
