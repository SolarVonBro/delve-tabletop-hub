import type { ActorDocument, ItemDocument, StrikeUsage } from '@delve/shared';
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
  weaponModeKey,
  type CharacterAttack,
  type CharacterDerivedData,
  type HazardDerivedData,
  type NpcDerivedData,
  type PreparedNpcStrike,
  type PreparedWeaponStrike,
} from '../actors/index.js';
import { sanctifiedBy } from '../actors/sanctification.js';
import { findStrike, strikeUsageOf, type FoundStrike } from '../checks/strikes.js';
import { describeDamage, strikeFormula, type DamageFormulaOptions } from '../damage/index.js';
import { resolvePf2eIcon } from '../icons/index.js';
import {
  consumeWeaponAmmo,
  findGear,
  linkWeaponAmmo,
  loadWeapon,
  selectLoadedAmmo,
  setLoadedAmount,
  unloadWeapon,
  weaponAmmoState,
  type WeaponAmmoState,
} from '../inventory/index.js';
import {
  hasStanceEffect,
  removeWithGrants,
  selfEffectItemsOf,
  stanceItemsOf,
} from '../effects/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import { reportToSheetModifiers } from './actionRolls.js';
import { auxiliaryActions, runAuxiliary } from './auxiliary.js';
import { askFormula } from './crafting.js';
import { ATTACK_PANEL, CHANNEL_ELEMENTS, ELEMENTAL_BLAST, handleBlastAction } from './blasts.js';
import { itemCard } from './itemCards.js';
import { usedUpText, usesOf } from './items.js';
import { setSuboption } from './toggles.js';
import { effectNotFound, makeSelfEffect, preloadFor, splitAnswers } from './effectChoices.js';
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
  // Those of the spells are on their tab of the sheet; here all of them are together
  const toggles = togglesOf(prepared).filter(({ domain }) => domain !== ELEMENTAL_BLAST);
  if (toggles.length === 0) return null;
  return {
    title: ru ? 'Переключатели' : 'Toggles',
    items: toggles.map((entry) => {
      const source = prepared.items.find(
        (it) => it.name === entry.source || it.id === entry.source,
      );
      const label = entry.text[locale];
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
        inactive: !entry.enabled || undefined,
        selects:
          entry.suboptions.length > 1
            ? [
                {
                  id: 'suboption',
                  label,
                  selected: entry.selectedSuboption ?? entry.suboptions[0]!.value,
                  options: entry.suboptions.map((s) => ({ value: s.value, label: s.text[locale] })),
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
    return refuse(
      t('Стойку можно принять только в бою', 'Stances can only be used in an encounter'),
    );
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
/** Draw, change grip, sheathe, parry: the same buttons as on the sheet, one chip for every form. */
function auxiliaryChips(
  prepared: ActorDocument,
  { itemId, strike }: Pick<CharacterAttack, 'itemId' | 'strike'>,
  locale: HudLocale,
): TokenHudDrawerVariantChip[] {
  return auxiliaryActions(prepared, itemId, strike, locale).flatMap(({ id, label, options }) =>
    options
      ? options.map((form) => ({
          id: `form-${form.value}`,
          label: form.label,
          actionId: `auxiliary:${itemId}:${id}:${form.value}`,
          active: form.selected,
        }))
      : [{ id: `carry-${id}`, label, actionId: `auxiliary:${itemId}:${id}` }],
  );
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
export const criticalText = (
  prepared: ActorDocument,
  { damage }: Pick<PreparedWeaponStrike | PreparedNpcStrike, 'damage'>,
  locale: HudLocale,
  critRule: DamageFormulaOptions['critRule'],
): string => {
  const { synthetics } = prepared.system.derived as CharacterDerivedData;
  return describeDamage(
    strikeFormula(damage.source, synthetics, { degree: 'criticalSuccess', critRule }),
    locale,
  );
};

export const USAGE_LABELS: Readonly<Record<StrikeUsage, { ru: string; en: string }>> = {
  thrown: { ru: 'Бросок', en: 'Thrown' },
  melee: { ru: 'Ближний бой', en: 'Melee' },
  'melee-thrown': { ru: 'Бросок (ближний бой)', en: 'Thrown (melee)' },
};

/** Another usage of the weapon: its own modifiers, damage and range. */
function altUsageRow(
  prepared: ActorDocument,
  alt: PreparedWeaponStrike,
  usage: StrikeUsage,
  locale: HudLocale,
  critRule: DamageFormulaOptions['critRule'],
): TokenHudDrawerChipRow {
  const ru = locale === 'ru';
  const name = USAGE_LABELS[usage][locale];
  return {
    id: usage,
    label: alt.isRanged ? `${name}, ${alt.range} ${ru ? 'фт' : 'ft'}` : name,
    chips: [
      ...alt.map.map((penalty, i): TokenHudDrawerVariantChip => ({
        id: `${usage}-m${i}`,
        label: formatSignedModifier(alt.attackModifier + penalty),
        actionId: `strike-attack:${alt.itemId}:${i}:${usage}`,
        tone: 'attack',
      })),
      {
        id: `${usage}-damage`,
        label: alt.damage.formula,
        actionId: `strike-damage:${alt.itemId}:normal:${usage}`,
        tone: 'damage',
        tooltip: describeDamage(alt.damage.typed, locale),
      },
      {
        id: `${usage}-crit`,
        label: ru ? 'Крит' : 'Crit',
        actionId: `strike-damage:${alt.itemId}:crit:${usage}`,
        tone: 'crit',
        tooltip: criticalText(prepared, alt, locale, critRule),
      },
    ],
  };
}

const strikeImg = (strike: { readonly img?: string }): string =>
  resolvePf2eIcon(strike.img ?? null, 'weapon');

/** The fist is the one attack without an item or a rule to take the name from. */
export const strikeName = (
  strike: Pick<PreparedWeaponStrike, 'itemId' | 'name'>,
  item: ItemDocument | undefined,
  locale: HudLocale,
): string =>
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
  const spent = Boolean(item && num(sysOf(item).quantity, 1) <= 0);
  const ammo =
    item?.type === 'weapon'
      ? weaponAmmoState(item, prepared.items, strike.usingDoubleBarrel)
      : null;
  const usesAmmo = ammo !== null && !ammo.builtIn;
  const rows: TokenHudDrawerChipRow[] = [];

  const setMode = (key: string, value: string): string =>
    `set-weapon-mode:${strike.itemId}:${key}:${value}`;
  const types = strike.versatileTypes ?? [];
  if (types.length > 0) {
    rows.push({
      id: 'types',
      chips: types.map((type) => ({
        id: `type-${type}`,
        label: damageTypeLabel(type, locale),
        actionId: setMode('versatile', type),
        active: strike.activeDamageType === type,
      })),
    });
  }

  const usage: TokenHudDrawerVariantChip[] = [];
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
  usage.push(...auxiliaryChips(prepared, { itemId: strike.itemId, strike }, locale));
  if (usage.length > 0) rows.push({ id: 'usage', chips: usage });

  rows.unshift(
    ...(strike.altUsages ?? []).flatMap((alt) =>
      alt.usage ? [altUsageRow(prepared, alt, alt.usage, locale, critRule)] : [],
    ),
  );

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
    panel: { id: ATTACK_PANEL, arg: `strike:${strike.itemId}` },
    chatActionId: `strike-to-chat:${strike.itemId}`,
    formula,
    ...(spent
      ? {}
      : {
          mapButtons: strike.map.map((penalty, i) => ({
            label: formatSignedModifier(strike.attackModifier + penalty),
            formula: formatCheckFormula(strike.attackModifier + penalty),
            actionId: `strike-attack:${strike.itemId}:${i}`,
          })),
        }),
    ...damageButtons(prepared, strike, locale, critRule),
    traits: strike.traits,
    description: item && !isUnidentifiedItem(item) ? descriptionOf(item) : undefined,
    proficient: true,
    inactive: spent || (ammo && usesAmmo && ammo.available < ammo.expend) || undefined,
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
  const { attacks } = prepared.system.derived as CharacterDerivedData;
  const items = attacks.flatMap((attack): TokenHudDrawerItem[] => {
    const { itemId, strike, hidden } = attack;
    if (hidden) return [];
    if (strike) return [strikeCard(prepared, strike, locale, critRule)];
    const it = prepared.items.find((own) => own.id === itemId);
    if (it && num(sysOf(it).quantity, 1) <= 0) return [];
    return [
      {
        id: `strike-${itemId}`,
        label: it ? publicNameOf(it, locale) : attack.name,
        subtitle: !attack.handsAvailable
          ? ru
            ? 'руки заняты'
            : 'hands occupied'
          : ru
            ? 'не в руках'
            : 'not in hand',
        img: it ? publicImgOf(it) : strikeImg({}),
        kind: 'strike',
        itemId,
        actorId: prepared.id,
        panel: { id: ATTACK_PANEL, arg: `strike:${itemId}` },
        ...(it ? { chatActionId: `item-to-chat:${it.id}` } : {}),
        inactive: true,
        proficient: true,
        chipRows: attack.handsAvailable
          ? [{ id: 'usage', chips: auxiliaryChips(prepared, attack, locale) }]
          : [],
      },
    ];
  });
  return items.length > 0 ? { title: ru ? 'Атаки' : 'Strikes', items } : null;
}

/** The part of an attack roll that characters and NPCs share. */
function strikeRoll(
  ctx: HudActionContext,
  strike: PreparedWeaponStrike | PreparedNpcStrike,
  step: number,
  isRanged: boolean,
): Pick<
  SheetRollRequest,
  | 'formula'
  | 'kind'
  | 'modifiers'
  | 'traits'
  | 'actionCost'
  | 'check'
  | 'damageRef'
  | 'damageFormula'
> {
  const penalty = strike.map[step] ?? 0;
  const usage = 'usage' in strike && strike.usage ? { usage: strike.usage } : {};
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
      ...usage,
      ...(step === 1 || step === 2 ? { map: step } : {}),
    },
    ...(strike.damage.typed
      ? {
          damageFormula: strike.damage.typed,
          damageRef: {
            source: 'strike',
            item: strike.itemId,
            ...usage,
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

const nameOfStrike = (
  { strike, name }: FoundStrike,
  item: ItemDocument | undefined,
  locale: HudLocale,
) =>
  'attackAttribute' in strike ? strikeName(strike as PreparedWeaponStrike, item, locale) : name;

const imgOfStrike = ({ strike }: FoundStrike, item: ItemDocument | undefined): string =>
  !item
    ? strikeImg(strike)
    : item.type === 'melee'
      ? resolvePf2eIcon(item.img, 'melee')
      : publicImgOf(item);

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

/** Only special ammunition is announced (`AmmoPF2e#consume`). */
function spentAmmoText(
  { locale, t }: HudActionContext,
  { selected, expend }: WeaponAmmoState,
): string | undefined {
  if (!selected || !Array.isArray(sysOf(selected).craftableAs)) return undefined;
  return usedUpText(publicNameOf(selected, locale), usesOf(selected), expend, t);
}

function strikeAttack(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId, mapRaw, usage = ''] = actionId.split(':') as [string, string, string, string?];
  const { actor, locale, t } = ctx;
  const item = findGear(actor.items, itemId);
  const found = findStrike(ctx.prepared, itemId, usage);
  if (!found) return null;
  if (item && num(sysOf(item).quantity, 1) <= 0) {
    return refuse(
      t(
        `Предмет закончился: ${publicNameOf(item, locale)}`,
        `No uses left: ${publicNameOf(item, locale)}`,
      ),
    );
  }
  // An attack without the penalty has only the first step
  const step = Math.max(0, Math.min(found.strike.map.length - 1, num(mapRaw)));
  const { isRanged } = found;
  const name = nameOfStrike(found, item, locale);
  const rollRequest: SheetRollRequest = {
    ...strikeRoll(ctx, found.strike, step, isRanged),
    label: strikeTitle(ctx, isRanged, name),
    title: name,
    img: imgOfStrike(found, item),
  };
  if (ctx.prepared.type !== 'character') return { rollRequest };
  const strike = found.strike as PreparedWeaponStrike;
  const ammo =
    strike.usage || item?.type !== 'weapon'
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
      spentText: spentAmmoText(ctx, ammo),
    },
  };
}

function strikeDamage(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId, outcome, usage = ''] = actionId.split(':') as [string, string, string, string?];
  const found = findStrike(ctx.prepared, itemId, usage);
  if (!found) return null;
  const item = findGear(ctx.actor.items, itemId);
  const { typed } = found.strike.damage;
  return {
    rollRequest: damageRoll(
      damageTitle(nameOfStrike(found, item, ctx.locale), ctx.locale),
      {
        source: 'strike',
        item: itemId,
        ...('usage' in found.strike ? { usage: found.strike.usage } : {}),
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
  const found = findStrike(ctx.prepared, itemId, usage);
  if (!found) return null;
  const item = findGear(ctx.actor.items, itemId);
  const { strike } = found;
  const name = nameOfStrike(found, item, locale);
  const suffix = strikeUsageOf(usage) ? `:${usage}` : '';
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
                label:
                  penalty === 0
                    ? total
                    : t(`${total} (ШМА ${penalty})`, `${total} (MAP ${penalty})`),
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

/** `set-weapon-mode:<item>:versatile|doubleBarrel:<value>[:melee]`. */
function setWeaponMode(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId = '', key, value, usage] = actionId.split(':');
  const { actor } = ctx;
  if (!actor.items.some((it) => it.id === itemId) || value === undefined) return null;
  const mode = weaponModeKey(itemId, strikeUsageOf(usage));
  switch (key) {
    case 'versatile':
      return { actorSystemPatch: patchWeaponMode(actor, mode, { versatile: value }) };
    case 'doubleBarrel':
      return { actorSystemPatch: patchWeaponMode(actor, mode, { [key]: value === 'true' }) };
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
            ? [
                one,
                { ...one, label: `${label}: ${t('все', 'all')}`, actionId: `${one.actionId}:all` },
              ]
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
/** Exploration activities that the character does now: items of its sheet. */
export function activeExploration(actor: ActorDocument): ItemDocument[] {
  const { exploration } = actor.system;
  const ids = Array.isArray(exploration) ? exploration.map(String) : [];
  return actor.items.filter((it) => ids.includes(it.id));
}

type ActionBucket = 'action' | 'reaction' | 'free' | 'exploration' | 'passive';

function bucketOf(item: ItemDocument): ActionBucket {
  const s = sysOf(item);
  if (traitsOf(item).includes('exploration')) return 'exploration';
  const at = text(s.actionType).toLowerCase();
  if (at === 'reaction') return 'reaction';
  if (at === 'free') return 'free';
  if (at === 'action' || num(s.actions) > 0) return 'action';
  return 'passive';
}

export function frequencyOf(
  item: ItemDocument,
): { value: number; max: number; per: string } | null {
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
  const exploration = activeExploration(actor).map((it) => it.id);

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
      actionId: isExploration ? `toggle-exploration:${it.id}` : undefined,
      toggleActive: isExploration ? exploration.includes(it.id) : undefined,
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
  const crafts = askFormula(ctx, item);
  if (crafts) return crafts;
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
        ? effectNotFound(ctx, item)
        : undefined,
    chatCard: itemCard(sanctifiedBy(item, ctx.prepared), ctx.locale, true),
  };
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
      if (!entry || !entry.enabled || entry.alwaysActive) return null;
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
    case 'auxiliary':
      return runAuxiliary(ctx, arg);
    case 'reload-weapon':
      return reloadWeapon(ctx, arg);
    case 'use-action':
      return useAction(ctx, arg);
    case CHANNEL_ELEMENTS: {
      const channel = actor.items.find((it) => slugOf(it) === CHANNEL_ELEMENTS);
      return channel ? useAction(ctx, channel.id) : null;
    }
    case 'toggle-mindshift': {
      const item = actor.items.find((it) => it.id === arg && traitsOf(it).includes('mindshift'));
      return item
        ? {
            actorItemsPatch: replaceItem(actor, arg, { mindshift: sysOf(item).mindshift !== true }),
          }
        : null;
    }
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
      if (actor.type !== 'character' || !actor.items.some((it) => it.id === arg)) return null;
      const sys = cloneActorSystem(actor);
      // Activities that left the sheet are forgotten here
      const list = activeExploration(actor).map((it) => it.id);
      sys.exploration = list.includes(arg) ? list.filter((x) => x !== arg) : [...list, arg];
      return { actorSystemPatch: sys };
    }
    case 'clear-exploration':
      return { actorSystemPatch: { ...cloneActorSystem(actor), exploration: [] } };
    default:
      return undefined;
  }
}
