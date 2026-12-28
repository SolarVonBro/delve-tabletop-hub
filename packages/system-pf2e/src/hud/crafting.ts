import type { ActorDocument, ChatCardOutcomeNote, ItemDocument } from '@delve/shared';
import type {
  ReceivedItem,
  SheetChatCardRequest,
  SheetRollRequest,
  TokenHudInteractionResult,
} from '@delve/sdk';
import { actionCheckOf, outcomeNotesOf } from '../actions/actionChecks.js';
import { calculateLevelBasedDC } from '../actors/dcMath.js';
import { isCantripSpell, isFocusSpell, spellBaseRank } from '../magic/index.js';
import { preparePf2eActor } from '../actors/index.js';
import {
  abilityOfAction,
  changeQuantity,
  costAfter,
  craftBar,
  craftCosts,
  craftRefusal,
  craftWithAbility,
  craftingAbilities,
  documentOf,
  findFormula,
  formulaRefs,
  knownFormulas,
  makeItem,
  missingFormulas,
  missingResourceItems,
  performDailyCrafting,
  resetDailyCrafting,
  specialResources,
  validFormulas,
  withPrepared,
  withResource,
  type Crafter,
  type CraftBar,
  type CraftCosts,
  type CraftDegree,
  type CraftFailure,
  type CraftRefusal,
  type CraftingAbility,
  type Formula,
  type FormulaContext,
  type PreparedFormula,
} from '../crafting/index.js';
import { blankKindOf, itemFromSpell } from '../creation/spellItems.js';
import { pf2eEffectLibrary } from '../effects/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import { copperToCoins, formatCoins, isPhysicalItem, removeCoins } from '../inventory/index.js';
import { INFUSED_REAGENTS, type PreparedFormulaData } from '../rules/elements/index.js';
import { isRitualSpell } from '../spells/index.js';
import { actionRollRequest } from './actionRolls.js';
import { frequencyOf, handleSidebarAction } from './actions.js';
import { coinsOf } from './coins.js';
import { itemCard } from './itemCards.js';
import {
  cloneActorSystem,
  num,
  patchOf,
  rec,
  refuse,
  replaceItem,
  sysOf,
  text,
  type HudActionContext,
} from './shared.js';
import { getStatistic } from './stats.js';

/**
 * Crafting (`actor/character/sheet.ts`, `crafting/helpers.ts`, `createUseActionMessage` of
 * `foundryvtt/pf2e`). An action is `<verb>?uuid=…&quantity=…`; those of chat cards start with `card:`.
 */

/**
 * Window where a formula is picked: `prepare:<slug of the ability>`, `craft:<id of the action>`, or
 * `any?<skill, dc>` for the action Craft, that takes any item.
 */
export const FORMULA_PICKER_PANEL = 'pf2e-formula-picker';

/** Any item can be named, known formula or not. */
export const ANY_ITEM = 'any?';
/** The same window for the action Craft: mostly a place to drop the item on, so a low one. */
export const CRAFT_ANY_PANEL = 'pf2e-craft-any';

type Result = TokenHudInteractionResult | null;

const MAX_QUANTITY = 9999;

const contextOf = ({ locale, viewer }: HudActionContext): FormulaContext => ({
  locale,
  worldItems: viewer.getWorldItems?.() ?? [],
  proficiencyWithoutLevel: viewer.getSetting?.('proficiencyWithoutLevel') === true,
});

export function crafterOf(prepared: ActorDocument, skill = 'crafting'): Crafter {
  const derived = rec(prepared.system.derived);
  const { rank } = getStatistic(prepared, skill, 'en') ?? {};
  return { level: num(derived.level, 1), rank: rank ?? 0 };
}

export function formulaPickerTitle(
  actor: ActorDocument,
  arg: string,
  locale: 'ru' | 'en',
): string | null {
  if (arg.startsWith(ANY_ITEM)) {
    return `${actor.name}: ${locale === 'ru' ? 'создание предмета' : 'Craft'}`;
  }
  if (actor.type !== 'character') return null;
  const item = arg.startsWith('craft:') && actor.items.find((it) => it.id === arg.slice(6));
  if (item) return `${actor.name}: ${item.name}`;
  return `${actor.name}: ${locale === 'ru' ? 'подготовка формул' : 'Prepare Formulas'}`;
}

