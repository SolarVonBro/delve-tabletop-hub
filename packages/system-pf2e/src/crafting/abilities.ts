import type { ActorDocument, ItemDocument } from '@delve/shared';
import type { CharacterDerivedData } from '../actors/index.js';
import { itemOptions } from '../effects/index.js';
import { rec, sysOf, withItemSystem, type HudLocale } from '../hud/shared.js';
import {
  craftingRuleSlug,
  type CraftingAbilityEntry,
  type PreparedFormulaData,
} from '../rules/elements/index.js';
import { evaluatePredicate } from '../rules/modifiers/index.js';
import type { Formula } from './formulas.js';
import { isItemOf, specialResources, type SpecialResource } from './resources.js';

/** Abilities to craft without a check (`crafting/ability.ts` of `foundryvtt/pf2e`). */

export interface PreparedFormula extends Formula {
  /** Its place among the prepared formulas of the ability. */
  readonly index: number;
  readonly quantity: number;
  readonly batches: number;
  readonly expended: boolean;
  readonly isSignatureItem: boolean;
}

export interface CraftingAbility extends Omit<CraftingAbilityEntry, 'resource' | 'maxSlots'> {
  readonly label: string;
  /** Slug of the resource, also when the character has none of it. */
  readonly resourceSlug: string | null;
  readonly resource: SpecialResource | null;
  /** 0 = the ability has no slots. */
  readonly maxSlots: number;
  readonly formulas: readonly PreparedFormula[];
  readonly resourceCost: number;
  readonly remainingSlots: number;
  /** More is prepared than there are slots. */
  readonly insufficient: boolean;
}

const DEFAULT_BIG_BATCH = 3;

const matches = (predicate: CraftingAbilityEntry['fieldDiscovery'], item: ItemDocument): boolean =>
  Boolean(predicate?.length) && evaluatePredicate(predicate!, itemOptions(item));

type Batches = Pick<
  CraftingAbilityEntry,
  'craftableItems' | 'batchSize' | 'fieldDiscovery' | 'fieldDiscoveryBatchSize'
>;

/** Pieces that one slot or one resource makes. */
export const ownBatch = (ability: Batches, item: ItemDocument): number =>
  ability.craftableItems.find(({ predicate }) => matches(predicate, item))?.batchSize ??
  ability.batchSize;

/** The same, with the bigger batches of signature items and of a field discovery. */
export const batchSizeFor = (ability: Batches, item: ItemDocument, isSignature = false): number =>
  isSignature || matches(ability.fieldDiscovery, item)
    ? (ability.fieldDiscoveryBatchSize ?? DEFAULT_BIG_BATCH)
    : ownBatch(ability, item);

function prepare(
  entry: CraftingAbilityEntry,
  formulas: readonly Formula[],
  resources: readonly SpecialResource[],
  locale: HudLocale,
): CraftingAbility {
  const prepared = entry.prepared.flatMap((data, index): PreparedFormula[] => {
    const formula = formulas.find((it) => it.uuid === data.uuid);
    if (!formula) return [];
    const batchSize = ownBatch(entry, formula.item);
    const batches = Math.ceil((data.quantity || 1) / batchSize);
    return [
      {
        ...formula,
        index,
        batchSize,
        batches,
        quantity: batches * batchSize,
        expended: data.expended === true,
        isSignatureItem: data.isSignatureItem === true,
      },
    ];
  });
  const consumed = prepared.reduce((sum, it) => sum + it.batches, 0);
  const maxSlots = entry.maxSlots ?? 0;
  const cost = prepared.reduce(
    (sum, it) => sum + it.quantity / batchSizeFor(entry, it.item, it.isSignatureItem),
    0,
  );
  return {
    ...entry,
    label: locale === 'ru' ? entry.labelRu : entry.labelEn,
    resourceSlug: entry.resource,
    resource: resources.find((it) => it.slug === entry.resource) ?? null,
    maxSlots,
    formulas: prepared,
    // A sum of thirds must not cost one more
    resourceCost: entry.resource ? Math.ceil(cost - 1e-9) : 0,
    remainingSlots: Math.max(0, maxSlots - consumed),
    insufficient: maxSlots > 0 && consumed > maxSlots,
  };
}

/** Abilities of a prepared character. One that says nothing of what it crafts is none. */
export function craftingAbilities(
  prepared: ActorDocument,
  formulas: readonly Formula[],
  locale: HudLocale,
): CraftingAbility[] {
  const { synthetics } = rec(prepared.system.derived) as Partial<CharacterDerivedData>;
  const resources = specialResources(prepared, locale);
  return (synthetics?.craftingAbilities ?? [])
    .filter((it) => it.craftableItems.length > 0)
    .map((it) => prepare(it, formulas, resources, locale));
}

export type CraftRefusal =
  | { readonly kind: 'item' }
  | { readonly kind: 'level'; readonly level: number }
  | { readonly kind: 'slots' }
  | { readonly kind: 'self' };

