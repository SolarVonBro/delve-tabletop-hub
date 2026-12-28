import type { ItemDocument } from '@delve/shared';
import type {
  DamageCategory,
  DamageType,
  MagicTradition,
  SaveType,
  SpellPassiveDefense,
} from '../constants/index.js';
import {
  createDamageFormula,
  formatTerms,
  parseDamageTerms,
  type BaseDamage,
} from '../damage/formula.js';
import type { DamageKind, DamageMaterial } from '../damage/values.js';

/**
 * A spell as it is cast: at a rank and in one of its variants (`item/spell/document.ts`, `loadVariant`
 * and `getDamage`).
 */

export interface SpellDamagePart {
  readonly formula: string;
  readonly type: DamageType;
  readonly category?: DamageCategory | null;
  readonly materials?: readonly DamageMaterial[];
  readonly kinds?: readonly DamageKind[];
  /** Adds the spellcasting attribute modifier. */
  readonly applyMod?: boolean;
}

export interface SpellArea {
  readonly type: 'burst' | 'cone' | 'emanation' | 'line' | 'square';
  readonly value: number;
}

/** Who performs a ritual besides the caster and what everybody rolls. */
export interface SpellRitual {
  readonly primary: string;
  readonly secondary: string;
  readonly casters: number;
}

export type SpellHeightening =
  | {
      readonly type: 'interval';
      readonly interval: number;
      /** Feet added to the area with every step. */
      readonly area?: number;
      /** Added with every step, by the id of the damage part. */
      readonly damage?: Readonly<Record<string, string>>;
    }
  | { readonly type: 'fixed'; readonly levels: Readonly<Record<string, SpellLayer>> };

/** What a higher rank or a variant changes; everything else stays as in the spell. */
export interface SpellLayer {
  readonly target?: string;
  readonly range?: string;
  readonly time?: string;
  readonly cost?: string;
  readonly requirements?: string;
  readonly duration?: string;
  readonly sustained?: boolean;
  readonly area?: SpellArea | null;
  readonly traits?: readonly string[];
  readonly traditions?: readonly MagicTradition[];
  readonly defenseSave?: SaveType | null;
  readonly basicSave?: boolean;
  readonly defensePassive?: SpellPassiveDefense | null;
  readonly damage?: Readonly<Record<string, Partial<SpellDamagePart> | null>>;
  readonly heightening?: SpellHeightening | null;
}

export interface SpellVariant {
  readonly id: string;
  readonly name: string;
  readonly sort: number;
  readonly system: SpellLayer;
}

export type SpellSource = Pick<ItemDocument, 'id' | 'name' | 'system'>;

export interface LoadedSpell {
  readonly id: string;
  readonly name: string;
  readonly variantId: string | null;
  readonly baseRank: number;
  readonly castRank: number;
  readonly target: string;
  readonly range: string;
  readonly time: string;
  readonly cost: string;
  readonly requirements: string;
  readonly duration: string;
  readonly sustained: boolean;
  readonly area: SpellArea | null;
  /** Area at its lowest rank. */
  readonly baseArea: SpellArea | null;
  readonly traits: readonly string[];
  readonly traditions: readonly MagicTradition[];
  /** `null` = the spell is no ritual. */
  readonly ritual: SpellRitual | null;
  readonly defenseSave: SaveType | null;
  readonly basicSave: boolean;
  readonly defensePassive: SpellPassiveDefense | null;
  /** Damage and healing of this rank by part. */
  readonly damage: Readonly<Record<string, SpellDamagePart>>;
}

type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export const spellTraits = (spell: Pick<SpellSource, 'system'>): readonly string[] => {
  const { value } = rec(spell.system.traits);
  return Array.isArray(value) ? value.filter((t): t is string => typeof t === 'string') : [];
};

export const isCantripSpell = (spell: Pick<SpellSource, 'system'>): boolean =>
  spell.system.isCantrip === true || spellTraits(spell).includes('cantrip');

export const isFocusSpell = (spell: Pick<SpellSource, 'system'>): boolean =>
  spell.system.isFocus === true || spellTraits(spell).includes('focus');

/** Has the data of a ritual, or is only marked as one. */
export const isRitual = (spell: Pick<SpellSource, 'system'>): boolean =>
  spell.system.isRitual === true || Object.keys(rec(spell.system.ritual)).length > 0;

/** Marks that follow from the traits of a spell (`SpellPF2e#isCantrip`, `#isFocusSpell`). */
export const kindOfTraits = (
  traits: readonly string[],
): { readonly isCantrip: boolean; readonly isFocus: boolean } => ({
  isCantrip: traits.includes('cantrip'),
  isFocus: traits.includes('focus'),
});