export const craftBarText = (
  bar: CraftBar,
  formula: Pick<Formula, 'level'>,
  t: HudActionContext['t'],
): string =>
  ({
    untrained: t('Нужно быть обученным Ремеслу.', 'You must be trained in Crafting.'),
    level: t(
      `Уровень предмета (${formula.level}) выше уровня персонажа.`,
      `The level of the item (${formula.level}) is above that of the character.`,
    ),
    master: t(
      'Предметы с 9-го уровня создаёт только мастер Ремесла.',
      'Items of 9th level and higher need a master in Crafting.',
    ),
    legendary: t(
      'Предметы с 17-го уровня создаёт только легенда Ремесла.',
      'Items of 17th level and higher need a legendary rank in Crafting.',
    ),
  })[bar];

export const craftRefusalText = (refusal: CraftRefusal, t: HudActionContext['t']): string => {
  switch (refusal.kind) {
    case 'level':
      return t(
        `Уровень предмета выше предела: ${refusal.level}.`,
        `Item level exceeds maximum item level ${refusal.level}.`,
      );
    case 'slots':
      return t('Все ячейки этой способности заняты.', 'All slots of this ability are full.');
    default:
      return t(
        'Эта способность не создаёт такие предметы.',
        'This ability cannot craft such items.',
      );
  }
};

const failureText = (failure: CraftFailure, t: HudActionContext['t']): string =>
  ({
    expended: t('Эта формула уже потрачена.', 'Prepared formula has already been crafted.'),
    resource: t(
      'Не хватает запасов, чтобы закончить создание.',
      'You have insufficient resources to complete crafting.',
    ),
    slots: t('Подготовлено больше, чем есть ячеек.', 'More is prepared than there are slots.'),
    nothing: t('Нечего создавать: формулы не подготовлены.', 'No formulas are prepared.'),
  })[failure];

const money = (copper: number, { locale }: HudActionContext): string =>
  formatCoins(copperToCoins(copper), locale);

const quantityOf = (params: URLSearchParams, fallback: number): number =>
  Math.max(1, Math.min(MAX_QUANTITY, Math.trunc(Number(params.get('quantity'))) || fallback));

function patchCrafting(ctx: HudActionContext, patch: Record<string, unknown>): Result {
  const system = cloneActorSystem(ctx.actor);
  return { actorSystemPatch: { ...system, crafting: { ...rec(system.crafting), ...patch } } };
}

const receivedCard = (
  { actor, t }: HudActionContext,
  item: ItemDocument,
  quantity: number,
  paid = '',
): SheetChatCardRequest => ({
  title: t('Ремесло', 'Crafting'),
  img: resolvePf2eIcon(item.img, item.type),
  content: paid
    ? t(
        `${actor.name}: оплачено ${paid}, получено ${quantity} × ${item.name}.`,
        `${actor.name} pays ${paid} crafting costs and receives ${quantity}x ${item.name}.`,
      )
    : t(
        `${actor.name}: получено ${quantity} × ${item.name}.`,
        `${actor.name} receives ${quantity}x ${item.name}.`,
      ),
});

// ---------------------------------------------------------------------------
// Formula book
// ---------------------------------------------------------------------------
function addFormula(ctx: HudActionContext, uuid: string, formula: Formula | null): Result {
  const { actor, t } = ctx;
  if (!formula) {
    return refuse(
      t(
        'Формулой может быть только вещь из компендиума или из предметов мира.',
        'Only things from the compendium or from the items of the world can be formulas.',
      ),
    );
  }
  const refs = formulaRefs(actor);
  if (refs.includes(uuid)) {
    return {
      message: t(
        `Формула «${formula.item.name}» уже есть.`,
        `The formula for ${formula.item.name} is already known.`,
      ),
    };
  }
  return {
    ...patchCrafting(ctx, { formulas: [...refs, uuid].map((it) => ({ uuid: it })) }),
    message: t(`Формула добавлена: ${formula.item.name}.`, `Formula added: ${formula.item.name}.`),
  };
}

