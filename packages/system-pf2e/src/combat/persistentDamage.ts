import { DiceEngine, type RandomSource } from '@delve/shared';
import type { DamageType } from '../constants/index.js';
import { evaluateIwrDamage, type IwrProfile } from './iwr.js';

/**
 * PF2e Remaster Persistent Damage Turn-End Automation:
 * At the end of a creature's turn:
 * 1. Rolls each active persistent damage formula via `DiceEngine`.
 * 2. Applies target's IWR profile (`category: 'persistent'`).
 * 3. Automatically rolls the flat recovery check (DC 15 standard, DC 10 assisted, DC 20 hard).
 * 4. Removes any persistent damage whose recovery check succeeds (`rolled >= dc`).
 */

export interface PersistentDamageEntry {
  readonly id: string;
  readonly formula: string;
  readonly damageType: DamageType;
  /** Recovery flat check DC: 15 (standard), 10 (assisted), 20 (especially hard). */
  readonly dc?: number;
  readonly traits?: readonly string[];
  readonly materials?: readonly string[];
}

export interface PersistentDamageTickItem {
  readonly id: string;
  readonly formula: string;
  readonly damageType: DamageType;
  readonly rolledDamage: number;
  readonly finalDamage: number;
  readonly recoveryDc: number;
  readonly recoveryRoll: number;
  readonly recovered: boolean;
}

export interface PersistentDamageTurnResult {
  readonly ticks: readonly PersistentDamageTickItem[];
  readonly totalDamageTaken: number;
  readonly remaining: readonly PersistentDamageEntry[];
  readonly removedIds: readonly string[];
}

export function processPersistentDamageTurnEnd(
  entries: readonly PersistentDamageEntry[],
  iwrProfile: IwrProfile,
  options: { rng?: RandomSource } = {},
): PersistentDamageTurnResult {
  const engine = new DiceEngine(options.rng);
  const ticks: PersistentDamageTickItem[] = [];
  const remaining: PersistentDamageEntry[] = [];
  const removedIds: string[] = [];
  let totalDamageTaken = 0;

  for (const entry of entries) {
    const rolledDamage = Math.max(0, engine.roll(entry.formula).total);
    const iwr = evaluateIwrDamage(
      [
        {
          amount: rolledDamage,
          damageType: entry.damageType,
          category: 'persistent',
          traits: entry.traits,
          materials: entry.materials,
        },
      ],
      iwrProfile,
      'full',
    );
    totalDamageTaken += iwr.totalFinal;

    const recoveryDc = entry.dc ?? 15;
    const recoveryRoll = engine.roll('1d20').total;
    const recovered = recoveryRoll >= recoveryDc;

    ticks.push({
      id: entry.id,
      formula: entry.formula,
      damageType: entry.damageType,
      rolledDamage,
      finalDamage: iwr.totalFinal,
      recoveryDc,
      recoveryRoll,
      recovered,
    });

    if (recovered) {
      removedIds.push(entry.id);
    } else {
      remaining.push(entry);
    }
  }

  return {
    ticks,
    totalDamageTaken,
    remaining,
    removedIds,
  };
}