const IN_ACTIONS = /^(?:0|free|reaction|[1-3]a?|1 or 2|1 to 3|2 or 3|2 rounds)$/i;
/** The spell takes actions, so there is a glyph for its casting time (`getActionGlyph`). */
export const isCastInActions = (time: string): boolean => IN_ACTIONS.test(time.trim());

/**
 * Focus Points of a character before the rules: one for every focus spell of its own. Spells written on
 * scrolls, wands and staves do not count.
 */
export function countFocusSpells(items: readonly ItemDocument[]): number {
  const entries = new Set(items.filter((it) => it.type === 'spellcastingEntry').map((it) => it.id));
  return items.filter(
    (it) =>
      it.type === 'spell' &&
      isFocusSpell(it) &&
      !isCantripSpell(it) &&
      entries.has(text(it.system.entryId)),
  ).length;
}

export function spellBaseRank(spell: Pick<SpellSource, 'system'>): number {
  const rank = Math.trunc(Number(spell.system.rank ?? 1));
  return Number.isFinite(rank) ? Math.max(1, Math.min(10, rank)) : 1;
}

export function spellVariants(spell: Pick<SpellSource, 'system'>): readonly SpellVariant[] {
  const { variants } = spell.system;
  return Array.isArray(variants)
    ? [...(variants as SpellVariant[])].sort((a, b) => a.sort - b.sort)
    : [];
}

/** Rank of cantrips, focus spells and impulses: half the level, rounded up. */
export function calculateAutoHeightenedRank(actorLevel: number): number {
  return Math.max(1, Math.min(10, Math.ceil(Math.max(1, Math.trunc(actorLevel)) / 2)));
}

function mergeHeightening(
  own: SpellHeightening | null,
  change: SpellHeightening | null,
): SpellHeightening | null {
  if (!own || !change || own.type !== change.type) return change;
  if (own.type === 'fixed' || change.type === 'fixed')
    return { ...own, ...change } as SpellHeightening;
  return { ...own, ...change, damage: { ...own.damage, ...change.damage } };
}

type Working = Omit<Required<SpellLayer>, 'damage'> & { damage: Record<string, SpellDamagePart> };

/** The spell with everything a higher rank or a variant changes in it. */
export function applyLayer<
  T extends {
    readonly damage: Readonly<Record<string, SpellDamagePart>>;
    readonly heightening: SpellHeightening | null;
  },
>(spell: T, layer: SpellLayer): T {
  const { damage: changes, heightening, ...rest } = layer;
  const damage: Record<string, SpellDamagePart> = { ...spell.damage };
  for (const [id, change] of Object.entries(changes ?? {})) {
    if (change === null) delete damage[id];
    else {
      const own: SpellDamagePart = damage[id] ?? { formula: '0', type: 'untyped' };
      damage[id] = { ...own, ...change };
    }
  }
  return {
    ...spell,
    ...rest,
    damage,
    heightening:
      heightening === undefined
        ? spell.heightening
        : mergeHeightening(spell.heightening, heightening),
  };
}

/** Traits that a ritual cannot have. */
const NOT_OF_RITUALS: ReadonlySet<string> = new Set(['attack', 'cantrip', 'focus']);

/** What follows from the kind of the spell and is not written in it (`SpellPF2e#prepareBaseData`). */
function settle(spell: Working, ritual: boolean): Working {
  if (ritual) {
    return {
      ...spell,
      damage: {},
      defenseSave: null,
      defensePassive: null,
      basicSave: false,
      traditions: [],
      traits: spell.traits.filter((trait) => !NOT_OF_RITUALS.has(trait)),
    };
  }
  const time = spell.time.trim();
  // Nobody has minutes for a spell in an encounter
  const isLong = time !== '' && time !== '2 to 2 rounds' && !isCastInActions(time);
  return {
    ...spell,
    defensePassive: spell.defensePassive ?? (spell.traits.includes('attack') ? 'ac' : null),
    traits:
      isLong && !spell.traits.includes('exploration')
        ? [...spell.traits, 'exploration'].sort()
        : spell.traits,
  };
}

/** `6d6` with two steps of `2d6` is `10d6`. */
function heightenFormula(formula: string, step: string, steps: number): string {
  const terms = parseDamageTerms(formula);
  const added = parseDamageTerms(step);
  if (!terms || !added) {
    return [formula, ...Array.from({ length: steps }, () => step)].join(' + ');
  }
  return formatTerms([...terms, ...Array.from({ length: steps }, () => added).flat()]);
}

function ritualOf(system: Raw): SpellRitual {
  const { primary, secondary, casters } = rec(system.ritual);
  return {
    primary: text(primary),
    secondary: text(secondary),
    casters: Math.max(0, Math.trunc(Number(casters ?? 0)) || 0),
  };
}

