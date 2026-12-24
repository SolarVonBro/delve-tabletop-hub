import type { ActorDocument, ItemDocument } from '@delve/shared';
import type {
  SheetRollRequest,
  TokenHudDrawerChipRow,
  TokenHudDrawerItem,
  TokenHudDrawerSection,
  TokenHudDrawerVariantChip,
  TokenHudInteractionResult,
  TokenHudItemControl,
} from '@delve/sdk';
import {
  UNARMED_STRIKE_ID,
  attackEffectName,
  type CharacterDerivedData,
  type HazardDerivedData,
  type NpcDerivedData,
  type PreparedNpcStrike,
  type PreparedWeaponStrike,
} from '../actors/index.js';
import { findStrike, type FoundStrike } from '../checks/strikes.js';
import type { DamageType } from '../constants/index.js';
import { describeDamage, strikeFormula, type DamageFormulaOptions } from '../damage/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  consumeWeaponAmmo,
  linkWeaponAmmo,
  loadWeapon,
  selectLoadedAmmo,
  setLoadedAmount,
  unloadWeapon,
  weaponAmmoState,
  type WeaponAmmoState,
} from '../inventory/index.js';
import { hasStanceEffect, removeWithGrants, selfEffectItemsOf, stanceItemsOf } from '../effects/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import { reportToSheetModifiers } from './actionRolls.js';
import { handleBlastAction } from './blasts.js';
import { itemCard } from './itemCards.js';
import { makeSelfEffect, preloadFor, splitAnswers } from './effectChoices.js';
import {
  cloneActorSystem,
  createMarkerEffect,
  damageRoll,
  damageTitle,
  damageTypeLabel,
  descriptionOf,
  isUnidentifiedItem,
  foundryActionIcon,
  num,
  outcomeOf,
  parseActionGlyph,
  patchWeaponMode,
  PHYSICAL_TYPES,
  publicImgOf,
  publicNameOf,
  rec,
  refuse,
  replaceItem,
  slugOf,
  sysOf,
  text,
  togglesOf,
  traitsOf,
  type HudActionContext,
  type HudLocale,
} from './shared.js';

/** Actions sidebar, matching `reonZ/pf2e-hud` `src/hud/sidebar/actions/**` and `rolloptions.ts`. */

