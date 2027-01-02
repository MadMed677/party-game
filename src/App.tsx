import { useEffect, useState } from 'react';
import { isFirebaseConfigured } from './firebase';
import Home from './pages/Home';
import Tv from './pages/Tv';
import Player from './pages/Player';
import Demo from './pages/Demo';
import Studio from './pages/Studio';
import { AlbumList, AlbumView } from './pages/Album';
import { Snow } from './components';
import { useAutoUpdate } from './update';

// Адреса: #/ — главная, #/tv/1234 — экран ТВ, #/1234 — телефон игрока, #/voice — студия озвучки.
function parseHash(): { page: 'home' | 'tv' | 'play' | 'demo' | 'voice' | 'albums' | 'album'; code: string } {
  const h = location.hash.replace(/^#\/?/, '');
  if (h.startsWith('albums')) return { page: 'albums', code: '' };
  const album = h.match(/^album\/([\w-]+)/);
  if (album) return { page: 'album', code: album[1] };
  if (h.startsWith('voice')) return { page: 'voice', code: '' };
  const demo = h.match(/^demo\/([\w-]+)/);
  if (demo) return { page: 'demo', code: demo[1] };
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
  const updating = useAutoUpdate();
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
      {updating && <div className="update-toast">✨ Есть обновление — применится само через пару секунд</div>}
      {route.page === 'tv' && <Tv key={route.code} code={route.code} />}
      {route.page === 'play' && <Player key={route.code} code={route.code} />}
      {route.page === 'home' && <Home />}
      {route.page === 'demo' && <Demo screen={route.code} />}
      {route.page === 'voice' && <Studio />}
      {route.page === 'albums' && <AlbumList />}
      {route.page === 'album' && <AlbumView key={route.code} id={route.code} />}
    </>
  );
}
