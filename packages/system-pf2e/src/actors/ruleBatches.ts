import { DYING_LIMITS, type DyingLimits } from '../combat/dying.js';
import type { ItemDocument } from '@delve/shared';
import { CONDITION_CATALOG, normalizeConditionSlug } from '../conditions/index.js';
import { PHYSICAL_ITEM_TYPES, slugifyPf2e } from '../constants/index.js';
import { afflictionOptions } from '../effects/afflictionData.js';
import { attachedItems, isEquipped, isInvested, linkedAmmoRules } from '../inventory/index.js';
import type { ConditionState } from './conditionState.js';
import { preparePf2eItem } from './prepareItem.js';
import { buildRollOptions } from '../rules/modifiers/index.js';
import {
  applyDotPathChange,
  type ActiveEffectLikeEntry,
  type GrantedItemSpec,
  type RuleElementSourceBatch,
} from '../rules/elements/index.js';

type Rules = readonly Record<string, unknown>[];

/**
 * Whether the rules of the item work now: gear in use, and invested when it has to be; effects that have
 * not run out. A rule may ask for less (`requiresEquipped`, `requiresInvestment`).
 */
export function areItemRulesActive(
  item: ItemDocument,
  rule: Readonly<Record<string, unknown>> = {},
): boolean {
  const s = item.system as Record<string, unknown>;
  if (item.type === 'effect' || item.type === 'affliction') return s.expired !== true;
  if (item.type === 'condition') return s.active !== false;
  if (!PHYSICAL_ITEM_TYPES.has(item.type)) return true;
  const requiresEquipped = rule.requiresEquipped !== false;
  const requiresInvestment = Boolean(rule.requiresInvestment ?? requiresEquipped);
  return (
    s.carryType !== 'dropped' &&
    (!requiresEquipped || isEquipped(item)) &&
    (!requiresInvestment || isInvested(item) !== false)
  );
}

/** Rules of the actor itself and of all its active items, ready for `processRuleElements`. */
export function collectRuleBatches(input: {
  readonly source: string;
  readonly level: number;
  readonly rules: unknown;
  readonly items: readonly ItemDocument[];
}): RuleElementSourceBatch[] {
  const batches: RuleElementSourceBatch[] = [];
  if (Array.isArray(input.rules) && input.rules.length > 0) {
    batches.push({ source: input.source, itemLevel: input.level, rules: input.rules as Rules });
  }
  const attached = attachedItems(input.items).map((item) => preparePf2eItem(item));
  for (const item of [...input.items, ...attached]) {
    const s = item.system as Record<string, unknown>;
    const rules = [
      ...(Array.isArray(s.rules) ? (s.rules as Rules) : []).filter((rule) =>
        areItemRulesActive(item, rule ?? {}),
      ),
      ...(areItemRulesActive(item) ? linkedAmmoRules(item, input.items) : []),
    ];
    if (rules.length === 0) continue;
    const flags = item.flags?.pf2e as
      | { rulesSelections?: Record<string, unknown>; itemGrants?: Record<string, { id: string }> }
      | undefined;
    const badge = (s.badge as { value?: unknown } | null | undefined)?.value;
    batches.push({
      source: `item:${item.name}`,
      itemLevel: typeof s.level === 'number' ? s.level : input.level,
      itemId: item.id,
      itemName: item.name,
      itemSlug: (item.system as { slug?: string }).slug || slugifyPf2e(item.name),
      itemDescription: typeof s.description === 'string' ? s.description : undefined,
      itemImg: item.img,
      itemBadge: typeof badge === 'number' ? badge : undefined,
      rules,
      selections: flags?.rulesSelections,
      itemGrants: flags?.itemGrants,
    });
  }
  return batches;
}

/**
 * Options of the items that rules keep track of (`GrantItem` with `track`): the predicates of an
 * inventor ask about their weapon as `weapon-innovation:trait:agile`.
 */
export function trackedOptions(items: readonly ItemDocument[]): string[] {
  return items.flatMap((item) => {
    const { rules } = item.system as { rules?: unknown };
    if (!Array.isArray(rules)) return [];
    return (rules as Rules).flatMap((rule) => {
      if (rule?.key !== 'GrantItem' || rule.track !== true || typeof rule.flag !== 'string')
        return [];
      const flags = item.flags?.pf2e as
        { itemGrants?: Record<string, { id?: string }> } | undefined;
      const id = flags?.itemGrants?.[rule.flag]?.id;
      const tracked = id ? items.find((it) => it.id === id) : undefined;
      if (!tracked) return [];
      const prefix = rule.flag.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
      return [...buildRollOptions({ item: tracked })].map((o) => o.replace(/^item/, prefix));
    });
  });
}

/** `self:effect:rage`, `self:effect:overdrive-success`: predicates ask what is on the creature. */
export function effectOptions(items: readonly ItemDocument[]): string[] {
  const badges = new Map<string, number | null>();
  for (const { type, name, system } of items) {
    const { slug, expired, badge } = system as {
      slug?: string;
      expired?: unknown;
      badge?: unknown;
    };
    if (type !== 'effect' || expired === true) continue;
    const own = (slug || slugifyPf2e(name)).replace(/^(?:[a-z]+-)?(?:effect|stance)-/, '');
    const value = Number((badge as { value?: unknown } | null | undefined)?.value ?? Number.NaN);
    const best = badges.get(own) ?? null;
    badges.set(own, Number.isFinite(value) ? Math.max(value, best ?? value) : best);
  }
  return [
    ...[...badges].flatMap(([slug, value]) => [
      `self:effect:${slug}`,
      ...(value === null ? [] : [`self:effect:${slug}:${value}`]),
    ]),
    ...afflictionOptions(
      items,
      ({ name, system }) => (system as { slug?: string }).slug || slugifyPf2e(name),
    ),
  ];
}