/** Puts `moved` in the place of `target`, as a dragged row (`#sortFormulas`). */
function moveTo<T>(list: readonly T[], moved: T, target: T): T[] {
  const [from, to] = [list.indexOf(moved), list.indexOf(target)];
  if (from < 0 || to < 0 || from === to) return [...list];
  const rest = list.filter((_, i) => i !== from);
  rest.splice(to, 0, moved);
  return rest;
}

function sortFormula(
  ctx: HudActionContext,
  formulas: readonly Formula[],
  uuid: string,
  target: string,
): Result {
  const level = (ref: string): number | undefined => formulas.find((it) => it.uuid === ref)?.level;
  if (uuid === target || level(uuid) === undefined || level(uuid) !== level(target)) return null;
  const refs = moveTo(formulaRefs(ctx.actor), uuid, target);
  return patchCrafting(ctx, { formulas: refs.map((it) => ({ uuid: it })) });
}

// ---------------------------------------------------------------------------
// Craft
// ---------------------------------------------------------------------------
const DEGREES = ['criticalSuccess', 'success'] as const;

/** What a day of work saves (`crafting-result.hbs`). */
const savingsNotes = (ctx: HudActionContext, costs: CraftCosts): ChatCardOutcomeNote[] =>
  DEGREES.flatMap((degree) => [
    {
      outcomes: [degree],
      title: ctx.t('Экономия в день', 'Discount per Day'),
      text: money(costs.perDay[degree], ctx),
    },
    {
      outcomes: [degree],
      title: ctx.t('Дней до создания без доплаты', 'Days until no Additional Cost'),
      text: String(costs.daysToFree[degree]),
    },
  ]);

/** The check of Craft with the item on its card. Only characters pay for materials. */
function craftCheck(
  ctx: HudActionContext,
  formula: Formula,
  {
    quantity,
    skill = 'crafting',
    dc = formula.dc,
    costs,
    content = '',
    actions = [],
  }: {
    readonly quantity: number;
    readonly skill?: string;
    readonly dc?: number;
    readonly costs: CraftCosts | null;
    readonly content?: string;
    readonly actions?: SheetRollRequest['actions'];
  },
): Result {
  const { prepared, locale, t } = ctx;
  const statistic = getStatistic(prepared, skill, locale);
  if (!statistic) return null;
  const { uuid, item } = formula;
  const request = actionRollRequest(ctx, {
    action: 'craft',
    label: `${t('Создание предмета', 'Craft')}: ${item.name}`,
    img: resolvePf2eIcon(item.img, item.type),
    statistic,
    dc,
    notes: [
      ...outcomeNotesOf(actionCheckOf('craft'), locale),
      ...(costs ? savingsNotes(ctx, costs) : []),
    ],
  });
  return {
    rollRequest: {
      ...request,
      content: `<p>${quantity} × @UUID[${uuid}]{${item.name}}</p>${content}`,
      actions,
    },
  };
}

/** The action Craft asks for the item first (`SelectItemDialog`). */
export function askThingToCraft(ctx: HudActionContext, values: URLSearchParams): Result {
  const { actor, locale, t } = ctx;
  const own = new URLSearchParams();
  const [skill, dc] = [values.get('statistic'), Number(values.get('dc'))];
  if (skill && skill !== 'crafting') own.set('skill', skill);
  if (dc > 0) own.set('dc', String(dc));
  const formulas = knownFormulas(actor, contextOf(ctx));
  return {
    panel: { id: CRAFT_ANY_PANEL, arg: `${ANY_ITEM}${own.toString()}` },
    dialog: {
      title: t('Создание предмета', 'Craft'),
      hint: t('Выберите предмет для создания.', 'Select an item to craft.'),
      options: formulas.map(({ uuid, item, level }) => {
        const query = new URLSearchParams([['uuid', uuid], ...own]);
        return {
          label: item.name,
          img: resolvePf2eIcon(item.img, item.type),
          hint: locale === 'ru' ? `Уровень ${level}` : `Level ${level}`,
          actionId: `craft-any?${query.toString()}`,
        };
      }),
    },
  };
}

