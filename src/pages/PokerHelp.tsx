// Шпаргалки для тех, кто плохо знает покер: термины и комбинации.
import { useState } from 'react';
import { PlayingCard } from './Poker';

const COMBOS: { name: string; about: string; cards: string[] }[] = [
  { name: 'Роял-флеш', about: '10-J-Q-K-A одной масти', cards: ['As', 'Ks', 'Qs', 'Js', 'Ts'] },
  { name: 'Стрит-флеш', about: '5 подряд одной масти', cards: ['9h', '8h', '7h', '6h', '5h'] },
  { name: 'Каре', about: '4 одинаковые', cards: ['7c', '7d', '7h', '7s', 'Kd'] },
  { name: 'Фулл-хаус', about: 'тройка + пара', cards: ['Qc', 'Qd', 'Qh', '2s', '2d'] },
  { name: 'Флеш', about: '5 одной масти', cards: ['Ad', 'Jd', '8d', '6d', '2d'] },
  { name: 'Стрит', about: '5 подряд, масти любые', cards: ['Tc', '9d', '8h', '7s', '6c'] },
  { name: 'Сет', about: '3 одинаковые', cards: ['8c', '8d', '8h', 'Ks', '3d'] },
  { name: 'Две пары', about: 'две разные пары', cards: ['Jc', 'Jd', '4h', '4s', 'Ad'] },
  { name: 'Пара', about: '2 одинаковые', cards: ['Tc', 'Td', 'Ah', '7s', '2d'] },
  { name: 'Старшая карта', about: 'ничего не собралось', cards: ['Ac', 'Jd', '8h', '5s', '2c'] },
];

const TERMS: [string, string][] = [
  ['Рука', 'Твои две карты. Видишь их только ты, на своём телефоне.'],
  ['Комбинация', 'Лучшие 5 карт из 7: две твои + пять общих на столе. Можно взять обе свои карты, одну или ни одной.'],
  ['Банк', 'Все фишки, поставленные в раздаче. Он один, целиком забирает лучшая комбинация — или последний, кто не сбросил карты.'],
  ['Дилер (D)', 'Фишка «D» у одного из игроков. Каждую раздачу переходит к следующему. От неё считают, кто ставит блайнды и кто ходит первым.'],
  ['Блайнды', 'Обязательные ставки до раздачи карт: малый блайнд ставит игрок слева от дилера, большой — следующий. Нужны, чтобы в банке всегда было за что бороться. Со временем растут.'],
  ['Чек', 'Пропустить ход, ничего не ставя. Можно, только если в этом круге ещё никто не поставил.'],
  ['Ставка', 'Первым поставить фишки в этом круге.'],
  ['Колл', 'Уравнять: поставить столько же, сколько поставил другой, и остаться в игре.'],
  ['Рейз', 'Повысить ставку. Остальным придётся уравнять, повысить ещё или сбросить.'],
  ['Пас (фолд)', 'Сбросить карты и выйти из раздачи. Что уже поставил — остаётся в банке.'],
  ['Олл-ин', 'Поставить все свои фишки. Дальше ты просто ждёшь вскрытия: выиграть можешь только то, что уравнял: со всех — столько же, сколько вложил сам (основной банк). Что остальные ставили сверх — разыгрывают между собой (побочный банк).'],
  ['Префлоп', 'Первый круг ставок: у всех по две карты, на столе пусто.'],
  ['Флоп', 'На стол выкладывают три общие карты. Новый круг ставок.'],
  ['Тёрн', 'Четвёртая общая карта. Новый круг ставок.'],
  ['Ривер', 'Пятая, последняя общая карта. Последний круг ставок.'],
  ['Вскрытие', 'Если после ривера осталось больше одного игрока — все показывают карты, лучшая комбинация забирает банк. Равные — делят.'],
  ['Кикер', 'Если комбинации одинаковые (например, у обоих пара тузов), побеждает тот, у кого старше следующая карта.'],
  ['Блеф', 'Ставить по-крупному со слабыми картами, чтобы остальные испугались и сбросили.'],
  ['Ребай', 'Проиграл все фишки — возьми ещё 1000. Можно только первые 24 минуты, потом играем до последнего.'],
];

export function Modal({ title, onClose, children, tall }: { title: string; onClose: () => void; children: React.ReactNode; tall?: boolean }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal-sheet${tall ? ' tall' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="btn ghost small" onClick={onClose} aria-label="Закрыть">
            ✖
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function TermsModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="📖 Термины" onClose={onClose}>
      <div className="help-flow">
        <b>Как идёт раздача:</b> блайнды → по 2 карты каждому → ставки → флоп (3 карты) → ставки → тёрн (4-я) → ставки → ривер (5-я) → ставки →
        вскрытие.
      </div>
      <dl className="terms">
        {TERMS.map(([t, d]) => (
          <div key={t}>
            <dt>{t}</dt>
            <dd>{d}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

export function CombosModal({ onClose, mine }: { onClose: () => void; mine?: string }) {
  return (
    <Modal title="🃏 Комбинации" onClose={onClose} tall>
      <p className="muted combos-note">Сверху — сильнее. Берутся лучшие 5 из 7 карт. Равные комбинации — решают карты постарше.</p>
      <ol className="combos">
        {COMBOS.map((c, i) => (
          <li key={c.name} className={c.name === mine ? 'mine' : ''}>
            <span className="combo-rank">{i + 1}</span>
            <div className="combo-text">
              <b>{c.name}</b>
              {c.name === mine && <span className="combo-you">у тебя</span>}
              <small>{c.about}</small>
            </div>
            <div className="combo-cards">
              {c.cards.map((card) => (
                <PlayingCard key={card} card={card} size="xs" />
              ))}
            </div>
          </li>
        ))}
      </ol>
    </Modal>
  );
}

/** Две кнопки-шпаргалки. mine — текущая комбинация игрока (подсветится в списке). */
export function HelpButtons({ mine }: { mine?: string }) {
  const [open, setOpen] = useState<'' | 'terms' | 'combos'>('');
  return (
    <>
      <div className="help-buttons">
        <button className="btn small" onClick={() => setOpen('terms')}>
          📖 Термины
        </button>
        <button className="btn small" onClick={() => setOpen('combos')}>
          🃏 Комбинации
        </button>
      </div>
      {open === 'terms' && <TermsModal onClose={() => setOpen('')} />}
      {open === 'combos' && <CombosModal onClose={() => setOpen('')} mine={mine} />}
    </>
  );
}
