import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { SheetChatCardRequest, TokenHudInteractionResult } from '@delve/sdk';
import type { CharacterDerivedData, PreparedWeaponStrike } from '../actors/index.js';
import {
  buildEffectItems,
  isMadeFrom,
  pf2eEffectLibrary,
  removeWithGrants,
} from '../effects/index.js';
import {
  carryPatch,
  gainsFromTwoHands,
  handsHeld,
  handsState,
  type Hands,
} from '../inventory/index.js';
import { formatTraitLabel } from '../compendium/index.js';
import { askChoice, type EffectAnswers } from './effectChoices.js';
import {
  damageTypeLabel,
  patchWeaponMode,
  publicImgOf,
  publicNameOf,
  rec,
  refuse,
  replaceItem,
  sysOf,
  text,
  withItemSystem,
  type HudActionContext,
  type HudLocale,
} from './shared.js';

/**
 * Interact and Release actions with a weapon, and those with a shield: `getWeaponAuxiliaryActions` and
 * `WeaponAuxiliaryAction` of `foundryvtt/pf2e`.
 */

const RAISE_A_SHIELD = 'Compendium.pf2e.equipment-effects.Item.2YgXoHvJfrDHucMr';
const PARRY = 'Compendium.pf2e.equipment-effects.Item.fRlvmul3LbLo2xvR';
const COVER = 'Compendium.pf2e.other-effects.Item.I9lfZUiCwMiGogVi';

export interface AuxiliaryAction {
  readonly id: string;
  readonly label: string;
  readonly glyph: '1' | '2' | 'F';
  /** Forms of a modular weapon; the id of the action goes on with the chosen one. */
  readonly options?: readonly {
    readonly value: string;
    readonly label: string;
    readonly selected: boolean;
  }[];
}

const isOn = (it: ItemDocument, slug: string): boolean =>
  it.type === 'effect' && text(sysOf(it).slug).replace(/^effect-/, '') === slug;
const hasEffect = (actor: ActorDocument, slug: string): boolean =>
  actor.items.some((it) => isOn(it, slug));

export const shieldRaisedOf = (prepared: ActorDocument): boolean =>
  (prepared.system.derived as Partial<CharacterDerivedData> | undefined)?.shield?.raised === true;

export const coverOf = (actor: ActorDocument): ItemDocument | undefined =>
  actor.items.find((it) => isOn(it, 'cover'));
const coverLevelOf = (actor: ActorDocument): unknown => {
  const flags = rec(coverOf(actor)?.flags?.pf2e);
  return rec(rec(flags.rulesSelections).cover).level;
};

/** Retrieving takes longer from a backpack, or from a sack that is not in the hand. */
function retrieveCost(actor: ActorDocument, item: ItemDocument): '1' | '2' {
  const container = actor.items.find((it) => it.id === sysOf(item).containerId);
  if (!container || handsHeld(container) > 0) return '1';
  const usage = text(sysOf(container).usage);
  return usage.startsWith('held-') || usage === 'wornbackpack' ? '2' : '1';
}

const formLabel = (
  { damageType, traits }: { readonly damageType: string; readonly traits: readonly string[] },
  locale: HudLocale,
): string =>
  [
    damageTypeLabel(damageType, locale),
    ...traits.map((slug) => formatTraitLabel(slug, locale)),
  ].join(', ');