/** The action Craft with any item: nothing but the DC of its level stands in the way (`actions.craft`). */
function craftAny(ctx: HudActionContext, formula: Formula, params: URLSearchParams): Result {
  const { actor, prepared } = ctx;
  const skill = params.get('skill') || 'crafting';
  const { proficiencyWithoutLevel } = contextOf(ctx);
  const own = Number(params.get('dc'));
  const dc = own > 0 ? own : calculateLevelBasedDC(formula.level, { proficiencyWithoutLevel });
  const quantity = quantityOf(params, 1);
  const crafter = crafterOf(prepared, skill);
  // Without training nobody knows what the work is worth
  const costs =
    actor.type === 'character' && crafter.rank > 0 ? craftCosts(formula, quantity, crafter) : null;
  return craftCheck(ctx, formula, {
    quantity,
    skill,
    dc,
    costs,
    actions: costs ? payButtons(ctx, formula, costs, { quantity }) : [],
  });
}

function rollCraft(ctx: HudActionContext, formula: Formula, params: URLSearchParams): Result {
  const { prepared, t } = ctx;
  const crafter = crafterOf(prepared);
  const bar = craftBar(formula, crafter);
  if (bar) return refuse(craftBarText(bar, formula, t));
  const quantity = quantityOf(params, formula.batchSize);
  const hasFormula = formulaRefs(ctx.actor).includes(formula.uuid);
  const costs = craftCosts(formula, quantity, crafter, { hasFormula });
  const days = Math.max(0, Math.trunc(Number(params.get('days'))) || 0);
  return craftCheck(ctx, formula, {
    quantity,
    costs,
    content: `<p>${t('Дней до проверки', 'Days before the check')}: ${costs.setupDays}.</p>`,
    actions: payButtons(ctx, formula, costs, { quantity, days }),
  });
}

/** What the results cost: buttons of the card of the check. */
function payButtons(
  ctx: HudActionContext,
  formula: Formula,
  costs: CraftCosts,
  { quantity, days = 0 }: { readonly quantity: number; readonly days?: number },
): NonNullable<SheetRollRequest['actions']> {
  const { t } = ctx;
  const base = `uuid=${encodeURIComponent(formula.uuid)}&quantity=${quantity}`;
  const pay = (degree: CraftDegree, spent: number): string =>
    `card:craft-pay?${base}&degree=${degree}&days=${spent}`;
  const degrees = DEGREES;
  return [
    // One button for both results: the materials always cost the same
    {
      label: t(
        `Оплатить материалы (${money(costs.materials, ctx)}) и создать`,
        `Pay ${money(costs.materials, ctx)} Material Costs and Craft`,
      ),
      actionId: `card:craft-pay?${base}&materials=1`,
      outcomes: [...degrees],
    },
    ...(days > 0
      ? degrees
          .map((degree) => ({ degree, cost: costAfter(costs, degree, days) }))
          .filter(({ cost }) => cost > costs.materials)
          .map(({ degree, cost }) => ({
            label: t(
              `Работать ещё ${days} дн., оплатить ${money(cost, ctx)} и создать`,
              `Work ${days} more days, pay ${money(cost, ctx)} and Craft`,
            ),
            actionId: pay(degree, days),
            outcomes: [degree],
          }))
      : []),
    {
      label: t(
        `Оплатить полностью (${money(costs.price, ctx)}) и создать`,
        `Pay ${money(costs.price, ctx)} Full Costs and Craft`,
      ),
      actionId: pay('success', 0),
      outcomes: [...degrees],
    },
    {
      label: t(
        `Потерять материалы: ${money(costs.lost, ctx)}`,
        `Lose ${money(costs.lost, ctx)} of Materials`,
      ),
      actionId: `card:craft-lose?${base}`,
      outcomes: ['criticalFailure'],
    },
  ];
}

