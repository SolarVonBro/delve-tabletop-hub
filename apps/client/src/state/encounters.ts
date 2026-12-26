import {
  tokenGroupOf,
  type ActorDocument,
  type CombatTrackerEngine,
  type CombatantDocument,
  type CombatantLook,
  type TokenDocument,
  type TurnChange,
} from '@delve/shared';
import { combatantMatchesToken } from './tokenGroups';

/** What the encounters need to know about the world. */
export interface EncounterWorld {
  readonly tracker: CombatTrackerEngine;
  /** A token anywhere in the world; `undefined` = the scenes are not loaded yet, `null` = it is gone. */
  place(tokenId: string): { readonly token: TokenDocument; readonly sceneId: string } | null | undefined;
  /** All surviving tokens of a multi-token group (`undefined` while scenes are not loaded yet). */
  groupTokens?(
    groupId: string,
    sceneId: string | null,
    linked: boolean,
  ): readonly TokenDocument[] | undefined;
  actorOf(token: TokenDocument): ActorDocument | null;
  hasPlayerOwner(actor: ActorDocument): boolean;
  /** Kind of creature that never rolls initiative of its own; `null` = it does. */
  excludedAs(actor: ActorDocument): string | null;
  /** Actors that enter instead of a group: the members of a party. */
  membersOf(actor: ActorDocument): readonly string[] | null;
  /** The linked token of an actor on a scene. */
  tokenOf(actorId: string, sceneId: string): TokenDocument | null;
}

/** A creature that was left out of the encounter, and what it is. */
export interface EncounterExclusion {
  readonly name: string;
  readonly kind: string;
}

function lookOf(world: EncounterWorld, token: TokenDocument): CombatantLook {
  const actor = world.actorOf(token);
  return {
    name: token.name || actor?.name || '?',
    img: token.texture.src || actor?.img || '',
    isNpc: !actor || !world.hasPlayerOwner(actor),
  };
}

const groupKeyOf = (groupId: string, sceneId: string | null, linked: boolean): string =>
  `${groupId}_${linked ? 'linked' : (sceneId ?? '')}`;

/** Tokens enter an encounter (`TokenDocument.createCombatants`); those that are in it already stay as they are. */
export function addTokensToCombat(
  world: EncounterWorld,
  combatId: string,
  tokenIds: readonly string[],
): EncounterExclusion[] {
  const combatants = world.tracker.getCombat(combatId)?.combatants ?? [];
  const present = new Set(combatants.map((c) => c.tokenId));
  const presentGroups = new Set(
    combatants
      .filter((c) => c.tokenGroupId)
      .map((c) => groupKeyOf(c.tokenGroupId!, c.sceneId, c.tokenGroupLinked)),
  );
  const fighting = new Set(combatants.map((c) => c.actorId));
  const excluded: EncounterExclusion[] = [];

  const add = (token: TokenDocument, sceneId: string, hidden: boolean): void => {
    const group = tokenGroupOf(token);
    if (group) {
      const key = groupKeyOf(group.id, sceneId, group.linked);
      if (presentGroups.has(key)) return;
      presentGroups.add(key);
      present.add(token.id);
      fighting.add(token.actorId);
      world.tracker.addCombatant(combatId, {
        ...lookOf(world, token),
        tokenId: token.id,
        actorId: token.actorId,
        sceneId,
        tokenGroupId: group.id,
        tokenGroupLinked: group.linked,
        hidden,
      });
      return;
    }
    if (present.has(token.id)) return;
    present.add(token.id);
    fighting.add(token.actorId);
    world.tracker.addCombatant(combatId, {
      ...lookOf(world, token),
      tokenId: token.id,
      actorId: token.actorId,
      sceneId,
      hidden,
    });
  };

  for (const id of new Set(tokenIds)) {
    const placed = world.place(id);
    if (!placed) continue;
    const { token, sceneId } = placed;
    const actor = world.actorOf(token);
    const members = actor && world.membersOf(actor);
    if (members) {
      for (const memberId of members) {
        const own = fighting.has(memberId) ? null : world.tokenOf(memberId, sceneId);
        const member = own && world.actorOf(own);
        if (own && member && !world.excludedAs(member)) add(own, sceneId, token.hidden);
      }
      continue;
    }
    const group = tokenGroupOf(token);
    const alreadyIn =
      present.has(id) ||
      (group !== null && presentGroups.has(groupKeyOf(group.id, sceneId, group.linked)));
    const kind = actor && !alreadyIn ? world.excludedAs(actor) : null;
    if (kind) excluded.push({ name: token.name || actor!.name, kind });
    else add(token, sceneId, token.hidden);
  }
  return excluded;
}

export function removeTokensFromCombat(
  world: EncounterWorld,
  combatId: string,
  tokenIds: readonly string[],
): TurnChange[] {
  const placedTokens = tokenIds
    .map((id) => world.place(id))
    .filter((p): p is { readonly token: TokenDocument; readonly sceneId: string } => Boolean(p));
  const idSet = new Set(tokenIds);
  const leaving = world.tracker
    .getCombat(combatId)
    ?.combatants.filter(
      (c) =>
        (c.tokenId !== null && idSet.has(c.tokenId)) ||
        placedTokens.some(({ token, sceneId }) => combatantMatchesToken(c, token, sceneId)),
    );
  return (leaving ?? []).flatMap((c) => world.tracker.removeCombatant(combatId, c.id) ?? []);
}

/** The combatant of a token, which enters the encounter now if it has to (`CombatantPF2e.fromActor`). */
export function combatantOfToken(
  world: EncounterWorld,
  combatId: string,
  tokenId: string,
): CombatantDocument | null {
  const placed = world.place(tokenId);
  const find = (): CombatantDocument | null => {
    const list = world.tracker.getCombat(combatId)?.combatants ?? [];
    if (placed) {
      return list.find((c) => combatantMatchesToken(c, placed.token, placed.sceneId)) ?? null;
    }
    return list.find((c) => c.tokenId === tokenId) ?? null;
  };
  const existing = find();
  if (existing) return existing;
  addTokensToCombat(world, combatId, [tokenId]);
  return find();
}

/** Names, pictures and owners of the combatants after a change of the world; those without a token leave. */
export function followWorld(world: EncounterWorld): TurnChange[] {
  return world.tracker.followTokens((combatant) => {
    if (combatant.tokenGroupId && world.groupTokens) {
      const members = world.groupTokens(
        combatant.tokenGroupId,
        combatant.sceneId,
        combatant.tokenGroupLinked,
      );
      if (members === undefined) return undefined;
      if (members.length === 0) return null;
      const rep = members.find((tok) => tok.id === combatant.tokenId) ?? members[0]!;
      return { ...lookOf(world, rep), tokenId: rep.id };
    }
    if (!combatant.tokenId) return undefined;
    const placed = world.place(combatant.tokenId);
    return placed ? lookOf(world, placed.token) : placed;
  });
}
