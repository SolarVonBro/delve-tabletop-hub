# Delve Tabletop Hub

> **Виртуальный стол нового поколения (VTT) — прямой конкурент Foundry VTT с упором на максимальное быстродействие на слабых ПК, подключение игроков в 1 клик без Radmin/Cloudpub, полную автоматизацию Pathfinder 2e Remaster и нативную двустороннюю синхронизацию с платформой [Delve](https://solarvonbro.github.io/dezremon-wiki/).**

## Ключевые принципы qwe  qwe

1. **Максимальная производительность на любых устройствах** — Tauri v2 (Rust + SQLite WAL/FTS5) + общий веб-клиент на Vue 3 + PixiJS v8 (WebGPU с авто-фоллбэком на WebGL2), рендеринг **строго по требованию** (0% GPU в простое), пирамида тайлов для больших карт, вычисления видимости/освещения в Web Worker / Rust-WASM и пресеты графики (`Ультра` / `Сбалансированный` / `Слабый ПК`).
2. **Подключение без боли (Zero-Config Networking)** — мастер создаёт игру в десктоп-клиенте и отправляет короткую ссылку или код комнаты. Игроки подключаются **в 1 клик из браузера или из клиента Delve** напрямую по WebRTC P2P с автоматическим TURN-релеем для строгого NAT (никакого Radmin, Hamachi, Cloudpub и проброса портов).
3. **100% паритет возможностей с Foundry VTT v12/v13 + «must-have» модули в ядре** — стены, динамический свет и настоящая тьма, туман войны, многоуровневые карты и высоты (Levels), регионы с триггерами (Regions), динамические кольца токенов, 3D-кости (с лёгким 2D-режимом), встроенные анимации эффектов и ауры, умный HUD токена, линейка с шагом PF2e (5-10-5), журналы, таблицы бросков, карточные колоды, макросы и встроенные Музыкальные комнаты Delve.
4. **Модульность и мультисистемность** — чистый типобезопасный TypeScript SDK для плагинов и игровых систем (без легаси-костылей Foundry), плюс импорт сцен/акторов/журналов из Foundry VTT и Dungeondraft (`.dd2vtt`).
5. **Полный движок Pathfinder 2e Remaster (RU + EN)** — все типы акторов, полная система Rule Elements (ауры, модификаторы, тикающий урон, болезни/яды, боевые формы, предикаты и опции бросков), все типы магии, все вариантные правила и полная двуязычная база контента.
6. **Двусторонняя автосинхронизация с Delve** — единый вход Firebase Auth, бесшовная синхронизация миров, статей/журналов, персонажей, NPC, карт, календарей и музыкальных комнат без внешних модулей.

## Структура документации

| Документ | Назначение |
| --- | --- |
| [AGENTS.md](./AGENTS.md) | Инженерный регламент, жёсткий Reference-First протокол паритета с Foundry и инварианты производительности |
| [docs/FOUNDRY_PARITY_ROADMAP.md](./docs/FOUNDRY_PARITY_ROADMAP.md) | Актуальная дорожная карта доведения всех 10 доменов до 100% паритета с Foundry VTT и `foundryvtt/pf2e` |
| [docs/DELVE_DESIGN_AND_FEATURES.md](./docs/DELVE_DESIGN_AND_FEATURES.md) | Дизайн-система Delve (`@delve/ui`) и реестр защищённых уникальных фич Delve (синхронизация с Delve, P2P, слабые ПК) |
| [docs/ARCHITECTURE_AND_NETWORKING.md](./docs/ARCHITECTURE_AND_NETWORKING.md) | Архитектура монорепозитория, Tauri v2, P2P WebRTC + Signaling/TURN, конвейер тайлов, SDK и двусторонняя синхронизация с Delve |
| [docs/PERFORMANCE_REPORT.md](./docs/PERFORMANCE_REPORT.md) | Нагрузочное тестирование 8K-сцен на слабых ПК и оптимизации рендерера |

## Структура монорепозитория

```text
delve-tabletop-hub/
├── assets/brand/          # Фирменные ассеты Delve (светлый/тёмный логотип, favicon)
├── docs/                  # Полная проектная документация и дорожная карта
├── packages/
│   ├── shared/            # Общие типы, схемы документов, утилиты, i18n, детерминированный ГСЧ и формулы костей
│   ├── engine/            # 2D VTT движок (PixiJS v8, тайловые карты, стены/BVH, свет, зрение, туман, уровни, регионы, анимации, 3D-кости)
│   ├── networking/        # Гибридный транспорт (WebRTC P2P DataChannel, Signaling, авто-TURN, LAN, delta-sync, chunked asset cache)
│   ├── sdk/               # Типобезопасный Plugin & Game-System SDK + импортеры (Foundry VTT / UVTT .dd2vtt)
│   ├── ui/                # Дизайн-система Delve: токены, шрифты, SVG-иконки, компоненты, окна, i18n RU/EN (витрина — ?ui=gallery)
│   ├── delve-sync/        # Двусторонняя автосинхронизация с Firebase проектом Delve (dezremon-wiki-6118) + Музыкальные комнаты
│   └── system-pf2e/       # Полный движок Pathfinder 2e Remaster (Rule Elements, боёвка, магия, компендиум RU+EN)
└── apps/
    ├── client/            # Общий UI/VTT клиент (Vue 3 + TypeScript + Delve UI) — работает и в браузере игроков, и внутри Tauri
    ├── desktop/           # Нативная оболочка Tauri v2 (Rust: SQLite WAL/FTS5, пирамиды тайлов, локальный хост-движок, авто-апдейт)
    └── signaling/         # Сверхлёгкий Cloudflare Worker для WebRTC signaling, коротких кодов комнат и TURN-токенов
```

## Статус

**Текущая версия:** `1.16.0` — ядро VTT, сеть без настройки (`LAN → WebRTC P2P → TURN → Relay`), нативный десктоп Tauri v2, двусторонняя синхронизация с Delve, дизайн-система `@delve/ui` (`?ui=gallery`) и полный компендиум PF2e Remaster (`RU + EN`) готовы. Сейчас идёт последовательный Reference-First аудит и доведение всех 10 игровых доменов до 100% паритета с Foundry VTT и `foundryvtt/pf2e` ([FOUNDRY_PARITY_ROADMAP.md](./docs/FOUNDRY_PARITY_ROADMAP.md)).

Фаза 14 (`apps/desktop`, Tauri v2): миры в SQLite (WAL + FTS5) с автосохранением, нарезка карт на WebP-тайлы в Rust (`rayon`), встроенный LAN-сервер (игроки в той же сети открывают `http://<ip>:30120/` — без интернета), подписанные автообновления из GitHub Releases, открытие `.dd2vtt`/`.uvtt`/`.delveworld` двойным щелчком, самопроверка упакованного приложения. Нагрузочный тест (8K-карта, 100 токенов, 500 стен, 40 источников света, 6 игроков) и найденные им исправления — [docs/PERFORMANCE_REPORT.md](./docs/PERFORMANCE_REPORT.md).

## Установка и запуск

- **Мастеру:** установщик со страницы [Releases](https://github.com/SolarVonBro/delve-tabletop-hub/releases/latest) — Windows (`*-setup.exe` без прав администратора или `.msi`), macOS (`.dmg`), Linux (`.AppImage` / `.deb`). Приложение обновляется само.
- **Игрокам:** ничего ставить не нужно — ссылка-приглашение `…/#join/DLV-XXXX` открывает веб-клиент (GitHub Pages) и работает из любой сети, в локальной сети — адрес из лобби мастера.

### Сигнальный сервер (игра через интернет)

Сервер (`apps/signaling`) знакомит мастера и игроков и ничего не хранит; работает на бесплатном тарифе Cloudflare Workers. Рабочий адрес проекта — `https://delve-tabletop-signaling.solarvonbro2.workers.dev` (встроен в клиент, `apps/client/src/state/networkConfig.ts`).

1. Выкладка: `npx wrangler login`, затем `npm run deploy -w @delve/signaling` — или секрет репозитория `CLOUDFLARE_API_TOKEN` (шаблон «Edit Cloudflare Workers»; при нескольких аккаунтах ещё `CLOUDFLARE_ACCOUNT_ID`), и `.github/workflows/signaling.yml` выкладывает сервер при каждом изменении `apps/signaling`.
2. TURN для игроков за строгим NAT (необязательно, без него такие игроки идут через сервер): в панели Cloudflare → Realtime → TURN создать ключ и сохранить секреты `CF_TURN_KEY_ID` и `CF_TURN_API_TOKEN` (в GitHub или `npx wrangler secret put …`).
3. Адрес сервера (`https://delve-tabletop-signaling.<аккаунт>.workers.dev`) — в переменную репозитория `DELVE_SIGNALING_URL`: веб-клиент и установщики соберутся с ним как со встроенным. Проверка — `…/health`.
4. Сайт клиента на другом адресе — добавить его в `ALLOWED_ORIGINS` (`apps/signaling/wrangler.toml`).

Локально: `npm run dev -w @delve/signaling` (порт 8787) и `VITE_DELVE_SIGNALING_URL=ws://127.0.0.1:8787 npm run dev`.

## Разработка

```bash
npm install
npm run dev                 # веб-клиент (Vite)
npm run typecheck && npm run lint && npm test && npm run build
npm run perf                # нагрузочный тест в headless Chrome (см. PERFORMANCE_REPORT.md)

# Полный компендиум PF2e (иначе в сборку попадает встроенный базовый набор)
npm run compendium:fetch    # разреженный клон packs/pf2e из foundryvtt/pf2e в .cache/
# Без переменной в сборку не попадут переводы Delve Wiki (вместо пути можно задать DELVE_WIKI_PF2E_URL)
DELVE_WIKI_PF2E_DIR=../dezremon-wiki/public/data/pf2e npm run compendium:build   # PowerShell: $env:DELVE_WIKI_PF2E_DIR='…'

# Десктоп (нужны Rust и MSVC/Xcode/webkit2gtk; на Windows без Visual Studio — scripts/portable-msvc.py)
npm run dev --workspace=@delve/desktop        # окно Tauri поверх dev-сервера
npm run build --workspace=@delve/desktop      # установщики (без ключа подписи — без файлов автообновления)
npm run desktop:selftest                      # сборка + самопроверка упакованного приложения
```

Релиз: тег `vX.Y.Z` → GitHub Actions собирает установщики для трёх ОС, подписывает обновления (секрет `TAURI_SIGNING_PRIVATE_KEY`) и публикует релиз с `latest.json`.