export function loadSpell(
  spell: SpellSource,
  options: {
    readonly rank?: number;
    readonly actorLevel?: number;
    readonly variantId?: string | null;
  } = {},
): LoadedSpell {
  const { system } = spell;
  const actorLevel = options.actorLevel ?? 1;
  const baseRank = spellBaseRank(spell);
  const auto = isCantripSpell(spell) || isFocusSpell(spell);
  const wanted = options.rank ?? (auto ? calculateAutoHeightenedRank(actorLevel) : baseRank);
  const castRank = Math.max(baseRank, Math.min(10, Math.trunc(wanted)));

  let loaded: Working = {
    target: text(system.target),
    range: text(system.range),
    time: text(system.time) || '2',
    cost: text(system.cost),
    requirements: text(system.requirements),
    duration: text(system.duration),
    sustained: system.sustained === true,
    area: Number(rec(system.area).value) > 0 ? (system.area as SpellArea) : null,
    traits: spellTraits(spell),
    traditions: (Array.isArray(system.traditions) ? system.traditions : []) as MagicTradition[],
    defenseSave: (system.defenseSave as SaveType | null | undefined) ?? null,
    basicSave: system.basicSave === true,
    defensePassive: (system.defensePassive as SpellPassiveDefense | null | undefined) ?? null,
    damage: { ...(rec(system.damage) as Record<string, SpellDamagePart>) },
    heightening: (system.heightening as SpellHeightening | null | undefined) ?? null,
  };
  const variant = spellVariants(spell).find((v) => v.id === options.variantId);
  if (variant) loaded = applyLayer(loaded, variant.system);

  const { heightening, area: baseArea } = loaded;
  if (heightening?.type === 'fixed') {
    const layers = Object.entries(heightening.levels ?? {})
      .filter(([rank]) => Number(rank) <= castRank)
      .sort(([a], [b]) => Number(a) - Number(b));
    for (const [, layer] of layers) loaded = applyLayer(loaded, layer);
  }
  const ritual = isRitual(spell);
  loaded = settle(loaded, ritual);
  const steps =
    heightening?.type === 'interval'
      ? Math.floor((castRank - baseRank) / Math.max(1, Math.trunc(heightening.interval)))
      : 0;
  const steady = heightening?.type === 'interval' && steps > 0 ? heightening : null;
  const area =
    steady?.area && loaded.area
      ? { ...loaded.area, value: loaded.area.value + steady.area * steps }
      : loaded.area;

  const known = (formula: string): string =>
    formula
      .replace(/@(?:item|spell)\.(?:rank|level)\b/g, String(castRank))
      .replace(/@actor\.level\b/g, String(actorLevel));
  const damage = Object.fromEntries(
    Object.entries(loaded.damage)
      .filter(([, part]) => part.formula?.trim())
      .map(([id, part]) => {
        const formula = known(part.formula);
        const step = steady?.damage?.[id]?.trim();
        return [
          id,
          { ...part, formula: step ? heightenFormula(formula, known(step), steps) : formula },
        ];
      }),
  );
  return {
    ...loaded,
    id: spell.id,
    name: variant?.name || spell.name,
    variantId: variant?.id ?? null,
    baseRank,
    castRank,
    area,
    baseArea,
    damage,
    ritual: ritual ? ritualOf(system) : null,
  };
}

/** Parts of a spell as the base of a damage formula. */
export function spellBaseDamage(spell: Pick<LoadedSpell, 'damage'>): BaseDamage[] {
  return Object.values(spell.damage).flatMap((part) => {
    const terms = parseDamageTerms(part.formula);
    return terms
      ? [
          {
            damageType: part.type,
            category: part.category ?? null,
            terms,
            materials: part.materials ?? [],
          },
        ]
      : [];
  });
}

/** A spell with a saving throw always harms, whatever else it does. */
export function spellDamageKinds(spell: Pick<LoadedSpell, 'damage' | 'defenseSave'>): DamageKind[] {
  const kinds = new Set<DamageKind>(
    Object.values(spell.damage).flatMap((part): readonly DamageKind[] => part.kinds ?? ['damage']),
  );
  if (kinds.size === 0 || spell.defenseSave) kinds.add('damage');
  return (['damage', 'healing'] as const).filter((kind) => kinds.has(kind));
}

/** Damage formula of the spell with types: `{10d6[fire],2d4[fire,persistent]}`; empty without damage. */
export function spellDamageFormula(spell: Pick<LoadedSpell, 'damage' | 'defenseSave'>): string {
  const base = spellBaseDamage(spell);
  return createDamageFormula({ base, kinds: spellDamageKinds(spell) })?.formula ?? '';
}
