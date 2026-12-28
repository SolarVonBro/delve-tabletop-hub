import type { ItemDocument } from '@delve/shared';
import {
  slugifyPf2e,
  type CreatureSize,
  type DamageCategory,
  type DamageType,
} from '../constants/index.js';
import { combineTerms, formatTerms, parseDamageTerms } from '../damage/formula.js';
import {
  prepareStrikeDamage,
  type PreparedStrikeDamage,
  type StrikeDamagePart,
} from '../damage/strikeDamage.js';
import { damageTypeGroup } from '../damage/values.js';
import {
  applyModifierAdjustments,
  resolveDeferredValues,
  type DamageDieSize,
  type RuleElementSynthetics,
  type SyntheticStrikeEntry,
} from '../rules/elements/index.js';
import {
  buildRollOptions,
  getWeaponAttackDomains,
  getWeaponDamageDomains,
  inspectStatistic,
  itemTags,
  type Pf2eModifierInput,
  type RollInspectionReport,
} from '../rules/modifiers/index.js';
import type { MeleeSystemData, WeaponSystemData } from '../schemas/index.js';
import { preparePf2eItem, type PreparedItemDerived } from './prepareItem.js';
import { alterItem } from './strikeRules.js';

/** Attacks of NPCs and hazards: `melee` items and `Strike` rules (`strikeFromMeleeItem`). */

export interface PreparedNpcStrike {
  readonly itemId: string;
  readonly slug: string;
  readonly name: string;
  /** Icon of an attack that a rule gives; it is not an item of the actor. */
  readonly img?: string;
  readonly weaponType: 'melee' | 'ranged';
  /** Feet of a range increment, or the greatest range of an attack without increments. */
  readonly rangeIncrement: number | null;
  readonly rangeMax: number | null;
  readonly attackModifier: number;
  /** Penalties of the attacks of a turn; an attack without the penalty is made only once. */
  readonly map: readonly number[];
  /** The damage as the stat block tells it, with everything that changes it. */
  readonly damageRolls: ReadonlyArray<{
    readonly damage: string;
    readonly damageType: DamageType;
    readonly category: DamageCategory | null;
  }>;
  readonly damage: PreparedStrikeDamage;
  readonly attackEffects: readonly string[];
  /** Materials the attack counts as (`AdjustStrike`). */
  readonly materials: readonly string[];
  readonly traits: readonly string[];
  readonly inspector: RollInspectionReport;
}

const NO_DAMAGE: StrikeDamagePart = {
  dice: 0,
  die: null,
  modifier: 0,
  damageType: 'untyped',
  category: null,
};

/** `2d8+7` of an attack; a stat block has one kind of dice and one number (`npcDamageToWeaponDamage`). */
function npcDamagePart(
  roll: MeleeSystemData['damageRolls'][number],
  delta: number,
): StrikeDamagePart {
  const terms = combineTerms([
    ...(parseDamageTerms(roll.damage) ?? []),
    { modifier: delta, dice: null },
  ]);
  const dice = terms.find((term) => term.dice)?.dice;
  return {
    dice: dice?.number ?? 0,
    die: dice ? (`d${dice.faces}` as DamageDieSize) : null,
    modifier: terms.find((term) => !term.dice)?.modifier ?? 0,
    damageType: roll.damageType,
    category: roll.damageType === 'bleed' ? 'persistent' : roll.category,
  };
}

const partFormula = ({ dice, die, modifier }: StrikeDamagePart): string =>
  formatTerms([
    { modifier: 0, dice: die ? { number: dice, faces: Number(die.slice(1)) } : null },
    { modifier, dice: null },
  ]);

const feetOf = (traits: readonly string[], trait: RegExp): number | null =>
  Number(traits.map((slug) => trait.exec(slug)?.[1]).find(Boolean)) || null;

const isRangedNpcAttack = (item: ItemDocument): boolean => {
  const { weaponType, traits } = item.system as unknown as MeleeSystemData;
  // A thrown weapon has a range increment of its own, so its attack is a ranged one
  return weaponType === 'ranged' || traits.value.some((t) => /^(?:range|thrown)-/i.test(t));
};

/** `item:*` options an NPC attack has besides the common ones (`melee/document.ts`). */
function npcItemOptions(item: ItemDocument): string[] {
  const { damageRolls } = item.system as unknown as MeleeSystemData;
  const type = damageRolls[0]?.damageType;
  const category = type && damageTypeGroup(type);
  const isRanged = isRangedNpcAttack(item);
  const traits = (item.system as unknown as MeleeSystemData).traits.value;
  return [
    'item:equipped',
    isRanged ? 'item:ranged' : 'item:melee',
    ...(traits.some((t) => t.startsWith('thrown')) ? ['item:thrown'] : []),
    ...(type ? [`item:damage:type:${type}`] : []),
    ...(category ? [`item:damage:category:${category}`] : []),
  ];
}