/** Why the ability cannot make the item; `null` = it can (`CraftingAbility#canCraft`). */
export function craftRefusal(
  ability: CraftingAbility,
  { item, level }: Formula,
): CraftRefusal | null {
  if (!ability.craftableItems.some(({ predicate }) => matches(predicate, item))) {
    return { kind: 'item' };
  }
  if (level > ability.maxItemLevel) return { kind: 'level', level: ability.maxItemLevel };
  // A versatile vial is not made of a versatile vial
  const uuid = ability.resource?.itemUUID;
  return uuid && isItemOf(item, uuid) ? { kind: 'self' } : null;
}

/** Formulas the ability can make, with the size of its batches. */
export const validFormulas = (ability: CraftingAbility, formulas: readonly Formula[]): Formula[] =>
  formulas
    .filter((it) => craftRefusal(ability, it) === null)
    .map((it) => ({ ...it, batchSize: batchSizeFor(ability, it.item) }));

export type QuantityChange = 'increase' | 'decrease' | number;

/** Most batches of one formula. */
const MAX_BATCHES = 50;

/** Quantity of the formula in the ability; without daily preparations every slot is one of its own. */
export const preparedQuantity = (ability: CraftingAbility, uuid: string): number => {
  const own = ability.formulas.filter((it) => it.uuid === uuid);
  return ability.isDailyPrep ? own.reduce((sum, it) => sum + it.quantity, 0) : own.length;
};

/** `CraftingAbility#setFormulaQuantity`: the prepared formulas after the change, or why there is none. */
export function changeQuantity(
  ability: CraftingAbility,
  formula: Formula,
  index: number | null,
  change: QuantityChange,
): readonly PreparedFormulaData[] | CraftRefusal {
  const at =
    index !== null && ability.prepared[index]?.uuid === formula.uuid
      ? index
      : ability.prepared.findIndex((it) => it.uuid === formula.uuid);
  const data = ability.prepared[at];
  const consumed = ability.formulas.reduce((sum, it) => sum + it.batches, 0);
  const batchSize = matches(ability.fieldDiscovery, formula.item)
    ? 1
    : batchSizeFor(ability, formula.item);
  const single = !ability.isDailyPrep;
  const current = single ? preparedQuantity(ability, formula.uuid) : (data?.quantity ?? 0);
  const step = single ? 1 : batchSize;
  const wanted =
    typeof change === 'number' ? change : current + (change === 'increase' ? step : -step);

  if (wanted > current) {
    if (!ability.resourceSlug && consumed >= ability.maxSlots) return { kind: 'slots' };
    const refusal = craftRefusal(ability, formula);
    if (refusal) return refusal;
  }
  const most =
    ability.maxSlots > 0
      ? current + Math.max(0, ability.maxSlots - consumed) * step
      : Number.POSITIVE_INFINITY;
  const next = Math.max(0, Math.min(Math.trunc(wanted), most));

  if (single) {
    if (next >= current) {
      const added = Array.from({ length: next - current }, () => ({ uuid: formula.uuid }));
      return [...ability.prepared, ...added];
    }
    const own = ability.prepared.flatMap((it, i) => (it.uuid === formula.uuid ? [i] : []));
    const gone = new Set(own.slice(next));
    return ability.prepared.filter((_, i) => !gone.has(i));
  }
  if (next === 0) return ability.prepared.filter((it) => it.uuid !== formula.uuid);
  const quantity =
    Math.ceil(Math.max(batchSize, Math.min(next, batchSize * MAX_BATCHES)) / batchSize) * batchSize;
  return data
    ? ability.prepared.map((it, i) => (i === at ? { ...it, quantity } : it))
    : [...ability.prepared, { uuid: formula.uuid, quantity }];
}

/** The actor with other prepared formulas; all rules of the ability keep the same list, as in Foundry. */
export function withPrepared(
  actor: ActorDocument,
  slug: string,
  prepared: readonly PreparedFormulaData[],
): ActorDocument {
  const isOwn = (rule: unknown): boolean =>
    rec(rule).key === 'CraftingAbility' && craftingRuleSlug(rec(rule)) === slug;
  return {
    ...actor,
    items: actor.items.map((item) => {
      const { rules } = sysOf(item);
      return Array.isArray(rules) && rules.some(isOwn)
        ? withItemSystem(item, {
            rules: rules.map((rule: unknown) => (isOwn(rule) ? { ...rec(rule), prepared } : rule)),
          })
        : item;
    }),
  };
}

/** The ability behind an action that crafts when it is used: Quick Alchemy (`item.crafting`). */
export function abilityOfAction(
  item: ItemDocument,
  abilities: readonly CraftingAbility[],
): CraftingAbility | null {
  if ((item.type !== 'action' && item.type !== 'feat') || !hasActionCost(item)) return null;
  const { rules } = sysOf(item);
  const slugs = (Array.isArray(rules) ? rules : [])
    .map(rec)
    .filter((rule) => rule.key === 'CraftingAbility')
    .map(craftingRuleSlug);
  return abilities.find((it) => !it.isPrepared && slugs.includes(it.slug)) ?? null;
}

const hasActionCost = (item: ItemDocument): boolean => {
  const { actionType } = sysOf(item);
  return typeof actionType === 'string' && actionType !== '' && actionType !== 'passive';
};
