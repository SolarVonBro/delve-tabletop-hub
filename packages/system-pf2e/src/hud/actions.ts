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
  type CharacterDerivedData,
  type NpcDerivedData,
  type PreparedNpcStrike,
  type PreparedWeaponStrike,
} from '../actors/index.js';
import {
  computeElementalBlast,
  KINETIC_ELEMENTS,
  type KineticBlastResult,
  type KineticElement,
} from '../classes/index.js';
import {
  DAMAGE_TYPE_LABELS,
  type DamageType,
  type ProficiencyRank,
} from '../constants/index.js';
import { formatTraitLabel } from '../compendium/traitLabels.js';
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
import type { RollOptionToggleEntry } from '../rules/elements/index.js';
import { formatCheckFormula, formatSignedModifier } from '../rules/modifiers/index.js';
import { reportToSheetModifiers } from './actionRolls.js';
import { makeSelfEffect, preloadFor, splitAnswers } from './effectChoices.js';
import {
  cloneActorSystem,
  createMarkerEffect,
  descriptionOf,
  isUnidentifiedItem,
  foundryActionIcon,
  num,
  parseActionGlyph,
  publicImgOf,
  publicNameOf,
  rec,
  refuse,
  replaceItem,
  slugOf,
  sysOf,
  text,
  traitsOf,
  type HudActionContext,
  type HudLocale,
  type Raw,
} from './shared.js';

/** Actions sidebar, matching `reonZ/pf2e-hud` `src/hud/sidebar/actions/**` and `rolloptions.ts`. */

const damageTypeLabel = (type: string, locale: HudLocale): string =>
  DAMAGE_TYPE_LABELS[type as DamageType]?.[locale] ?? type;

const PHYSICAL_TYPES: readonly DamageType[] = ['bludgeoning', 'piercing', 'slashing'];

const critOf = (formula: string): string => `(${formula}) * 2`;

// ---------------------------------------------------------------------------
// Roll option toggles
// ---------------------------------------------------------------------------
function togglesOf(prepared: ActorDocument): readonly RollOptionToggleEntry[] {
  const d = prepared.system.derived as Partial<CharacterDerivedData & NpcDerivedData> | undefined;
  const seen = new Set<string>();
  return (d?.synthetics?.rollOptionToggles ?? []).filter((entry) => {
    if (!entry.toggleable || !entry.option || seen.has(entry.option)) return false;
    seen.add(entry.option);
    return true;
  });
}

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
    chatCard: {
      title: stance.name,
      traits: traitsOf(stance),
      content: descriptionOf(stance),
      img: resolvePf2eIcon(stance.img, stance.type),
      actionCost: '1',
    },
  };
}

// ---------------------------------------------------------------------------
// Elemental blasts (kineticist)
// ---------------------------------------------------------------------------
const TWO_ACTION_BLAST = 'elemental-blast:two-actions';
const BLAST_SPECS: Record<KineticElement, { readonly range: number; readonly types: readonly DamageType[] }> = {
  air: { range: 60, types: ['electricity', 'slashing'] },
  earth: { range: 30, types: ['bludgeoning', 'piercing'] },
  fire: { range: 60, types: ['fire'] },
  metal: { range: 30, types: ['piercing', 'slashing'] },
  water: { range: 30, types: ['bludgeoning', 'cold'] },
  wood: { range: 30, types: ['bludgeoning', 'vitality'] },
};
const ELEMENT_LABELS: Record<KineticElement, { readonly ru: string; readonly en: string }> = {
  air: { ru: 'Воздух', en: 'Air' },
  earth: { ru: 'Земля', en: 'Earth' },
  fire: { ru: 'Огонь', en: 'Fire' },
  metal: { ru: 'Металл', en: 'Metal' },
  water: { ru: 'Вода', en: 'Water' },
  wood: { ru: 'Дерево', en: 'Wood' },
};
const BLAST_ICONS: readonly KineticElement[] = ['earth', 'fire', 'metal', 'water'];