export const REACH_OF_SIZE: Readonly<Record<CreatureSize, number>> = {
  tiny: 0,
  sm: 5,
  med: 5,
  lg: 5,
  huge: 10,
  grg: 15,
};
/** Reach of an attack with the `reach` trait. */
export const LONG_REACH_OF_SIZE: Readonly<Record<CreatureSize, number | null>> = {
  tiny: null,
  sm: 10,
  med: 10,
  lg: 15,
  huge: 20,
  grg: 25,
};

export interface NpcAttacker {
  readonly abilities: Readonly<Record<string, number>>;
  readonly level: number;
  readonly baseLevel: number;
  readonly size: CreatureSize;
}

/** Weapon dice of a dangerous creature of this level. */
export const npcAttackDice = (baseLevel: number): number =>
  Math.max(1, Math.min(4, Math.round((baseLevel + 2) / 4)));
export const npcAttackBonus = (level: number): number => Math.round(1.5 * level + 7);

/** An attack of a `Strike` rule as an NPC attack (`WeaponPF2e#toNPCAttacks`). */
export function npcAttackOf(strike: SyntheticStrikeEntry, npc: NpcAttacker): ItemDocument {
  const fixed = strike.attackModifierOverride;
  const isRanged = strike.range !== null;
  // Without a fixed modifier the numbers are those of a dangerous creature of this level
  const dice = fixed ? strike.damage.dice : npcAttackDice(npc.baseLevel);
  const ability = npc.abilities[isRanged && !strike.traits.includes('thrown') ? 'dex' : 'str'] ?? 0;
  const flat = fixed ? (strike.damage.modifier ?? 0) : ability + (npc.level > 1 ? dice : 0);
  const reach = REACH_OF_SIZE[npc.size];
  const longReach = LONG_REACH_OF_SIZE[npc.size];
  const traits = strike.traits.flatMap((t) =>
    t === 'reach'
      ? longReach
        ? [`reach-${longReach}`]
        : []
      : t === 'thrown' && strike.range
        ? [`thrown-${strike.range}`]
        : [t],
  );
  if (!isRanged && reach !== 5 && !traits.some((t) => t.startsWith('reach'))) {
    traits.push(`reach-${reach}`);
  }
  if (isRanged && !traits.some((t) => t.startsWith('thrown-'))) {
    traits.push(`range-increment-${strike.range}`);
  }
  return preparePf2eItem({
    id: `rule-strike-${strike.slug}`,
    type: 'melee',
    name: strike.label,
    img: strike.img ?? null,
    flags: {},
    ownership: {},
    items: [],
    system: {
      slug: strike.slug,
      weaponType: isRanged ? 'ranged' : 'melee',
      bonus: fixed || npcAttackBonus(npc.level),
      damageRolls: [
        {
          damage: `${dice}${strike.damage.die}${flat === 0 ? '' : flat > 0 ? ` + ${flat}` : ` - ${-flat}`}`,
          damageType: strike.damage.damageType,
        },
      ],
      traits: { value: traits, rarity: 'common' },
      category: strike.category,
      group: strike.group,
      baseItem: strike.baseType,
      otherTags: strike.otherTags,
      rangeIncrement: strike.range,
    },
  } as unknown as ItemDocument);
}

/** What an attack takes from the weapon it was made from (`MeleePF2e#syncWeaponFeatures`). */
function featuresOf(weapon: ItemDocument | undefined, synced: boolean) {
  if (!weapon) return null;
  const { category, group, baseItem, derived } = weapon.system as unknown as WeaponSystemData & {
    baseItem?: string | null;
    derived?: PreparedItemDerived;
  };
  const runes = synced ? derived?.weapon?.runes : undefined;
  return {
    category,
    group: group ?? undefined,
    baseItem,
    runes: runes?.activePropertyRunes ?? [],
    materials: runes?.materials ?? [],
  };
}

const NATURAL_WEAPONS: ReadonlySet<string> = new Set(['claw', 'fist', 'jaws']);

export interface NpcStrikeSetup {
  /** Items of the creature: an attack may be made from one of its weapons. */
  readonly items: readonly ItemDocument[];
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: ReadonlySet<string>;
  readonly domainMap: ReadonlyMap<string, readonly Pf2eModifierInput[]>;
  /** What the elite and weak adjustments add to the first damage. */
  readonly damageDelta: number;
  readonly extraModifiers: readonly Pf2eModifierInput[];
}

