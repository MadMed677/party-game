// Альбомы «Испорченного телефона»: законченная партия сохраняется навсегда (albums/{id}),
// чтобы потом посмотреть и скачать. В комнате фразы и рисунки стираются при возврате в лобби.
import { ref, serverTimestamp, update } from 'firebase/database';
import { db } from './firebase';
import { likeCounts, normalizeTele, type TeleBook } from './tele';
import type { Room } from './types';

export interface Album {
  at: number;
  code: string;
  host: string;
  order: string[];
  steps: number;
  players: Record<string, { name: string; avatar: string }>;
  book: TeleBook;
  likes?: Record<string, number>;
}

export interface AlbumIndexEntry {
  at: number;
  code: string;
  host: string;
  names: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

export async function saveAlbum(code: string, room: Room, host: string): Promise<string | null> {
  const t = normalizeTele(room.tele);
  if (!t || !room.teleBook || !Object.keys(room.teleBook).length) return null;
  const d = new Date();
  const id = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${code}`;
  const players: Album['players'] = {};
  for (const u of t.players) players[u] = { name: room.players?.[u]?.name ?? '???', avatar: room.players?.[u]?.avatar ?? '❔' };
  await update(ref(db), {
    [`albums/${id}`]: {
      at: serverTimestamp(),
      code,
      host,
      order: t.players,
      steps: t.steps,
      players,
      book: room.teleBook,
      likes: likeCounts(room.teleLike),
    },
    [`albumIndex/${id}`]: { at: serverTimestamp(), code, host, names: t.players.map((u) => players[u].name).join(', ') },
    [`rooms/${code}/teleAlbum`]: id,
  });
  return id;
}
