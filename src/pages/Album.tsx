import { useEffect, useState } from 'react';
import { get, ref } from 'firebase/database';
import { db, errorText } from '../firebase';
import { useUser } from '../hooks';
import { decodeDrawing, itemOf, kindOf, likeKey, type TeleItem } from '../tele';
import type { Album, AlbumIndexEntry } from '../album';
import { Drawing, renderDrawing } from './Tele';
import { go } from '../App';

const when = (at: number) => new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Список сохранённых партий. */
export function AlbumList() {
  const { user, error: authError } = useUser();
  const [list, setList] = useState<[string, AlbumIndexEntry][] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!user) return;
    get(ref(db, 'albumIndex'))
      .then((s) => setList(Object.entries((s.val() ?? {}) as Record<string, AlbumIndexEntry>).sort((a, b) => b[1].at - a[1].at)))
      .catch((e) => setError(errorText(e)));
  }, [user]);
  return (
    <div className="screen album-page">
      <button className="btn small" onClick={() => go('')}>
        ← На главную
      </button>
      <h1>📸 Альбомы «Испорченного телефона»</h1>
      {(authError || error) && <p className="error">{authError || error}</p>}
      {!list && !error && <p className="muted">Загрузка…</p>}
      {list && !list.length && <p className="muted">Пока пусто: альбом сохраняется сам, когда партия заканчивается.</p>}
      <div className="album-list">
        {list?.map(([id, a]) => (
          <button key={id} className="card album-entry" onClick={() => go(`album/${id}`)}>
            <b>{when(a.at)}</b>
            <span className="muted">Комната {a.code}</span>
            <span>{a.names}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const itemLabel = (album: Album, item: TeleItem | undefined, s: number) => {
  const who = item ? (album.players[item.by]?.name ?? '???') : '???';
  if (s === 0) return `${who} загадал(а)`;
  return kindOf(s) === 'draw' ? `${who} нарисовал(а)` : `${who} думает, что это`;
};

/** Одна партия: все цепочки. */
export function AlbumView({ id }: { id: string }) {
  const { user, error: authError } = useUser();
  const [album, setAlbum] = useState<Album | null | undefined>(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!user) return;
    get(ref(db, `albums/${id}`))
      .then((s) => setAlbum((s.val() as Album) ?? null))
      .catch((e) => setError(errorText(e)));
  }, [user, id]);

  return (
    <div className="screen album-page">
      <button className="btn small" onClick={() => go('albums')}>
        ← Все альбомы
      </button>
      {(authError || error) && <p className="error">{authError || error}</p>}
      {album === undefined && !error && <p className="muted">Загрузка…</p>}
      {album === null && <p className="muted">Альбом не найден.</p>}
      {album && (
        <>
          <h1>📸 {when(album.at)}</h1>
          <p className="muted">
            Комната {album.code} · {album.order.map((u) => album.players[u]?.name).join(', ')}
          </p>
          <button className="btn primary big" onClick={() => downloadAlbum(id, album)}>
            💾 Скачать альбом
          </button>
          {album.order.map((owner, c) => (
            <section key={c} className="album-chain">
              <h2>
                {album.players[owner]?.avatar} Цепочка {album.players[owner]?.name}
              </h2>
              <div className="album-items">
                {[...Array(album.steps).keys()].map((s) => {
                  const item = itemOf(album.book, c, s);
                  const likes = album.likes?.[likeKey(c, s)];
                  return (
                    <div key={s} className="album-item">
                      <small className="muted">
                        {itemLabel(album, item, s)}
                        {likes ? ` · 😂 ${likes}` : ''}
                      </small>
                      {kindOf(s) === 'draw' ? <Drawing data={item?.draw} /> : <div className="album-text">{item?.text ?? '…'}</div>}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

/** Один HTML-файл со всеми фразами и рисунками (рисунки — картинками внутри файла). */
function downloadAlbum(id: string, album: Album) {
  const canvas = document.createElement('canvas');
  const png = (data: string | undefined) => {
    renderDrawing(canvas, decodeDrawing(data), 600);
    return canvas.toDataURL('image/png');
  };
  const chains = album.order
    .map((owner, c) => {
      const items = [...Array(album.steps).keys()]
        .map((s) => {
          const item = itemOf(album.book, c, s);
          const likes = album.likes?.[likeKey(c, s)];
          const body = kindOf(s) === 'draw' ? `<img src="${png(item?.draw)}" alt="">` : `<div class="t">${esc(item?.text ?? '…')}</div>`;
          return `<div class="i"><small>${esc(itemLabel(album, item, s))}${likes ? ` · 😂 ${likes}` : ''}</small>${body}</div>`;
        })
        .join('');
      return `<section><h2>${esc(album.players[owner]?.avatar ?? '')} Цепочка ${esc(album.players[owner]?.name ?? '')}</h2><div class="c">${items}</div></section>`;
    })
    .join('');
  const title = `Испорченный телефон — ${when(album.at)}`;
  const html = `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#fff8e7;color:#1d1d1b;margin:0;padding:24px;max-width:1100px;margin:auto}
h1{margin:0 0 4px}section{margin:32px 0}.c{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
.i{display:flex;flex-direction:column;gap:6px}small{color:#777}.t{background:#1d1d1b;color:#fff;font-weight:700;font-size:1.2em;padding:14px;border-radius:14px}
img{width:100%;border-radius:14px;box-shadow:0 2px 8px #0002;background:#fff}</style></head>
<body><h1>🎨 ${esc(title)}</h1><p>Комната ${esc(album.code)} · ${esc(album.order.map((u) => album.players[u]?.name ?? '').join(', '))}</p>${chains}</body></html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = `telefon-${id}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
