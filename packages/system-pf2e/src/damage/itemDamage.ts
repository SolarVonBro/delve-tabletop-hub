import type { ItemDocument } from '@delve/shared';
import type { DamageType } from '../constants/index.js';
import { loadSpell, spellDamageFormula } from '../magic/spellData.js';
import type { DamageKind } from './values.js';

export interface ConsumableDamage {
  readonly formula: string;
  readonly type: DamageType;
  readonly kind: DamageKind;
}

export const consumableDamageOf = (item: Pick<ItemDocument, 'system'>): ConsumableDamage | null => {
  const damage = item.system.damage as ConsumableDamage | null | undefined;
  return damage?.formula ? damage : null;
};

/** Damage or healing an item deals by itself, with types; empty when it deals none. */
export function itemDamageFormula(
  item: ItemDocument,
  options: { readonly rank?: number; readonly actorLevel?: number } = {},
): string {
  if (item.type === 'spell') return spellDamageFormula(loadSpell(item, options));
  if (item.type === 'consumable') {
    const damage = consumableDamageOf(item);
    if (!damage) return '';
    const tags = [
      ...(damage.kind === 'healing' ? ['healing'] : []),
      ...(damage.type === 'untyped' ? [] : [damage.type]),
    ];
    return `{(${damage.formula})${tags.length > 0 ? `[${tags.join(',')}]` : ''}}`;
  }
  if (item.type === 'weapon') {
    const { dice, die, damageType } = (item.system.damage ?? {}) as {
      dice?: number;
      die?: string | null;
      damageType?: string;
    };
    return dice ? `{${dice}${die ?? ''}[${damageType ?? 'untyped'}]}` : '';
  }
  return '';
}

/** Running into something deals bludgeoning damage unless the vehicle says otherwise. */
export const collisionFormula = (damage: string): string =>
  /[[{]/.test(damage) ? damage : `{(${damage})[bludgeoning]}`;
