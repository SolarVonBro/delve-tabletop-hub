import {
  boosted,
  lockedOf,
  selectedOf,
  type AttributeBuild,
  type BoostLevel,
} from '../../actors/attributeBuild.js';
import { ATTRIBUTE_ABBREVIATIONS, type AttributeSlug } from '../../constants/index.js';
import type {
  AncestrySystemData,
  AttributeSlot,
  BackgroundSystemData,
} from '../../schemas/index.js';

/** Rows of the attribute builder window and what a click in them changes (`AttributeBuilder` of `foundryvtt/pf2e`). */

const MAX_ALTERNATE_BOOSTS = 2;
const MAX_LEGACY_FLAWS = 2;

export interface BuilderButton {
  readonly selected: boolean;
  readonly disabled: boolean;
  /** The only option: nothing to choose. */
  readonly locked?: boolean;
  /** Half of a boost: the modifier is above +4. */
  readonly partial?: boolean;
}

type Buttons = Readonly<Record<AttributeSlug, BuilderButton>>;
type OptionalButtons = Readonly<Record<AttributeSlug, BuilderButton | null>>;

export interface BuilderRow {
  readonly remaining: number;
  readonly boosts: Buttons;
}

const byAttribute = <T>(make: (attribute: AttributeSlug) => T): Record<AttributeSlug, T> =>
  Object.fromEntries(ATTRIBUTE_ABBREVIATIONS.map((a) => [a, make(a)])) as Record<AttributeSlug, T>;

const count = (list: readonly AttributeSlug[], attribute: AttributeSlug): number =>
  list.filter((a) => a === attribute).length;

/** Slots without options give nothing. */
const real = (slots: readonly AttributeSlot[]): AttributeSlot[] =>
  slots.filter((slot) => slot.value.length > 0);

const openOf = (slots: readonly AttributeSlot[]): AttributeSlot[] =>
  real(slots).filter((slot) => !selectedOf(slot));

const chosenOf = (slots: readonly AttributeSlot[]): AttributeSlug[] =>
  slots.flatMap((slot) => selectedOf(slot) ?? []);

/** The ancestry gives an attribute one boost at most, unless a flaw takes it back. */
const isRaised = (build: AttributeBuild, attribute: AttributeSlug): boolean =>
  count(build.boosts.ancestry, attribute) > count(build.flaws, attribute);

export interface AncestryRow extends BuilderRow {
  readonly alternate: boolean;
  readonly flaws: OptionalButtons;
}

export function ancestryRow(sys: AncestrySystemData, build: AttributeBuild): AncestryRow {
  const alternate = sys.alternateAncestryBoosts;
  // Two free boosts replace the flaws too
  const flawSlots = alternate ? [] : sys.flaws;
  const chosen = alternate ?? chosenOf(sys.boosts);
  const flaws = chosenOf(flawSlots);
  const boostsLeft = alternate
    ? MAX_ALTERNATE_BOOSTS - alternate.length
    : openOf(sys.boosts).length;
  const flawsLeft = openOf(flawSlots).length;
  const locked = alternate ? [] : lockedOf(sys.boosts);
  const lockedFlaws = lockedOf(flawSlots);
  const offered = alternate ? ATTRIBUTE_ABBREVIATIONS : openOf(sys.boosts).flatMap((s) => s.value);
  const offeredFlaws = openOf(flawSlots).flatMap((s) => s.value);
  return {
    alternate: alternate !== null,
    remaining: Math.max(0, boostsLeft) + flawsLeft,
    boosts: byAttribute((a) => {
      const selected = chosen.includes(a);
      return {
        selected,
        locked: locked.includes(a),
        disabled: !selected && (boostsLeft <= 0 || isRaised(build, a) || !offered.includes(a)),
      };
    }),
    flaws: byAttribute((a) => {
      const selected = flaws.includes(a);
      if (!selected && flawsLeft === 0) return null;
      return {
        selected,
        locked: lockedFlaws.includes(a),
        disabled: !selected && !offeredFlaws.includes(a),
      };
    }),
  };
}

export interface VoluntaryRow {
  readonly legacy: boolean;
  readonly remaining: number;
  readonly flaws: Buttons;
  /** By the old rule a flaw may fall twice on an attribute that the ancestry raises. */
  readonly secondFlaws: OptionalButtons;
  readonly boosts: OptionalButtons;
}

export function voluntaryRow(sys: AncestrySystemData, build: AttributeBuild): VoluntaryRow {
  const { legacy, flaws, boost } = sys.voluntary;
  const complete = legacy && flaws.length >= MAX_LEGACY_FLAWS;
  const locked = sys.alternateAncestryBoosts ? [] : lockedOf(sys.boosts);
  return {
    legacy,
    remaining: legacy && !boost ? 1 : 0,
    flaws: byAttribute((a) => {
      const selected = flaws.includes(a);
      return { selected, disabled: !selected && complete };
    }),
    secondFlaws: byAttribute((a) => {
      if (!legacy || !locked.includes(a)) return null;
      const taken = count(flaws, a);
      return { selected: taken > 1, disabled: taken === 0 || (taken < 2 && complete) };
    }),
    boosts: byAttribute((a) => {
      if (!legacy) return null;
      const selected = boost === a;
      return {
        selected,
        disabled: !selected && (!complete || boost !== null || isRaised(build, a)),
      };
    }),
  };
}

export function backgroundRow(sys: BackgroundSystemData): BuilderRow {
  const chosen = chosenOf(sys.boosts);
  const open = openOf(sys.boosts);
  // The boost with a condition comes first, or the free one could take its only options
  const restricted = open
    .filter((slot) => slot.value.length < ATTRIBUTE_ABBREVIATIONS.length)
    .flatMap((slot) => slot.value);
  const locked = lockedOf(sys.boosts);
  return {
    remaining: open.length,
    boosts: byAttribute((a) => {
      const selected = chosen.includes(a);
      return {
        selected,
        locked: locked.includes(a),
        disabled:
          !selected && (open.length === 0 || (restricted.length > 0 && !restricted.includes(a))),
      };
    }),
  };
}

