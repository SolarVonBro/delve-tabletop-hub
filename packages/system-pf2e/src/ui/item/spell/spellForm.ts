import type { SpellDamagePart } from '../../../magic/index.js';
import type { DamagePartRow } from '../Pf2eDamageParts.vue';

/** A new part of damage, without dice until somebody writes them. */
export function newDamagePart(
  own: Readonly<Record<string, unknown>>,
): Record<string, SpellDamagePart> {
  const id = Math.max(-1, ...Object.keys(own).map((key) => Number(key) || 0)) + 1;
  return {
    [String(id)]: {
      formula: '',
      type: 'bludgeoning',
      category: null,
      materials: [],
      kinds: ['damage'],
      applyMod: false,
    },
  };
}

/** Only these types heal, and only when the damage is of no special category. */
export const canBeHealing = (part: Pick<DamagePartRow, 'type' | 'category'>): boolean =>
  !part.category && ['vitality', 'void', 'untyped'].includes(part.type);

export function patchedPart(
  own: SpellDamagePart | undefined,
  change: Partial<DamagePartRow>,
): SpellDamagePart {
  const { id: _id, ...rest } = change;
  const next = { ...own, ...rest } as SpellDamagePart;
  return canBeHealing(next) ? next : { ...next, kinds: ['damage'] };
}
