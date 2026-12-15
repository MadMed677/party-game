import { useMemo } from 'react';
import { secondsLeft, useNow } from './hooks';
import type { Player } from './types';

export const AVATARS = [
  '🎅', '🤶', '⛄', '🦌', '🎄', '🍊', '🥂', '🍾', '🥗', '🐷',
  '🐲', '🐰', '🐯', '🐭', '🦆', '🎁', '🧦', '🍖', '🐧', '🦊',
  '🐻‍❄️', '🍪', '🧨', '🔔',
];

export function Snow() {
  const flakes = useMemo(
    () =>
      Array.from({ length: 40 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        size: 4 + Math.random() * 8,
        dur: 8 + Math.random() * 12,
        delay: -Math.random() * 20,
        drift: Math.random() * 60 - 30,
      })),
    [],
  );
  return (
    <div className="snow" aria-hidden>
      {flakes.map((f) => (
        <span
          key={f.id}
          style={
            {
              left: `${f.left}%`,
              width: f.size,
              height: f.size,
              animationDuration: `${f.dur}s`,
              animationDelay: `${f.delay}s`,
              '--drift': `${f.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

export function Logo({ small }: { small?: boolean }) {
  return (
    <div className={small ? 'logo small' : 'logo'}>
      <span className="logo-bowl">🥗</span>
      <span className="logo-text">
        Мордой <em>в оливье</em>
      </span>
    </div>
  );
}

export function Avatar({ player, size = 'md', dim }: { player?: Player; size?: 'sm' | 'md' | 'lg'; dim?: boolean }) {
  return (
    <span className={`avatar ${size}${dim ? ' dim' : ''}`} title={player?.name}>
      {player?.avatar ?? '❔'}
    </span>
  );
}

export function PlayerChip({ player, dim, mark }: { player?: Player; dim?: boolean; mark?: string }) {
  return (
    <div className={`chip${dim ? ' dim' : ''}`}>
      <Avatar player={player} size="sm" />
      <span className="chip-name">{player?.name ?? '???'}</span>
      {mark && <span className="chip-mark">{mark}</span>}
    </div>
  );
}

export function Timer({ deadline, big }: { deadline: number; big?: boolean }) {
  const now = useNow();
  if (!deadline) return null;
  const s = secondsLeft(deadline, now);
  return <div className={`timer${big ? ' big' : ''}${s <= 5 ? ' urgent' : ''}`}>{s}</div>;
}

/** Слово с правильным окончанием: plural(5, 'голос', 'голоса', 'голосов'). */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
