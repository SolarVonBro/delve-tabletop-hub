# FOUNDRY PARITY ROADMAP — Программа доведения Delve до 100% паритета с Foundry VTT & `foundryvtt/pf2e`

> **Статус проекта:** базовый фундамент VTT, сети, десктопа, Delve Sync, UI-оболочки и первичной реализации PF2e построен (`v1.16.0`). Начиная с 2026-12-21 проект переходит на **глубокий вертикальный Reference-First аудит и доработку по 10 узким доменам** с прямой построчной сверкой против реальных исходников эталонов в `docs/foundry-reference/`.
>
> **Правило работы:** для каждого домена сначала выполняется исчерпывающий аудит расхождений + согласование спорных вопросов с владельцем продукта, и только после утверждения пишется код и проводится визуальная проверка в headless Chrome. Подробный регламент — в [AGENTS.md](../AGENTS.md).

---

## Локальные эталоны (`docs/foundry-reference/`, не коммитятся в git)

| Эталон | Путь | Что покрывает |
| --- | --- | --- |
| **Foundry VTT PF2e System** (`foundryvtt/pf2e`) | `docs/foundry-reference/pf2e/` | Официальные листы PC/NPC/Hazard/Familiar/Loot/Party/Vehicle/Items, карточки чата, трекер боя, компендиум-браузер, модификаторы, Rule Elements, состояния, ауры, токены PF2e, эффекты |
| **PF2e HUD** (`reonZ/pf2e-hud`) | `docs/foundry-reference/pf2e-hud/` | Persistent HUD, 4-сторонний Token HUD, Tooltip, Tracker, Time, Health Status, Avatar Editor, Dice, 6 многоколоночных Sidebars, Shortcuts |
| **Foundry VTT Core v12/v13** | `docs/foundry-reference/FOUNDRY_CORE_V13.md` | Ядро VTT: Canvas, 9 слоёв, TokenDocument/TokenConfig/TokenHUD, SceneConfig, стены/свет/туман/регионы/тайлы/шаблоны, правая боковая панель, журналы, настройки и ACL |

---

## Дорожная карта по 10 вертикальным доменам

| № | Домен | Эталонные файлы | Статус |
| :-: | --- | --- | --- |
| **1** | **Токены, привязка к акторам, синхронизация, HUD и отображение на карте** | `pf2e/src/module/scene/token-document/`, `pf2e/src/module/canvas/token/`, `pf2e/src/module/canvas/perception/`, `pf2e-hud/`, `FOUNDRY_CORE_V13.md` (§ Token) | `[~]` Аудит в работе |
| **2** | **Чат, диалог бросков, карточки атак/урона/спасбросков/заклинаний, применение урона и IWR** | `pf2e/src/module/chat-message/`, `pf2e/static/templates/chat/`, `pf2e/src/module/system/check/`, `pf2e/src/module/system/damage/` | `[ ]` Ожидает |
| **3** | **Трекер боя (Encounter Tracker), инициатива, раунды, длительность эффектов/состояний, Delay** | `pf2e/src/module/encounter/`, `pf2e/static/templates/sidebar/encounter-tracker.hbs`, `pf2e/src/module/system/effect-tracker.ts`, `pf2e-hud/src/hud/tracker.ts` | `[ ]` Ожидает |
| **4** | **Лист персонажа PC (все 9 вкладок 1-в-1 с `foundryvtt/pf2e`)** | `pf2e/src/module/actor/character/`, `pf2e/static/templates/actors/character/` | `[ ]` Ожидает |
| **5** | **Листы NPC, Опасностей (Hazard), Фамильяров, Партии (Party), Лута/Торговцев (Loot) и Транспорта** | `pf2e/src/module/actor/{npc,hazard,familiar,party,loot,vehicle}/`, `pf2e/static/templates/actors/` | `[ ]` Ожидает |
| **6** | **Листы всех 23 типов предметов + Rule Elements UI + руны/крафт/заклинания** | `pf2e/src/module/item/`, `pf2e/static/templates/items/` | `[ ]` Ожидает |
| **7** | **Компендиум-браузер, фильтры, drag-and-drop и обогатители текста (`@Check`, `@Damage`, `@UUID`, `@Template`)** | `pf2e/src/module/apps/compendium-browser/`, `pf2e/src/module/system/text-editor.ts` | `[ ]` Ожидает |
| **8** | **Канвас и инструменты всех 9 слоёв (линейка, шаблоны, стены/двери, свет/тьма, туман, тайлы/крыши, регионы, заметки, рисунки)** | `FOUNDRY_CORE_V13.md`, `pf2e/src/module/canvas/` | `[ ]` Ожидает |
| **9** | **Правая боковая панель и документы (Сцены, Акторы, Предметы, Журналы, Таблицы, Карты, Плейлисты, Макросы, Папки и права)** | `FOUNDRY_CORE_V13.md`, `pf2e/src/module/apps/sidebar/` | `[ ]` Ожидает |
| **10** | **Настройки игры/мира, права ролей, хоткеи, мультиплеерный UX (GM vs Player) и полировка интеграции с Delve** | `FOUNDRY_CORE_V13.md`, `pf2e/src/module/system/settings/`, `packages/delve-sync/` | `[ ]` Ожидает |

---

## Журнал аудитов доменов

### Домен 1 — Токены, привязка к акторам, синхронизация, HUD и отображение на карте
- **Статус:** `[~]` Идёт полный Reference-First аудит расхождений против `docs/foundry-reference/pf2e/`, `docs/foundry-reference/pf2e-hud/` и `docs/foundry-reference/FOUNDRY_CORE_V13.md`.
- **Выполнено ранее (базовый проход):**
  - `[x]` Двусторонняя синхронизация PC и synthetic-delta для NPC, правила состояний PF2e, матрица видимости и Health Estimate (`4ede24f`).
  - `[x]` Пересборка Persistent HUD, 4-стороннего Token HUD и многоколоночных Sidebars с 52 действиями навыков и действиями NPC (`802a502`).
- **Остаточные расхождения (заполняется после согласования аудита Домена 1):**
  - `[ ]` Будут внесены в чек-лист после утверждения отчёта аудита Домена 1.
