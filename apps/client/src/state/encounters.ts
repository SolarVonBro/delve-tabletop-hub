import type {
  ActorDocument,
  CombatTrackerEngine,
  CombatantDocument,
  CombatantLook,
  TokenDocument,
  TurnChange,
} from '@delve/shared';

/** What the encounters need to know about the world. */
export interface EncounterWorld {
  readonly tracker: CombatTrackerEngine;
  /** A token anywhere in the world; `undefined` = the scenes are not loaded yet, `null` = it is gone. */
  place(tokenId: string): { readonly token: TokenDocument; readonly sceneId: string } | null | undefined;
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

/** Tokens enter an encounter (`TokenDocument.createCombatants`); those that are in it already stay as they are. */
export function addTokensToCombat(
  world: EncounterWorld,
  combatId: string,
  tokenIds: readonly string[],
): EncounterExclusion[] {
  const combatants = world.tracker.getCombat(combatId)?.combatants ?? [];
  const present = new Set(combatants.map((c) => c.tokenId));
  const fighting = new Set(combatants.map((c) => c.actorId));
  const excluded: EncounterExclusion[] = [];

  const add = (token: TokenDocument, sceneId: string, hidden: boolean): void => {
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
    const kind = actor && !present.has(id) ? world.excludedAs(actor) : null;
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
  const leaving = world.tracker
    .getCombat(combatId)
    ?.combatants.filter((c) => c.tokenId !== null && tokenIds.includes(c.tokenId));
  return (leaving ?? []).flatMap((c) => world.tracker.removeCombatant(combatId, c.id) ?? []);
}

/** The combatant of a token, which enters the encounter now if it has to (`CombatantPF2e.fromActor`). */
export function combatantOfToken(
  world: EncounterWorld,
  combatId: string,
  tokenId: string,
): CombatantDocument | null {
  const find = (): CombatantDocument | null =>
    world.tracker.getCombat(combatId)?.combatants.find((c) => c.tokenId === tokenId) ?? null;
  const existing = find();
  if (existing) return existing;
  addTokensToCombat(world, combatId, [tokenId]);
  return find();
}

/** Names, pictures and owners of the combatants after a change of the world; those without a token leave. */
export function followWorld(world: EncounterWorld): TurnChange[] {
  return world.tracker.followTokens((combatant) => {
    if (!combatant.tokenId) return undefined;
    const placed = world.place(combatant.tokenId);
    return placed ? lookOf(world, placed.token) : placed;
  });
}