/** The blank scrolls and wands become those of a spell of their maker (`craftSpellConsumable`). */
function withSpell(
  ctx: HudActionContext,
  formula: Formula,
  thing: ItemDocument,
  action: string,
  params: URLSearchParams,
): ReceivedItem | { readonly result: Result } {
  const blank = blankKindOf(formula.uuid);
  if (!blank) return { item: thing };
  const { actor, t, locale } = ctx;
  const entries = new Set(
    actor.items.filter((it) => it.type === 'spellcastingEntry').map((it) => it.id),
  );
  const spells = actor.items.filter(
    (it) =>
      it.type === 'spell' &&
      entries.has(text(sysOf(it).entryId)) &&
      !isCantripSpell(it) &&
      !isFocusSpell(it) &&
      !isRitualSpell(it) &&
      spellBaseRank(it) <= blank.rank,
  );
  const spell = spells.find((it) => it.id === params.get('spell'));
  if (!spell) {
    if (spells.length === 0) {
      return {
        result: refuse(
          t(
            `У персонажа нет заклинаний ${blank.rank} круга или ниже.`,
            `The character has no spells of rank ${blank.rank} or lower.`,
          ),
        ),
      };
    }
    return {
      result: {
        dialog: {
          title: t('Какое заклинание?', 'Select Spell'),
          hint: `${formula.item.name}`,
          img: resolvePf2eIcon(formula.item.img, formula.item.type),
          options: spells
            .sort(
              (a, b) => spellBaseRank(a) - spellBaseRank(b) || a.name.localeCompare(b.name, locale),
            )
            .map((it) => ({
              label: it.name,
              img: resolvePf2eIcon(it.img, 'spell'),
              hint: t(`${spellBaseRank(it)} круг`, `Rank ${spellBaseRank(it)}`),
              actionId: `${action}&spell=${encodeURIComponent(it.id)}`,
            })),
        },
      },
    };
  }
  return { item: itemFromSpell(thing, spell, blank.kind, blank.rank, locale) };
}

/** Pays and puts the thing into the inventory. */
function receive(
  ctx: HudActionContext,
  formula: Formula,
  quantity: number,
  cost: number,
  action: string,
  params: URLSearchParams,
): Result {
  const { actor, prepared, t } = ctx;
  const purse = coinsOf(actor);
  const left = cost > 0 ? removeCoins(purse, copperToCoins(cost)) : purse;
  if (!left) return refuse(t('Недостаточно монет', 'Insufficient coins'));
  const made = withSpell(ctx, formula, makeItem(prepared, formula, quantity), action, params);
  if ('result' in made) return made.result;
  return {
    ...(cost > 0 ? { actorSystemPatch: { ...cloneActorSystem(actor), coins: left } } : {}),
    receiveItems: [made],
    chatCard: receivedCard(ctx, made.item, quantity, cost > 0 ? money(cost, ctx) : ''),
  };
}

function payAndReceive(
  ctx: HudActionContext,
  formula: Formula,
  action: string,
  params: URLSearchParams,
): Result {
  const quantity = quantityOf(params, formula.batchSize);
  const costs = craftCosts(formula, quantity, crafterOf(ctx.prepared));
  const degree = params.get('degree') === 'criticalSuccess' ? 'criticalSuccess' : 'success';
  const cost = params.has('materials')
    ? costs.materials
    : costAfter(costs, degree, Number(params.get('days')) || 0);
  return receive(ctx, formula, quantity, cost, action, params);
}

function loseMaterials(ctx: HudActionContext, formula: Formula, params: URLSearchParams): Result {
  const { actor, t } = ctx;
  const { lost } = craftCosts(
    formula,
    quantityOf(params, formula.batchSize),
    crafterOf(ctx.prepared),
  );
  const left = removeCoins(coinsOf(actor), copperToCoins(lost));
  if (!left) return refuse(t('Недостаточно монет', 'Insufficient coins'));
  const sum = money(lost, ctx);
  return {
    actorSystemPatch: { ...cloneActorSystem(actor), coins: left },
    chatCard: {
      title: t('Ремесло', 'Crafting'),
      content: t(
        `${actor.name}: потеряно материалов на ${sum}.`,
        `${actor.name} loses ${sum} of materials.`,
      ),
    },
  };
}

