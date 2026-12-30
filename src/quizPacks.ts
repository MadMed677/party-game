// Пакеты викторины: основной (большой банк тем, из которого каждая партия собирает два раунда) и тестовый.
import { makeTopic, type QuizPack } from './quizTypes.ts';
import { ANIMAL_SEX, DARWIN, MOVIES, NEW_YEAR, POOP, WILD } from './quizBankA.ts';
import { BODY, BOOZE, FINALS, FOOD, SONGS, TALES } from './quizBankB.ts';
import { MEMES, PATIENTS, TOILETS, TRUTH } from './quizBankC.ts';
import { CHILDHOOD, DUMB_CRIMINALS, HUMAN_SEX, NY_FOOD, SILLY_ANIMALS, SLOGANS, ZOOMER } from './quizBankD.ts';

export type { QuizPack, QuizQuestion, QuizTopic } from './quizTypes.ts';

const MAIN: QuizPack = {
  id: 'main',
  title: 'Основной пакет',
  about: '2 раунда по 5 тем + финал. Темы и вопросы каждый раз новые',
  rounds: 2,
  topicsPerRound: 5,
  perTopic: 5,
  topics: [
    POOP, WILD, MOVIES, DARWIN, ANIMAL_SEX, NEW_YEAR, BODY, SONGS, TALES, FOOD, BOOZE,
    PATIENTS, MEMES, TRUTH, TOILETS,
    ZOOMER, DUMB_CRIMINALS, SLOGANS, SILLY_ANIMALS, HUMAN_SEX, CHILDHOOD, NY_FOOD,
    // Познавательные, но не смешные — убраны из игры (вернуть: импортировать и добавить сюда):
    // LAWS (quizBankB), PATENTS, PRICES, USSR, COUNTRIES (quizBankC).
  ],
  finals: FINALS,
};

const TEST: QuizPack = {
  id: 'test',
  title: 'Тестовый пакет',
  about: '3 темы × 3 вопроса — проверить, как всё работает',
  rounds: 1,
  topicsPerRound: 3,
  perTopic: 3,
  topics: [
    makeTopic('t-logic', 'Логика', '🧩', [
      ['Что тяжелее: килограмм ваты или килограмм железа?', ['Одинаково', 'Железо', 'Вата', 'Зависит от влажности'], 'Килограмм есть килограмм. Но на ногу лучше ронять вату.'],
      ['У пастуха было 17 овец. Все, кроме девяти, убежали. Сколько осталось?', ['9', '8', '17', '0'], '«Все, кроме девяти» — значит, девять остались.'],
      ['Сколько раз можно вычесть 10 из 100?', ['Один раз', '10 раз', '9 раз', 'Бесконечно'], 'После первого раза это уже не 100, а 90.'],
    ]),
    makeTopic('t-capitals', 'Столицы', '🗺', [
      ['Столица Австралии?', ['Канберра', 'Сидней', 'Мельбурн', 'Перт'], 'Сидней и Мельбурн так спорили, кто будет столицей, что построили новый город между ними.'],
      ['Столица Канады?', ['Оттава', 'Торонто', 'Монреаль', 'Ванкувер'], 'Оттаву выбрала королева Виктория в 1857 году.'],
      ['Столица Турции?', ['Анкара', 'Стамбул', 'Измир', 'Анталья'], 'Ататюрк перенёс столицу в Анкару в 1923 году — подальше от моря и флотов.'],
    ]),
    makeTopic('t-numbers', 'Цифры', '🔢', [
      ['Сколько ног у паука?', ['8', '6', '10', '12'], 'У насекомых шесть, у паукообразных — восемь. Паук — не насекомое.'],
      ['Сколько секунд в одном часе?', ['3600', '600', '1000', '6000'], '60 × 60. Новый год длится столько же, но кажется короче.'],
      ['Сколько клавиш у обычного пианино?', ['88', '64', '72', '100'], '52 белые и 36 чёрных.'],
    ]),
  ],
  finals: [
    { id: 'tf-age', topic: 'Загадка', emoji: '🤔', question: { q: 'Что всегда идёт вверх, но никогда не спускается?', options: ['Возраст', 'Лифт', 'Дым', 'Цены'], fact: 'Цены тоже почти подходят, но иногда бывают скидки.' } },
  ],
};

export const QUIZ_PACKS: QuizPack[] = [MAIN, TEST];
export const packById = (id: string | undefined) => QUIZ_PACKS.find((p) => p.id === id) ?? MAIN;

/** Все вопросы пакета (без финальных). */
export const packQuestionCount = (p: QuizPack) => p.topics.reduce((n, t) => n + t.questions.length, 0);
