import type { ItemDocument } from '@delve/shared';
import { STRIKING_RUNES } from '../inventory/index.js';
import {
  resolveRuleNumber,
  stepDamageDie,
  type BaseSpeedEntry,
  type DamageDieSize,
  type RuleChangeMode,
  type RuleElementSynthetics,
  type SyntheticStrikeEntry,
} from '../rules/elements/index.js';
import { buildRollOptions, evaluatePredicate } from '../rules/modifiers/index.js';
import type { SpeedType } from '../constants/index.js';
import { preparePf2eItem } from './prepareItem.js';

/**
 * Rules that change items while an actor is prepared: `ItemAlteration`, `AdjustStrike` and `Strike`
 * of `foundryvtt/pf2e` (`rule-element/item-alteration/handlers.ts`, `adjust-strike.ts`, `strike.ts`).
 */

type Raw = Record<string, unknown>;

/** Ids the rules data uses for the built-in unarmed attacks. */
export const UNARMED_ALIASES: readonly string[] = ['xxxxxxFISTxxxxxx', 'xxPF2ExUNARMEDxx'];

const rec = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

function changed(mode: RuleChangeMode, current: number, change: number): number {
  switch (mode) {
    case 'add':
      return current + change;
    case 'subtract':
    case 'remove':
      return current - change;
    case 'multiply':
      return Math.trunc(current * change);
    case 'upgrade':
      return Math.max(current, change);
    case 'downgrade':
      return Math.min(current, change);
    case 'override':
      return change;
  }
}

const ANNOTATED = /^(.+)-(d?)(\d+)$/;

/** `addOrUpgradeTrait`: `deadly-d10` replaces `deadly-d8`, a weaker one changes nothing. */
export function addOrUpgradeTrait(traits: readonly string[], added: string): string[] {
  if (traits.includes(added)) return [...traits];
  const next = ANNOTATED.exec(added);
  if (!next || added.startsWith('versatile-')) return [...traits, added];
  const index = traits.findIndex((t) => {
    const own = ANNOTATED.exec(t);
    return t === next[1] || (own !== null && own[1] === next[1] && own[2] === next[2]);
  });
  if (index < 0) return [...traits, added];
  const own = ANNOTATED.exec(traits[index]!);
  if (own && Number(own[3]) >= Number(next[3])) return [...traits];
  return traits.map((t, i) => (i === index ? added : t));
}

const upgradeDieTrait = (trait: string, steps: number): string =>
  trait.replace(/d\d+$/, (die) => stepDamageDie(die as DamageDieSize, steps));

/** One step up for the die of the `fatal` trait (`double-barrel`). */
export const upgradeFatalTrait = (traits: readonly string[]): string[] =>
  traits.map((t) => (/^fatal-d\d+$/.test(t) ? upgradeDieTrait(t, 1) : t));

/** Numeric properties and where they are stored. */
const NUMBER_PATHS: Readonly<Record<string, readonly [string, string?]>> = {
  'ac-bonus': ['acBonus'],
  'check-penalty': ['checkPenalty'],
  'speed-penalty': ['speedPenalty'],
  'dex-cap': ['dexCap'],
  strength: ['strength'],
  hardness: ['hardness'],
  'hp-max': ['hp', 'max'],
  'range-increment': ['range'],
};

interface AlteredItem {
  readonly item: ItemDocument;
  /** The damage die already went up; it does so only once. */
  readonly dieUpgraded: boolean;
  /** Material effects of the attack (`AdjustStrike` with `materials`). */
  readonly materials: readonly string[];
}

export interface AlterationInput {
  readonly item: ItemDocument;
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: ReadonlySet<string>;
  /** Further ids by which rules may name the item. */
  readonly aliases?: readonly string[];
  /** The item is an attack: `AdjustStrike` applies as well. */
  readonly isStrike?: boolean;
  readonly extraItemOptions?: readonly string[];
}

