import { hasPlayerOwner, type ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { rec } from '../../hud/shared.js';

/** Those who get a share of the coins: characters of the players, without companions of theirs. */
export function shareTakers(ctx: SheetContext<ActorDocument>): ActorDocument[] {
  const users = ctx.getWorldUsers();
  return ctx.getWorldActors().filter((actor) => {
    const { value } = rec(actor.system.traits);
    const isCompanion = Array.isArray(value) && value.some((it) => COMPANIONS.has(String(it)));
    return actor.type === 'character' && hasPlayerOwner(actor, users) && !isCompanion;
  });
}
const COMPANIONS: ReadonlySet<string> = new Set(['minion', 'eidolon']);
