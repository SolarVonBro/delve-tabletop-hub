import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CharacterDerivedData, NpcDerivedData } from '../actors/index.js';
import { sanctifiedBy } from '../actors/sanctification.js';
import { ATTRIBUTE_LABELS, type AttributeSlug } from '../constants/index.js';
import {
  adjustDamage,
  alterBase,
  applyDamageRules,
  type DamageParts,
  type DamageRules,
} from '../damage/damageRules.js';
import { combineTerms, parseDamageTerms, type BaseDamage } from '../damage/formula.js';
import { damageTypeGroup } from '../damage/values.js';
import { resolveDeferredValues } from '../rules/elements/index.js';
import type { Pf2eModifierInput } from '../rules/modifiers/index.js';
import { findSpell } from './embeddedSpell.js';
import { itemCastingById } from './itemCasting.js';
import { isCantripSpell, loadSpell, spellDamageKinds, type LoadedSpell } from './spellData.js';

/** Damage of a cast spell (`SpellPF2e#getDamage`). */

export interface SpellCast {
  readonly item: ItemDocument;
  readonly spell: LoadedSpell;
  readonly tradition: string | null;
  readonly attribute: AttributeSlug;
  readonly isAttack: boolean;
  readonly isMelee: boolean;
  /** Traits of the spell and the tradition it is cast with. */
  readonly traits: readonly string[];
  /** What the spell itself tells the predicates of rules. */
  readonly itemOptions: readonly string[];
  readonly domains: readonly string[];
}

type Derived = Partial<CharacterDerivedData & NpcDerivedData>;
const derivedOf = (actor: ActorDocument): Derived => (actor.system.derived ?? {}) as Derived;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const isAttribute = (value: unknown): value is AttributeSlug =>
  typeof value === 'string' && value in ATTRIBUTE_LABELS;

const levelOf = (actor: ActorDocument): number => {
  const { level, effectiveLevel } = derivedOf(actor);
  return level ?? effectiveLevel ?? 1;
};

/** Null for a spell the creature does not have. `held`: the spell of a scroll that is used up. */
export function spellCast(
  actor: ActorDocument,
  ref: {
    readonly item: string;
    readonly entry?: string;
    readonly rank?: number;
    readonly variant?: string;
  },
  held?: ItemDocument | null,
): SpellCast | null {
  const own = held?.type === 'spell' ? held : findSpell(actor.items, ref.item);
  if (!own) return null;
  const item = sanctifiedBy(own, actor);
  const entry = actor.items.find(
    (it) => it.type === 'spellcastingEntry' && it.id === (ref.entry || item.system.entryId),
  );
  const { system } = entry ?? {
    system: { ...itemCastingById(actor, ref.entry) } as Record<string, unknown>,
  };
  const tradition = text(system.tradition) || null;
  const spell = loadSpell(item, {
    rank: ref.rank,
    actorLevel: levelOf(actor),
    variantId: ref.variant ?? null,
  });
  const isAttack = spell.traits.includes('attack');
  const isMelee = /^(?:touch|касание)/i.test(spell.range.trim());
  const isRanged = /\d/.test(spell.range);
  const kinds = spellDamageKinds(spell);
  const traits = [...new Set([...spell.traits, ...(tradition ? [tradition] : [])])].sort();
  const slots = ['prepared', 'spontaneous', 'flexible'].includes(text(system.preparedType));
  const parts = Object.values(spell.damage);
  const slug = text(item.system.slug);
  const damaging = kinds.includes('damage');

  return {
    item,
    spell,
    tradition,
    attribute: isAttribute(system.attribute) ? system.attribute : 'cha',
    isAttack,
    isMelee,
    traits,
    itemOptions: [
      'magical',
      'item:magical',
      'item:type:spell',
      `item:id:${item.id}`,
      ...(slug ? [`item:slug:${slug}`, `item:${slug}`] : []),
      `item:rank:${spell.castRank}`,
      `item:level:${spell.castRank}`,
      ...traits.map((trait) => `item:trait:${trait}`),
      ...(slots && !isCantripSpell(item) ? ['item:spell-slot'] : []),
      ...(isMelee ? ['item:melee'] : isRanged ? ['item:ranged'] : []),
      ...(spell.duration ? [] : ['item:duration:0']),
      ...(isAtWill(item) ? [] : ['item:frequency:limited']),
      ...(system.preparedType === 'spontaneous' && item.system.signature === true
        ? ['item:signature']
        : []),
      ...parts.flatMap(({ type, category }) => {
        const group = damageTypeGroup(type);
        return [
          `item:damage:${type}`,
          `item:damage:type:${type}`,
          ...(group ? [`item:damage:category:${group}`] : []),
          ...(category === 'persistent' ? [`item:damage:persistent:${type}`] : []),
        ];
      }),
      ...(spell.area
        ? [
            'item:area',
            `item:area:type:${spell.area.type}`,
            `item:area:size:${spell.area.value}`,
            'area-effect',
          ]
        : []),
      ...(damaging ? ['damaging-effect', ...(spell.area ? ['area-damage'] : [])] : []),
      ...(/^[123]$/.test(spell.time) ? [`item:cast:actions:${spell.time}`] : []),
    ],
    domains: [
      ...kinds,
      ...kinds.map((kind) => `spell-${kind}`),
      ...kinds.map((kind) => `${item.id}-${kind}`),
      ...(isAttack ? ['attack-damage', 'attack-spell-damage'] : []),
      ...(isMelee ? ['melee-damage'] : []),
      ...(tradition && actor.type === 'character'
        ? kinds.map((kind) => `${tradition}-${kind}`)
        : []),
    ],
  };
}

