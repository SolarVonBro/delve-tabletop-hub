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
| **1** | **Токены, привязка к акторам, синхронизация, HUD и отображение на карте** | `pf2e/src/module/scene/token-document/`, `pf2e/src/module/canvas/token/`, `pf2e/src/module/canvas/perception/`, `pf2e-hud/`, `FOUNDRY_CORE_V13.md` (§ Token) | `[~]` Реализован и проверен, решения владельца выполнены; остались известные ограничения (см. ниже) |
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
- **Статус:** `[~]` Аудит завершён и утверждён (2026-12-21, Q1–Q12 = все рекомендуемые 1-в-1 решения); реализация и проверка проведены 2026-12-24. Решения владельца выполнены; остались ограничения из списка ниже.
- **Утверждённые решения (Q1–Q12):**
  - Q1: естественный арт без принудительной круглой маски, рамка при наведении/выделении/`Alt`, Dynamic Ring опционально, круглое выделение `selectionShape: 'circle'` по умолчанию.
  - Q2: индивидуальные `displayName`/`displayBars` токена первичны; настройки мира задают дефолты прототипов, формат ОЗ не-владельцам, приватность состояний врагов и опциональный глобальный оверрайд.
  - Q3: 3 раздельных оверлея (`Hover` = TooltipPF2eHUD с дистанцией/PIXI-линией/Health Status; `ЛКМ` = 4-сторонний TokenPF2eHUD с настройкой `first|second|hover|disabled`, дефолт `first`; `ПКМ` = базовый CanvasTokenHud).
  - Q4: каноническая правая верхняя `EffectsPanel` + синхронный богатый тултип/длительности/`shiftEffect` в Persistent HUD.
  - Q5: пустое состояние Persistent HUD (`Owned Actors` до 8 карточек + `Patch Bar`) и удаление дублирующей карточки персонажа из `PlayersDock`.
  - Q6: все настройки `pf2e-hud`; дефолты: `useModifiers: true`, секретные Внимание/Скрытность вкл., `shiftEffect: false`, автоадаптация ширины Shortcuts (`10–14` на `1366×768`, `18+` на FullHD, до `36`).
  - Q7: `CanvasTokenHud` статус-палитра 1-в-1 `foundryvtt/pf2e` (ЛКМ `+1`, ПКМ `-1`, `Ctrl+ПКМ` снять всё, `Shift+ПКМ` 60% Overlay Effect + `dead` всегда Overlay).
  - Q8: стандарт поворота Foundry `0° = Юг (+Y)` с миграцией стартовых сцен и импортера.
  - Q9: 1-в-1 Foundry v13 (`Пробел` = только Пауза + блокировка хода игроков, панорамирование = ПКМ/СКМ, `Measure (R)` и `Unconstrained (U)` в слое «Токены», полный v13 drag-ruler).
  - Q10: в PF2e `TokenConfig` чекбокс «Секретное отношение» (синхронизация с `actor.alliance`), в остальных системах через SDK — список из 4 отношений.
  - Q11: сохранение защищённых мульти-токенов `variants[]` (плюс опциональные `width`/`height` и `ring.subjectSrc`, без коллизий) + отдельный Foundry `randomImg`.
  - Q12: в Домен 1 входят `HealthStatusMenu`, `AvatarEditor`, `EffectsPanel`, все 6 сайдбаров, живые Shortcuts + Радиальное меню, заряды посохов, разделение стопок; `Dice` → Домен 2, `Tracker`/`Time` → Домен 3, `Troop`/`Clown Car` → Домен 5 (с закладкой полей схемы); лёгкая деградация в `eco` (`0% GPU` в простое).
- **Утверждённый чек-лист Домена 1:**
  - `[~]` **Этап 1.1:** Схемы Core v13/PF2e, ACL/права/изоляция зрения игрока, `ownerTokenIds`, `evaluateTokenDetection`, математика состояний PF2e, фланкирование, RBV, `linkToActorSize`/`autoscale`, `derived.auras` + `Pf2eAuraAutomationEngine`, `derived.tokenOverrides`, синхронизация актор↔токен и мультиплеерный мост.
  - `[~]` **Этап 1.2:** Рендерер токенов 1-в-1 (арт/`fit`/`tint`/`alpha`, Turn Marker, полосы PF2e, колонки статусов + `dead` overlay + эффекты, `0° = Юг`), квадратные ауры PF2e, Flanking Highlight, Hover Distance Line, Floaty Text, все хоткеи/управление Foundry v13, `WASD` по `ev.code`, пауза, waypoints и v13 drag-ruler, `dropCanvasData`.
  - `[~]` **Этап 1.3:** ПКМ `CanvasTokenHud` 1-в-1 (Bar 2/Bar 1, `=N`/`50%`, `applyDamage`, Sort/Lock/MovementAction/Overlay) + 5-вкладочный `TokenConfigWindow` (вкл. все 18 полей света, Advanced Vision, RBV-блок, реальные Bar 1/2, Preview/Cancel/Update/Assign Token, мульти-токены и `randomImg`, Loot/Party прототипы, мировые дефолты прототипов).
  - `[x]` **Этап 1.4:** Каноническая `EffectsPanel` справа сверху, `HealthStatusMenu` (ГМ) и `AvatarEditor`.
  - `[x]` **Этап 1.5:** Разделение 3 оверлеев (`TooltipPF2eHUD` / LMB `TokenPF2eHUD` / RMB `CanvasTokenHud`), режимы Persistent HUD (`display`/`selection`), пустое состояние (`Owned Actors` + `Patch Bar`), чистый `PlayersDock`, Temp/Stamina/Resolve/Speed/Alliance/Popups, полные HUD для Hazard/Vehicle/Familiar.
  - `[~]` **Этап 1.6:** Все 6 сайдбаров `pf2e-hud` 1-в-1 (Roll Option Toggles, Stances, Blasts, переключатели оружия/аммуниции, CarryType/Invested/Qty/Контейнеры/Split/Repair/Identify/Edit/Delete, многозаписная магия + Prepared/Heighten/Signature/Staves/Scrolls/Wands/Rituals, Skills `hideUntrained`/Improvisation/Chirurgeon/Bon Mot/9 Perform/RMB Variants/Follow the Expert, Feats иерархия, Extras Lore Init/Resources/Recall Knowledge/Aid/Arrest a Fall/Grab an Edge/Macros) + живые 13-классовые Shortcuts, Радиальное меню, `altUse`, Customize, Swap/Bin, настройки и хоткеи.
  - `[~]` **Этап 1.7:** Полный прогон автотестов + визуальная проверка всех экранов/состояний в headless Chrome (`1366×768`) для ГМ и Игрока.
