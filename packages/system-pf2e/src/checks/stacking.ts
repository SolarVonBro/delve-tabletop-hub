import type { CheckModifierRow } from '@delve/sdk';
import {
  MODIFIER_TYPES,
  resolveStatisticModifiers,
  type ModifierType,
  type Pf2eModifierInput,
} from '../rules/modifiers/index.js';

/** Types of the modifiers added in the dialog, in the order of `CheckModifiersDialog`. */
export const DIALOG_MODIFIER_TYPES: readonly ModifierType[] = [
  'circumstance',
  'item',
  'status',
  'untyped',
  'ability',
  'proficiency',
];

export const modifierTypeOf = (type: string): ModifierType =>
  (MODIFIER_TYPES as readonly string[]).includes(type) ? (type as ModifierType) : 'untyped';

/** The same rows after one of them was switched: which of them count now. */
export function stackModifiers(rows: readonly CheckModifierRow[]): CheckModifierRow[] {
  const inputs = rows.map((row): Pf2eModifierInput => ({
    slug: row.slug,
    label: row.label,
    type: modifierTypeOf(row.type),
    modifier: row.modifier,
    enabled: !row.ignored,
  }));
  const { modifiers } = resolveStatisticModifiers('check', '', inputs, new Set<string>(), {
    captureTraces: false,
  });
  return rows.map((row, i) => ({ ...row, enabled: modifiers[i]?.ignored === false }));
}
