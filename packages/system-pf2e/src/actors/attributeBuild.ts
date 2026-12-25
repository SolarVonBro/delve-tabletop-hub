import type { ItemDocument } from '@delve/shared';
import { ATTRIBUTE_ABBREVIATIONS, type AttributeSlug } from '../constants/index.js';
import type {
  AncestrySystemData,
  ApexData,
  AttributeSlot,
  BackgroundSystemData,
  CharacterSystemData,
  ClassSystemData,
} from '../schemas/index.js';

/**
 * Attributes of a character (`prepareBuildData` of `foundryvtt/pf2e`): the ancestry, the background
 * and the class hold the boosts the player chose on them, the character holds the free ones.
 */

export const BOOST_LEVELS = [1, 5, 10, 15, 20] as const;
export type BoostLevel = (typeof BOOST_LEVELS)[number];

export type Attributes = Record<AttributeSlug, number>;

/** An invested item that may raise an attribute. */
export interface ApexSource {
  readonly itemId: string;
  readonly attribute: AttributeSlug;
}

export interface AttributeBuild {
  /** The modifiers were typed in by hand. */
  readonly manual: boolean;
  readonly boosts: {
    readonly ancestry: readonly AttributeSlug[];
    readonly background: readonly AttributeSlug[];
    readonly class: AttributeSlug | null;
  } & Readonly<Record<BoostLevel, readonly AttributeSlug[]>>;
  readonly flaws: readonly AttributeSlug[];
  /** Free boosts that each level allows by now. */
  readonly allowed: Readonly<Record<BoostLevel, number>>;
  /** Modifiers with the halves of partial boosts. */
  readonly exact: Readonly<Attributes>;
  /** Attributes with a half of a boost waiting for the other half. */
  readonly partial: readonly AttributeSlug[];
  /**
   * The attribute raised by an apex item, or by Automatic Bonus Progression from level 17. Numbers
   * typed in by hand stay as they are.
   */
  readonly apex: AttributeSlug | null;
  /** The item that does it. */
  readonly apexItemId: string | null;
  /** Other invested items that could do it instead. */
  readonly apexOptions: readonly ApexSource[];
  /** Boosts the player has not used yet, wherever they are. */
  readonly unallocated: number;
}

const systemOf = <T>(item: ItemDocument | undefined): T | undefined =>
  item?.system as T | undefined;

/** How many free boosts of a level a character may use; the variant rule gives them one by one. */
export function allowedBoosts(tier: BoostLevel, level: number, gradual: boolean): number {
  if (tier === 1 || level >= tier) return 4;
  return gradual ? Math.max(0, 4 - (tier - level)) : 0;
}

/** What a slot gives: a choice that it no longer offers does not count, and the only option needs none. */
export function selectedOf(slot: AttributeSlot): AttributeSlug | null {
  if (slot.value.length === 1) return slot.value[0]!;
  return slot.selected && slot.value.includes(slot.selected) ? slot.selected : null;
}

const selections = (slots: readonly AttributeSlot[]): AttributeSlug[] =>
  slots.flatMap((slot) => selectedOf(slot) ?? []);

/** Attributes of an ancestry that the player has no say in. */
export const lockedOf = (slots: readonly AttributeSlot[]): AttributeSlug[] =>
  slots.flatMap((slot) => (slot.value.length === 1 ? slot.value : []));

/** The key attribute chosen on the class; the only option needs no choice. */
export function keyAttributeOf(
  cls: ItemDocument | undefined,
  options: readonly AttributeSlug[],
): AttributeSlug | null {
  if (options.length === 1) return options[0]!;
  const chosen = systemOf<ClassSystemData>(cls)?.keyAbility ?? null;
  return chosen && options.includes(chosen) ? chosen : null;
}

const zero = (): Attributes => ({ str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 });
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** From +4 on a boost is worth a half. */
export const boosted = (mod: number): number => mod + (mod >= 4 ? 0.5 : 1);

/** Items that count as apex items now: worn and invested, or simply held where nothing is invested. */
function apexSources(
  items: readonly ItemDocument[],
): (ApexSource & { readonly selected: boolean })[] {
  return items.flatMap((item) => {
    const s = item.system as {
      apex?: ApexData;
      invested?: boolean;
      equipped?: boolean;
      carryType?: string;
      traits?: { value?: readonly string[] };
    };
    if (!s.apex || s.carryType === 'dropped' || s.carryType === 'stowed') return [];
    const isInvested = s.traits?.value?.includes('invested') ? s.invested : s.equipped;
    return isInvested
      ? [{ itemId: item.id, attribute: s.apex.attribute, selected: s.apex.selected }]
      : [];
  });
}