/** The button "Craft" of a formula: with infused reagents, for nothing, or with a check. */
function craftItem(
  ctx: HudActionContext,
  formula: Formula,
  action: string,
  params: URLSearchParams,
): Result {
  const { actor, prepared, locale, t } = ctx;
  const crafting = rec(actor.system.crafting);
  // The calculator always asks for the check
  const isCheck = params.has('check');
  if (crafting.quickAlchemy === true && !isCheck) {
    const reagents = specialResources(prepared, locale).find((it) => it.slug === INFUSED_REAGENTS);
    if (!reagents || reagents.value < 1) return refuse(failureText('resource', t));
    const next = withResource(actor, reagents, reagents.value - 1, locale);
    return {
      ...patchOf(actor, next),
      receiveItems: [{ item: makeItem(prepared, formula, 1, { temporary: true }) }],
      chatCard: receivedCard(ctx, formula.item, 1),
    };
  }
  return crafting.freeCrafting === true && !isCheck
    ? receive(ctx, formula, quantityOf(params, formula.per), 0, action, params)
    : rollCraft(ctx, formula, params);
}

// ---------------------------------------------------------------------------
// Abilities
// ---------------------------------------------------------------------------
const save = (
  { actor }: HudActionContext,
  ability: CraftingAbility,
  prepared: readonly PreparedFormulaData[],
): Result => patchOf(actor, withPrepared(actor, ability.slug, prepared));

function setQuantity(
  ctx: HudActionContext,
  ability: CraftingAbility,
  formula: Formula,
  params: URLSearchParams,
): Result {
  const wanted = params.get('quantity') ?? 'increase';
  const change = wanted === 'increase' || wanted === 'decrease' ? wanted : Number(wanted);
  if (typeof change === 'number' && !Number.isFinite(change)) return null;
  const index = params.has('index') ? Number(params.get('index')) : null;
  const next = changeQuantity(ability, formula, index, change);
  return 'kind' in next ? refuse(craftRefusalText(next, ctx.t)) : save(ctx, ability, next);
}

function craftPrepared(
  ctx: HudActionContext,
  ability: CraftingAbility,
  formula: PreparedFormula,
): Result {
  const { actor, prepared, locale, t } = ctx;
  const consume = !ability.resourceSlug || (ability.resource?.value ?? 0) > 0;
  const made = craftWithAbility(actor, prepared, ability, formula, locale, { consume });
  if ('failure' in made) return refuse(failureText(made.failure, t));
  return {
    ...patchOf(actor, made.actor),
    chatCard: made.item
      ? receivedCard(ctx, formula.item, made.quantity)
      : itemCard(formula.item, locale),
  };
}

/** An action that crafts when it is used: asks for the formula first. */
export function askFormula(
  ctx: HudActionContext,
  item: ItemDocument,
): TokenHudInteractionResult | undefined {
  const { prepared, locale, t } = ctx;
  if (item.type !== 'action' && item.type !== 'feat') return undefined;
  const found = (formulas: readonly Formula[]): CraftingAbility | null =>
    abilityOfAction(item, craftingAbilities(prepared, formulas, locale));
  const known = found([]);
  if (!known?.resource) return undefined;
  const context = contextOf(ctx);
  const missing = missingFormulas(ctx.actor, context);
  if (missing.length > 0) return { pending: pf2eEffectLibrary.load(missing) };
  const formulas = validFormulas(known, knownFormulas(ctx.actor, context));
  if (formulas.length === 0) {
    return refuse(
      t(
        'Нет подходящих формул. Добавьте их на вкладке «Ремесло».',
        'There are no fitting formulas. Add them on the Crafting tab.',
      ),
    );
  }
  const { label, value, max } = known.resource;
  return {
    panel: { id: FORMULA_PICKER_PANEL, arg: `craft:${item.id}` },
    dialog: {
      title: item.name,
      hint: t(
        `Выберите предмет. ${label}: ${value} / ${max}.`,
        `Select an item to craft using ${label} (${value}/${max}).`,
      ),
      img: resolvePf2eIcon(item.img, item.type),
      options: [...formulas]
        .sort((a, b) => b.level - a.level || a.item.name.localeCompare(b.item.name, locale))
        .map((it) => ({
          label: it.item.name,
          img: resolvePf2eIcon(it.item.img, it.item.type),
          hint: t(`Уровень ${it.level}`, `Level ${it.level}`),
          actionId: `craft-with?item=${item.id}&uuid=${encodeURIComponent(it.uuid)}`,
        })),
    },
  };
}