function kineticElementsOf(prepared: ActorDocument): KineticElement[] {
  const isKineticist = prepared.items.some(
    (it) => it.type === 'class' && slugOf(it) === 'kineticist',
  );
  if (!isKineticist) return [];
  const found = new Set<string>();
  for (const it of prepared.items) {
    if (it.type !== 'feat' && it.type !== 'action') continue;
    const traits = traitsOf(it);
    const slug = slugOf(it);
    for (const el of KINETIC_ELEMENTS) {
      if (traits.includes('impulse') && traits.includes(el)) found.add(el);
      if (new RegExp(`^${el}-(?:gate|element)$|^(?:gate|element)-${el}$`).test(slug)) found.add(el);
    }
  }
  return KINETIC_ELEMENTS.filter((el) => found.has(el));
}

const hasEffect = (actor: ActorDocument, slug: string): boolean =>
  actor.items.some(
    (it) =>
      it.type === 'effect' &&
      sysOf(it).expired !== true &&
      slugOf(it).replace(/^effect-/, '') === slug,
  );

/** Choices of the Weapon Infusion effect (`feat-effects/effect-weapon-infusion.json`). */
const INFUSION_RANGES: Record<string, number> = { 'volley-30': 100, propulsive: 50, thrown: 20 };

interface BlastInfusion {
  readonly melee: string;
  readonly ranged: string;
}

/** The infusion of the next blast: the effect turns it on, the feat's toggles hold the choices. */
function blastInfusionOf(prepared: ActorDocument): BlastInfusion | null {
  if (!hasEffect(prepared, 'weapon-infusion')) return null;
  const choice = (option: string, fallback: string): string =>
    togglesOf(prepared).find((e) => e.option === option)?.selectedSuboption ?? fallback;
  return {
    melee: choice('weapon-infusion:melee', 'agile'),
    ranged: choice('weapon-infusion:ranged', 'volley-30'),
  };
}

interface BlastData {
  readonly result: KineticBlastResult;
  readonly damageType: DamageType;
  readonly types: readonly DamageType[];
  /** Trait added by a weapon infusion. */
  readonly infused: string | null;
  readonly map: readonly [number, number, number];
  /** Maximum range, or the range increment with an infusion. */
  readonly range: number;
  readonly hasIncrement: boolean;
}

function computeBlast(prepared: ActorDocument, element: KineticElement, isMelee: boolean): BlastData {
  const d = prepared.system.derived as CharacterDerivedData;
  const sys = rec(prepared.system);
  const classItem = prepared.items.find((it) => it.type === 'class');
  const rank = Math.max(
    num(rec(sys.proficiencies).classDC, 1),
    classItem ? num(sysOf(classItem).classDC, 1) : 0,
  ) as ProficiencyRank;
  const attenuator = prepared.items
    .filter((it) => sysOf(it).carryType === 'held' || sysOf(it).equipped === true)
    .map(slugOf)
    .reduce((best, slug) => {
      if (!/gate-attenuator/.test(slug)) return best;
      return Math.max(best, /major/.test(slug) ? 3 : /greater/.test(slug) ? 2 : 1);
    }, 0);
  const infusion = blastInfusionOf(prepared);
  const infused = infusion ? (isMelee ? infusion.melee : infusion.ranged) : null;
  const increment = infused && !isMelee ? INFUSION_RANGES[infused] : undefined;
  const result = computeElementalBlast(
    {
      level: d.level,
      conMod: d.abilities.con,
      strMod: d.abilities.str,
      impulseProficiency: rank,
      gateAttenuatorBonus: attenuator,
      elements: [element],
      auraActive: true,
    },
    element,
    {
      actions: rec(sys.rollOptionToggles)[TWO_ACTION_BLAST] === true ? 2 : 1,
      isMelee,
      traits: infused ? [infused] : [],
    },
  );
  const types = [
    ...new Set([...BLAST_SPECS[element].types, ...(infusion ? PHYSICAL_TYPES : [])]),
  ];
  const chosen = text(rec(rec(sys.weaponModes)[`blast-${element}`]).versatile) as DamageType;
  const fallback = types.includes(result.damageType) ? result.damageType : types[0]!;
  return {
    result,
    types,
    damageType: types.includes(chosen) ? chosen : fallback,
    infused,
    map: infused === 'agile' ? [0, -4, -8] : [0, -5, -10],
    range: increment ?? BLAST_SPECS[element].range,
    hasIncrement: increment !== undefined,
  };
}

