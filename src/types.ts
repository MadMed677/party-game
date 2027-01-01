import type { PokerAct, PokerState } from './poker';
import type { QuizAct, QuizState } from './quiz';
import type { TeleAct, TeleBook, TeleState } from './tele';

export type Phase = 'lobby' | 'answer' | 'vote' | 'reveal' | 'scores' | 'end' | 'poker' | 'quiz' | 'tele';

/** Какая игра выбрана в лобби. */
export type GameMode = 'quip' | 'poker' | 'quiz' | 'tele';

/** Состояние игры. Пишет только ТВ (ведущий). */
export interface GameState {
  phase: Phase;
  /** 0 — лобби, 1 и 2 — обычные раунды, 3 — финал. */
  round: number;
  /** Ключ раунда в rounds: 'r1' | 'r2' | 'r3'. Пустая строка в лобби. */
  rk: string;
  /** Время конца фазы по часам сервера (мс); 0 — без таймера. */
  deadline: number;
  /** Номер дуэли в rounds[rk].order. */
  duel: number;
  /** Задание, за которое сейчас голосуют (для правил базы). */
  pid: string;
  /** Номер партии в этой комнате: растёт с каждой «Ещё партией». */
  game: number;
}

export interface Player {
  name: string;
  avatar: string;
  joinedAt: number;
  /** Человечек за покерным столом (id из CHARACTERS). */
  body?: string;
  /** Убран из игры посреди партии: в игре не участвует, но имя остаётся для истории. */
  left?: boolean;
}

export interface Prompt {
  text: string;
  /** Авторы дуэли. В финале их нет: отвечают все из authors раунда. */
  a?: string;
  b?: string;
}

export interface Answer {
  text: string;
  auto?: boolean;
}

export interface DuelResult {
  votesA: number;
  votesB: number;
  pointsA: number;
  pointsB: number;
  /** Все голоса у одного — бонус. */
  bonus?: 'a' | 'b';
  /** Одинаковые ответы — оба без очков. */
  jinx?: boolean;
}

export interface FinalResult {
  votes: Record<string, number>;
  points: Record<string, number>;
}

export interface RoundData {
  prompts: Record<string, Prompt>;
  /** Порядок дуэлей (pid). */
  order: string[];
  /** Кто должен ответить в этом раунде. */
  authors: string[];
  /** answers[pid][uid] */
  answers?: Record<string, Record<string, Answer>>;
  /** Кому ведущий подставил автоответ: autos[pid][uid] = true. Отдельно от answers — их проверяют правила базы. */
  autos?: Record<string, Record<string, boolean>>;
  /** Обычный раунд: votes[pid][voter] = uid автора. Финал: votes.final[voter][uid] = true. */
  votes?: Record<string, Record<string, string | Record<string, boolean>>>;
  results?: Record<string, DuelResult>;
  final?: FinalResult;
}

export interface Room {
  host: string;
  createdAt: number;
  /** Ускоренные таймеры для проверки (?fast в адресе ТВ). */
  speed?: number;
  state: GameState;
  players?: Record<string, Player>;
  /** true — вкладка открыта; число — когда пропала связь (время сервера). */
  presence?: Record<string, boolean | number>;
  scores?: Record<string, number>;
  rounds?: Record<string, RoundData>;
  /** Просьбы игроков к ведущему (кнопки «Поехали» и «Ещё партию» на телефоне VIP). */
  control?: { action: 'start' | 'again' | 'mode'; by: string; mode?: GameMode; pack?: string };
  /** Выбранная игра (по умолчанию — «Мордой в оливье»). */
  mode?: GameMode;
  /** Покер: всё состояние стола. Пишет только ТВ. */
  poker?: PokerState;
  /** Покер: ходы игроков, pokerAct[uid]. Ведущий применяет и стирает. */
  pokerAct?: Record<string, PokerAct>;
  /** Покер: последняя реакция игрока (эмодзи над его местом на ТВ). */
  pokerReact?: Record<string, { e: string; t: number }>;
  /** Викторина: состояние табло. Пишет только ТВ. */
  quiz?: QuizState;
  /** Викторина: ходы игроков, quizAct[uid]. */
  quizAct?: Record<string, QuizAct>;
  /** Испорченный телефон: шаг и показ. Пишет только ТВ. */
  tele?: TeleState;
  /** Испорченный телефон: фразы и рисунки, teleBook.c0.s1. Пишет только ТВ. */
  teleBook?: TeleBook;
  /** Испорченный телефон: ход игрока, teleAct[uid]. */
  teleAct?: Record<string, TeleAct>;
  /** Испорченный телефон: «смешно!» teleLike[c0s1][uid] = true. */
  teleLike?: Record<string, Record<string, boolean>>;
  /** «Готово» после показа цепочки: teleReady[c0][uid] = true. */
  teleReady?: Record<string, Record<string, boolean>>;
  /** Id сохранённого альбома этой партии (albums/{id}). */
  teleAlbum?: string;
  /** Вернуться в игру с нового входа: reclaim[новый uid] = { from: старый uid }. ТВ переносит всё и стирает запрос. */
  reclaim?: Record<string, { from: string }>;
  /** Выбранный пакет вопросов викторины. */
  quizPack?: string;
  /** Индексы уже сыгранных заданий, чтобы не повторяться. */
  used?: Record<string, boolean>;
}
