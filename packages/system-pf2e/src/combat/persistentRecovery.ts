import type { ActorDocument } from '@delve/shared';
import type { NpcDerivedData } from '../actors/index.js';
import { changeNumber } from '../rules/elements/valueResolver.js';
import { evaluatePredicate } from '../rules/modifiers/index.js';
import { readPersistentDamage } from './persistence.js';
import { RECOVERY_DC, type PersistentDamageEntry } from './persistentDamage.js';

/**
 * Persistent damage as a prepared creature suffers it: its rules may make the recovery easier or harder
 * (`ItemAlteration` of `pd-recovery-dc`). What is stored stays as it was written.
 */
export function sufferedPersistentDamage(actor: ActorDocument | null): PersistentDamageEntry[] {
  const { synthetics, rollOptions = [] } = (actor?.system.derived ?? {}) as Partial<NpcDerivedData>;
  const rules = (synthetics?.itemAlterations ?? []).filter(
    ({ itemType, property }) => itemType === 'condition' && property === 'pd-recovery-dc',
  );
  const entries = readPersistentDamage(actor);
  if (rules.length === 0) return entries;
  return entries.map((entry) => {
    const options = [
      ...rollOptions,
      'item:type:condition',
      'item:slug:persistent-damage',
      `item:damage:type:${entry.damageType}`,
    ];
    const dc = rules.reduce((before, { mode, value, predicate, parentBadge }) => {
      const parent = parentBadge === undefined ? [] : [`parent:badge:value:${parentBadge}`];
      const change = Number(value);
      return Number.isFinite(change) &&
        evaluatePredicate(predicate, new Set([...options, ...parent]))
        ? Math.max(0, changeNumber(mode, before, change))
        : before;
    }, entry.dc ?? RECOVERY_DC);
    return { ...entry, dc };
  });
}