/** `@actor.conditions.cursebound.value` in formulas. */
export const conditionValues = (
  conditions: Readonly<Record<string, number | boolean>>,
): Record<string, { readonly value: number }> =>
  Object.fromEntries(Object.entries(conditions).map(([slug, v]) => [slug, { value: Number(v) }]));

/**
 * Conditions that rules keep on the creature while they work (`GrantItem` with `inMemoryOnly`): they
 * are held by the item with the rule and never stored. `run` processes the rules with the conditions
 * known so far.
 */
export function addMemoryConditions(
  batches: readonly RuleElementSourceBatch[],
  conditions: ConditionState,
  immune: ReadonlySet<string>,
  run: () => { readonly grantedItems: readonly GrantedItemSpec[] },
): void {
  if (!batches.some((b) => b.rules.some((r) => r?.key === 'GrantItem' && r.inMemoryOnly === true)))
    return;
  for (const { inMemoryOnly, uuid, badge, source } of run().grantedItems) {
    const ref = inMemoryOnly
      ? /\.conditionitems\.(?:Item\.)?(.+)$/.exec(uuid ?? '')?.[1]
      : undefined;
    const slug = ref ? normalizeConditionSlug(slugifyPf2e(ref)) : null;
    // Persistent damage needs a formula and is dealt from the stored entries
    if (!slug || slug === 'persistent-damage' || immune.has(slug)) continue;
    const name = source.replace(/^[a-z]+:/, '');
    conditions.hold(slug, CONDITION_CATALOG[slug].valued ? (badge ?? 1) : true, {
      ru: name,
      en: name,
    });
  }
}

function valueAt(root: unknown, path: string): unknown {
  let cursor = root;
  for (const key of path.split('.')) {
    if (typeof cursor !== 'object' || cursor === null) return undefined;
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}

/** Where our data keeps what the rules data names differently. */
function ownPath(path: string): string {
  if (path === 'resources.focus.max') return 'attributes.focusPoints.max';
  if (path === 'attributes.hardness.value') return 'attributes.hardness';
  if (path === 'resources.crafting.infusedReagents.max') return 'crafting.infusedReagents.max';
  return path;
}

/**
 * Puts `ActiveEffectLike` changes onto a working copy of the system data. Paths of the rules data
 * start with `system.`; one that our data does not have, or has with another type, is left out.
 * Flags are kept by the rule pipeline itself.
 */
export function applyActiveEffectLikes(
  system: object,
  changes: readonly ActiveEffectLikeEntry[],
): void {
  for (const change of changes) {
    if (change.path.startsWith('flags.')) continue;
    const isRulesPath = change.path.startsWith('system.');
    const path = isRulesPath ? ownPath(change.path.slice(7)) : change.path;
    if (isRulesPath) {
      const own = valueAt(system, path);
      const fits = Array.isArray(own)
        ? typeof change.value === 'string'
        : own !== undefined && own !== null && typeof own === typeof change.value;
      if (!fits) continue;
    }
    applyDotPathChange(system as Record<string, unknown>, path, change.mode, change.value);
  }
}

export interface CarryLimits {
  readonly encumberedBonus: number;
  readonly maxBulkBonus: number;
  readonly investedMax: number;
}

/** `inventory.bulk` and `resources.investiture` as feats and belts leave them. */
export function carryLimits(changes: readonly ActiveEffectLikeEntry[]): CarryLimits {
  const system = {
    inventory: { bulk: { encumberedAfterAddend: 0, maxAddend: 0 } },
    resources: { investiture: { max: 10 } },
  };
  applyActiveEffectLikes(
    system,
    changes.filter(({ path }) => /^(?:system\.)?(?:inventory|resources\.investiture)\./.test(path)),
  );
  const { encumberedAfterAddend, maxAddend } = system.inventory.bulk;
  return {
    encumberedBonus: Number(encumberedAfterAddend) || 0,
    maxBulkBonus: Number(maxAddend) || 0,
    investedMax: Number(system.resources.investiture.max) || 0,
  };
}

/** `attributes.dying` as the rules of the creature leave it. */
export function dyingLimits(changes: readonly ActiveEffectLikeEntry[]): DyingLimits {
  const system = { attributes: { dying: { ...DYING_LIMITS } } };
  applyActiveEffectLikes(
    system,
    changes.filter(({ path }) => path.startsWith('system.attributes.dying.')),
  );
  return system.attributes.dying;
}

/** `attributes.familiarAbilities.value` as feats and class features set it (`CharacterPF2e`). */
export function familiarAbilitiesCount(changes: readonly ActiveEffectLikeEntry[]): number {
  const system = { attributes: { familiarAbilities: { value: 0 } } };
  applyActiveEffectLikes(
    system,
    changes.filter(({ path }) => path === 'system.attributes.familiarAbilities.value'),
  );
  return Math.max(0, Math.floor(Number(system.attributes.familiarAbilities.value) || 0));
}
