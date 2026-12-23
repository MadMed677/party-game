// Типы вопросов викторины и помощник для компактной записи тем.

export interface QuizQuestion {
  id: string;
  q: string;
  options: string[];
  /** Индекс верного варианта в options (на экране варианты перемешиваются). */
  answer: number;
  fact: string;
}

export interface QuizTopic {
  id: string;
  title: string;
  emoji: string;
  /** От простых к сложным. */
  questions: QuizQuestion[];
}

export interface QuizFinal {
  id: string;
  topic: string;
  emoji: string;
  question: { q: string; options: string[]; fact: string };
}

export interface QuizPack {
  id: string;
  title: string;
  about: string;
  /** Сколько раундов (цены в раунде N умножаются на N). */
  rounds: number;
  topicsPerRound: number;
  /** Вопросов в теме на табло. */
  perTopic: number;
  topics: QuizTopic[];
  finals: QuizFinal[];
}

/** Вопрос, вариант-ответ первым, факт. */
export type RawQuestion = [string, string[], string];

export function makeTopic(id: string, title: string, emoji: string, raw: RawQuestion[]): QuizTopic {
  return {
    id,
    title,
    emoji,
    questions: raw.map(([q, options, fact], i) => ({ id: `${id}-${i + 1}`, q, options, answer: 0, fact })),
  };
}

export function finalQuestion(f: QuizFinal): QuizQuestion {
  return { id: f.id, q: f.question.q, options: f.question.options, answer: 0, fact: f.question.fact };
}
