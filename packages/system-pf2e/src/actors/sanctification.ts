import type { ActorDocument, ItemDocument } from '@delve/shared';

/**
 * The `sanctified` trait: an action, a feat, a spell or an attack is holy or unholy when its user is
 * (`processSanctification` of `foundryvtt/pf2e`).
 */
const SANCTIFIED_TYPES: ReadonlySet<string> = new Set(['action', 'feat', 'melee', 'spell']);

const listed = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((it): it is string => typeof it === 'string') : [];

export function sanctified(item: ItemDocument, traitsOfUser: readonly string[]): ItemDocument {
  if (!SANCTIFIED_TYPES.has(item.type)) return item;
  const isHoly = traitsOfUser.includes('holy');
  if (isHoly === traitsOfUser.includes('unholy')) return item;
  const traits = item.system.traits as { value?: unknown } | undefined;
  const own = listed(traits?.value);
  if (!own.includes('sanctified')) return item;
  const value = [...new Set([...own, isHoly ? 'holy' : 'unholy'])].sort();
  return { ...item, system: { ...item.system, traits: { ...traits, value } } };
}

/** The same for one item of a prepared creature. */
export function sanctifiedBy(item: ItemDocument, prepared: ActorDocument | null): ItemDocument {
  const { derived, traits } = (prepared?.system ?? {}) as {
    derived?: { traits?: unknown };
    traits?: { value?: unknown };
  };
  return sanctified(item, listed(derived?.traits ?? traits?.value));
}
