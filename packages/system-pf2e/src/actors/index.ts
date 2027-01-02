export * from './attributeBuild.js';
import type { ActorDocument } from '@delve/shared';
import { placeRollOptions } from '../scene/environment.js';
import { encounterRollOptions } from './encounterOptions.js';
import { prepareCharacterData, type Pf2ePrepareOptions } from './prepareCharacter.js';
import { prepareNpcData } from './prepareNpc.js';
import {
  prepareFamiliarData,
  prepareHazardData,
  prepareLootData,
  preparePartyData,
  prepareVehicleData,
} from './prepareOtherActors.js';

export * from './dcMath.js';
export * from './defenses.js';
export * from './itemEvents.js';
export * from './conditionState.js';
export * from './actorEvents.js';
export * from './prepareItem.js';
export * from './livePreparation.js';
export * from './characterBuild.js';
export * from './prepareCharacter.js';
export * from './npcStrikes.js';
export * from './weaponUsages.js';
export * from './prepareNpc.js';
export * from './recallKnowledge.js';
export * from './sanctification.js';
export * from './traitImmunities.js';
export * from './prepareOtherActors.js';

/**
 * Unified PF2e Actor Preparation Dispatcher covering all 7 PF2e Remaster actor types.
 */
export function preparePf2eActor(
  actor: ActorDocument,
  given: Pf2ePrepareOptions = {},
): ActorDocument {
  const situation = [
    ...encounterRollOptions(actor, given.encounter, given.tokenId),
    ...placeRollOptions(given.getPlace?.(actor.id, given.tokenId ?? undefined)),
  ];
  const options =
    situation.length > 0
      ? { ...given, extraRollOptions: [...(given.extraRollOptions ?? []), ...situation] }
      : given;
  switch (actor.type) {
    case 'character':
      return prepareCharacterData(actor, options);
    case 'npc':
      return prepareNpcData(actor, options);
    case 'hazard':
      return prepareHazardData(actor, options);
    case 'loot':
      return prepareLootData(actor);
    case 'vehicle':
      return prepareVehicleData(actor, options);
    case 'familiar':
      return prepareFamiliarData(actor, options);
    case 'party':
      return preparePartyData(actor, options);
    default:
      return actor;
  }
}
export * from './attackEffects.js';
export * from './actorView.js';