/** What can be done with a weapon or a shield as it lies now, besides attacking. */
export function auxiliaryActions(
  prepared: ActorDocument,
  itemId: string,
  strike: PreparedWeaponStrike | null,
  locale: HudLocale,
): AuxiliaryAction[] {
  const ru = locale === 'ru';
  const list: AuxiliaryAction[] = [];
  const add = (
    id: string,
    glyph: AuxiliaryAction['glyph'],
    ruText: string,
    enText: string,
  ): void => {
    list.push({ id, glyph, label: ru ? ruText : enText });
  };
  const forms = strike?.modularOptions ?? [];
  if (forms.length > 1) {
    const current = forms.find((form) => form.damageType === strike?.activeDamageType) ?? forms[0]!;
    list.push({
      id: 'modular',
      glyph: '1',
      label: ru ? 'Модульное' : 'Modular',
      options: forms.map((form) => ({
        value: form.damageType,
        label: formLabel(form, locale),
        selected: form === current,
      })),
    });
  }
  if (strike?.traits.includes('parry') && !hasEffect(prepared, 'parry')) {
    add('parry', '1', 'Парировать', 'Parry');
  }

  const item = prepared.items.find((it) => it.id === itemId);
  if (!item || sysOf(item).category === 'unarmed') return list;
  const isShield = item.type === 'shield';
  const twoHands = gainsFromTwoHands(item, handsState(prepared.items).free);
  switch (sysOf(item).carryType) {
    case 'held':
      if (isShield) {
        const raised = shieldRaisedOf(prepared) || hasEffect(prepared, 'raise-a-shield');
        if (!raised) add('raise-a-shield', '1', 'Поднять щит', 'Raise a Shield');
        else if (sysOf(item).baseItem === 'tower-shield' && shieldRaisedOf(prepared)) {
          if (coverLevelOf(prepared) === 'greater') {
            add('end-cover', 'F', 'Выйти из укрытия', 'End Cover');
          } else add('take-cover', '1', 'Укрыться за щитом', 'Take Cover');
        }
      }
      if (handsHeld(item) === 2) add('grip1', 'F', 'Сменить хват (1 рука)', 'Change Grip (1H)');
      else if (twoHands) add('grip2', '1', 'Сменить хват (2 руки)', 'Change Grip (2H)');
      add('sheathe', '1', 'Убрать', 'Sheathe');
      add('drop', 'F', 'Бросить', 'Drop');
      break;
    case 'stowed':
      add('retrieve1', retrieveCost(prepared, item), 'Достать (1 рука)', 'Retrieve (1H)');
      break;
    case 'dropped':
      add('pick-up1', '1', 'Подобрать (1 рука)', 'Pick Up (1H)');
      if (twoHands) add('pick-up2', '1', 'Подобрать (2 руки)', 'Pick Up (2H)');
      break;
    default:
      // Gloves work while they are worn
      if (item.type === 'weapon' && sysOf(item).hands === '0' && sysOf(item).equipped === true)
        break;
      add('draw1', '1', 'Выхватить (1 рука)', 'Draw (1H)');
      if (twoHands) add('draw2', '1', 'Выхватить (2 руки)', 'Draw (2H)');
  }
  return list;
}

// ---------------------------------------------------------------------------
// Effects of the compendium
// ---------------------------------------------------------------------------
type MadeEffect =
  | { readonly items: readonly ItemDocument[] }
  | { readonly result: TokenHudInteractionResult }
  /** The compendium is not installed. */
  | null;

function makeEffect(
  { actor, prepared, locale, t }: HudActionContext,
  ref: string,
  action: string,
  answers: EffectAnswers = {},
): MadeEffect {
  const entry = pf2eEffectLibrary.lookup(ref);
  if (entry === undefined) {
    return {
      result: {
        refused: true,
        message: t('Загружаются данные эффекта', 'Loading effect data'),
        pending: pf2eEffectLibrary.load([ref]),
      },
    };
  }
  if (entry === null) return null;
  const old = actor.items.find((it) => isMadeFrom(it, entry));
  if (old) return { items: [] };
  const built = buildEffectItems({
    entry,
    ref,
    actor: prepared,
    origin: prepared,
    locale,
    choices: answers,
  });
  return built.choice
    ? { result: askChoice(built.choice, action, answers) }
    : { items: built.items };
}

const withoutEffect = (items: ActorDocument['items'], slugs: readonly string[]) =>
  removeWithGrants(
    items,
    items.filter((it) => slugs.some((slug) => isOn(it, slug))).map((it) => it.id),
  );

/** The shield goes up until the start of the next turn; without the compendium it stays up. */
export function raiseShield(
  ctx: HudActionContext,
  action: string,
): TokenHudInteractionResult | null {
  const { actor, prepared, t } = ctx;
  const { shield } = prepared.system.derived as Partial<CharacterDerivedData>;
  if (!shield) return null;
  if (shield.broken || shield.destroyed) {
    return refuse(t('Сломанный щит нельзя поднять', 'A broken shield cannot be raised'));
  }
  const made = makeEffect(ctx, RAISE_A_SHIELD, action);
  if (made && 'result' in made) return made.result;
  return {
    actorItemsPatch: made
      ? [...actor.items, ...made.items]
      : replaceItem(actor, shield.itemId, { raised: true }),
  };
}

/** Lowers the shield, whatever raised it, and leaves the cover behind it. */
export function lowerShield(items: ActorDocument['items']): ActorDocument['items'] {
  const cover = items.filter((it) => {
    const { otherTags } = rec(sysOf(it).traits);
    return isOn(it, 'cover') && Array.isArray(otherTags) && otherTags.includes('tower-shield');
  });
  return removeWithGrants(
    withoutEffect(items, ['raise-a-shield']),
    cover.map((it) => it.id),
  ).map((it) =>
    it.type === 'shield' && sysOf(it).raised === true ? withItemSystem(it, { raised: false }) : it,
  );
}

