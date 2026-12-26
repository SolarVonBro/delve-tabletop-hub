import type { EncounterView } from '@delve/sdk';
import type { ActorDocument } from '@delve/shared';

const THREAT_LEVELS = ['trivial', 'low', 'moderate', 'severe', 'extreme'];

/**
 * What the running encounter means for the rules of a creature (`createEncounterRollOptions`): the round,
 * its place in the order, what it rolled for initiative. Empty for those who have not rolled yet.
 */
export function encounterRollOptions(
  actor: ActorDocument,
  combat: EncounterView | null | undefined,
  tokenId?: string | null,
): string[] {
  if (!combat) return [];
  // A familiar acts on the turn of its master
  const master = actor.type === 'familiar' ? (actor.system.master as { id?: string } | undefined)?.id : null;
  const id = master || actor.id;
  const participants = combat.combatants
    .filter((c) => c.initiative !== null)
    .sort((a, b) => Number(b.initiative) - Number(a.initiative));
  const rank = participants.findIndex(
    (c) =>
      (tokenId && !master && (c.tokenId === tokenId || c.tokenIds?.includes(tokenId))) ||
      (c.linked && c.actorId === id),
  );
  const own = participants[rank];
  if (!own) return [];
  const { threat } = combat;
  const place = 'self:participant:initiative';
  return [
    'encounter',
    ...(threat ? [`encounter:threat:${THREAT_LEVELS.indexOf(threat)}`, `encounter:threat:${threat}`] : []),
    `encounter:round:${combat.round}`,
    `encounter:turn:${combat.turn + 1}`,
    ...(combat.combatants[combat.turn] === own ? ['self:participant:own-turn'] : []),
    `${place}:roll:${Math.trunc(Number(own.initiative))}`,
    `${place}:rank:${rank + 1}`,
    ...(own.statistic ? [`${place}:stat:${own.statistic}`] : []),
  ];
}
