// Человечки за покерным столом: простые SVG-персонажи по пояс. Игрок выбирает своего при входе.
import type { Player } from './types';

export interface CharacterDef {
  id: string;
  title: string;
  skin: string;
  shirt: string;
  hair: string;
  /** Ширина туловища: худой / обычный / полный. */
  build: 'thin' | 'mid' | 'fat';
  style: 'short' | 'bald' | 'long' | 'pony' | 'bob' | 'curly' | 'santa' | 'braid' | 'mohawk' | 'bun' | 'shaggy' | 'swept' | 'curlytop';
  beard?: boolean;
  /** Короткая бородка по линии челюсти (рот виден). */
  stubble?: boolean;
  /** Цвет усов. */
  mustache?: string;
  /** Цветные пряди спереди. */
  streak?: string;
  elfHat?: boolean;
  chain?: boolean;
  noseRing?: boolean;
  browPiercing?: boolean;
  hoodie?: boolean;
  grin?: boolean;
  glasses?: boolean;
  lips?: boolean;
}

export const CHARACTERS: CharacterDef[] = [
  { id: 'guy', title: 'Парень', skin: '#f2c9a0', shirt: '#2f6fe4', hair: '#4a2f1d', build: 'mid', style: 'short' },
  { id: 'big', title: 'Здоровяк', skin: '#f0bf94', shirt: '#e0453a', hair: '#2b1d14', build: 'fat', style: 'short' },
  { id: 'bald', title: 'Лысый с бородой', skin: '#e9b48a', shirt: '#2e9d5b', hair: '#6b4426', build: 'fat', style: 'bald', beard: true },
  { id: 'long', title: 'Девушка с длинными волосами', skin: '#f6d2b4', shirt: '#ff6fa8', hair: '#c98a3c', build: 'thin', style: 'long', lips: true },
  { id: 'pony', title: 'Девушка с хвостиком', skin: '#f1c7a1', shirt: '#ffcf1f', hair: '#3a2416', build: 'thin', style: 'pony', lips: true },
  { id: 'bob', title: 'Девушка с каре и в очках', skin: '#f5d6bd', shirt: '#8b5cf6', hair: '#1d1d1d', build: 'mid', style: 'bob', glasses: true, lips: true },
  { id: 'curly', title: 'Кудрявый', skin: '#c98c5e', shirt: '#ff8a1f', hair: '#2a1a10', build: 'mid', style: 'curly' },
  { id: 'nerd', title: 'Ботан в очках', skin: '#f3cba6', shirt: '#22b8c9', hair: '#8a5a2b', build: 'thin', style: 'short', glasses: true },
  { id: 'punk', title: 'Панк', skin: '#efc39b', shirt: '#222222', hair: '#ff3d7f', build: 'thin', style: 'mohawk' },
  { id: 'bun', title: 'Девушка с пучком', skin: '#8d5a3b', shirt: '#14b88a', hair: '#1a110b', build: 'mid', style: 'bun', lips: true },
  { id: 'elf', title: 'Бородач в колпаке эльфа', skin: '#e8b890', shirt: '#e6e3dc', hair: '#2b2019', build: 'mid', style: 'shaggy', beard: true, elfHat: true },
  { id: 'stache', title: 'Усач с цепочкой', skin: '#f3cdb0', shirt: '#55585c', hair: '#5a3d22', build: 'mid', style: 'swept', mustache: '#a8683a', chain: true },
  { id: 'ginger', title: 'Рыжая со светлыми прядями', skin: '#f6d8c2', shirt: '#4b5ea8', hair: '#c8642a', streak: '#f6e3a4', build: 'mid', style: 'long', browPiercing: true, lips: true },
  { id: 'streaks', title: 'Брюнетка с малиновыми прядями', skin: '#f0cba8', shirt: '#4a2338', hair: '#1e1614', streak: '#b3264a', build: 'fat', style: 'long', noseRing: true, hoodie: true, grin: true },
  { id: 'curlybeard', title: 'Кудрявый с бородкой', skin: '#efc3a0', shirt: '#1c1c1c', hair: '#4a3120', build: 'fat', style: 'curlytop', stubble: true, mustache: '#4a3120' },
  { id: 'santa', title: 'Дед Мороз', skin: '#f6cfae', shirt: '#d42b2b', hair: '#ffffff', build: 'fat', style: 'santa', beard: true },
  { id: 'snow', title: 'Снегурочка', skin: '#f8dcc6', shirt: '#4fa8ff', hair: '#f2d27a', build: 'thin', style: 'braid', lips: true },
];