export function prepareNpcStrike(
  source: ItemDocument,
  { items, synthetics, rollOptions, domainMap, damageDelta, extraModifiers }: NpcStrikeSetup,
  rule?: SyntheticStrikeEntry,
): PreparedNpcStrike {
  const aliases = rule?.itemId ? [rule.itemId] : [];
  const { category, group, baseItem } = source.system as {
    category?: string;
    group?: string;
    baseItem?: string | null;
  };
  const altered = alterItem({
    item: source,
    synthetics,
    rollOptions,
    aliases,
    isStrike: true,
    extraItemOptions: npcItemOptions(source),
  });
  const ms = altered.item.system as unknown as MeleeSystemData;
  const slug = ms.slug || slugifyPf2e(source.name);
  const traits = ms.traits.value.map((t) => t.toLowerCase());
  const isRanged = isRangedNpcAttack(altered.item);
  const attackAttr = isRanged || traits.includes('finesse') ? 'dex' : 'str';
  const isUnarmed = traits.includes('unarmed');
  const weapon = featuresOf(
    items.find((it) => it.id === ms.linkedWeapon && it.type === 'weapon'),
    ms.syncWeaponFeatures !== false,
  );
  const runes = weapon?.runes ?? [];
  const materials = [...new Set([...(weapon?.materials ?? []), ...altered.materials])];
  const info = {
    category: category ?? (isUnarmed ? 'unarmed' : (weapon?.category ?? null)),
    group: group ?? (isUnarmed ? 'brawling' : weapon?.group),
    baseType: baseItem ?? (NATURAL_WEAPONS.has(slug) ? slug : weapon?.baseItem),
    tags: itemTags(altered.item),
    isRanged,
    aliases,
  };
  const rangeIncrement =
    feetOf(traits, /^(?:range-increment|thrown)-(\d+)$/) ?? (ms.rangeIncrement || null);
  const itemOpts = new Set([
    ...rollOptions,
    ...buildRollOptions({ item: altered.item }),
    ...npcItemOptions(altered.item),
    ...(info.category ? [`item:category:${info.category}`] : []),
    ...(info.group ? [`item:group:${info.group}`] : []),
    ...(info.baseType ? [`item:base:${info.baseType}`] : []),
    ...(rangeIncrement ? [`item:range-increment:${rangeIncrement}`] : []),
    ...aliases.map((id) => `item:id:${id}`),
    ...runes.map((rune) => `item:rune:property:${slugifyPf2e(rune)}`),
    'action:strike',
    'self:action:slug:strike',
    ...traits,
  ]);
  // Elite and weak creatures: only the first damage of the attack changes
  const parts = ms.damageRolls.map((roll, i) => npcDamagePart(roll, i === 0 ? damageDelta : 0));
  const base = parts.find((part) => !part.category) ?? parts[0] ?? NO_DAMAGE;
  const weaponData = {
    level: 0,
    system: {
      level: { value: 0 },
      damage: { dice: base.dice, die: base.die, damageType: base.damageType },
      runes: { potency: 0, striking: 0, property: runes },
      splashDamage: { value: 0 },
    },
    flags: { system: { attackItemBonus: 0 }, pf2e: { attackItemBonus: 0 } },
  };
  const modifiersOf = (selector: string, domains: readonly string[]): Pf2eModifierInput[] =>
    applyModifierAdjustments(
      selector,
      resolveDeferredValues(
        domains.flatMap((domain) => domainMap.get(domain) ?? []),
        { weapon: weaponData },
      ),
      synthetics.modifierAdjustments,
      itemOpts,
      domains,
    );

  const attackDomains = getWeaponAttackDomains(source.id, slug, attackAttr, info);
  const report = inspectStatistic(
    'strike-attack-roll',
    source.name,
    [
      {
        slug: `npc-strike-${source.id}`,
        label: source.name,
        type: 'untyped',
        modifier: ms.bonus,
        stackable: true,
      },
      ...extraModifiers,
      ...modifiersOf('strike-attack-roll', attackDomains),
    ],
    itemOpts,
    { selectorOptions: { extraDomains: attackDomains, attribute: attackAttr } },
  );

  const damageDomains = getWeaponDamageDomains(source.id, slug, isRanged ? undefined : 'str', info);
  const damage = prepareStrikeDamage(
    {
      itemId: source.id,
      isNpc: true,
      isRanged,
      traits,
      group: info.group ?? null,
      base,
      persistent: null,
      secondary: parts.filter((part) => part !== base),
      splash: 0,
      ownDice: base.dice,
      strikingDice: 0,
      potency: 0,
      runes,
      materials,
      attribute: null,
      bonuses: damageDomains.flatMap((domain) => domainMap.get(domain) ?? []),
      domains: damageDomains,
      options: [...itemOpts],
      weapon: weaponData,
      dieUpgraded: false,
    },
    synthetics,
    itemOpts,
  );

  return {
    itemId: source.id,
    slug,
    name: source.name,
    img: rule ? (source.img ?? undefined) : undefined,
    weaponType: isRanged ? 'ranged' : 'melee',
    rangeIncrement,
    rangeMax: feetOf(traits, /^range-(\d+)$/) ?? (ms.rangeMax || null),
    attackModifier: report.totalModifier,
    map: ms.subjectToMAP === false ? [0] : traits.includes('agile') ? [0, -4, -8] : [0, -5, -10],
    damageRolls: parts.map((part) => ({
      damage: part === base ? damage.formula : partFormula(part),
      damageType: part === base ? damage.damageType : part.damageType,
      category: part.category,
    })),
    damage,
    attackEffects: ms.attackEffects,
    materials,
    traits,
    inspector: report,
  };
}
