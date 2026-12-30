// Голос дилера в покере. Реплики можно записать своим голосом в «Студии озвучки» (#/voice):
// записи лежат в базе в voice/<событие>-<номер>. Пока реплика не записана, её читает синтезатор речи.
import { onValue, ref } from 'firebase/database';
import { db } from './firebase';
import { isMuted } from './sound';

export type VoiceEvent =
  | 'start'
  | 'deal'
  | 'flop'
  | 'turn'
  | 'river'
  | 'fold'
  | 'raise'
  | 'allin'
  | 'showdown'
  | 'monster'
  | 'winfold'
  | 'timeout'
  | 'rebuy'
  | 'blinds'
  | 'rebuyclosed'
  | 'bust'
  | 'over';

export interface VoiceGroup {
  id: VoiceEvent;
  title: string;
  /** Как часто звучит (0..1): частые события озвучиваем не каждый раз. */
  chance: number;
  /** Важное событие перебивает текущую реплику. */
  urgent?: boolean;
  lines: string[];
}

export const VOICE: VoiceGroup[] = [
  {
    id: 'start',
    title: 'Начало игры',
    chance: 1,
    urgent: true,
    lines: [
      'Добро пожаловать в подпольное казино «Оливье». Телефоны на стол, совесть в гардероб.',
      'Дамы и господа, делайте ставки. Ипотеку можно не закрывать — тут всё виртуальное. Пока что.',
      'Я ваш дилер на этот вечер. Не плакать, не жульничать, в карты соседа не заглядывать. Ну, почти.',
    ],
  },
  {
    id: 'deal',
    title: 'Новая раздача',
    chance: 0.3,
    lines: ['Раздаю.', 'Новая раздача, новые надежды.', 'Поехали, карты летят.', 'Тасую. Честно. Наверное.', 'Следующая раздача. Кто-то сейчас пожалеет.'],
  },
  {
    id: 'flop',
    title: 'Флоп (три карты)',
    chance: 0.6,
    lines: ['Флоп!', 'Смотрим флоп.', 'Три карты на стол. У кого-то сейчас ёкнуло.', 'Флоп. Делаем покерфейс.'],
  },
  {
    id: 'turn',
    title: 'Тёрн (четвёртая карта)',
    chance: 0.5,
    lines: ['Тёрн.', 'Четвёртая карта. Кто-то уже считает, сколько проиграл.', 'Тёрн. Дышим ровно.'],
  },
  {
    id: 'river',
    title: 'Ривер (пятая карта)',
    chance: 0.6,
    lines: ['Ривер. Момент истины.', 'Последняя карта. Молитесь, кому привыкли.', 'Ривер! Сейчас кто-то будет разочарован.'],
  },
  {
    id: 'fold',
    title: 'Кто-то сбросил карты',
    chance: 0.25,
    lines: ['Слился.', 'Мудрое решение. Или трусливое. Разберёмся потом.', 'Пас. Мама бы гордилась.', 'Ушёл красиво.', 'Сдался без боя.'],
  },
  {
    id: 'raise',
    title: 'Повышение ставки',
    chance: 0.45,
    lines: ['О, повышаем!', 'Кто-то почувствовал себя миллионером.', 'Рейз! Становится жарко.', 'Ставки растут быстрее, чем цены на оливье.'],
  },
  {
    id: 'allin',
    title: 'Олл-ин',
    chance: 1,
    urgent: true,
    lines: ['Олл-ин! Всё или ничего!', 'Вот это поворот! Олл-ин!', 'Олл-ин! Кто-то сегодня или король, или моет посуду.', 'Пошёл ва-банк. Уважаю. Боюсь, но уважаю.'],
  },
  {
    id: 'showdown',
    title: 'Вскрытие',
    chance: 0.8,
    lines: ['Вскрываемся!', 'Карты на стол, господа.', 'Покажите, что у вас там.', 'Ну-ка, ну-ка, что у нас тут.'],
  },
  {
    id: 'monster',
    title: 'Сильная комбинация (фулл-хаус и выше)',
    chance: 1,
    urgent: true,
    lines: ['Ничего себе рука! Кто-то сегодня родился в рубашке.', 'Это просто неприлично. Аплодисменты!', 'Такое я видел только в кино!'],
  },
  {
    id: 'winfold',
    title: 'Все сбросили, банк забрал один',
    chance: 0.4,
    lines: ['Все разбежались. Банк твой.', 'Без боя. Скучно, но прибыльно.', 'Блеф — это искусство.'],
  },
  {
    id: 'timeout',
    title: 'Игрок не успел походить',
    chance: 0.8,
    lines: ['Алло, приём! Кто-то уснул.', 'Время вышло. Оливье подождёт, а покер — нет.', 'Думать надо быстрее, у нас тут не шахматы.'],
  },
  {
    id: 'rebuy',
    title: 'Ребай',
    chance: 1,
    lines: ['Ребай! Банк одобрил кредит.', 'Ещё тысяча! Микрозайм под сто процентов годовых.', 'Вернулся! Деньги — пыль.'],
  },
  {
    id: 'blinds',
    title: 'Блайнды выросли',
    chance: 1,
    lines: ['Блайнды растут. Инфляция, ничего личного.', 'Ставки поднимаются. Хватит отсиживаться.', 'Повышаем блайнды. Становится дорого.'],
  },
  {
    id: 'rebuyclosed',
    title: 'Ребаи закрылись',
    chance: 1,
    urgent: true,
    lines: ['Ребаи закрыты! Теперь всё по-взрослому, до последней фишки.', 'Кредитов больше не даём. Выживает сильнейший.'],
  },
  {
    id: 'bust',
    title: 'Игрок вылетел',
    chance: 1,
    lines: ['Минус один. Покойся с миром.', 'Вылетел. Можно идти за оливье.', 'Игрок покидает стол. Помянем.'],
  },
  {
    id: 'over',
    title: 'Конец игры',
    chance: 1,
    urgent: true,
    lines: ['У нас есть победитель! Остальным — оливье в утешение.', 'Игра окончена. Победитель моет посуду последним.'],
  },
];

