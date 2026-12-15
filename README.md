# 🥗 Мордой в оливье

Новогодняя игра для компании в одной комнате: каждый пишет смешные ответы на задания со своего телефона, ответы сходятся в анонимных дуэлях на экране телевизора, все голосуют за самый смешной.

**Сайт:** https://madmed677.github.io/party-game/

Стек: React + Vite + TypeScript, Firebase Realtime Database + анонимный вход (бесплатный тариф Spark), хостинг GitHub Pages.

## Как играть

1. На ноутбуке, подключённом к ТВ, открой сайт и нажми **«Создать игру»**. На экране появятся QR-код и код комнаты из 4 цифр.
2. Каждый игрок сканирует QR-код телефоном (или открывает сайт и вводит код), пишет имя и выбирает аватарку. Игроков от 3 до 10.
3. Игру запускает ТВ или VIP — первый вошедший, у него на телефоне есть кнопка «Поехали».
4. **Раунды 1 и 2.** Каждый получает два задания, каждое задание — двум игрокам. 90 секунд на ответы.
5. **Дуэли.** На ТВ задание и два анонимных ответа. Остальные голосуют с телефонов. 1000 очков делятся по доле голосов (во втором раунде ×2). Все голоса у одного — бонус «Мордой в оливье!». Одинаковые ответы — «Джинкс», оба без очков. Кто не успел ответить — получает смешной автоответ.
6. **Финал.** Одно задание на всех, у каждого три голоса (за себя нельзя), каждый голос — 400 очков.
7. **«Ещё партию»** — игроки остаются, очки обнуляются, задания не повторяются.

На ТВ внизу: **«Дальше ⏭»** — закончить текущую фазу досрочно, 🔊 — звук, ⛶ — на весь экран.
Нажатие на игрока в лобби убирает его из комнаты.

## Свои задания

Самое смешное — шутки про свою компанию. Добавь их в `CUSTOM_PROMPTS` в [src/prompts.ts](src/prompts.ts): они попадаются раньше остальных.
`{name}` в тексте заменится на имя случайного игрока (не участника этой дуэли).

## Настройка Firebase (один раз)

Проект `party-game-f95a5`, конфиг — в [src/firebaseConfig.ts](src/firebaseConfig.ts). Эти ключи публичные, данные защищают правила базы.

1. **Realtime Database:** Firebase Console → Build → Realtime Database → Create Database → регион любой (ближе — Belgium `europe-west1`) → **Start in locked mode**. Скопируй адрес базы сверху на вкладке Data (вида `https://party-game-f95a5-default-rtdb.europe-west1.firebasedatabase.app`) и впиши в `databaseURL` в `src/firebaseConfig.ts`.
2. **Правила** публикуются автоматически — см. «Автопубликация правил» ниже.
3. **Анонимный вход:** Build → Authentication → Get started → Sign-in method → **Anonymous** → Enable → Save.
4. **Домен:** Authentication → Settings → Authorized domains → Add domain → `madmed677.github.io`.

## Автопубликация правил (один раз настроить)

Правила из [database.rules.json](database.rules.json) публикуются сами через GitHub Actions
([.github/workflows/database-rules.yml](.github/workflows/database-rules.yml)). При каждом пуше в `main`, который
затрагивает код, тесты или правила, workflow сначала играет партию целиком на эмуляторе Firebase с этими правилами
(ТВ + 4 телефона в Playwright), и только если всё зелёное — публикует правила в базу ([scripts/deploy-rules.mjs](scripts/deploy-rules.mjs)).
Для этого GitHub нужен ключ доступа к проекту:

1. Открой https://console.firebase.google.com/project/party-game-f95a5/settings/serviceaccounts/adminsdk
   → **Generate new private key** → **Generate key**. Скачается файл `.json`.
2. Открой https://github.com/MadMed677/party-game/settings/secrets/actions → **New repository secret**:
   - Name: `FIREBASE_SERVICE_ACCOUNT`
   - Secret: открой скачанный файл как текст, скопируй **всё** содержимое и вставь
   - **Add secret**
3. Удали скачанный файл — ключ теперь хранится только в секретах GitHub.
4. Запусти публикацию один раз вручную: https://github.com/MadMed677/party-game/actions/workflows/database-rules.yml
   → **Run workflow** → **Run workflow**. Через пару минут там должна появиться зелёная галочка.

Если ключа нет, workflow всё равно проверяет игру, но пишет предупреждение «секрет не задан» и правила не публикует.

## GitHub Pages

Settings → Pages → Source: **GitHub Actions**. Каждый пуш в `main` собирает и выкладывает сайт ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)).

## Разработка

```bash
npm install
npm run dev              # с настоящим Firebase
```

Локально без настоящего проекта, на эмуляторах Firebase (нужна Java):

```bash
npm run emulators        # окно 1: эмуляторы auth + database с правилами из database.rules.json
npm run dev:emulators    # окно 2: сайт на http://localhost:5173
npm run test:e2e         # окно 3: ТВ + 4 телефона в Playwright играют партию целиком
npm run test:ci          # или всё сразу одной командой: эмуляторы + сайт + тест (так же, как в GitHub Actions)
```

Для проверки таймеры можно ускорить: открой главную как `http://localhost:5173/?fast=0.2` и создай комнату — все фазы будут в 5 раз короче.

## Как устроено

- Вкладка ТВ — ведущий: только она пишет состояние игры (`state`), задания, результаты и очки. Логика — чистые функции в [src/game.ts](src/game.ts): `nextStep(room, now)` несколько раз в секунду решает, не пора ли к следующей фазе.
- Телефоны пишут только своё: профиль игрока, присутствие, ответы на свои задания и голоса — правила базы это проверяют.
- Телефоны рвут соединение, как только вкладку свернули (особенно iPhone). Поэтому после обрыва игрок ещё 3 минуты считается в игре: получает задания и может голосовать, а на ТВ у него значок 💤.
- Таймеры — абсолютное время по часам сервера, поэтому у всех одинаковые. ТВ можно перезагрузить — игра продолжится.

```
rooms/{код}
  host, createdAt, speed?
  state      { phase: lobby|answer|vote|reveal|scores|end, round, rk, deadline, duel, pid, game }
  players/{uid}  { name, avatar, joinedAt }
  presence/{uid} true, пока вкладка открыта; время обрыва связи — после (ещё 3 минуты игрок «💤 отошёл», но в игре)
  scores/{uid}   очки
  control        { action: start|again, by } — кнопки VIP
  used/{ключ}    сыгранные задания
  rounds/r1..r3
    prompts/{pid} { text, a?, b? }   order [pid]   authors [uid]
    answers/{pid}/{uid} { text, auto? }
    votes/{pid}/{uid} = uid автора;  votes/final/{uid}/{автор} = true
    results/{pid} { votesA, votesB, pointsA, pointsB, bonus?, jinx? }
    final { votes, points }
```
