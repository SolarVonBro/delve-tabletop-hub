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
import type { MeleeSystemData } from '../schemas/index.js';
import { preparePf2eItem } from './prepareItem.js';
import { alterItem } from './strikeRules.js';

/** Attacks of NPCs and hazards: `melee` items and `Strike` rules (`strikeFromMeleeItem`). */

export interface PreparedNpcStrike {
  readonly itemId: string;
  readonly slug: string;
  readonly name: string;
  /** Icon of an attack that a rule gives; it is not an item of the actor. */
  readonly img?: string;
  readonly weaponType: 'melee' | 'ranged';
  readonly attackModifier: number;
  readonly map: readonly [number, number, number];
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
function npcDamagePart(roll: MeleeSystemData['damageRolls'][number], delta: number): StrikeDamagePart {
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
    category: roll.category,
  };
}

const partFormula = ({ dice, die, modifier }: StrikeDamagePart): string =>
  formatTerms([
    { modifier: 0, dice: die ? { number: dice, faces: Number(die.slice(1)) } : null },
    { modifier, dice: null },
  ]);

const isRangedNpcAttack = (item: ItemDocument): boolean => {
  const { weaponType, traits } = item.system as unknown as MeleeSystemData;
  return weaponType === 'ranged' || traits.value.some((t) => t.toLowerCase().startsWith('range-'));
};

/** `item:*` options an NPC attack has besides the common ones (`melee/document.ts`). */
function npcItemOptions(item: ItemDocument): string[] {
  const { damageRolls } = item.system as unknown as MeleeSystemData;
  const isRanged = isRangedNpcAttack(item);
  const traits = (item.system as unknown as MeleeSystemData).traits.value;
  return [
    'item:equipped',
    isRanged ? 'item:ranged' : 'item:melee',
    ...(traits.some((t) => t.startsWith('thrown')) ? ['item:thrown'] : []),
    ...(damageRolls[0] ? [`item:damage:type:${damageRolls[0].damageType}`] : []),
  ];
}

const REACH_OF_SIZE: Readonly<Record<CreatureSize, number>> = {
  tiny: 0,
  sm: 5,
  med: 5,
  lg: 5,
  huge: 10,
  grg: 15,
};
/** Reach of an attack with the `reach` trait. */
const LONG_REACH_OF_SIZE: Readonly<Record<CreatureSize, number | null>> = {
  tiny: null,
  sm: 10,
  med: 10,
  lg: 15,
  huge: 20,
  grg: 25,
};

/** An attack of a `Strike` rule as an NPC attack (`WeaponPF2e#toNPCAttacks`). */
export function npcAttackOf(
  strike: SyntheticStrikeEntry,
  npc: {
    readonly abilities: Readonly<Record<string, number>>;
    readonly level: number;
    readonly baseLevel: number;
    readonly size: CreatureSize;
  },
): ItemDocument {
  const fixed = strike.attackModifierOverride;
  const isRanged = strike.range !== null;
  // Without a fixed modifier the numbers are those of a dangerous creature of this level
  const dice = fixed
    ? strike.damage.dice
    : Math.max(1, Math.min(4, Math.round((npc.baseLevel + 2) / 4)));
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
      bonus: fixed || Math.round(1.5 * npc.level + 7),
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

export interface NpcStrikeSetup {
  readonly synthetics: RuleElementSynthetics;
  readonly rollOptions: ReadonlySet<string>;
  readonly domainMap: ReadonlyMap<string, readonly Pf2eModifierInput[]>;
  /** What the elite and weak adjustments add to the first damage. */
  readonly damageDelta: number;
  readonly extraModifiers: readonly Pf2eModifierInput[];
}

export function prepareNpcStrike(
  source: ItemDocument,
  { synthetics, rollOptions, domainMap, damageDelta, extraModifiers }: NpcStrikeSetup,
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
  const itemOpts = new Set([
    ...rollOptions,
    ...buildRollOptions({ item: altered.item }),
    ...npcItemOptions(altered.item),
    ...aliases.map((id) => `item:id:${id}`),
    'action:strike',
    'self:action:slug:strike',
    ...traits,
  ]);
  const info = {
    category: category ?? (traits.includes('unarmed') ? 'unarmed' : null),
    group,
    baseType: baseItem,
    tags: itemTags(altered.item),
    isRanged,
    aliases,
  };
  // Elite and weak creatures: only the first damage of the attack changes
  const parts = ms.damageRolls.map((roll, i) => npcDamagePart(roll, i === 0 ? damageDelta : 0));
  const base = parts.find((part) => !part.category) ?? parts[0] ?? NO_DAMAGE;
  const weaponData = {
    level: 0,
    system: {
      level: { value: 0 },
      damage: { dice: base.dice, die: base.die, damageType: base.damageType },
      runes: { potency: 0, striking: 0, property: [] },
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
      group: group ?? null,
      base,
      persistent: null,
      secondary: parts.filter((part) => part !== base),
      splash: 0,
      ownDice: base.dice,
      strikingDice: 0,
      potency: 0,
      runes: [],
      materials: altered.materials,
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
    attackModifier: report.totalModifier,
    map: traits.includes('agile') ? [0, -4, -8] : [0, -5, -10],
    damageRolls: parts.map((part) => ({
      damage: part === base ? damage.formula : partFormula(part),
      damageType: part === base ? damage.damageType : part.damageType,
      category: part.category,
    })),
    damage,
    attackEffects: ms.attackEffects,
    materials: altered.materials,
    traits,
    inspector: report,
  };
}