export function buildBlastSection(
  prepared: ActorDocument,
  locale: HudLocale,
): TokenHudDrawerSection | null {
  const ru = locale === 'ru';
  // Without the kinetic aura there is nothing to blast with
  const elements = hasEffect(prepared, 'kinetic-aura') ? kineticElementsOf(prepared) : [];
  if (elements.length === 0) return null;
  const twoActions = rec(prepared.system.rollOptionToggles)[TWO_ACTION_BLAST] === true;
  const costItem: TokenHudDrawerItem = {
    id: 'blast-cost',
    label: ru ? 'Взрыв за два действия' : 'Two-action blast',
    subtitle: ru ? '+ Телосложение к урону' : '+ Constitution to damage',
    img: foundryActionIcon(twoActions ? '2' : '1'),
    actionGlyph: twoActions ? '2' : '1',
    kind: 'toggle',
    actionId: 'toggle-blast-cost',
    toggleActive: twoActions,
    proficient: true,
  };
  return {
    title: ru ? 'Стихийные взрывы' : 'Elemental Blasts',
    items: [
      costItem,
      ...elements.map((el): TokenHudDrawerItem => {
        const row = (isMelee: boolean): TokenHudDrawerChipRow => {
          const { result, infused, map, range, hasIncrement } = computeBlast(prepared, el, isMelee);
          const feet = ru ? 'фт' : 'ft';
          const increment = ru ? 'шаг ' : 'increment ';
          const mode = isMelee ? 'melee' : 'ranged';
          return {
            id: mode,
            label: [
              isMelee ? (ru ? 'Ближний' : 'Melee') : `${hasIncrement ? increment : ''}${range} ${feet}`,
              infused ? formatTraitLabel(infused, locale) : '',
            ]
              .filter(Boolean)
              .join(', '),
            chips: [
              ...[0, 1, 2].map((i): TokenHudDrawerVariantChip => ({
                id: `${mode}-m${i}`,
                label: formatSignedModifier(result.attackModifier + map[i]!),
                actionId: `blast-attack:${el}:${mode}:${i}`,
                tone: 'attack',
              })),
              {
                id: `${mode}-damage`,
                label: result.damageFormula,
                actionId: `blast-damage:${el}:${mode}:normal`,
                tone: 'damage',
              },
              {
                id: `${mode}-crit`,
                label: ru ? 'Крит' : 'Crit',
                actionId: `blast-damage:${el}:${mode}:crit`,
                tone: 'crit',
                tooltip: critOf(result.damageFormula),
              },
            ],
          };
        };
        const { types, damageType } = computeBlast(prepared, el, true);
        return {
          id: `blast-${el}`,
          label: ELEMENT_LABELS[el][locale],
          subtitle: damageTypeLabel(damageType, locale),
          img: resolvePf2eIcon(
            `actions/elemental-blast/${BLAST_ICONS.includes(el) ? el : 'weapon-infusion'}.webp`,
            'action',
          ),
          actionGlyph: twoActions ? '2' : '1',
          kind: 'strike',
          actorId: prepared.id,
          damageType,
          proficient: true,
          chipRows: [
            row(true),
            row(false),
            ...(types.length > 1
              ? [
                  {
                    id: 'types',
                    chips: types.map((type) => ({
                      id: `type-${type}`,
                      label: damageTypeLabel(type, locale),
                      actionId: `set-blast-type:${el}:${type}`,
                      active: type === damageType,
                    })),
                  },
                ]
              : []),
          ],
        };
      }),
    ],
  };
}