export function buildAttributes(input: {
  readonly sys: CharacterSystemData;
  readonly items: readonly ItemDocument[];
  /** The classes that count, one or two. */
  readonly classes: readonly ItemDocument[];
  readonly keyOptions: readonly AttributeSlug[];
  readonly gradual: boolean;
  readonly automaticBonus: boolean;
}): { readonly abilities: Attributes; readonly build: AttributeBuild } {
  const { sys, items, classes, keyOptions, gradual, automaticBonus } = input;
  const { level } = sys.details;
  const { attributes } = sys.build;
  const ancestry = systemOf<AncestrySystemData>(items.find((it) => it.type === 'ancestry'));
  const background = systemOf<BackgroundSystemData>(items.find((it) => it.type === 'background'));

  const alternate = ancestry?.alternateAncestryBoosts ?? null;
  const voluntary = ancestry?.voluntary;
  const allowed = Object.fromEntries(
    BOOST_LEVELS.map((tier) => [tier, allowedBoosts(tier, level, gradual)]),
  ) as Record<BoostLevel, number>;
  const free = Object.fromEntries(
    BOOST_LEVELS.map((tier) => [tier, attributes.boosts[tier].slice(0, allowed[tier])]),
  ) as Record<BoostLevel, AttributeSlug[]>;
  const boosts: AttributeBuild['boosts'] = {
    ...free,
    ancestry: [
      ...(alternate ?? selections(ancestry?.boosts ?? [])),
      ...(voluntary?.legacy && voluntary.boost ? [voluntary.boost] : []),
    ],
    background: selections(background?.boosts ?? []),
    class: classes.length > 0 ? keyAttributeOf(classes[0], keyOptions) : null,
  };
  const flaws = [
    ...(alternate ? [] : selections(ancestry?.flaws ?? [])),
    ...(voluntary?.flaws ?? []),
  ];

  const sources = automaticBonus ? [] : apexSources(items);
  const chosen = sources.find((it) => it.selected) ?? sources[0] ?? null;
  const apex = automaticBonus
    ? level >= 17
      ? attributes.apex
      : null
    : (chosen?.attribute ?? null);

  const manual = sys.abilities !== null;
  const exact: Attributes = { ...zero(), ...sys.abilities };
  const partial: AttributeSlug[] = [];
  if (!manual) {
    const sections = [boosts.ancestry, boosts.background, boosts.class ? [boosts.class] : []];
    sections.push(...BOOST_LEVELS.map((tier) => free[tier]));
    sections.forEach((section, i) => {
      for (const attribute of section) exact[attribute] = boosted(exact[attribute]);
      if (i === 0) for (const attribute of flaws) exact[attribute] -= 1;
    });
    partial.push(...ATTRIBUTE_ABBREVIATIONS.filter((a) => !Number.isInteger(exact[a])));
    if (apex) exact[apex] = Math.max(exact[apex] + 1, 4);
  }
  const abilities = zero();
  for (const a of ATTRIBUTE_ABBREVIATIONS) {
    exact[a] = clamp(Number.isFinite(exact[a]) ? exact[a] : 0, -5, 10);
    abilities[a] = Math.trunc(exact[a]);
  }

  const open = (slots: readonly AttributeSlot[]): number =>
    slots.filter((slot) => slot.value.length > 0 && !selectedOf(slot)).length;
  const unallocated = manual
    ? 0
    : (alternate
        ? 2 - alternate.length
        : open(ancestry?.boosts ?? []) + open(ancestry?.flaws ?? [])) +
      (voluntary?.legacy && voluntary.flaws.length === 2 && !voluntary.boost ? 1 : 0) +
      open(background?.boosts ?? []) +
      (classes.length > 0 && keyOptions.length > 0 && !boosts.class ? 1 : 0) +
      BOOST_LEVELS.reduce((sum, tier) => sum + allowed[tier] - free[tier].length, 0) +
      (automaticBonus && level >= 17 && !attributes.apex ? 1 : 0);

  return {
    abilities,
    build: {
      manual,
      boosts,
      flaws,
      allowed,
      exact,
      partial,
      apex,
      apexItemId: chosen?.itemId ?? null,
      apexOptions: sources
        .filter((it) => it.attribute !== chosen?.attribute)
        .map(({ itemId, attribute }) => ({ itemId, attribute })),
      unallocated: Math.max(0, unallocated),
    },
  };
}
