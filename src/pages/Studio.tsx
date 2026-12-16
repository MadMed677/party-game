// Студия озвучки (#/voice): записать реплики дилера своим голосом с телефона.
import { useEffect, useRef, useState } from 'react';
import { onValue, ref, remove, serverTimestamp, set } from 'firebase/database';
import { db, errorText } from '../firebase';
import { useUser } from '../hooks';
import { Logo } from '../components';
import { go } from '../App';
import { VOICE, lineId, speak, type VoiceClip } from '../voice';

const MAX_SECONDS = 12;

function pickMime(): string {
  const options = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? '';
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export default function Studio() {
  const { user, error: authError } = useUser();
  const [clips, setClips] = useState<Record<string, VoiceClip>>({});
  useEffect(() => {
    if (!user) return;
    return onValue(ref(db, 'voice'), (s) => setClips((s.val() as Record<string, VoiceClip>) ?? {}));
  }, [user]);

  const total = VOICE.reduce((s, g) => s + g.lines.length, 0);
  const done = Object.keys(clips).length;

  return (
    <div className="screen studio">
      <div className="studio-head">
        <Logo small />
        <h1>🎙 Студия озвучки дилера</h1>
        <p className="muted">
          Это голос, которым дилер комментирует покер на ТВ. Нажми «Записать», скажи реплику (можно своими словами — главное, чтобы смешно) и сохрани.
          Незаписанные реплики читает робот. Записано {done} из {total}.
        </p>
        <button className="btn ghost small" onClick={() => go('')}>
          ← На главную
        </button>
      </div>
      {authError && <p className="error">{authError}</p>}
      {user &&
        VOICE.map((g) => (
          <section key={g.id} className="studio-group card">
            <h2>{g.title}</h2>
            {g.lines.map((text, i) => (
              <LineRow key={i} id={lineId(g.id, i)} text={text} clip={clips[lineId(g.id, i)]} />
            ))}
          </section>
        ))}
    </div>
  );
}

function LineRow({ id, text, clip }: { id: string; text: string; clip?: VoiceClip }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [secs, setSecs] = useState(0);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef<number>(0);

  async function start() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMime();
      const r = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64000 });
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(timer.current);
        setRec(null);
        const url = await blobToDataUrl(new Blob(chunks, { type: r.mimeType || mimeType }));
        setDraft(url);
        new Audio(url).play().catch(() => {});
      };
      r.start();
      setRec(r);
      setSecs(0);
      const t0 = Date.now();
      timer.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000);
        setSecs(s);
        if (s >= MAX_SECONDS && r.state === 'recording') r.stop();
      }, 200);
    } catch (e) {
      setError('Нет доступа к микрофону. Разреши его в настройках браузера.');
      console.warn(e);
    }
  }

  async function save() {
    setBusy(true);
    try {
      await set(ref(db, `voice/${id}`), { data: draft, at: serverTimestamp() });
      setDraft('');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`line-row${clip ? ' recorded' : ''}`}>
      <p>
        {clip ? '✅ ' : ''}
        {text}
      </p>
      <div className="line-actions">
        {rec ? (
          <button className="btn primary small rec" onClick={() => rec.stop()}>
            ⏹ Стоп · 0:{String(secs).padStart(2, '0')}
          </button>
        ) : draft ? (
          <>
            <button className="btn small" onClick={() => new Audio(draft).play()}>
              ▶ Дубль
            </button>
            <button className="btn primary small" disabled={busy} onClick={save}>
              💾 Сохранить
            </button>
            <button className="btn ghost small" onClick={() => setDraft('')}>
              ✖
            </button>
          </>
        ) : (
          <>
            <button className="btn small" onClick={() => speak(text, clip)}>
              ▶ {clip ? 'Запись' : 'Робот'}
            </button>
            <button className="btn primary small" onClick={start}>
              🎙 {clip ? 'Переписать' : 'Записать'}
            </button>
            {clip && (
              <button className="btn ghost small" onClick={() => confirm('Удалить запись?') && remove(ref(db, `voice/${id}`))}>
                🗑
              </button>
            )}
          </>
        )}
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