export function toggleShield(
  ctx: HudActionContext,
  action: string,
): TokenHudInteractionResult | null {
  const isRaised = shieldRaisedOf(ctx.prepared) || hasEffect(ctx.actor, 'raise-a-shield');
  return isRaised
    ? {
        actorItemsPatch: lowerShield(ctx.actor.items),
        message: ctx.t('Щит опущен', 'Shield lowered'),
      }
    : raiseShield(ctx, action);
}

/** Take Cover asks for the kind of cover; the second click leaves it. */
export function toggleCover(
  ctx: HudActionContext,
  action: string,
  answers: EffectAnswers,
): TokenHudInteractionResult | null {
  const { actor, t } = ctx;
  if (coverOf(actor)) {
    return {
      actorItemsPatch: withoutEffect(actor.items, ['cover']),
      message: t('Выход из укрытия', 'Left Cover'),
    };
  }
  const made = makeEffect(ctx, COVER, action, answers);
  if (!made) {
    return refuse(
      t(
        'Нет эффекта «Укрытие»: компендиум не установлен',
        'The compendium with Effect: Cover is not installed',
      ),
    );
  }
  return 'result' in made ? made.result : { actorItemsPatch: [...actor.items, ...made.items] };
}

/** Moves an item; a shield that leaves the hand is not raised any more. */
export function moveItem(
  actor: ActorDocument,
  item: ItemDocument,
  carryType: string,
  options: { readonly containerId?: string | null; readonly hands?: Hands } = {},
): ActorDocument['items'] {
  const items = replaceItem(actor, item.id, carryPatch(item, carryType, options));
  return item.type === 'shield' && carryType !== 'held' ? lowerShield(items) : items;
}

// ---------------------------------------------------------------------------
// The actions
// ---------------------------------------------------------------------------
interface ActionText {
  readonly title: readonly [string, string];
  /** `{actor}`, `{weapon}` and `{form}` stand for names. */
  readonly text: readonly [string, string];
}

const TEXTS: Readonly<Record<string, ActionText>> = {
  draw1: {
    title: ['Взаимодействие: Выхватить (1 рука)', 'Interact: Draw (1H)'],
    text: ['{actor} выхватывает {weapon}.', '{actor} draws their {weapon}.'],
  },
  draw2: {
    title: ['Взаимодействие: Выхватить (2 руки)', 'Interact: Draw (2H)'],
    text: [
      '{actor} выхватывает {weapon} двумя руками.',
      '{actor} draws their {weapon} with both hands.',
    ],
  },
  'pick-up1': {
    title: ['Взаимодействие: Подобрать (1 рука)', 'Interact: Pick Up (1H)'],
    text: ['{actor} подбирает с земли {weapon}.', '{actor} picks up {weapon} from the ground.'],
  },
  'pick-up2': {
    title: ['Взаимодействие: Подобрать (2 руки)', 'Interact: Pick Up (2H)'],
    text: [
      '{actor} подбирает с земли {weapon} двумя руками.',
      '{actor} picks up {weapon} from the ground with both hands.',
    ],
  },
  retrieve1: {
    title: ['Взаимодействие: Достать (1 рука)', 'Interact: Retrieve (1H)'],
    text: ['{actor} достаёт {weapon}.', '{actor} retrieves their {weapon}.'],
  },
  grip2: {
    title: ['Взаимодействие: Сменить хват (2 руки)', 'Interact: Change Grip (2H)'],
    text: ['{actor} берёт {weapon} двумя руками.', '{actor} grips their {weapon} with two hands.'],
  },
  grip1: {
    title: ['Высвобождение: Сменить хват (1 рука)', 'Release: Change Grip (1H)'],
    text: ['{actor} убирает одну руку с {weapon}.', '{actor} releases a hand from their {weapon}.'],
  },
  sheathe: {
    title: ['Взаимодействие: Убрать', 'Interact: Sheathe'],
    text: ['{actor} убирает {weapon}.', '{actor} sheathes their {weapon}.'],
  },
  drop: {
    title: ['Высвобождение: Бросить', 'Release: Drop'],
    text: ['{actor} бросает на землю {weapon}.', '{actor} drops their {weapon} onto the ground.'],
  },
  modular: {
    title: ['Взаимодействие: Модульное', 'Interact: Modular'],
    text: ['{actor} перестраивает {weapon}: {form}.', '{actor} adjusts their {weapon} to {form}.'],
  },
  parry: {
    title: ['Парировать', 'Parry'],
    text: ['{actor} начинает парировать.', '{actor} begins to parry.'],
  },
  'raise-a-shield': {
    title: ['Поднять щит', 'Raise a Shield'],
    text: ['{actor} поднимает щит: {weapon}.', '{actor} raises their {weapon}.'],
  },
  'take-cover': {
    title: ['Укрыться', 'Take Cover'],
    text: ['{actor} укрывается за щитом: {weapon}.', '{actor} takes cover behind their {weapon}.'],
  },
  'end-cover': {
    title: ['Выйти из укрытия', 'End Cover'],
    text: [
      '{actor} выходит из-за щита: {weapon}.',
      '{actor} comes out from behind their {weapon}.',
    ],
  },
};
const WITHOUT_TRAIT: readonly string[] = ['parry', 'raise-a-shield', 'take-cover', 'end-cover'];

