import type { ActorDocument, StrikeUsage } from '@delve/shared';
import {
  preparePf2eActor,
  type CharacterDerivedData,
  type HazardDerivedData,
  type NpcDerivedData,
  type PreparedNpcStrike,
  type PreparedWeaponStrike,
} from '../actors/index.js';

export const readyActor = (actor: ActorDocument): ActorDocument =>
  actor.system.derived === undefined ? preparePf2eActor(actor) : actor;

export interface FoundStrike {
  readonly name: string;
  readonly strike: PreparedWeaponStrike | PreparedNpcStrike;
  readonly isRanged: boolean;
  /** Traits of the action that the weapon gives it: Holy, Unholy. */
  readonly actionTraits: readonly string[];
  /** Feet of a range increment, or the greatest range of an attack without increments. */
  readonly increment: number | null;
  readonly maxRange: number | null;
}

const feetOf = (traits: readonly string[], trait: RegExp): number | null => {
  const found = traits.map((slug) => trait.exec(slug)?.[1]).find(Boolean);
  return found ? Number(found) : null;
};

const USAGES: readonly string[] = ['thrown', 'melee', 'melee-thrown'] satisfies StrikeUsage[];
/** The usage named in an action id or a roll; anything else is the ordinary attack. */
export const strikeUsageOf = (usage: string | undefined): StrikeUsage | undefined =>
  USAGES.includes(usage ?? '') ? (usage as StrikeUsage) : undefined;

/** The attack of a creature or hazard with this weapon. */
export function findStrike(
  actor: ActorDocument,
  itemId: string,
  usage?: string,
): FoundStrike | null {
  if (actor.type === 'character') {
    const own = (actor.system.derived as CharacterDerivedData).strikes.find(
      (s) => s.itemId === itemId,
    );
    const wanted = strikeUsageOf(usage);
    const strike = wanted ? own?.altUsages?.find((s) => s.usage === wanted) : own;
    return strike
      ? {
          name: strike.name,
          strike,
          isRanged: strike.isRanged,
          actionTraits: strike.actionTraits ?? [],
          increment: strike.isRanged ? strike.range : null,
          maxRange: null,
        }
      : null;
  }
  if (actor.type !== 'npc' && actor.type !== 'hazard') return null;
  const { strikes } = actor.system.derived as NpcDerivedData | HazardDerivedData;
  const strike = strikes.find((s) => s.itemId === itemId);
  return strike
    ? {
        name: strike.name,
        strike,
        isRanged: strike.weaponType === 'ranged',
        actionTraits: [],
        increment: feetOf(strike.traits, /^(?:range-increment|thrown)-(\d+)$/),
        maxRange: feetOf(strike.traits, /^range-(\d+)$/),
      }
    : null;
}