function alterSystem(
  system: Raw,
  itemType: string,
  property: string,
  mode: RuleChangeMode,
  value: unknown,
  state: { dieUpgraded: boolean },
): Raw | null {
  const traits = rec(system.traits);
  const damage = rec(system.damage);
  const runes = rec(system.runes);
  const removes = mode === 'remove' || mode === 'subtract';

  switch (property) {
    case 'traits': {
      if (typeof value !== 'string' || !value) return null;
      const list = strings(traits.value);
      const next = removes ? list.filter((t) => t !== value) : addOrUpgradeTrait(list, value);
      return {
        ...system,
        traits: { ...traits, value: next },
        // A melee weapon that can be thrown stays a melee weapon
        ...(itemType === 'weapon' && !removes && /^thrown-\d+$/.test(value) ? { range: null } : {}),
      };
    }
    case 'other-tags': {
      if (typeof value !== 'string' || !value) return null;
      const list = strings(system.otherTags).filter((t) => t !== value);
      return { ...system, otherTags: removes ? list : [...list, value] };
    }
    case 'damage-dice-faces': {
      const die = damage.die as DamageDieSize | undefined;
      if (itemType !== 'weapon' || !die) return null;
      let next = die;
      if (mode === 'upgrade') {
        if (state.dieUpgraded) return null;
        next = stepDamageDie(die, 1);
        state.dieUpgraded = true;
      } else if (mode === 'downgrade') next = stepDamageDie(die, -1);
      else if (mode === 'override' && [4, 6, 8, 10, 12].includes(Number(value))) {
        next = `d${Number(value)}` as DamageDieSize;
        if (Number(value) > Number(die.slice(1))) state.dieUpgraded = true;
      } else return null;
      const twoHand = (t: string): string => {
        if (!/^two-hand-d\d+$/.test(t)) return t;
        if (mode !== 'override') return upgradeDieTrait(t, mode === 'upgrade' ? 1 : -1);
        const faces = Number(t.slice('two-hand-d'.length));
        return faces > Number(next.slice(1)) ? t : `two-hand-${stepDamageDie(next, 1)}`;
      };
      return {
        ...system,
        damage: { ...damage, die: next },
        traits: { ...traits, value: strings(traits.value).map(twoHand) },
      };
    }
    case 'damage-dice-number': {
      if (itemType !== 'weapon' || !Number.isFinite(Number(value))) return null;
      const dice = changed(mode, Number(damage.dice) || 1, Number(value));
      return { ...system, damage: { ...damage, dice: Math.max(1, Math.min(12, dice)) } };
    }
    case 'damage-type': {
      if (typeof value !== 'string' || !value) return null;
      if (itemType === 'weapon') return { ...system, damage: { ...damage, damageType: value } };
      return null;
    }
    case 'runes-potency': {
      const potency = changed(mode, Number(runes.potency) || 0, Number(value) || 0);
      return { ...system, runes: { ...runes, potency: Math.max(0, Math.min(4, potency)) } };
    }
    case 'runes-striking': {
      const rank = STRIKING_RUNES.indexOf((runes.striking ?? '') as (typeof STRIKING_RUNES)[number]);
      const next = changed(mode, Math.max(0, rank), Number(value) || 0);
      return {
        ...system,
        runes: { ...runes, striking: STRIKING_RUNES[Math.max(0, Math.min(3, next))] },
      };
    }
    case 'material-type':
      return typeof value === 'string'
        ? { ...system, material: { grade: null, ...rec(system.material), type: value } }
        : null;
    case 'category':
    case 'group':
      return typeof value === 'string' ? { ...system, [property]: value } : null;
    case 'bulk':
      return typeof value === 'number' ? { ...system, bulk: value } : null;
    default: {
      const path = NUMBER_PATHS[property];
      const change = Number(value);
      if (!path || !Number.isFinite(change)) return null;
      const [key, inner] = path;
      const holder = inner ? rec(system[key]) : system;
      const own = holder[inner ?? key];
      if (typeof own !== 'number') return null;
      const next = changed(mode, own, change);
      return inner
        ? { ...system, [key]: { ...holder, [inner]: next } }
        : { ...system, [key]: next };
    }
  }
}

