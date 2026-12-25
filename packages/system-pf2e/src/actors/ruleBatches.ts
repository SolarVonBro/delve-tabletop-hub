import { DYING_LIMITS, type DyingLimits } from '../combat/dying.js';
import type { ItemDocument } from '@delve/shared';
import { linkedAmmoRules } from '../inventory/index.js';
import {
  applyDotPathChange,
  type ActiveEffectLikeEntry,
  type RuleElementSourceBatch,
} from '../rules/elements/index.js';

type Rules = readonly Record<string, unknown>[];

export const PHYSICAL_ITEM_TYPES: ReadonlySet<string> = new Set([
  'weapon',
  'armor',
  'shield',
  'equipment',
  'consumable',
  'backpack',
  'treasure',
]);

/** Whether the rules of the item work now: worn or held gear, effects that have not run out. */
export function areItemRulesActive(item: ItemDocument): boolean {
  const s = item.system as Record<string, unknown>;
  if (item.type === 'effect') return s.expired !== true;
  if (item.type === 'condition') return s.active !== false;
  if (!PHYSICAL_ITEM_TYPES.has(item.type)) return true;
  return (
    s.carryType !== 'dropped' &&
    (s.equipped === true || s.invested === true || item.type === 'backpack')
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
  for (const item of input.items) {
    if (!areItemRulesActive(item)) continue;
    const s = item.system as Record<string, unknown>;
    const rules = [
      ...(Array.isArray(s.rules) ? (s.rules as Rules) : []),
      ...linkedAmmoRules(item, input.items),
    ];
    if (rules.length === 0) continue;
    const flags = item.flags?.pf2e as
      { rulesSelections?: Record<string, string | number> } | undefined;
    const badge = (s.badge as { value?: unknown } | null | undefined)?.value;
    batches.push({
      source: `item:${item.name}`,
      itemLevel: typeof s.level === 'number' ? s.level : input.level,
      itemId: item.id,
      itemName: item.name,
      itemImg: item.img,
      itemBadge: typeof badge === 'number' ? badge : undefined,
      rules,
      selections: flags?.rulesSelections,
    });
  }
  return batches;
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
  const [, skill] = /^skills\.([a-z-]+)\.rank$/.exec(path) ?? [];
  if (skill) return `proficiencies.skills.${skill}`;
  const [, save] = /^saves\.([a-z]+)\.rank$/.exec(path) ?? [];
  if (save) return `proficiencies.saves.${save}`;
  const [, block, kind] = /^proficiencies\.(attacks|defenses)\.([a-z]+)\.rank$/.exec(path) ?? [];
  if (block) return `proficiencies.${block}.${kind}`;
  if (path === 'perception.rank') return 'proficiencies.perception';
  if (path === 'resources.focus.max') return 'attributes.focusPoints.max';
  if (path === 'attributes.hardness.value') return 'attributes.hardness';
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

/** `attributes.dying` as the rules of the creature leave it. */
export function dyingLimits(changes: readonly ActiveEffectLikeEntry[]): DyingLimits {
  const system = { attributes: { dying: { ...DYING_LIMITS } } };
  applyActiveEffectLikes(
    system,
    changes.filter(({ path }) => path.startsWith('system.attributes.dying.')),
  );
  return system.attributes.dying;
}