function rollBlast(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [verb, element, mode, detail] = actionId.split(':') as [string, KineticElement, string, string];
  if (!kineticElementsOf(ctx.prepared).includes(element)) return null;
  if (!hasEffect(ctx.prepared, 'kinetic-aura')) {
    return refuse(ctx.t('Кинетическая аура не активна', 'Your kinetic aura is not active'));
  }
  const { result, damageType, infused, map } = computeBlast(ctx.prepared, element, mode === 'melee');
  const label = `${ctx.t('Стихийный взрыв', 'Elemental Blast')}: ${ELEMENT_LABELS[element][ctx.locale]}`;
  const traits = ['attack', 'impulse', 'kineticist', 'primal', element];
  // A damage type that is not physical adds its trait
  if (!PHYSICAL_TYPES.includes(damageType) && damageType !== element) traits.push(damageType);
  if (infused) traits.push(infused);
  if (verb === 'blast-attack') {
    return {
      rollRequest: {
        label,
        formula: formatCheckFormula(result.attackModifier + map[Math.max(0, Math.min(2, num(detail)))]!),
        kind: 'attack',
        traits,
        damageFormula: result.damageFormula,
        damageType,
        check: { action: 'strike', variant: mode === 'melee' ? 'melee' : 'ranged' },
      },
    };
  }
  const formula = detail === 'crit' ? critOf(result.damageFormula) : result.damageFormula;
  return { rollRequest: damageRoll(label, formula, damageType, traits) };
}

function damageRoll(
  label: string,
  formula: string,
  damageType: string | undefined,
  traits: readonly string[],
  img?: string,
): NonNullable<TokenHudInteractionResult['rollRequest']> {
  return {
    label,
    formula,
    kind: 'damage',
    damageFormula: formula,
    damageType,
    traits,
    img,
    skipDialog: true,
  };
}

// ---------------------------------------------------------------------------
// Character strikes
// ---------------------------------------------------------------------------
const DEFAULT_WEAPON_MODE = {
  twoHand: false,
  versatile: null,
  modular: null,
} as const;
const weaponMode = (actor: ActorDocument, itemId: string): Raw => ({
  ...DEFAULT_WEAPON_MODE,
  ...rec(rec(actor.system.weaponModes)[itemId]),
});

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

/** The thrown attack of a melee weapon: its own modifiers, damage and range. */
function altUsageRow(alt: PreparedWeaponStrike, locale: HudLocale): TokenHudDrawerChipRow {
  const ru = locale === 'ru';
  const dmg = alt.damage.formula;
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
        label: dmg,
        actionId: `strike-damage:${alt.itemId}:normal:thrown`,
        tone: 'damage',
      },
      {
        id: 'thrown-crit',
        label: ru ? 'Крит' : 'Crit',
        actionId: `strike-damage:${alt.itemId}:crit:thrown`,
        tone: 'crit',
        tooltip: critOf(dmg),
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

function strikeCard(
  prepared: ActorDocument,
  strike: PreparedWeaponStrike,
  locale: HudLocale,
): TokenHudDrawerItem {
  const ru = locale === 'ru';
  const item = prepared.items.find((it) => it.id === strike.itemId);
  const dmg = strike.damage.formula;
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

  for (const alt of strike.altUsages ?? []) rows.unshift(altUsageRow(alt, locale));

  const formula = formatCheckFormula(strike.attackModifier + strike.map[0]);
  return {
    id: `strike-${strike.itemId}`,
    label: strikeName(strike, item, locale),
    subtitle: `${dmg} ${damageTypeLabel(strike.damage.damageType, locale).toLowerCase()}`,
    img: item ? publicImgOf(item) : strikeImg(strike),
    actionCost: '1A',
    actionGlyph: '1',
    kind: 'strike',
    itemId: strike.itemId,
    actorId: prepared.id,
    formula,
    mapButtons: strike.map.map((penalty, i) => ({
      label: formatSignedModifier(strike.attackModifier + penalty),
      formula: formatCheckFormula(strike.attackModifier + penalty),
      actionId: `strike-attack:${strike.itemId}:${i}`,
    })),
    damageFormula: dmg,
    critDamageFormula: critOf(dmg),
    damageType: strike.damage.damageType,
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
): TokenHudDrawerSection | null {
  const ru = locale === 'ru';
  const d = prepared.system.derived as CharacterDerivedData;
  const ready = new Set(d.strikes.map((s) => s.itemId));
  const items = [
    ...d.strikes.map((s) => strikeCard(prepared, s, locale)),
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
        inactive: true,
        proficient: true,
        chipRows: [{ id: 'usage', chips: carryChips(it, locale) }],
      })),
  ];
  return items.length > 0 ? { title: ru ? 'Атаки' : 'Strikes', items } : null;
}