/** Applies the rules of the actor to one of its items and derives the item again. */
export function alterItem(input: AlterationInput): AlteredItem {
  const { item, synthetics, rollOptions } = input;
  const ids = [item.id, ...(input.aliases ?? [])];
  const alterations = synthetics.itemAlterations.filter((a) =>
    a.itemId === undefined ? a.itemType === item.type : ids.includes(a.itemId),
  );
  const adjustments = input.isStrike ? synthetics.strikeAdjustments : [];
  if (alterations.length === 0 && adjustments.length === 0) {
    return { item, dieUpgraded: false, materials: [] };
  }

  const state = { dieUpgraded: false };
  const granted: string[] = [];
  const materials = new Set<string>();
  const { derived: _derived, ...source } = item.system as Raw;
  let system: Raw = source;
  let touched = false;
  let options: Set<string> | null = null;
  const passes = (...predicates: (typeof adjustments)[number]['predicate'][]): boolean => {
    if (predicates.every((p) => p.length === 0)) return true;
    if (!options) {
      options = new Set([
        ...rollOptions,
        ...buildRollOptions({ item: { ...item, system } }),
        ...ids.map((id) => `item:id:${id}`),
        ...(input.extraItemOptions ?? []),
      ]);
    }
    const known = options;
    return predicates.every((p) => evaluatePredicate(p, known));
  };
  const apply = (next: Raw | null): void => {
    if (!next) return;
    system = next;
    touched = true;
    options = null;
  };

  for (const a of alterations) {
    if (passes(a.predicate)) {
      apply(alterSystem(system, item.type, a.property, a.mode, a.value, state));
    }
  }
  for (const a of adjustments) {
    if (!passes(a.predicate, a.definition)) continue;
    const removes = a.mode === 'remove' || a.mode === 'subtract';
    switch (a.property) {
      case 'traits':
      case 'weapon-traits':
        apply(
          alterSystem(system, item.type, 'traits', a.mode, String(a.value).toLowerCase(), state),
        );
        break;
      case 'range-increment':
        apply(alterSystem(system, item.type, 'range-increment', a.mode, a.value, state));
        break;
      case 'damage-die':
        apply(alterSystem(system, item.type, 'damage-dice-faces', a.mode, a.value, state));
        break;
      case 'property-runes': {
        // The rules data writes rune names both ways: `greater-flaming`, `greaterFlaming`
        const rune = String(a.value).replace(/-+([a-z0-9])/g, (_, ch: string) => ch.toUpperCase());
        const runes = rec(system.runes);
        const own = strings(runes.property);
        if (!removes) {
          granted.push(rune);
          touched = true;
        } else {
          const at = granted.indexOf(rune);
          if (at >= 0) granted.splice(at, 1);
          else apply({ ...system, runes: { ...runes, property: own.filter((r) => r !== rune) } });
        }
        break;
      }
      case 'materials':
        if (removes) materials.delete(String(a.value));
        else materials.add(String(a.value));
        break;
    }
  }
  return {
    item: touched ? preparePf2eItem({ ...item, system }, null, granted) : item,
    dieUpgraded: state.dieUpgraded,
    materials: [...materials],
  };
}

/** The attack of a `Strike` rule as the weapon it stands for. */
export function strikeWeapon(
  strike: SyntheticStrikeEntry,
  unarmedRunes: object | null,
  id = `rule-strike-${strike.slug}`,
): ItemDocument {
  return preparePf2eItem({
    id,
    type: 'weapon',
    name: strike.label,
    img: strike.img ?? null,
    flags: {},
    ownership: {},
    items: [],
    system: {
      slug: strike.slug,
      category: strike.category,
      group: strike.group,
      baseItem: strike.baseType,
      damage: {
        dice: strike.damage.dice,
        die: strike.damage.die,
        damageType: strike.damage.damageType,
        bonus: strike.damage.modifier ?? 0,
      },
      range: strike.range,
      hands: strike.handsHeld === 2 ? '2' : '1',
      traits: { value: strike.traits, rarity: 'common' },
      otherTags: strike.otherTags,
      equipped: true,
      carryType: 'held',
      ...(strike.category === 'unarmed' && unarmedRunes ? { runes: unarmedRunes } : {}),
    },
  } as unknown as ItemDocument);
}

/**
 * The base Speed of one type after `BaseSpeed` rules. A rule with `force` wins over the own Speed,
 * otherwise the highest value counts. `fromLand` tells that the value was computed from the final
 * land Speed, which already contains the modifiers for all Speeds.
 */
export function selectBaseSpeed(
  type: SpeedType,
  own: number,
  rules: readonly BaseSpeedEntry[],
  landSpeed: number,
): { readonly value: number; readonly fromLand: boolean } {
  const candidates = rules
    .filter((r) => r.type === type)
    .map((r) => {
      const extraData = {
        ...r.context.extraData,
        actor: {
          ...rec(r.context.extraData?.actor),
          movement: { speeds: { land: { value: landSpeed } } },
          attributes: {
            ...rec(rec(r.context.extraData?.actor).attributes),
            speed: { value: landSpeed, total: landSpeed },
          },
        },
      };
      return {
        value: Math.trunc(resolveRuleNumber(r.value, { ...r.context, extraData })),
        force: r.force,
        fromLand:
          type !== 'land' &&
          typeof r.value === 'string' &&
          /speeds\.land|attributes\.speed/.test(r.value),
      };
    })
    .filter((c) => c.value > 0 || (c.force && c.value === 0));
  const forced = candidates.filter((c) => c.force);
  const pool = forced.length > 0 ? forced : [{ value: own, fromLand: false }, ...candidates];
  return pool.reduce((best, c) => (c.value > best.value ? c : best));
}
