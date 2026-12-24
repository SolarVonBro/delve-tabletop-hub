import type { ActorDocument, ItemDocument, TokenDocument } from '@delve/shared';
import type { CreaturePatches } from '@delve/sdk';
import { normalizeConditionSlug, type ConditionMap } from '../conditions/index.js';
import type { DamageType } from '../constants/index.js';
import type { VitalsState } from './dying.js';
import type { PersistentDamageEntry } from './persistentDamage.js';

/** Where the state of a creature is kept: in its actor, or in the token of an unlinked one. */

const rec = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

export function readPersistentDamage(actor: ActorDocument | null): PersistentDamageEntry[] {
  const list = actor?.system['persistentDamage'];
  if (!Array.isArray(list)) return [];
  return list
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry, i) => ({
      ...entry,
      id: String(entry['id'] ?? `pd-${i}`),
      formula: String(entry['formula'] ?? '1d6'),
      damageType: String(entry['damageType'] ?? 'bleed') as DamageType,
      dc: typeof entry['dc'] === 'number' ? entry['dc'] : 15,
    }));
}

export interface CreatureState {
  readonly token: TokenDocument;
  /** As it is stored, without derived data. */
  readonly actor: ActorDocument | null;
  readonly vitals: VitalsState;
  readonly conditions?: ConditionMap;
  readonly persistent?: readonly PersistentDamageEntry[];
  readonly stamina?: number;
  readonly items?: readonly ItemDocument[];
  /** Item that gives the temporary HP; left out when its source stays the same. */
  readonly tempSource?: string | null;
}

/** Icons of the token; marks that are no conditions stay. */
export function statusEffectsOf(conditions: ConditionMap, token?: TokenDocument | null): string[] {
  const others = (token?.statusEffects ?? []).filter((raw) => !normalizeConditionSlug(raw.split(':')[0] ?? ''));
  return [
    ...others,
    ...Object.entries(conditions).flatMap(([slug, value]) =>
      value === true ? [slug] : typeof value === 'number' && value > 0 ? [`${slug}:${value}`] : [],
    ),
  ];
}

export function buildPersistencePatches(state: CreatureState): CreaturePatches {
  const { token, actor, vitals, conditions, persistent, stamina, items, tempSource } = state;
  const changed = (system: Record<string, unknown>): Record<string, unknown> => {
    const attributes = rec(system.attributes);
    return {
      ...system,
      hp: { ...(token.actorLink ? rec(system.hp) : {}), value: vitals.hp, max: vitals.maxHp },
      attributes: {
        ...attributes,
        hp: {
          ...rec(attributes.hp),
          value: vitals.hp,
          max: vitals.maxHp,
          temp: vitals.tempHp,
          ...(vitals.tempHp === 0 ? { tempSource: null } : tempSource !== undefined ? { tempSource } : {}),
        },
        ...(stamina !== undefined ? { sp: { ...rec(attributes.sp), value: stamina } } : {}),
      },
      ...(conditions ? { conditions: { ...conditions } } : {}),
      ...(persistent ? { persistentDamage: [...persistent] } : {}),
    };
  };
  const icons = conditions ? { tokenStatusEffects: statusEffectsOf(conditions, token) } : {};
  if (token.actorLink && actor) {
    const { derived: _derived, ...system } = structuredClone(actor.system);
    return { ...icons, actorSystemPatch: changed(system), ...(items ? { actorItemsPatch: [...items] } : {}) };
  }
  const delta = structuredClone(token.delta ?? {}) as Record<string, unknown>;
  return {
    ...icons,
    tokenDeltaPatch: { ...delta, system: changed(rec(delta.system)), ...(items ? { items: [...items] } : {}) },
  };
}