function cardOf(
  ctx: HudActionContext,
  item: { readonly name: string; readonly img: string | undefined },
  { id, glyph }: AuxiliaryAction,
  form = '',
): SheetChatCardRequest | undefined {
  // The table hears about it only during an encounter
  const texts = TEXTS[id];
  if (ctx.viewer.inCombat === false || !texts) return undefined;
  const content = ctx
    .t(...texts.text)
    .replace('{actor}', () => ctx.actor.name)
    .replace('{weapon}', () => item.name)
    .replace('{form}', () => form);
  return {
    title: ctx.t(...texts.title),
    content,
    traits: WITHOUT_TRAIT.includes(id) ? [] : ['manipulate'],
    img: item.img,
    actionCost: glyph === 'F' ? 'free' : glyph,
  };
}

const HANDS_OF = /^(draw|pick-up|retrieve|grip)([12])$/;

/** `auxiliary:<item>:<action>[:<form>]`. */
export function runAuxiliary(ctx: HudActionContext, arg: string): TokenHudInteractionResult | null {
  const [itemId = '', id = '', form = ''] = arg.split(':');
  const { actor, prepared, locale, t } = ctx;
  const { strikes } = prepared.system.derived as CharacterDerivedData;
  const strike = strikes.find((s) => s.itemId === itemId) ?? null;
  const action = auxiliaryActions(prepared, itemId, strike, locale).find((a) => a.id === id);
  if (!action) return null;
  const item = actor.items.find((it) => it.id === itemId);
  const shown = item
    ? { name: publicNameOf(item, locale), img: publicImgOf(item) }
    : { name: strike?.name ?? '', img: strike?.img };
  const done = (
    patch: TokenHudInteractionResult,
    formName?: string,
  ): TokenHudInteractionResult => ({
    ...patch,
    chatCard: cardOf(ctx, shown, action, formName),
  });
  const again = `auxiliary:${arg}`;

  if (id === 'modular') {
    const chosen = strike?.modularOptions?.find((option) => option.damageType === form);
    if (!chosen) return null;
    return done(
      { actorSystemPatch: patchWeaponMode(actor, itemId, { modular: form, versatile: null }) },
      formLabel(chosen, locale),
    );
  }
  if (id === 'parry') {
    const made = makeEffect(ctx, PARRY, again);
    if (!made) return refuse(t('Компендиум не установлен', 'The compendium is not installed'));
    if ('result' in made) return made.result;
    const [effect, ...rest] = made.items;
    if (!effect) return null;
    const named = { ...effect, name: t('Эффект: Парирование', 'Effect: Parry') };
    return done({ actorItemsPatch: [...actor.items, named, ...rest] });
  }
  if (id === 'raise-a-shield') {
    const res = raiseShield(ctx, again);
    return res?.actorItemsPatch ? done(res) : res;
  }
  if (!item) return null;
  if (id === 'end-cover') return done({ actorItemsPatch: withoutEffect(actor.items, ['cover']) });
  if (id === 'take-cover') {
    const cleared = withoutEffect(actor.items, ['cover']);
    const made = makeEffect({ ...ctx, actor: { ...actor, items: cleared } }, COVER, again, {
      cover: { bonus: 4, level: 'greater' },
    });
    if (!made) return refuse(t('Компендиум не установлен', 'The compendium is not installed'));
    if ('result' in made) return made.result;
    const [effect, ...rest] = made.items;
    if (!effect) return null;
    const { otherTags, ...traits } = rec(sysOf(effect).traits);
    const behind = withItemSystem(effect, {
      traits: {
        ...traits,
        otherTags: [...(Array.isArray(otherTags) ? otherTags : []), 'tower-shield'],
      },
      duration: { value: 1, unit: 'rounds', expiry: 'turn-start', sustained: false },
    });
    return done({ actorItemsPatch: [...cleared, behind, ...rest] });
  }
  const hands = Number(HANDS_OF.exec(id)?.[2] ?? 0) as Hands;
  const carryType = hands ? 'held' : id === 'drop' ? 'dropped' : 'worn';
  return done({ actorItemsPatch: moveItem(actor, item, carryType, { hands }) });
}