const isAtWill = (item: ItemDocument): boolean =>
  isCantripSpell(item) || item.system.isRitual === true;

/** Null for a spell without damage and healing. */
export function spellDamage(
  actor: ActorDocument,
  cast: SpellCast,
  given: Iterable<string>,
  roll: { readonly target?: unknown; readonly locale?: 'ru' | 'en' } = {},
): DamageParts | null {
  const { spell, domains, item } = cast;
  const { abilities: own, synthetics, domainModifiers, adjustment } = derivedOf(actor);
  const abilities =
    own ?? (actor.system.abilities as Partial<Record<AttributeSlug, number>> | undefined);
  const options = new Set([...given, ...cast.itemOptions, ...cast.traits]);
  const rules: DamageRules = {
    synthetics,
    domains,
    options,
    roll: {
      spell: {
        ...item,
        rank: spell.castRank,
        level: spell.castRank,
        baseRank: spell.baseRank,
        system: { ...item.system, damage: spell.damage },
      },
      target: roll.target,
    },
    locale: roll.locale ?? 'ru',
  };

  const parts = Object.entries(spell.damage);
  const change =
    adjustment === 'elite' || adjustment === 'weak'
      ? (isAtWill(item) ? 2 : 4) * (adjustment === 'elite' ? 1 : -1)
      : 0;
  const base = parts.flatMap(([, part], i): BaseDamage[] => {
    const terms = parseDamageTerms(part.formula);
    if (!terms) return [];
    return [
      {
        damageType: part.type,
        category: part.category ?? null,
        materials: part.materials ?? [],
        // Elite and weak creatures: only the first damage of the spell changes
        terms: combineTerms(
          i === 0 && change ? [...terms, { modifier: change, dice: null }] : terms,
        ),
      },
    ];
  });
  if (base.length === 0) return null;

  const label = ATTRIBUTE_LABELS[cast.attribute];
  const attributes = parts
    .filter(([, part]) => part.applyMod)
    .map(([id, part]): Pf2eModifierInput => ({
      slug: `ability-${id}`,
      label: label.ru,
      labelRu: label.ru,
      labelEn: label.en,
      // Not restricted as the attribute modifiers of checks and weapons are
      type: 'untyped',
      modifier: abilities?.[cast.attribute] ?? 0,
      damageType: part.type,
      damageCategory: part.category ?? null,
    }));
  const bonuses = resolveDeferredValues(
    domains.flatMap((domain) => domainModifiers?.get(domain) ?? []),
    rules.roll,
  );
  return {
    base: alterBase(base, rules),
    ...applyDamageRules(
      {
        base,
        dice: [],
        modifiers: adjustDamage(rules, attributes),
        bonuses: adjustDamage(rules, bonuses),
      },
      rules,
    ),
    materials: [...new Set(base.flatMap((part) => part.materials ?? []))],
    notes: [],
    bypass: {},
    options,
    kinds: spellDamageKinds(spell),
  };
}