/** The picked formula: makes the thing, puts it into the hand and posts the card of the action. */
function craftWithAction(
  ctx: HudActionContext,
  item: ItemDocument,
  ability: CraftingAbility,
  formula: Formula,
): Result {
  const { actor, prepared, locale, t } = ctx;
  const frequency = frequencyOf(item);
  if (frequency && frequency.value <= 0) {
    return refuse(t(`Использования исчерпаны: ${item.name}`, `No uses left: ${item.name}`));
  }
  const refusal = craftRefusal(ability, formula);
  if (refusal) return refuse(craftRefusalText(refusal, t));
  const consume = (ability.resource?.value ?? 0) > 0;
  const made = craftWithAbility(actor, prepared, ability, formula, locale, { consume, held: true });
  if ('failure' in made) return refuse(failureText(made.failure, t));
  const next: ActorDocument = frequency
    ? {
        ...made.actor,
        items: replaceItem(made.actor, item.id, {
          frequency: { ...rec(sysOf(item).frequency), value: frequency.value - 1 },
        }),
      }
    : made.actor;
  const thing = made.item;
  const strike =
    thing?.type === 'weapon'
      ? handleSidebarAction(
          { ...ctx, actor: next, prepared: preparePf2eActor(next) },
          `strike-to-chat:${thing.id}`,
        )?.chatCard?.actions
      : undefined;
  return {
    ...patchOf(actor, next),
    chatCard: {
      ...itemCard(item, locale, true),
      collapsed: true,
      notes: [
        { text: `${t('Создано', 'Crafted')}: ${made.quantity} × ${formula.item.name}.` },
        ...(consume
          ? []
          : [{ text: t('Без траты запасов: они кончились.', 'Crafted without resources.') }]),
      ],
      actions:
        strike ??
        (thing?.type === 'consumable' ? (itemCard(thing, locale, true).actions ?? []) : []),
    },
  };
}

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------
const VERBS =
  /^(?:card:)?(craft-(?:item|pay|lose|with|toggle|prepare|unprepare|expend|signature|any|prepared|sort|daily|daily-reset)|formula-(?:add|delete|sort|to-chat))(?:\?(.*))?$/;
const CARD_VERBS: ReadonlySet<string> = new Set(['craft-pay', 'craft-lose']);

function handleAbility(
  ctx: HudActionContext,
  verb: string,
  ability: CraftingAbility,
  params: URLSearchParams,
  formulas: readonly Formula[],
): Result {
  const { prepared: list } = ability;
  const index = Number(params.get('index') ?? Number.NaN);
  const own = ability.formulas.find((it) => it.index === index);
  switch (verb) {
    case 'craft-prepare': {
      const uuid = params.get('uuid') ?? own?.uuid;
      const formula = formulas.find((it) => it.uuid === uuid);
      return formula ? setQuantity(ctx, ability, formula, params) : null;
    }
    case 'craft-unprepare':
      return save(
        ctx,
        ability,
        list.filter((_, i) => i !== index),
      );
    case 'craft-expend':
      return save(
        ctx,
        ability,
        list.map((it, i) => (i === index ? { ...it, expended: it.expended !== true } : it)),
      );
    case 'craft-signature': {
      if (!own) return null;
      const signed = list.map((it, i) =>
        i === index ? { ...it, isSignatureItem: it.isSignatureItem !== true } : it,
      );
      const next = changeQuantity({ ...ability, prepared: signed }, own, index, own.quantity);
      return save(ctx, ability, 'kind' in next ? signed : next);
    }
    case 'craft-sort': {
      const [moved, target] = [list[index], list[Number(params.get('target'))]];
      return moved && target ? save(ctx, ability, moveTo(list, moved, target)) : null;
    }
    default:
      return own ? craftPrepared(ctx, ability, own) : null;
  }
}

