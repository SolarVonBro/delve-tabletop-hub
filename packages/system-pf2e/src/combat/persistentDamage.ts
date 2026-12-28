import { DiceEngine } from '@delve/shared';
import type { SheetRollRequest } from '@delve/sdk';
import { DAMAGE_TYPE_LABELS, type DamageType } from '../constants/index.js';
import { PF2E_ICONS_BASE_PATH } from '../icons/index.js';

/**
 * Persistent damage (`ConditionPF2e#onEndTurn` and `#rollRecovery` of `foundryvtt/pf2e`): at the end of
 * its turn the creature rolls the damage into the chat, where it is applied like any other, and a button
 * under it rolls the recovery check.
 */

export interface PersistentDamageEntry {
  readonly id: string;
  readonly formula: string;
  readonly damageType: DamageType;
  /** Recovery flat check DC: 15 (standard), 10 (assisted), 20 (especially hard). */
  readonly dc?: number;
  readonly materials?: readonly string[];
  /** Began with a critical hit: the dice are doubled already. */
  readonly criticalHit?: boolean;
}

export const RECOVERY_DC = 15;

/** Window with the persistent damage of a creature. */
export const PERSISTENT_PANEL = 'persistent-damage';

/** Kinds of damage with a picture of their own (`PERSISTENT_DAMAGE_IMAGES`); bleeding has the common one. */
const IMAGES: Partial<Record<DamageType, string>> = {
  acid: 'spells/acid-arrow.webp',
  bludgeoning: 'equipment/weapons/bola.webp',
  cold: 'spells/ray-of-frost.webp',
  electricity: 'spells/chain-lightning.webp',
  fire: 'spells/produce-flame.webp',
  force: 'spells/magic-missile.webp',
  mental: 'spells/modify-memory.webp',
  piercing: 'equipment/weapons/throwing-knife.webp',
  poison: 'spells/acidic-burst.webp',
  slashing: 'equipment/weapons/scimitar.webp',
  sonic: 'spells/cry-of-destruction.webp',
  spirit: 'spells/spiritual-blast.webp',
  vitality: 'spells/moment-of-renewal.webp',
  void: 'spells/grim-tendrils.webp',
};

export const persistentImageOf = (type: DamageType): string =>
  `${PF2E_ICONS_BASE_PATH}${IMAGES[type] ?? 'conditions/persistent-damage.webp'}`;

let lastEntry = 0;
/** Persistent damage as the creature keeps it. */
export const newPersistentDamage = (
  entry: Omit<PersistentDamageEntry, 'id'>,
): PersistentDamageEntry => ({
  dc: RECOVERY_DC,
  ...entry,
  id: `pd-${Date.now().toString(36)}-${(lastEntry += 1).toString(36)}`,
});

/** Together they give twice the average. */
const LEAST = new DiceEngine({ isDeterministic: true, nextInt: (min) => min, nextFloat: () => 0 });
const MOST = new DiceEngine({
  isDeterministic: true,
  nextInt: (_, max) => max,
  nextFloat: () => 0.999,
});

const extremesOf = (formula: string): { least: number; most: number } | null => {
  try {
    return { least: LEAST.roll(formula).total, most: MOST.roll(formula).total };
  } catch {
    return null;
  }
};

/** Dice that can be rolled and that hurt nobody less than not at all. */
export const isPersistentFormula = (formula: string): boolean =>
  formula.trim() !== '' && (extremesOf(formula)?.most ?? -1) >= 0;

/** Damage of one type does not add up: only the worst of it hurts (`ConditionPF2e#prepareSiblingData`). */
export function worstOfEachType(
  entries: readonly PersistentDamageEntry[],
): readonly PersistentDamageEntry[] {
  const worst = new Map<string, { entry: PersistentDamageEntry; expected: number }>();
  for (const entry of entries) {
    const { least, most } = extremesOf(entry.formula) ?? { least: 0, most: 0 };
    const expected = least + most;
    const best = worst.get(entry.damageType);
    if (!best || expected > best.expected) worst.set(entry.damageType, { entry, expected });
  }
  return [...worst.values()].map(({ entry }) => entry);
}

export interface PersistentRollContext {
  readonly locale: 'ru' | 'en';
  /** The GM reads an unusual DC in the name. */
  readonly isGm?: boolean;
  readonly getSetting?: (key: string) => unknown;
}

export const persistentTypeName = (type: DamageType, locale: 'ru' | 'en'): string =>
  (DAMAGE_TYPE_LABELS[type]?.[locale] ?? type).toLowerCase();

export function persistentDamageName(
  entry: PersistentDamageEntry,
  { locale, isGm }: PersistentRollContext,
): string {
  const ru = locale === 'ru';
  const { dc = RECOVERY_DC, formula, damageType } = entry;
  const details =
    isGm && dc !== RECOVERY_DC
      ? `${formula} ${ru ? 'КС' : 'DC'} ${dc}`
      : `${formula} ${persistentTypeName(damageType, locale)}`;
  return `${ru ? 'Продолжительный урон' : 'Persistent Damage'} (${details})`;
}

export function persistentDamageRoll(
  entry: PersistentDamageEntry,
  context: PersistentRollContext,
): SheetRollRequest {
  const { id, formula, damageType, criticalHit, materials = [] } = entry;
  const label = persistentDamageName(entry, context);
  const doubled = criticalHit && context.getSetting?.('critRule') === 'doubledice';
  return {
    label,
    title: label,
    kind: 'damage',
    formula: `{(${formula})[${['persistent', damageType, ...materials].join(',')}]}`,
    damageType,
    hitsSpeaker: true,
    skipDialog: 'always',
    damageOptions: ['item:type:condition', `item:damage:type:${damageType}`],
    ...(doubled ? { damageBypass: { critRule: 'doubledice' } } : {}),
    ...(criticalHit ? { degreeOfSuccess: 'criticalSuccess' as const } : {}),
    actions: [
      {
        label:
          context.locale === 'ru' ? 'Выполнить проверку восстановления' : 'Make Recovery Check',
        actionId: `card:persistent-recovery:${id}`,
      },
    ],
  };
}

export function persistentRecoveryRoll(
  entry: PersistentDamageEntry,
  context: PersistentRollContext,
): SheetRollRequest {
  return {
    label: `${context.locale === 'ru' ? 'Восстановление' : 'Recovery'}: ${persistentDamageName(entry, context)}`,
    formula: '1d20',
    kind: 'check',
    dc: entry.dc ?? RECOVERY_DC,
    check: { action: 'persistent-recovery', item: entry.id },
    skipDialog: 'always',
  };
}
