import { useEffect, useState } from 'react';
import { isFirebaseConfigured } from './firebase';
import Home from './pages/Home';
import Tv from './pages/Tv';
import Player from './pages/Player';
import { Snow } from './components';

// Адреса: #/ — главная, #/tv/1234 — экран ТВ, #/1234 — телефон игрока.
function parseHash(): { page: 'home' | 'tv' | 'play'; code: string } {
  const h = location.hash.replace(/^#\/?/, '');
  const tv = h.match(/^tv\/(\d{4})/);
  if (tv) return { page: 'tv', code: tv[1] };
  const play = h.match(/^(\d{4})/);
  if (play) return { page: 'play', code: play[1] };
  return { page: 'home', code: '' };
}

export function go(path: string) {
  location.hash = `#/${path}`;
}

export default function App() {
  const [route, setRoute] = useState(parseHash);
  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (!isFirebaseConfigured) {
    return (
      <div className="screen center">
        <div className="card">
          <h2>Firebase ещё не настроен</h2>
          <p>Впиши адрес Realtime Database в src/firebaseConfig.ts.</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Snow />
      {route.page === 'tv' && <Tv key={route.code} code={route.code} />}
      {route.page === 'play' && <Player key={route.code} code={route.code} />}
      {route.page === 'home' && <Home />}
    </>
  );
}