export const lineId = (event: VoiceEvent, i: number) => `${event}-${i + 1}`;

export interface VoiceClip {
  /** data:audio/...;base64,... */
  data: string;
  at: number;
}

// ——— Записи из базы ———

let clips: Record<string, VoiceClip> = {};
let unsub: (() => void) | null = null;

/** Подписаться на записанные реплики (вызывать на ТВ). */
export function watchVoiceClips(): () => void {
  unsub ??= onValue(ref(db, 'voice'), (s) => (clips = (s.val() as Record<string, VoiceClip>) ?? {}), () => {});
  return () => {
    unsub?.();
    unsub = null;
  };
}

// ——— Проигрывание ———

const VOICE_KEY = 'dealer-voice';
export const isVoiceOn = () => localStorage.getItem(VOICE_KEY) !== '0';
export const setVoiceOn = (on: boolean) => localStorage.setItem(VOICE_KEY, on ? '1' : '0');

let audio: HTMLAudioElement | null = null;
let busyUntil = 0;

/** Дилер сейчас говорит — музыку стоит приглушить. */
export const voiceBusy = () => Date.now() < busyUntil;

function stop() {
  audio?.pause();
  audio = null;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

function ruVoice(): SpeechSynthesisVoice | undefined {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('ru'));
  return voices.find((v) => /google|milena|yandex|irina|pavel/i.test(v.name)) ?? voices[0];
}

export function speak(text: string, clip?: VoiceClip) {
  stop();
  if (clip?.data) {
    audio = new Audio(clip.data);
    audio.play().catch(() => {});
    busyUntil = Date.now() + 6000;
    audio.onended = () => (busyUntil = 0);
    return;
  }
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ru-RU';
  const v = ruVoice();
  if (v) u.voice = v;
  u.rate = 1.05;
  u.pitch = 0.85;
  busyUntil = Date.now() + 1000 + text.length * 70;
  u.onend = () => (busyUntil = 0);
  speechSynthesis.speak(u);
}

/** Дилер реагирует на событие: случайная реплика, если сейчас уместно. */
export function dealerSays(event: VoiceEvent) {
  if (!isVoiceOn() || isMuted()) return;
  const group = VOICE.find((g) => g.id === event);
  if (!group || Math.random() > group.chance) return;
  if (Date.now() < busyUntil && !group.urgent) return;
  // Записанные реплики — в приоритете.
  const recorded = group.lines.map((_, i) => i).filter((i) => clips[lineId(event, i)]?.data);
  const pool = recorded.length ? recorded : group.lines.map((_, i) => i);
  const i = pool[Math.floor(Math.random() * pool.length)];
  speak(group.lines[i], clips[lineId(event, i)]);
}