const byId = Object.fromEntries(CHARACTERS.map((c) => [c.id, c]));

/** Персонаж игрока: выбранный при входе, а у тех, кто зашёл раньше, — по uid. */
export function characterOf(player: Player | undefined, uid: string): CharacterDef {
  if (player?.body && byId[player.body]) return byId[player.body];
  let h = 0;
  for (const ch of uid) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CHARACTERS[h % CHARACTERS.length];
}

const TORSO = { thin: 26, mid: 32, fat: 42 };

/** Человечек по пояс. viewBox 0 0 100 110: голова сверху, туловище уходит вниз за край стола. */
export function Character({ c, className = '' }: { c: CharacterDef; className?: string }) {
  const w = TORSO[c.build];
  const dark = '#111';
  const hx = 50;
  const hy = 40;
  const r = c.build === 'fat' ? 19 : 17;
  return (
    <svg className={`character ${className}`} viewBox="0 0 100 110" aria-hidden="true">
      {/* Волосы сзади головы */}
      {c.style === 'long' && <path d={`M${hx - r - 3} ${hy} Q${hx - r - 6} ${hy + 40} ${hx - r + 2} ${hy + 46} L${hx + r - 2} ${hy + 46} Q${hx + r + 6} ${hy + 40} ${hx + r + 3} ${hy} Z`} fill={c.hair} stroke={dark} strokeWidth="2.5" />}
      {c.style === 'pony' && <path d={`M${hx + r - 2} ${hy - 6} q18 4 14 30 q-4 8 -10 2 q4 -16 -6 -24 Z`} fill={c.hair} stroke={dark} strokeWidth="2.5" />}
      {c.style === 'braid' && (
        <g fill={c.hair} stroke={dark} strokeWidth="2">
          {[0, 1, 2, 3].map((i) => (
            <ellipse key={i} cx={hx + r - 4 + i * 1.5} cy={hy + 14 + i * 9} rx="5" ry="6" />
          ))}
        </g>
      )}
      {c.style === 'shaggy' && <path d={`M${hx - r - 4} ${hy - 4} Q${hx - r - 8} ${hy + 20} ${hx - r - 2} ${hy + 26} L${hx - r + 3} ${hy + 20} L${hx - r + 4} ${hy + 27} L${hx + r - 4} ${hy + 27} L${hx + r - 3} ${hy + 20} L${hx + r + 2} ${hy + 26} Q${hx + r + 8} ${hy + 20} ${hx + r + 4} ${hy - 4} Z`} fill={c.hair} stroke={dark} strokeWidth="2.5" />}
      {c.style === 'bun' && <circle cx={hx} cy={hy - r - 4} r="9" fill={c.hair} stroke={dark} strokeWidth="2.5" />}

      {/* Туловище с руками */}
      <path
        d={`M${hx - w} 112 L${hx - w} ${hy + r + 18} Q${hx - w} ${hy + r + 4} ${hx - 10} ${hy + r + 2} L${hx + 10} ${hy + r + 2} Q${hx + w} ${hy + r + 4} ${hx + w} ${hy + r + 18} L${hx + w} 112 Z`}
        fill={c.shirt}
        stroke={dark}
        strokeWidth="3"
      />
      {c.build === 'fat' && <path d={`M${hx - w + 8} 100 Q${hx} 112 ${hx + w - 8} 100`} fill="none" stroke={dark} strokeWidth="2" opacity="0.35" />}
      {c.hoodie && (
        <g stroke={dark} strokeWidth="2.5" fill={c.shirt}>
          <path d={`M${hx - 14} ${hy + r + 3} Q${hx} ${hy + r + 14} ${hx + 14} ${hy + r + 3}`} fill="none" />
          <line x1={hx - 5} y1={hy + r + 9} x2={hx - 6} y2={hy + r + 22} stroke="#d9c6d2" strokeWidth="2" />
          <line x1={hx + 5} y1={hy + r + 9} x2={hx + 6} y2={hy + r + 22} stroke="#d9c6d2" strokeWidth="2" />
        </g>
      )}
      {c.chain && <path d={`M${hx - 10} ${hy + r + 3} Q${hx} ${hy + r + 20} ${hx + 10} ${hy + r + 3}`} fill="none" stroke="#d8d8d8" strokeWidth="2.2" strokeDasharray="2 1" />}
      {c.style === 'santa' && <rect x={hx - 3} y={hy + r + 2} width="6" height="40" fill="#fff" stroke={dark} strokeWidth="1.5" />}
      {/* Шея */}
      <rect x={hx - 6} y={hy + r - 4} width="12" height="9" fill={c.skin} stroke={dark} strokeWidth="2.5" />

      {/* Голова */}
      <circle cx={hx} cy={hy} r={r} fill={c.skin} stroke={dark} strokeWidth="3" />
      {/* Уши */}
      <circle cx={hx - r} cy={hy + 2} r="4" fill={c.skin} stroke={dark} strokeWidth="2.5" />
      <circle cx={hx + r} cy={hy + 2} r="4" fill={c.skin} stroke={dark} strokeWidth="2.5" />

      {/* Волосы сверху */}
      {c.style === 'short' && <path d={`M${hx - r} ${hy - 2} Q${hx - r} ${hy - r - 6} ${hx} ${hy - r - 5} Q${hx + r} ${hy - r - 6} ${hx + r} ${hy - 2} Q${hx + 6} ${hy - 12} ${hx - r} ${hy - 2} Z`} fill={c.hair} stroke={dark} strokeWidth="2.5" />}
      {c.style === 'bald' && <path d={`M${hx - 8} ${hy - r + 6} q6 -4 12 -2`} fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity="0.8" />}
      {c.style === 'shaggy' && (
        <g>
          <path d={`M${hx - r - 3} ${hy + 6} Q${hx - r - 3} ${hy - r - 8} ${hx + 2} ${hy - r - 5} Q${hx + r + 3} ${hy - r - 6} ${hx + r + 3} ${hy + 6} Q${hx + r - 2} ${hy - 9} ${hx + 4} ${hy - 11} Q${hx - r + 2} ${hy - 12} ${hx - r - 3} ${hy + 6} Z`} fill={c.hair} stroke={dark} strokeWidth="2.5" />
          <path d={`M${hx - 4} ${hy - r - 5} q-6 -6 -12 -3 M${hx + 6} ${hy - r - 5} q5 -7 12 -4`} fill="none" stroke={dark} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      )}
      {c.style === 'swept' && (
        <path d={`M${hx - r} ${hy - 1} Q${hx - r - 1} ${hy - r - 7} ${hx - 2} ${hy - r - 6} Q${hx + r + 2} ${hy - r - 6} ${hx + r} ${hy - 1} Q${hx + r - 4} ${hy - 11} ${hx + 6} ${hy - 11} Q${hx - 2} ${hy - 11} ${hx + 10} ${hy - 4} Q${hx - 6} ${hy - 12} ${hx - r} ${hy - 1} Z`} fill={c.hair} stroke={dark} strokeWidth="2.5" />
      )}
      {c.style === 'curlytop' && (
        <g fill={c.hair} stroke={dark} strokeWidth="2">
          <path d={`M${hx - r} ${hy - 2} Q${hx - r} ${hy - r - 4} ${hx} ${hy - r - 3} Q${hx + r} ${hy - r - 4} ${hx + r} ${hy - 2} Q${hx} ${hy - 12} ${hx - r} ${hy - 2} Z`} />
          {[-14, -7, 0, 7, 14].map((dx, i) => (
            <circle key={i} cx={hx + dx} cy={hy - r + 1 - (i % 2) * 2} r="5" />
          ))}
          <circle cx={hx - 5} cy={hy - 9} r="4" />
          <circle cx={hx + 3} cy={hy - 10} r="3.5" />
        </g>
      )}
      {(c.style === 'long' || c.style === 'pony' || c.style === 'braid' || c.style === 'bun') && (
        <path d={`M${hx - r - 2} ${hy + 4} Q${hx - r - 2} ${hy - r - 7} ${hx} ${hy - r - 4} Q${hx + r + 2} ${hy - r - 7} ${hx + r + 2} ${hy + 4} Q${hx + r - 4} ${hy - 10} ${hx} ${hy - 9} Q${hx - r + 4} ${hy - 10} ${hx - r - 2} ${hy + 4} Z`} fill={c.hair} stroke={dark} strokeWidth="2.5" />
      )}
      {c.style === 'long' && c.streak && (
        <g fill="none" stroke={c.streak} strokeWidth="2.8" strokeLinecap="round">
          <path d={`M${hx - 3} ${hy - r - 3} Q${hx - r + 1} ${hy - 9} ${hx - r - 2} ${hy + 10} L${hx - r - 3} ${hy + 40}`} />
          <path d={`M${hx + 3} ${hy - r - 3} Q${hx + r - 1} ${hy - 9} ${hx + r + 2} ${hy + 10} L${hx + r + 3} ${hy + 40}`} />
        </g>
      )}
      {c.elfHat && (
        <g stroke={dark} strokeWidth="2.2" transform={`rotate(-12 ${hx} ${hy - r})`}>
          <path d={`M${hx - 11} ${hy - r - 2} L${hx + 11} ${hy - r - 2} Q${hx + 6} ${hy - r - 20} ${hx - 6} ${hy - r - 26} Q${hx - 14} ${hy - r - 28} ${hx - 16} ${hy - r - 20} Q${hx - 6} ${hy - r - 18} ${hx - 11} ${hy - r - 2} Z`} fill="#d42b2b" />
          <path d={`M${hx - 8} ${hy - r - 9} L${hx + 8} ${hy - r - 9} M${hx - 7} ${hy - r - 16} L${hx + 4} ${hy - r - 16}`} stroke="#3cb04a" strokeWidth="2.6" />
          <rect x={hx - 13} y={hy - r - 5} width="26" height="6" rx="3" fill="#fff" />
          <circle cx={hx - 16} cy={hy - r - 20} r="3.5" fill="#fff" />
        </g>
      )}
      {c.style === 'bob' && <path d={`M${hx - r - 4} ${hy + 12} L${hx - r - 4} ${hy - 4} Q${hx - r} ${hy - r - 7} ${hx} ${hy - r - 5} Q${hx + r} ${hy - r - 7} ${hx + r + 4} ${hy - 4} L${hx + r + 4} ${hy + 12} L${hx + r - 3} ${hy + 12} L${hx + r - 3} ${hy - 6} L${hx - r + 3} ${hy - 6} L${hx - r + 3} ${hy + 12} Z`} fill={c.hair} stroke={dark} strokeWidth="2.5" />}
      {c.style === 'curly' && (
        <g fill={c.hair} stroke={dark} strokeWidth="2">
          {[-16, -8, 0, 8, 16].map((dx, i) => (
            <circle key={i} cx={hx + dx} cy={hy - r + 2 - (i % 2) * 3} r="7" />
          ))}
        </g>
      )}
      {c.style === 'mohawk' && <path d={`M${hx - 5} ${hy - r + 2} L${hx - 3} ${hy - r - 16} L${hx + 3} ${hy - r - 10} L${hx + 5} ${hy - r - 18} L${hx + 6} ${hy - r + 2} Z`} fill={c.hair} stroke={dark} strokeWidth="2.5" />}
      {c.style === 'santa' && (
        <g stroke={dark} strokeWidth="2.5">
          <path d={`M${hx - r - 2} ${hy - 6} Q${hx} ${hy - r - 26} ${hx + r + 10} ${hy - 2} L${hx + r + 2} ${hy - 6} Z`} fill="#d42b2b" />
          <rect x={hx - r - 4} y={hy - 10} width={2 * r + 8} height="8" rx="4" fill="#fff" />
          <circle cx={hx + r + 10} cy={hy} r="4.5" fill="#fff" />
        </g>
      )}

      {/* Борода */}
      {c.beard && <path d={`M${hx - r + 2} ${hy + 4} Q${hx - r + 2} ${hy + r + 14} ${hx} ${hy + r + 16} Q${hx + r - 2} ${hy + r + 14} ${hx + r - 2} ${hy + 4} Q${hx} ${hy + 14} ${hx - r + 2} ${hy + 4} Z`} fill={c.style === 'santa' ? '#fff' : c.hair} stroke={dark} strokeWidth="2.5" />}

      {c.stubble && <path d={`M${hx - r + 1} ${hy + 3} Q${hx - r + 3} ${hy + r + 4} ${hx} ${hy + r + 6} Q${hx + r - 3} ${hy + r + 4} ${hx + r - 1} ${hy + 3} Q${hx + r - 5} ${hy + r - 3} ${hx} ${hy + r - 1} Q${hx - r + 5} ${hy + r - 3} ${hx - r + 1} ${hy + 3} Z`} fill={c.hair} stroke={dark} strokeWidth="2" />}

      {/* Лицо */}
      <g className="character-eyes">
        <circle cx={hx - 6} cy={hy + 1} r="2.4" fill={dark} />
        <circle cx={hx + 6} cy={hy + 1} r="2.4" fill={dark} />
      </g>
      {c.glasses && (
        <g fill="none" stroke={dark} strokeWidth="2">
          <circle cx={hx - 6} cy={hy + 1} r="5.5" />
          <circle cx={hx + 6} cy={hy + 1} r="5.5" />
          <line x1={hx - 0.5} y1={hy + 1} x2={hx + 0.5} y2={hy + 1} />
        </g>
      )}
      {c.browPiercing && (
        <g fill="#e0b84a" stroke={dark} strokeWidth="0.8">
          <circle cx={hx + 10} cy={hy - 5} r="1.3" />
          <circle cx={hx + 11} cy={hy - 2} r="1.3" />
        </g>
      )}
      {c.noseRing && <circle cx={hx + 2} cy={hy + 7} r="1.8" fill="none" stroke="#c9c9c9" strokeWidth="1.2" />}
      {c.grin && !c.beard && <path d={`M${hx - 6} ${hy + 9} Q${hx} ${hy + 17} ${hx + 6} ${hy + 9} Z`} fill="#fff" stroke={dark} strokeWidth="2" strokeLinejoin="round" />}
      {c.mustache && <path d={`M${hx - 7} ${hy + 9} Q${hx - 4} ${hy + 4} ${hx} ${hy + 6.5} Q${hx + 4} ${hy + 4} ${hx + 7} ${hy + 9} Q${hx} ${hy + 8} ${hx - 7} ${hy + 9} Z`} fill={c.mustache} stroke={dark} strokeWidth="1.5" />}
      {!c.beard && !c.grin && <path d={`M${hx - 5} ${hy + 9} Q${hx} ${hy + 13} ${hx + 5} ${hy + 9}`} fill="none" stroke={c.lips ? '#d1365b' : dark} strokeWidth={c.lips ? 3 : 2.2} strokeLinecap="round" />}
      {c.beard && <path d={`M${hx - 4} ${hy + 11} Q${hx} ${hy + 13} ${hx + 4} ${hy + 11}`} fill="none" stroke={dark} strokeWidth="2" strokeLinecap="round" />}
      {/* Румянец */}
      <circle cx={hx - 11} cy={hy + 7} r="3" fill="#ff7a7a" opacity="0.35" />
      <circle cx={hx + 11} cy={hy + 7} r="3" fill="#ff7a7a" opacity="0.35" />
    </svg>
  );
}
