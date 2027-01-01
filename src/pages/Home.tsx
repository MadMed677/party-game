import { useState } from 'react';
import { ref, serverTimestamp, set } from 'firebase/database';
import { db, errorText } from '../firebase';
import { useUser } from '../hooks';
import { initialState, randomCode } from '../game';
import { unlockAudio } from '../sound';
import { go } from '../App';
import { Logo } from '../components';

/** ?fast=0.1 в адресе — все таймеры в 10 раз короче (для проверки). */
function speedFromUrl(): number | undefined {
  const v = Number(new URLSearchParams(location.search).get('fast'));
  return v > 0 && v <= 1 ? v : undefined;
}

export default function Home() {
  const { user, error: authError } = useUser();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function createRoom() {
    if (!user) return;
    unlockAudio();
    setBusy(true);
    setError('');
    for (let attempt = 0; attempt < 8; attempt++) {
      const c = randomCode();
      try {
        // Правила базы не дают перезаписать чужую комнату: занятый код просто даст ошибку — пробуем другой.
        await set(ref(db, `rooms/${c}`), {
          host: user.uid,
          createdAt: serverTimestamp(),
          state: initialState(),
          ...(speedFromUrl() ? { speed: speedFromUrl() } : {}),
        });
        go(`tv/${c}`);
        return;
      } catch (e) {
        if (attempt === 7) setError(errorText(e));
      }
    }
    setBusy(false);
  }

  function join(e: React.FormEvent) {
    e.preventDefault();
    if (/^\d{4}$/.test(code)) go(code);
  }

  return (
    <div className="screen home">
      <Logo />
      <p className="tagline">Новогодняя игра, где побеждает самый смешной ответ</p>

      <form className="card join-card" onSubmit={join}>
        <h2>Я играю с телефона</h2>
        <input
          className="code-input"
          inputMode="numeric"
          autoComplete="off"
          maxLength={4}
          placeholder="Код комнаты"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
          aria-label="Код комнаты"
        />
        <button className="btn primary" disabled={code.length !== 4}>
          Войти в игру
        </button>
      </form>

      <div className="card host-card">
        <h2>Я — телевизор</h2>
        <p className="muted">Открой эту страницу на ноутбуке, подключённом к ТВ, и создай комнату. Игроки зайдут по QR-коду.</p>
        <button className="btn" onClick={createRoom} disabled={!user || busy}>
          {busy ? 'Создаю…' : '📺 Создать игру'}
        </button>
      </div>

      {(error || authError) && <p className="error">{error || authError}</p>}

      <button className="btn ghost small" onClick={() => go('voice')}>
        🎙 Озвучить дилера для покера
      </button>

      <details className="card rules">
        <summary>Как играть</summary>
        <ol>
          <li>Каждый получает на телефон два задания — допиши смешной ответ.</li>
          <li>На ТВ ответы сходятся в дуэлях, анонимно. Остальные голосуют, какой смешнее.</li>
          <li>Очки — по доле голосов. Все голоса у тебя — бонус «Мордой в оливье!».</li>
          <li>Одинаковые ответы — «Джинкс», оба без очков.</li>
          <li>Два раунда (во втором очки ×2) и финал: одно задание на всех и три голоса у каждого.</li>
        </ol>
      </details>
      <button className="btn" onClick={() => go('albums')}>
        📸 Альбомы «Испорченного телефона»
      </button>
    </div>
  );
}