// ---------------------------------------------------------------------------
// Roll option toggles
// ---------------------------------------------------------------------------
export function buildRollOptionSection(
  prepared: ActorDocument,
  locale: HudLocale,
): TokenHudDrawerSection | null {
  const ru = locale === 'ru';
  const toggles = togglesOf(prepared);
  if (toggles.length === 0) return null;
  return {
    title: ru ? 'Переключатели' : 'Toggles',
    items: toggles.map((entry) => {
      const source = prepared.items.find((it) => it.name === entry.source || it.id === entry.source);
      const label = /^PF2E\./.test(entry.label) ? (source?.name ?? entry.option) : entry.label;
      return {
        id: `roll-option-${entry.option}`,
        label,
        subtitle: source && source.name !== label ? source.name : undefined,
        img: source ? resolvePf2eIcon(source.img, source.type) : foundryActionIcon('P'),
        kind: 'toggle',
        itemId: source?.id,
        actorId: prepared.id,
        actionId: `toggle-roll-option:${entry.option}`,
        toggleActive: entry.value,
        proficient: true,
        selects:
          entry.suboptions.length > 1
            ? [
                {
                  id: 'suboption',
                  label,
                  selected: entry.selectedSuboption ?? entry.suboptions[0]!.value,
                  options: entry.suboptions,
                  actionPrefix: `set-suboption:${entry.option}=`,
                },
              ]
            : undefined,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Stances
// ---------------------------------------------------------------------------
const isStance = (item: ItemDocument): boolean =>
  (item.type === 'feat' || item.type === 'action') && traitsOf(item).includes('stance');

const stanceKey = (slug: string): string =>
  slug.replace(/^(?:effect-|stance-)+/, '').replace(/-stance$/, '');

export function buildStanceSection(
  prepared: ActorDocument,
  locale: HudLocale,
): TokenHudDrawerSection | null {
  const stances = stanceItemsOf(prepared).filter(hasStanceEffect);
  if (stances.length === 0) return null;
  preloadFor(prepared, stances);
  return {
    title: locale === 'ru' ? 'Стойки' : 'Stances',
    items: stances.map((it) => ({
      id: `stance-${it.id}`,
      label: it.name,
      img: resolvePf2eIcon(it.img, it.type),
      actionGlyph: '1',
      kind: 'toggle',
      itemId: it.id,
      actorId: prepared.id,
      actionId: `toggle-stance:${it.id}`,
      toggleActive: selfEffectItemsOf(prepared, it).length > 0,
      traits: traitsOf(it),
      description: descriptionOf(it),
      proficient: true,
    })),
  };
}

function toggleStance(ctx: HudActionContext, arg: string): TokenHudInteractionResult | null {
  const { actor, t } = ctx;
  const { id: itemId, answers } = splitAnswers(arg);
  const stances = stanceItemsOf(actor);
  const stance = stances.find((it) => it.id === itemId && hasStanceEffect(it));
  if (!stance) return null;
  if (ctx.viewer.inCombat === false) {
    return refuse(t('Стойку можно принять только в бою', 'Stances can only be used in an encounter'));
  }
  const active = selfEffectItemsOf(actor, stance).length > 0;
  // Only one stance at a time: every other stance effect ends, with everything it granted
  const rest = removeWithGrants(
    actor.items,
    actor.items
      .filter((it) => it.type === 'feat' || it.type === 'action')
      .filter((it) => isStance(it) || stances.includes(it))
      .flatMap((s) => selfEffectItemsOf(actor, s).map((e) => e.id)),
  );
  if (active) {
    return {
      actorItemsPatch: rest,
      message: t(`Стойка завершена: ${stance.name}`, `Stance ended: ${stance.name}`),
    };
  }
  const made = makeSelfEffect(ctx, stance, `toggle-stance:${itemId}`, answers);
  if ('result' in made) return made.result;
  const key = stanceKey(slugOf(stance));
  // Some stances have no effect in the rules data, and the compendium may not be installed
  const effects =
    'items' in made
      ? made.items
      : [
          createMarkerEffect({
            name: t(`Стойка: ${stance.name}`, `Stance: ${stance.name}`),
            slug: `stance-${key}`,
            img: stance.img ?? '',
            description: descriptionOf(stance),
            rollOption: `self:stance:${key}`,
          }),
        ];
  return {
    actorItemsPatch: [...rest, ...effects],
    message:
      'items' in made
        ? undefined
        : t(
            `В компендиуме нет эффекта для «${stance.name}»: бонусы стойки нужно учитывать вручную`,
            `The compendium has no effect for "${stance.name}": apply the stance bonuses by hand`,
          ),
    chatCard: itemCard(stance, ctx.locale, true),
  };
}

// ---------------------------------------------------------------------------
// Character strikes
// ---------------------------------------------------------------------------
function carryChips(item: ItemDocument, locale: HudLocale): TokenHudDrawerVariantChip[] {
  const ru = locale === 'ru';
  const carry = sysOf(item).carryType;
  const chip = (to: string, label: string): TokenHudDrawerVariantChip => ({
    id: `carry-${to}`,
    label,
    actionId: `set-carry:${item.id}:${to}`,
  });
  if (carry === 'held') {
    return [
      chip('worn', ru ? 'Убрать' : 'Sheathe'),
      chip('dropped', ru ? 'Бросить' : 'Drop'),
    ];
  }
  if (carry === 'stowed') return [chip('held', ru ? 'Достать' : 'Retrieve')];
  if (carry === 'dropped') return [chip('held', ru ? 'Подобрать' : 'Pick up')];
  return [chip('held', ru ? 'Выхватить' : 'Draw')];
}

/** One row per loaded ammunition: choose it, correct the amount, take it out. */
function loadedRows(
  weapon: ItemDocument,
  ammo: WeaponAmmoState,
  locale: HudLocale,
): TokenHudDrawerChipRow[] {
  const ru = locale === 'ru';
  return ammo.loaded.map(({ item, quantity, max }) => ({
    id: `loaded-${item.id}`,
    chips: [
      {
        id: `loaded-${item.id}-select`,
        label: `${publicNameOf(item, locale)} ${quantity}/${max}`,
        actionId: `select-ammo:${weapon.id}:${item.id}`,
        active: ammo.selected?.id === item.id,
        tooltip: ru ? 'Стрелять этим' : 'Fire this first',
      },
      {
        id: `loaded-${item.id}-less`,
        label: '-',
        actionId: `load-amount:${weapon.id}:${item.id}:${quantity - 1}`,
        disabled: quantity <= 0,
        tooltip: ru ? 'Уменьшить количество' : 'Decrease the amount',
      },
      {
        id: `loaded-${item.id}-more`,
        label: '+',
        actionId: `load-amount:${weapon.id}:${item.id}:${quantity + 1}`,
        disabled: quantity >= max,
        tooltip: ru ? 'Увеличить количество' : 'Increase the amount',
      },
      {
        id: `loaded-${item.id}-unload`,
        label: ru ? 'Извлечь' : 'Unload',
        actionId: `unload-ammo:${weapon.id}:${item.id}`,
      },
    ],
  }));
}

/** Ammunition within reach that can be loaded now. */
const loadableAmmo = (ammo: WeaponAmmoState): ItemDocument[] =>
  ammo.compatible.filter((a) => sysOf(a).carryType !== 'stowed' && num(sysOf(a).quantity, 1) > 0);

function reloadChip(
  weapon: ItemDocument,
  ammo: WeaponAmmoState,
  locale: HudLocale,
): TokenHudDrawerVariantChip | null {
  if (!ammo.requiresReload || ammo.remaining <= 0) return null;
  const ru = locale === 'ru';
  const places = (ammo.capacity ?? 1) > 1 ? ` (${ammo.remaining})` : '';
  return {
    id: 'reload',
    label: `${ru ? 'Перезарядка' : 'Reload'}${ammo.reloadActions ? ` ${ammo.reloadActions}` : ''}${places}`,
    actionId: `reload-weapon:${weapon.id}`,
  };
}

/** Damage of a critical hit without a target, for the hints of the buttons. */
const criticalText = (
  prepared: ActorDocument,
  { damage }: Pick<PreparedWeaponStrike | PreparedNpcStrike, 'damage'>,
  locale: HudLocale,
  critRule: DamageFormulaOptions['critRule'],
): string => {
  const { synthetics } = prepared.system.derived as CharacterDerivedData;
  return describeDamage(strikeFormula(damage.source, synthetics, { degree: 'criticalSuccess', critRule }), locale);
};

/** The thrown attack of a melee weapon: its own modifiers, damage and range. */
function altUsageRow(
  prepared: ActorDocument,
  alt: PreparedWeaponStrike,
  locale: HudLocale,
  critRule: DamageFormulaOptions['critRule'],
): TokenHudDrawerChipRow {
  const ru = locale === 'ru';
  return {
    id: 'thrown',
    label: ru ? `Бросок, ${alt.range} фт` : `Thrown, ${alt.range} ft`,
    chips: [
      ...alt.map.map((penalty, i): TokenHudDrawerVariantChip => ({
        id: `thrown-m${i}`,
        label: formatSignedModifier(alt.attackModifier + penalty),
        actionId: `strike-attack:${alt.itemId}:${i}:thrown`,
        tone: 'attack',
      })),
      {
        id: 'thrown-damage',
        label: alt.damage.formula,
        actionId: `strike-damage:${alt.itemId}:normal:thrown`,
        tone: 'damage',
        tooltip: describeDamage(alt.damage.typed, locale),
      },
      {
        id: 'thrown-crit',
        label: ru ? 'Крит' : 'Crit',
        actionId: `strike-damage:${alt.itemId}:crit:thrown`,
        tone: 'crit',
        tooltip: criticalText(prepared, alt, locale, critRule),
      },
    ],
  };
}

const strikeImg = (strike: { readonly img?: string }): string =>
  resolvePf2eIcon(strike.img ?? null, 'weapon');

/** The fist is the one attack without an item or a rule to take the name from. */
const strikeName = (strike: PreparedWeaponStrike, item: ItemDocument | undefined, locale: HudLocale): string =>
  item
    ? publicNameOf(item, locale)
    : strike.itemId === UNARMED_STRIKE_ID && locale === 'en'
      ? 'Fist'
      : strike.name;

/** The damage buttons of an attack. */
const damageButtons = (
  prepared: ActorDocument,
  strike: PreparedWeaponStrike | PreparedNpcStrike,
  locale: HudLocale,
  critRule: DamageFormulaOptions['critRule'],
): Pick<
  TokenHudDrawerItem,
  'damageFormula' | 'damageType' | 'damageRef' | 'damageText' | 'critDamageText'
> =>
  strike.damage.typed
    ? {
        damageFormula: strike.damage.typed,
        damageType: strike.damage.damageType,
        damageRef: { source: 'strike', item: strike.itemId },
        damageText: describeDamage(strike.damage.typed, locale),
        critDamageText: criticalText(prepared, strike, locale, critRule),
      }
    : {};

function strikeCard(
  prepared: ActorDocument,
  strike: PreparedWeaponStrike,
  locale: HudLocale,
  critRule: DamageFormulaOptions['critRule'],
): TokenHudDrawerItem {
  const ru = locale === 'ru';
  const item = prepared.items.find((it) => it.id === strike.itemId);
  const ammo = item && !strike.usingThrown ? weaponAmmoState(item, prepared.items, strike.usingDoubleBarrel) : null;
  const usesAmmo = ammo !== null && !ammo.builtIn;
  const rows: TokenHudDrawerChipRow[] = [];

  const setMode = (key: string, value: string): string =>
    `set-weapon-mode:${strike.itemId}:${key}:${value}`;
  const types = strike.isModular
    ? PHYSICAL_TYPES
    : item && (strike.versatileTypes ?? []).length > 0
      ? [
          rec(sysOf(item).damage).damageType as DamageType,
          ...(strike.versatileTypes ?? []),
        ].filter((x, i, all) => all.indexOf(x) === i)
      : [];
  if (types.length > 1) {
    rows.push({
      id: 'types',
      chips: types.map((type) => ({
        id: `type-${type}`,
        label: damageTypeLabel(type, locale),
        actionId: setMode(strike.isModular ? 'modular' : 'versatile', type),
        active: strike.damage.damageType === type,
      })),
    });
  }

  const usage: TokenHudDrawerVariantChip[] = [];
  if (strike.twoHandDie) {
    usage.push({
      id: 'grip',
      label: ru ? `Двуручный хват (${strike.twoHandDie})` : `Two hands (${strike.twoHandDie})`,
      actionId: setMode('twoHand', String(!strike.usingTwoHand)),
      active: strike.usingTwoHand === true,
    });
  }
  if (strike.hasDoubleBarrel) {
    usage.push({
      id: 'double-barrel',
      label: ru ? 'Оба ствола' : 'Both barrels',
      actionId: setMode('doubleBarrel', String(!strike.usingDoubleBarrel)),
      active: strike.usingDoubleBarrel === true,
    });
  }
  if (item && ammo && usesAmmo) {
    if (ammo.requiresReload) rows.push(...loadedRows(item, ammo, locale));
    const reload = reloadChip(item, ammo, locale);
    if (reload) usage.push(reload);
  }
  if (item) usage.push(...carryChips(item, locale));
  if (usage.length > 0) rows.push({ id: 'usage', chips: usage });

  for (const alt of strike.altUsages ?? []) rows.unshift(altUsageRow(prepared, alt, locale, critRule));

  const formula = formatCheckFormula(strike.attackModifier + strike.map[0]);
  return {
    id: `strike-${strike.itemId}`,
    label: strikeName(strike, item, locale),
    subtitle: describeDamage(strike.damage.typed, locale) || undefined,
    img: item ? publicImgOf(item) : strikeImg(strike),
    actionCost: '1A',
    actionGlyph: '1',
    kind: 'strike',
    itemId: strike.itemId,
    actorId: prepared.id,
    chatActionId: `strike-to-chat:${strike.itemId}`,
    formula,
    mapButtons: strike.map.map((penalty, i) => ({
      label: formatSignedModifier(strike.attackModifier + penalty),
      formula: formatCheckFormula(strike.attackModifier + penalty),
      actionId: `strike-attack:${strike.itemId}:${i}`,
    })),
    ...damageButtons(prepared, strike, locale, critRule),
    traits: strike.traits,
    description: item && !isUnidentifiedItem(item) ? descriptionOf(item) : undefined,
    proficient: true,
    inactive: (ammo && usesAmmo && ammo.available < ammo.expend) || undefined,
    chipRows: rows,
    selects:
      item && ammo && usesAmmo && !ammo.requiresReload
        ? [
            {
              id: 'ammo',
              label: ru ? 'Боеприпасы' : 'Ammunition',
              selected: ammo.selected?.id ?? '',
              options: [
                { value: '', label: ru ? 'Без боеприпасов' : 'No ammunition' },
                ...ammo.compatible.map((a) => ({
                  value: a.id,
                  label: `${publicNameOf(a, locale)} (${num(sysOf(a).quantity, 1)})`,
                })),
              ],
              actionPrefix: `link-ammo:${item.id}:`,
            },
          ]
        : undefined,
  };
}

export function buildStrikeSection(
  prepared: ActorDocument,
  locale: HudLocale,
  critRule?: DamageFormulaOptions['critRule'],
): TokenHudDrawerSection | null {
  const ru = locale === 'ru';
  const d = prepared.system.derived as CharacterDerivedData;
  const ready = new Set(d.strikes.map((s) => s.itemId));
  const items = [
    ...d.strikes.map((s) => strikeCard(prepared, s, locale, critRule)),
    ...prepared.items
      .filter((it) => it.type === 'weapon' && !ready.has(it.id) && num(sysOf(it).quantity, 1) > 0)
      .map((it): TokenHudDrawerItem => ({
        id: `strike-${it.id}`,
        label: publicNameOf(it, locale),
        subtitle: ru ? 'не в руках' : 'not in hand',
        img: publicImgOf(it),
        kind: 'strike',
        itemId: it.id,
        actorId: prepared.id,
        chatActionId: `item-to-chat:${it.id}`,
        inactive: true,
        proficient: true,
        chipRows: [{ id: 'usage', chips: carryChips(it, locale) }],
      })),
  ];
  return items.length > 0 ? { title: ru ? 'Атаки' : 'Strikes', items } : null;
}

/** The part of an attack roll that characters and NPCs share. */
function strikeRoll(
  ctx: HudActionContext,
  strike: PreparedWeaponStrike | PreparedNpcStrike,
  step: number,
  isRanged: boolean,
  thrown = false,
): Pick<
  SheetRollRequest,
  'formula' | 'kind' | 'modifiers' | 'traits' | 'actionCost' | 'check' | 'damageRef' | 'damageFormula'
> {
  const penalty = strike.map[step as 0 | 1 | 2];
  const modifiers = reportToSheetModifiers(strike.inspector, ctx.locale);
  if (penalty) {
    modifiers.push({
      slug: 'multiple-attack-penalty',
      label: ctx.t('Штраф за множественные атаки', 'Multiple Attack Penalty'),
      type: 'untyped',
      modifier: penalty,
      enabled: true,
    });
  }
  return {
    formula: formatCheckFormula(strike.attackModifier + penalty),
    kind: 'attack',
    modifiers,
    traits: strike.traits,
    actionCost: '1',
    check: {
      action: 'strike',
      variant: isRanged ? 'ranged' : 'melee',
      item: strike.itemId,
      ...(thrown ? { usage: 'thrown' } : {}),
      ...(step === 1 || step === 2 ? { map: step } : {}),
    },
    ...(strike.damage.typed
      ? {
          damageFormula: strike.damage.typed,
          damageRef: {
            source: 'strike',
            item: strike.itemId,
            ...(thrown ? { usage: 'thrown' } : {}),
            ...(step === 1 || step === 2 ? { map: step } : {}),
          },
        }
      : {}),
  };
}

const strikeTitle = ({ t }: HudActionContext, isRanged: boolean, name: string): string =>
  isRanged
    ? t(`Дистанционный удар: ${name}`, `Ranged Strike: ${name}`)
    : t(`Удар в ближнем бою: ${name}`, `Melee Strike: ${name}`);

const nameOfStrike = ({ strike, name }: FoundStrike, item: ItemDocument | undefined, locale: HudLocale) =>
  'usingThrown' in strike || 'altUsages' in strike ? strikeName(strike as PreparedWeaponStrike, item, locale) : name;

const imgOfStrike = ({ strike }: FoundStrike, item: ItemDocument | undefined): string =>
  !item ? strikeImg(strike) : item.type === 'melee' ? resolvePf2eIcon(item.img, 'melee') : publicImgOf(item);

/** A bomb is gone after the attack, whatever the result. */
function consumableUse(weapon: ItemDocument | undefined): SheetRollRequest['spend'] {
  if (!weapon || !traitsOf(weapon).includes('consumable')) return undefined;
  return (items) =>
    items.map((it) =>
      it.id === weapon.id
        ? { ...it, system: { ...it.system, quantity: Math.max(0, num(sysOf(it).quantity, 1) - 1) } }
        : it,
    );
}

function strikeAttack(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId, mapRaw, usage = ''] = actionId.split(':') as [string, string, string, string?];
  const { actor, locale, t } = ctx;
  const step = Math.max(0, Math.min(2, num(mapRaw)));
  const item = actor.items.find((it) => it.id === itemId);
  const found = findStrike(ctx.prepared, itemId, usage === 'thrown');
  if (!found) return null;
  const { isRanged } = found;
  const name = nameOfStrike(found, item, locale);
  const rollRequest: SheetRollRequest = {
    ...strikeRoll(ctx, found.strike, step, isRanged, usage === 'thrown'),
    label: strikeTitle(ctx, isRanged, name),
    title: name,
    img: imgOfStrike(found, item),
  };
  if (ctx.prepared.type !== 'character') return { rollRequest };
  const strike = found.strike as PreparedWeaponStrike;
  const ammo =
    strike.usingThrown || !item
      ? null
      : weaponAmmoState(item, actor.items, strike.usingDoubleBarrel);
  if (!ammo || ammo.builtIn) return { rollRequest: { ...rollRequest, spend: consumableUse(item) } };
  if (!consumeWeaponAmmo(actor.items, itemId, strike.usingDoubleBarrel)) {
    return refuse(
      ammo.available > 0
        ? t('Недостаточно боеприпасов', 'Not enough ammunition')
        : ammo.requiresReload
          ? t('Оружие не заряжено', 'The weapon is not loaded')
          : t('Нет боеприпасов', 'No ammunition left'),
    );
  }
  // Only the roll itself takes the ammunition: its dialog can still be closed
  return {
    rollRequest: {
      ...rollRequest,
      spend: (items) => consumeWeaponAmmo(items, itemId, strike.usingDoubleBarrel),
    },
  };
}

function strikeDamage(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId, outcome, usage = ''] = actionId.split(':') as [string, string, string, string?];
  const found = findStrike(ctx.prepared, itemId, usage === 'thrown');
  if (!found) return null;
  const item = ctx.actor.items.find((it) => it.id === itemId);
  const { typed } = found.strike.damage;
  return {
    rollRequest: damageRoll(
      damageTitle(nameOfStrike(found, item, ctx.locale), ctx.locale),
      {
        source: 'strike',
        item: itemId,
        ...(usage === 'thrown' ? { usage } : {}),
        outcome: outcomeOf(outcome),
      },
      { formula: typed, img: imgOfStrike(found, item) },
    ),
  };
}

/** `strike-card.hbs` of a character, `melee-card.hbs` of a creature. */
function strikeToChat(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId, usage = ''] = actionId.split(':') as [string, string, string?];
  const { t, locale } = ctx;
  const found = findStrike(ctx.prepared, itemId, usage === 'thrown');
  if (!found) return null;
  const item = ctx.actor.items.find((it) => it.id === itemId);
  const { strike } = found;
  const name = nameOfStrike(found, item, locale);
  const suffix = usage === 'thrown' ? ':thrown' : '';
  const isCharacter = ctx.prepared.type === 'character';
  const attack = (step: number): string => `card:strike-attack:${itemId}:${step}${suffix}`;
  const damage = (outcome: string): string => `card:strike-damage:${itemId}:${outcome}${suffix}`;
  return {
    chatCard: {
      title: isCharacter ? `${t('Удар', 'Strike')}: ${name}` : name,
      traits: strike.traits,
      content: item && !isUnidentifiedItem(item) ? descriptionOf(item) : '',
      img: imgOfStrike(found, item),
      actions: isCharacter
        ? [
            ...strike.map.map((penalty, step) => {
              const total = formatSignedModifier(strike.attackModifier + penalty);
              return {
                label: penalty === 0 ? total : t(`${total} (ШМА ${penalty})`, `${total} (MAP ${penalty})`),
                actionId: attack(step),
                row: 'attack',
              };
            }),
            { label: t('Урон', 'Damage'), actionId: damage('normal'), row: 'damage' },
            { label: t('Критический', 'Critical'), actionId: damage('crit'), row: 'damage' },
          ]
        : [
            { label: t('Атака', 'Attack'), actionId: attack(0) },
            { label: t('Урон', 'Damage'), actionId: damage('normal') },
          ],
    },
  };
}

function setWeaponMode(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId, key, value] = actionId.split(':') as [string, string, string, string];
  const { actor } = ctx;
  const item = actor.items.find((it) => it.id === itemId && it.type === 'weapon');
  if (!item || value === undefined) return null;
  switch (key) {
    case 'versatile':
    case 'modular': {
      // The weapon's own damage type clears the mode
      const own = rec(sysOf(item).damage).damageType;
      return { actorSystemPatch: patchWeaponMode(actor, itemId, { [key]: value === own ? null : value }) };
    }
    case 'twoHand':
    case 'doubleBarrel':
      return { actorSystemPatch: patchWeaponMode(actor, itemId, { [key]: value === 'true' }) };
    default:
      return null;
  }
}

/**
 * Loads a weapon. With several kinds of ammunition at hand the player chooses one, as in the
 * reload window of the system; a weapon with several places can also be filled at once.
 */
function reloadWeapon(ctx: HudActionContext, payload: string): TokenHudInteractionResult | null {
  const [itemId, ammoId, amount] = payload.split(':') as [string, string?, string?];
  const { actor, locale, t } = ctx;
  const item = actor.items.find((it) => it.id === itemId && it.type === 'weapon');
  const ammo = item ? weaponAmmoState(item, actor.items) : null;
  if (!item || !ammo?.requiresReload || ammo.builtIn) return null;
  if (ammo.remaining <= 0) return refuse(t('Оружие уже заряжено', 'The weapon is already loaded'));
  const options = loadableAmmo(ammo);
  if (options.length === 0) {
    return refuse(t('Нет подходящих боеприпасов', 'No compatible ammunition'));
  }
  const several = (ammo.capacity ?? 1) > 1 && ammo.remaining > 1;
  if (!ammoId && (options.length > 1 || several)) {
    return {
      dialog: {
        title: `${t('Перезарядка', 'Reload')}: ${publicNameOf(item, locale)}`,
        options: options.flatMap((a) => {
          const label = `${publicNameOf(a, locale)} (${num(sysOf(a).quantity, 1)})`;
          const one = { label, img: publicImgOf(a), actionId: `reload-weapon:${itemId}:${a.id}` };
          return several
            ? [one, { ...one, label: `${label}: ${t('все', 'all')}`, actionId: `${one.actionId}:all` }]
            : [one];
        }),
      },
    };
  }
  const chosen = ammoId ? options.find((a) => a.id === ammoId) : options[0];
  const items = chosen && loadWeapon(actor.items, itemId, chosen.id, amount === 'all');
  if (!chosen || !items) return null;
  return {
    actorItemsPatch: items,
    // The table hears about a reload only during an encounter
    chatCard:
      ctx.viewer.inCombat === false
        ? undefined
        : {
            title: `${t('Взаимодействие', 'Interact')}: ${t('Перезарядка', 'Reload')}`,
            content: t(
              `${actor.name} заряжает ${publicNameOf(item, locale)}: ${publicNameOf(chosen, locale)}.`,
              `${actor.name} reloads ${publicNameOf(item, locale)} with ${publicNameOf(chosen, locale)}.`,
            ),
            traits: ['manipulate'],
            img: publicImgOf(item),
            actionCost: ammo.reloadActions ? String(ammo.reloadActions) : null,
          },
  };
}

// ---------------------------------------------------------------------------
// NPC attacks
// ---------------------------------------------------------------------------
function npcStrikeCard(
  prepared: ActorDocument,
  strike: PreparedNpcStrike,
  locale: HudLocale,
  critRule: DamageFormulaOptions['critRule'],
): TokenHudDrawerItem {
  const item = prepared.items.find((it) => it.id === strike.itemId);
  return {
    id: `npc-strike-${strike.itemId}`,
    label: strike.name,
    subtitle: describeDamage(strike.damage.typed, locale) || undefined,
    img: resolvePf2eIcon(item?.img, 'melee'),
    actionCost: '1A',
    actionGlyph: '1',
    kind: 'strike',
    itemId: strike.itemId,
    actorId: prepared.id,
    chatActionId: `strike-to-chat:${strike.itemId}`,
    formula: formatCheckFormula(strike.attackModifier + strike.map[0]),
    mapButtons: strike.map.map((penalty, i) => ({
      label: formatSignedModifier(strike.attackModifier + penalty),
      formula: formatCheckFormula(strike.attackModifier + penalty),
      actionId: `strike-attack:${strike.itemId}:${i}`,
    })),
    ...damageButtons(prepared, strike, locale, critRule),
    traits: [
      ...strike.traits,
      ...strike.attackEffects.map((effect) => attackEffectName(prepared, effect, locale)),
    ],
    description: item ? descriptionOf(item) : undefined,
    proficient: true,
  };
}

export function buildNpcStrikeSection(
  prepared: ActorDocument,
  locale: HudLocale,
  critRule?: DamageFormulaOptions['critRule'],
): TokenHudDrawerSection | null {
  const { strikes } = prepared.system.derived as NpcDerivedData | HazardDerivedData;
  if (strikes.length === 0) return null;
  return {
    title: locale === 'ru' ? 'Атаки существа' : 'Strikes',
    items: strikes.map((s) => npcStrikeCard(prepared, s, locale, critRule)),
  };
}

// ---------------------------------------------------------------------------
// Actions, reactions, free actions, exploration, passives
// ---------------------------------------------------------------------------
type ActionBucket = 'action' | 'reaction' | 'free' | 'exploration' | 'passive';

function bucketOf(item: ItemDocument): ActionBucket {
  const s = sysOf(item);
  if (traitsOf(item).includes('exploration') || s.category === 'exploration') return 'exploration';
  const at = text(s.actionType).toLowerCase();
  if (at === 'reaction') return 'reaction';
  if (at === 'free') return 'free';
  if (at === 'action' || num(s.actions) > 0) return 'action';
  return 'passive';
}

function frequencyOf(item: ItemDocument): { value: number; max: number; per: string } | null {
  const f = rec(sysOf(item).frequency);
  const max = num(f.max);
  if (max <= 0) return null;
  return { value: Math.max(0, Math.min(max, num(f.value, max))), max, per: text(f.per) || 'day' };
}

export function buildActionItemSections(
  actor: ActorDocument,
  locale: HudLocale,
  includeFeats: boolean,
): TokenHudDrawerSection[] {
  const ru = locale === 'ru';
  const buckets: Record<ActionBucket, TokenHudDrawerItem[]> = {
    action: [],
    reaction: [],
    free: [],
    exploration: [],
    passive: [],
  };
  const exploration = Array.isArray(actor.system.exploration)
    ? actor.system.exploration.map(String)
    : [];

  preloadFor(
    actor,
    actor.items.filter((it) => it.type === 'action'),
  );
  for (const it of actor.items) {
    if (it.type !== 'action' && !(includeFeats && it.type === 'feat')) continue;
    if (isStance(it) && hasStanceEffect(it)) continue;
    const s = sysOf(it);
    const bucket = bucketOf(it);
    if (it.type === 'feat' && bucket === 'passive') continue;
    const glyph = parseActionGlyph(
      bucket === 'reaction' || bucket === 'free' ? bucket : (s.actions ?? s.actionType),
    );
    const freq = frequencyOf(it);
    const hasOwnEffect = selfEffectItemsOf(actor, it).length > 0;
    const isExploration = bucket === 'exploration' && actor.type === 'character';
    const controls: TokenHudItemControl[] =
      bucket === 'passive' || isExploration
        ? []
        : [
            {
              id: 'use',
              label: hasOwnEffect
                ? ru
                  ? 'Снять эффект'
                  : 'Remove effect'
                : ru
                  ? 'Использовать'
                  : 'Use',
              icon: 'play',
              actionId: `use-action:${it.id}`,
              active: hasOwnEffect,
              disabled: !hasOwnEffect && freq?.value === 0,
            },
          ];
    buckets[bucket].push({
      id: `act-item-${it.id}`,
      label: it.name,
      img: it.img ? resolvePf2eIcon(it.img, it.type) : foundryActionIcon(glyph),
      actionGlyph: glyph,
      actionCost: bucket === 'action' && s.actions ? `${String(s.actions)}A` : undefined,
      kind: isExploration ? 'toggle' : 'action',
      actionId: isExploration ? `toggle-exploration:${slugOf(it)}` : undefined,
      toggleActive: isExploration ? exploration.includes(slugOf(it)) : undefined,
      itemId: it.id,
      actorId: actor.id,
      chatActionId: `item-to-chat:${it.id}`,
      traits: traitsOf(it),
      description: descriptionOf(it),
      proficient: true,
      inactive: freq?.value === 0 || undefined,
      controls: controls.length > 0 ? controls : undefined,
      counters: freq
        ? [
            {
              id: 'frequency',
              label: ru ? 'Использования' : 'Uses',
              value: freq.value,
              max: freq.max,
              decActionId: `adjust-frequency:${it.id}:-1`,
              incActionId: `adjust-frequency:${it.id}:1`,
            },
          ]
        : undefined,
    });
  }

  const titles: ReadonlyArray<readonly [ActionBucket, string]> = [
    ['action', ru ? 'Действия' : 'Actions'],
    ['reaction', ru ? 'Реакции' : 'Reactions'],
    ['free', ru ? 'Свободные действия' : 'Free Actions'],
    ['exploration', ru ? 'Исследование' : 'Exploration'],
    ['passive', ru ? 'Пассивные способности' : 'Passives'],
  ];
  return titles
    .filter(([key]) => buckets[key].length > 0 && !(key === 'passive' && includeFeats))
    .map(([key, title]) => ({ title, items: buckets[key] }));
}

/** An action whose effect is on the actor ends it, as the button of `reonZ/pf2e-hud` does. */
function useAction(ctx: HudActionContext, arg: string): TokenHudInteractionResult | null {
  const { actor, t } = ctx;
  const { id: itemId, answers } = splitAnswers(arg);
  const item = actor.items.find(
    (it) => it.id === itemId && (it.type === 'action' || it.type === 'feat'),
  );
  if (!item) return null;
  const active = selfEffectItemsOf(actor, item);
  if (active.length > 0) {
    return {
      actorItemsPatch: removeWithGrants(
        actor.items,
        active.map((it) => it.id),
      ),
      message: t(`Эффект снят: ${active[0]!.name}`, `Effect removed: ${active[0]!.name}`),
    };
  }
  const freq = frequencyOf(item);
  if (freq && freq.value <= 0) {
    return refuse(t(`Использования исчерпаны: ${item.name}`, `No uses left: ${item.name}`));
  }
  const made = makeSelfEffect(ctx, item, `use-action:${itemId}`, answers, traitsOf(item));
  if ('result' in made) return made.result;
  const effects = 'items' in made ? made.items : [];
  const s = sysOf(item);
  const spent = freq
    ? replaceItem(actor, itemId, {
        frequency: { ...rec(s.frequency), value: freq.value - 1, max: freq.max },
      })
    : actor.items;
  return {
    actorItemsPatch: freq || effects.length > 0 ? [...spent, ...effects] : undefined,
    message: effects[0]
      ? t(`Эффект применён: ${effects[0].name}`, `Effect applied: ${effects[0].name}`)
      : 'linked' in made && made.linked
        ? t(
            `Эффект «${item.name}» не найден в компендиуме и не применён`,
            `The effect of "${item.name}" is not in the compendium and was not applied`,
          )
        : undefined,
    chatCard: itemCard(item, ctx.locale, true),
  };
}

function setSuboption(ctx: HudActionContext, payload: string): TokenHudInteractionResult | null {
  const cut = payload.lastIndexOf('=');
  const option = payload.slice(0, cut);
  const value = payload.slice(cut + 1);
  for (const item of ctx.actor.items) {
    const rules = Array.isArray(sysOf(item).rules) ? (sysOf(item).rules as unknown[]) : [];
    const index = rules.findIndex((r) => {
      const rule = rec(r);
      return (
        rule.key === 'RollOption' &&
        rule.option === option &&
        Array.isArray(rule.suboptions) &&
        rule.suboptions.some((so) => String(rec(so).value) === value)
      );
    });
    if (index < 0) continue;
    const next = rules.map((r, i) => (i === index ? { ...rec(r), selection: value } : r));
    return { actorItemsPatch: replaceItem(ctx.actor, item.id, { rules: next }) };
  }
  return null;
}

/** Handles the Actions sidebar. Returns `undefined` when `actionId` belongs to another module. */
export function handleSidebarAction(
  ctx: HudActionContext,
  actionId: string,
): TokenHudInteractionResult | null | undefined {
  const { actor, prepared } = ctx;
  const cut = actionId.indexOf(':');
  const verb = cut < 0 ? actionId : actionId.slice(0, cut);
  const arg = cut < 0 ? '' : actionId.slice(cut + 1);

  switch (verb) {
    case 'toggle-roll-option': {
      const entry = togglesOf(prepared).find((e) => e.option === arg);
      if (!entry) return null;
      const sys = cloneActorSystem(actor);
      sys.rollOptionToggles = { ...rec(sys.rollOptionToggles), [arg]: !entry.value };
      return { actorSystemPatch: sys };
    }
    case 'set-suboption':
      return setSuboption(ctx, arg);
    case 'toggle-stance':
      return toggleStance(ctx, arg);
    case 'toggle-blast-cost':
    case 'set-blast-type':
    case 'blast-attack':
    case 'blast-damage':
      return handleBlastAction(ctx, actionId);
    // Buttons of the card of a strike
    case 'card':
      return /^strike-(?:attack|damage):/.test(arg) ? handleSidebarAction(ctx, arg) : undefined;
    case 'strike-to-chat':
      return strikeToChat(ctx, actionId);
    case 'strike-attack':
      return strikeAttack(ctx, actionId);
    case 'strike-damage':
      return strikeDamage(ctx, actionId);
    case 'link-ammo':
    case 'select-ammo':
    case 'unload-ammo':
    case 'load-amount': {
      const [weaponId = '', ammoId = '', amount] = arg.split(':');
      const items =
        verb === 'link-ammo'
          ? linkWeaponAmmo(actor.items, weaponId, ammoId)
          : verb === 'select-ammo'
            ? selectLoadedAmmo(actor.items, weaponId, ammoId)
            : verb === 'unload-ammo'
              ? unloadWeapon(actor.items, weaponId, ammoId)
              : setLoadedAmount(actor.items, weaponId, ammoId, Number(amount));
      return items && { actorItemsPatch: items };
    }
    case 'set-weapon-mode':
      return setWeaponMode(ctx, actionId);
    case 'reload-weapon':
      return reloadWeapon(ctx, arg);
    case 'use-action':
      return useAction(ctx, arg);
    case 'adjust-frequency': {
      const [itemId, delta] = arg.split(':') as [string, string];
      const item = actor.items.find((it) => it.id === itemId);
      const freq = item && frequencyOf(item);
      if (!item || !freq) return null;
      const value = Math.max(0, Math.min(freq.max, freq.value + num(delta)));
      if (value === freq.value) return null;
      return {
        actorItemsPatch: replaceItem(actor, itemId, {
          frequency: { ...rec(sysOf(item).frequency), value, max: freq.max },
        }),
      };
    }
    case 'toggle-exploration': {
      if (actor.type !== 'character' || !arg) return null;
      const sys = cloneActorSystem(actor);
      const list = Array.isArray(sys.exploration) ? sys.exploration.map(String) : [];
      sys.exploration = list.includes(arg) ? list.filter((x) => x !== arg) : [...list, arg];
      return { actorSystemPatch: sys };
    }
    default:
      return undefined;
  }
}