function findStrike(ctx: HudActionContext, itemId: string, usage: string): PreparedWeaponStrike | null {
  if (ctx.prepared.type !== 'character') return null;
  const strike = (ctx.prepared.system.derived as CharacterDerivedData).strikes.find(
    (s) => s.itemId === itemId,
  );
  if (!strike) return null;
  return usage === 'thrown' ? (strike.altUsages?.find((a) => a.usingThrown) ?? null) : strike;
}

/** The part of an attack roll that characters and NPCs share. */
function strikeRoll(
  ctx: HudActionContext,
  strike: Pick<PreparedWeaponStrike, 'attackModifier' | 'map' | 'traits' | 'inspector'>,
  step: number,
  isRanged: boolean,
): Pick<SheetRollRequest, 'formula' | 'kind' | 'modifiers' | 'traits' | 'actionCost' | 'check'> {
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
    check: { action: 'strike', variant: isRanged ? 'ranged' : 'melee' },
  };
}

function npcStrikeAttack(
  ctx: HudActionContext,
  itemId: string,
  step: number,
): TokenHudInteractionResult | null {
  const strike = (ctx.prepared.system.derived as NpcDerivedData).strikes.find(
    (s) => s.itemId === itemId,
  );
  if (!strike) return null;
  const item = ctx.actor.items.find((it) => it.id === itemId);
  const [damage] = strike.damageRolls;
  return {
    rollRequest: {
      ...strikeRoll(ctx, strike, step, strike.weaponType === 'ranged'),
      label: strike.name,
      damageFormula: damage?.damage,
      damageType: damage?.damageType,
      img: item ? resolvePf2eIcon(item.img, 'melee') : strikeImg(strike),
    },
  };
}

function strikeAttack(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId, mapRaw, usage = ''] = actionId.split(':') as [string, string, string, string?];
  const { actor, locale, t } = ctx;
  const step = Math.max(0, Math.min(2, num(mapRaw)));
  const item = actor.items.find((it) => it.id === itemId);
  if (ctx.prepared.type === 'npc') return npcStrikeAttack(ctx, itemId, step);
  const strike = findStrike(ctx, itemId, usage);
  if (!strike) return null;
  const rollRequest: SheetRollRequest = {
    ...strikeRoll(ctx, strike, step, strike.isRanged),
    label: strikeName(strike, item, locale),
    damageFormula: strike.damage.formula,
    damageType: strike.damage.damageType,
    img: item ? publicImgOf(item) : strikeImg(strike),
  };
  const ammo =
    strike.usingThrown || !item
      ? null
      : weaponAmmoState(item, actor.items, strike.usingDoubleBarrel);
  if (!ammo || ammo.builtIn) return { rollRequest };
  const items = consumeWeaponAmmo(actor.items, itemId, strike.usingDoubleBarrel);
  if (!items) {
    return refuse(
      ammo.available > 0
        ? t('Недостаточно боеприпасов', 'Not enough ammunition')
        : ammo.requiresReload
          ? t('Оружие не заряжено', 'The weapon is not loaded')
          : t('Нет боеприпасов', 'No ammunition left'),
    );
  }
  return { rollRequest, actorItemsPatch: items };
}

function strikeDamage(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId, outcome, usage = ''] = actionId.split(':') as [string, string, string, string?];
  const strike = findStrike(ctx, itemId, usage);
  const item = ctx.actor.items.find((it) => it.id === itemId);
  if (!strike) return null;
  const formula = outcome === 'crit' ? critOf(strike.damage.formula) : strike.damage.formula;
  return {
    rollRequest: damageRoll(
      strikeName(strike, item, ctx.locale),
      formula,
      strike.damage.damageType,
      strike.traits,
      item ? publicImgOf(item) : strikeImg(strike),
    ),
  };
}