/** Returns `undefined` when the action belongs to another module. */
export function handleCrafting(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const match = VERBS.exec(actionId);
  if (!match) return undefined;
  const [, verb = '', query = ''] = match;
  const { actor, prepared, locale, t } = ctx;
  if (actor.type !== 'character' && verb !== 'craft-any') return null;
  // A card may come from another player: it only pays and receives
  if (actionId.startsWith('card:') !== CARD_VERBS.has(verb)) return null;
  const params = new URLSearchParams(query);
  const uuid = params.get('uuid') ?? '';
  const context = contextOf(ctx);

  if (verb === 'craft-toggle') {
    const crafting = rec(actor.system.crafting);
    if (params.get('key') === 'quickAlchemy') {
      const quickAlchemy = crafting.quickAlchemy !== true;
      return patchCrafting(ctx, { quickAlchemy, ...(quickAlchemy ? { freeCrafting: false } : {}) });
    }
    if (ctx.viewer.isGm !== true) {
      return refuse(
        t('Создание без затрат включает мастер', 'Only the GM can switch free crafting on'),
      );
    }
    const freeCrafting = crafting.freeCrafting !== true;
    return patchCrafting(ctx, { freeCrafting, ...(freeCrafting ? { quickAlchemy: false } : {}) });
  }
  if (verb === 'formula-delete') {
    const refs = formulaRefs(actor).filter((it) => it !== uuid);
    return patchCrafting(ctx, { formulas: refs.map((it) => ({ uuid: it })) });
  }

  const missing = missingFormulas(actor, context);
  if (uuid && documentOf(uuid, locale, context.worldItems) === undefined) missing.push(uuid);
  if (verb === 'craft-daily-reset') {
    missing.push(...missingResourceItems(specialResources(prepared, locale), actor.items));
  }
  if (missing.length > 0) return { pending: pf2eEffectLibrary.load(missing) };

  const formulas = knownFormulas(actor, context);
  const formula = uuid ? (findFormula(uuid, context) ?? null) : null;
  switch (verb) {
    case 'formula-add':
      return addFormula(ctx, uuid, formula);
    case 'formula-sort':
      return sortFormula(ctx, formulas, uuid, params.get('target') ?? '');
    case 'formula-to-chat':
      return formula && isPhysicalItem(formula.item)
        ? { chatCard: itemCard(formula.item, locale) }
        : null;
    case 'craft-item':
      return formula && craftItem(ctx, formula, actionId, params);
    case 'craft-any':
      return formula
        ? craftAny(ctx, formula, params)
        : refuse(t('Создать можно только вещь.', 'Only a physical item can be crafted.'));
    case 'craft-pay':
      return formula && payAndReceive(ctx, formula, actionId, params);
    case 'craft-lose':
      return formula && loseMaterials(ctx, formula, params);
    default:
  }

  const abilities = craftingAbilities(prepared, formulas, locale);
  switch (verb) {
    case 'craft-daily': {
      if (rec(actor.system.crafting).dailyComplete === true) return null;
      const done = performDailyCrafting(actor, prepared, abilities, locale);
      return 'failure' in done
        ? refuse(failureText(done.failure, t))
        : {
            ...patchOf(actor, done.actor),
            message: t('Подготовленное на день создано.', 'Daily crafting complete.'),
          };
    }
    case 'craft-daily-reset':
      return patchOf(
        actor,
        resetDailyCrafting(actor, abilities, specialResources(prepared, locale), locale),
      );
    case 'craft-with': {
      const item = actor.items.find((it) => it.id === params.get('item'));
      const ability = item && abilityOfAction(item, abilities);
      return item && ability && formula ? craftWithAction(ctx, item, ability, formula) : null;
    }
    default: {
      const ability = abilities.find((it) => it.slug === params.get('ability'));
      return ability ? handleAbility(ctx, verb, ability, params, formulas) : null;
    }
  }
}