- **Проверено 2026-12-24:** типы, линт, все автотесты; headless Chrome `1366×768` — боеприпасы и метание, варианты действий, Earn Income, починка, опознание, разделение, стойки, кинетическая аура и взрывы, панель черт, откат `TokenConfig`, 11 техник окраски света (WebGPU, WebGL, `eco`), сессия мастера и двух игроков (перемещение, удар, ОЗ, скрытие имён и скрытых токенов).
- **Решения владельца от 2026-12-24 (выполнены):**
  - Старые миры переносятся на `0° = Юг` один раз при открытии: `Scene` и `Actor` получили версию схемы 2. Конусы света и зрения смотрят туда же, рисунок токена не поворачивается, импорт из Foundry не трогается, нечитаемый документ остаётся как был. Миры, сохранённые промежуточной сборкой до этой версии, от старых неотличимы: конусы в них развернутся на 180°.
  - Мировые дефолты прототипов — как `PrototypeTokenOverrides` в Foundry v13: окно мастера в настройках мира, вкладки «Все типы» и по типам акторов, разделы «Основное» и «Маркер хода», поле «Не задано» не меняет прототип, уже стоящие токены не меняются. Начальные значения новых прототипов тоже из Foundry: имя и полосы скрыты, отношение враждебное (затем его выводит PF2e), зрение включено только у персонажа, фамильяра и партии.
  - Цифры ОЗ на токене подчиняются «Показу полос».
- **Известные ограничения Домена 1:**
  - Правила эффектов, которые меняют подготовленные данные, работают у персонажей, NPC и фамильяров (`Strike`, `ItemAlteration`, `AdjustStrike`, `AdjustModifier`, `ActorTraits`, `BaseSpeed`, `CreatureSize`, `TempHP`, `LoseHitPoints`, `@weapon.*`). Правила, которые срабатывают в момент броска, переданы в Домен 2 (список ниже).
  - `LoseHitPoints` с `recoverable: false` отнимает ОЗ, но не запрещает их лечить (4 предмета в данных).
  - `reach.base`, `hardness`, `flankable`, `offGuardable`, `canGangUp`, `dying.recoveryDC` из `ActiveEffectLike` читаются, но боем не используются — Домен 3.
  - Обработка начала и конца хода для аур — собственное решение: в данных такие события есть, но код эталона их не выполняет.
  - Сила техник окраски света подобрана на глаз, `eco` их приближает; техника по умолчанию (1) меняет вид света в существующих сценах. Погода не ограничена по FPS.
  - Названия демо-сцены и ошибки входа, которые шлёт хост, только на русском. В консоли остаются предупреждения PixiJS (`ImageSource`, `BindGroup`).
- **Не расхождения (сверено с эталоном):** фигуры (`shape`) света в Foundry v13 нет; ритуалы и в `pf2e` только публикуют карточку; ежедневная подготовка — отдельный модуль `pf2e-dailies`.
- **Реализовано как в эталоне:** стойки без эффекта в данных `pf2e` (16) не показаны в списке стоек, как в `pf2e-hud`, а остаются обычными действиями; эффекты аур накладываются сразу; двойной выстрел (`double-barrel`), настройка «Показывать тайные проверки» (`secretChecks`), выбор оружия из компендиума (Osteo Armaments).
- **Передано в Домен 2 (правила в момент броска):** `DamageDice`, `DamageAlteration`, `RollTwice`, `SubstituteRoll` (данные уже собираются), `AdjustDegreeOfSuccess`, `MultipleAttackPenalty`, `CriticalSpecialization`, `Note`, `EphemeralEffect`, `@spell.rank`, урон рун свойств и материалов.
- **Передано в Домен 4 (сборка персонажа):** `MartialProficiency`, `SpecialStatistic`. **В Домен 3:** `FastHealing` читается, но в начале хода не бросается.
- **Передано в другие домены:** черты в диалоге броска и чате показаны слагами — Домен 2; **бой не передаётся игрокам в сетевой сессии** (`sessionDocumentBridge` не синхронизирует `Combat`, у игрока «Нет активного столкновения») — Домен 3; окна Check Prompt (карточка в чат) — Домен 2, Travel Sheet (скорость партии) — Домен 5, GM Screen (журнал `pf2e`) — Домен 9: кнопки HUD появятся сами, когда окна будут зарегистрированы.
