import type { SheetRollRequest } from '@delve/sdk';
import { actionCheckOf, outcomeNotesOf } from '../actions/actionChecks.js';
import { DAMAGE_TYPE_LABELS, type DamageType } from '../constants/index.js';
import type { FastHealingEntry } from '../rules/elements/index.js';
import type { DyingLimits } from './dying.js';

/** Rolls that the start of a turn calls for. */

type Locale = 'ru' | 'en';

/** `CreaturePF2e#rollRecovery`. */
export function recoveryCheckRoll(
  dying: number,
  { recoveryDC }: DyingLimits,
  locale: Locale,
): SheetRollRequest {
  return {
    label:
      locale === 'ru'
        ? `Проверка восстановления (При смерти ${dying})`
        : `Recovery Check (Dying ${dying})`,
    formula: '1d20',
    kind: 'check',
    dc: recoveryDC + dying,
    skipDialog: 'always',
    check: { action: 'recovery-check' },
    notes: outcomeNotesOf(actionCheckOf('recovery-check'), locale),
  };
}

const RECEIVED = {
  'fast-healing': { ru: 'Получено быстрое исцеление', en: 'Received fast healing' },
  regeneration: { ru: 'Получена регенерация', en: 'Received regeneration' },
} as const;

/**
 * Healing of the `FastHealing` rule: it is rolled into the chat and applied from there. Only the GM sees that
 * of a creature that belongs to no player.
 */
export function fastHealingRoll(
  entry: FastHealingEntry,
  locale: Locale,
  hasPlayerOwner: boolean,
): SheetRollRequest {
  const label = RECEIVED[entry.type][locale];
  const types = entry.deactivatedBy.map(
    (type) => DAMAGE_TYPE_LABELS[type as DamageType]?.[locale].toLowerCase() ?? type,
  );
  const details =
    entry.details?.[locale] ??
    (types.length > 0
      ? `${locale === 'ru' ? 'Отключается с помощью' : 'Deactivated by'}: ${types.join(', ')}`
      : entry.name[locale]);
  return {
    label,
    title: label,
    kind: 'damage',
    formula: `{(${entry.formula ?? entry.value})[healing]}`,
    damageType: 'healing',
    rollMode: hasPlayerOwner ? 'public' : 'gmroll',
    skipDialog: 'always',
    notes: [{ text: details, visibility: 'owner' }],
  };
}