export interface LevelRow extends BuilderRow {
  readonly level: number;
  /** With gradual boosts the row is open from this level on. */
  readonly from: number;
  readonly eligible: boolean;
}

/** Modifiers with the boosts up to a level: a half shows a boost that waits for its other half. */
function exactAt(build: AttributeBuild, tier: BoostLevel): Record<AttributeSlug, number> {
  const exact = byAttribute(() => 0);
  const { boosts } = build;
  for (const a of boosts.ancestry) exact[a] = boosted(exact[a]);
  for (const a of build.flaws) exact[a] -= 1;
  for (const a of [...boosts.background, ...(boosts.class ? [boosts.class] : [])]) {
    exact[a] = boosted(exact[a]);
  }
  for (const level of [1, 5, 10, 15, 20] as const) {
    if (level <= tier) for (const a of boosts[level]) exact[a] = boosted(exact[a]);
  }
  return exact;
}

export function levelRow(build: AttributeBuild, level: BoostLevel, gradual: boolean): LevelRow {
  const chosen = build.boosts[level];
  const allowed = build.allowed[level];
  const remaining = Math.max(0, allowed - chosen.length);
  const exact = exactAt(build, level);
  return {
    level,
    from: gradual ? Math.max(1, level - 3) : level,
    eligible: allowed > 0,
    remaining,
    boosts: byAttribute((a) => {
      const selected = chosen.includes(a);
      return {
        selected,
        partial: selected && !build.manual && !Number.isInteger(exact[a]),
        disabled: !selected && remaining === 0,
      };
    }),
  };
}

/** Automatic Bonus Progression raises one attribute at level 17 in place of an apex item. */
export function apexRow(build: AttributeBuild, level: number): LevelRow {
  const eligible = level >= 17;
  const chosen = eligible ? build.apex : null;
  return {
    level: 17,
    from: 17,
    eligible,
    remaining: eligible && !chosen ? 1 : 0,
    boosts: byAttribute((a) => ({
      selected: chosen === a,
      disabled: chosen !== a && (!eligible || chosen !== null),
    })),
  };
}

// ---------------------------------------------------------------------------
// What a click changes
// ---------------------------------------------------------------------------

/** Clears the choice of an attribute, or puts it into the narrowest open slot that offers it. */
export function toggleSlot(
  slots: readonly AttributeSlot[],
  attribute: AttributeSlug,
): AttributeSlot[] {
  const taken = slots.findIndex((slot) => slot.value.length > 1 && selectedOf(slot) === attribute);
  const target =
    taken >= 0
      ? slots[taken]
      : openOf(slots)
          .filter((slot) => slot.value.includes(attribute))
          .sort((a, b) => a.value.length - b.value.length)[0];
  if (!target) return [...slots];
  return slots.map((slot) =>
    slot === target ? { ...slot, selected: taken >= 0 ? null : attribute } : slot,
  );
}

const toggled = (
  list: readonly AttributeSlug[],
  attribute: AttributeSlug,
  max: number,
): AttributeSlug[] =>
  list.includes(attribute)
    ? list.filter((a) => a !== attribute)
    : [...list, attribute].slice(0, Math.max(0, max));

export function toggleAncestryBoost(
  sys: AncestrySystemData,
  attribute: AttributeSlug,
): Partial<AncestrySystemData> {
  const alternate = sys.alternateAncestryBoosts;
  return alternate
    ? { alternateAncestryBoosts: toggled(alternate, attribute, MAX_ALTERNATE_BOOSTS) }
    : { boosts: toggleSlot(sys.boosts, attribute) };
}

/** The two rules count the flaws differently, so the boost for them is chosen anew. */
export function toggleLegacyFlaws(sys: AncestrySystemData): Partial<AncestrySystemData> {
  const { legacy, flaws } = sys.voluntary;
  return {
    voluntary: {
      legacy: !legacy,
      boost: null,
      flaws: legacy ? [...new Set(flaws)] : flaws.slice(0, MAX_LEGACY_FLAWS),
    },
  };
}

export function toggleVoluntary(
  sys: AncestrySystemData,
  attribute: AttributeSlug,
  what: 'flaw' | 'secondFlaw' | 'boost',
): Partial<AncestrySystemData> {
  const { voluntary } = sys;
  const { legacy, flaws, boost } = voluntary;
  if (what === 'boost') {
    return { voluntary: { ...voluntary, boost: boost === attribute ? null : attribute } };
  }
  const max = legacy ? MAX_LEGACY_FLAWS : ATTRIBUTE_ABBREVIATIONS.length;
  const taken = count(flaws, attribute);
  let next = flaws;
  if (what === 'secondFlaw') {
    if (taken >= 2) next = [...flaws.filter((a) => a !== attribute), attribute];
    else if (taken === 1 && flaws.length < max) next = [...flaws, attribute];
  } else if (taken > 0) {
    next = flaws.filter((a) => a !== attribute);
  } else if (flaws.length < max) {
    next = [...flaws, attribute];
  }
  // Without both flaws there is nothing to be paid for
  const paid = next.length >= MAX_LEGACY_FLAWS;
  return { voluntary: { ...voluntary, flaws: next, boost: paid ? boost : null } };
}

export const toggleLevelBoost = (
  chosen: readonly AttributeSlug[],
  attribute: AttributeSlug,
  allowed: number,
): AttributeSlug[] => toggled(chosen, attribute, allowed);