function patchWeaponMode(actor: ActorDocument, itemId: string, patch: Raw): Raw {
  const sys = cloneActorSystem(actor);
  sys.weaponModes = {
    ...rec(sys.weaponModes),
    [itemId]: { ...weaponMode(actor, itemId), ...patch },
  };
  return sys;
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
): TokenHudDrawerItem {
  const ru = locale === 'ru';
  const item = prepared.items.find((it) => it.id === strike.itemId);
  const [first, ...extra] = strike.damageRolls;
  const typed = (r: { damage: string; damageType: string }): string =>
    `${r.damage} ${damageTypeLabel(r.damageType, locale).toLowerCase()}`;
  return {
    id: `npc-strike-${strike.itemId}`,
    label: strike.name,
    subtitle: strike.damageRolls.map(typed).join(' + ') || undefined,
    img: resolvePf2eIcon(item?.img, 'melee'),
    actionCost: '1A',
    actionGlyph: '1',
    kind: 'strike',
    itemId: strike.itemId,
    actorId: prepared.id,
    formula: formatCheckFormula(strike.attackModifier + strike.map[0]),
    mapButtons: strike.map.map((penalty, i) => ({
      label: formatSignedModifier(strike.attackModifier + penalty),
      formula: formatCheckFormula(strike.attackModifier + penalty),
      actionId: `strike-attack:${strike.itemId}:${i}`,
    })),
    damageFormula: first?.damage,
    critDamageFormula: first ? critOf(first.damage) : undefined,
    damageType: first?.damageType,
    traits: [...strike.traits, ...strike.attackEffects],
    description: item ? descriptionOf(item) : undefined,
    proficient: true,
    chipRows:
      extra.length > 0
        ? extra.map((roll, i) => ({
            id: `extra-${i + 1}`,
            chips: [
              {
                id: `extra-${i + 1}-damage`,
                label: typed(roll),
                actionId: `npc-damage:${strike.itemId}:${i + 1}:normal`,
                tone: 'damage',
              },
              {
                id: `extra-${i + 1}-crit`,
                label: ru ? 'Крит' : 'Crit',
                actionId: `npc-damage:${strike.itemId}:${i + 1}:crit`,
                tone: 'crit',
              },
            ],
          }))
        : undefined,
  };
}

export function buildNpcStrikeSection(
  prepared: ActorDocument,
  locale: HudLocale,
): TokenHudDrawerSection | null {
  const { strikes } = prepared.system.derived as NpcDerivedData;
  if (strikes.length === 0) return null;
  return {
    title: locale === 'ru' ? 'Атаки существа' : 'Strikes',
    items: strikes.map((s) => npcStrikeCard(prepared, s, locale)),
  };
}

function npcDamage(ctx: HudActionContext, actionId: string): TokenHudInteractionResult | null {
  const [, itemId, index, outcome] = actionId.split(':') as [string, string, string, string];
  if (ctx.prepared.type !== 'npc') return null;
  const strike = (ctx.prepared.system.derived as NpcDerivedData).strikes.find(
    (s) => s.itemId === itemId,
  );
  const roll = strike?.damageRolls[num(index)];
  if (!strike || !roll) return null;
  return {
    rollRequest: damageRoll(
      strike.name,
      outcome === 'crit' ? critOf(roll.damage) : roll.damage,
      roll.damageType,
      strike.traits,
    ),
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
    chatCard: {
      title: item.name,
      subtitle: freq ? `${freq.value - 1}/${freq.max}` : undefined,
      traits: traitsOf(item),
      content: descriptionOf(item),
      img: resolvePf2eIcon(item.img, item.type),
      actionCost: typeof s.actions === 'number' ? s.actions : text(s.actionType) || null,
    },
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
    case 'toggle-blast-cost': {
      const sys = cloneActorSystem(actor);
      const toggles = rec(sys.rollOptionToggles);
      sys.rollOptionToggles = { ...toggles, [TWO_ACTION_BLAST]: toggles[TWO_ACTION_BLAST] !== true };
      return { actorSystemPatch: sys };
    }
    case 'set-blast-type': {
      const [element, type] = arg.split(':') as [KineticElement, DamageType];
      if (!BLAST_SPECS[element] || !computeBlast(prepared, element, true).types.includes(type)) {
        return null;
      }
      return { actorSystemPatch: patchWeaponMode(actor, `blast-${element}`, { versatile: type }) };
    }
    case 'blast-attack':
    case 'blast-damage':
      return rollBlast(ctx, actionId);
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
    case 'npc-damage':
      return npcDamage(ctx, actionId);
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
