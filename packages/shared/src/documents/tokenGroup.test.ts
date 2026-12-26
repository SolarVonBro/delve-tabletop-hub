import { describe, expect, it } from 'vitest';
import {
  CombatTrackerEngine,
  createDocument,
  stripTokenGroupFlags,
  tokenGroupMembers,
  tokenGroupOf,
  tokenGroupSiblings,
  withTokenGroup,
} from '../index.js';

describe('tokenGroup helpers & Combatant tokenGroupId', () => {
  it('reads flags.core.tokenGroup, falls back to flags.pf2e.troop, and strips prototype flags', () => {
    const core = createDocument('Token', {
      flags: withTokenGroup({}, { id: 'grp-1', linked: false }),
    });
    expect(tokenGroupOf(core)).toEqual({ id: 'grp-1', linked: false });

    const foundry = createDocument('Token', {
      flags: { pf2e: { troop: { id: 'troop-a', linked: true }, linkToActorSize: true } },
    });
    expect(tokenGroupOf(foundry)).toEqual({ id: 'troop-a', linked: true });

    const stripped = stripTokenGroupFlags({
      core: { tokenGroup: { id: 'grp-1', linked: false }, keep: 1 },
      pf2e: { troop: { id: 'grp-1', linked: false }, linkToActorSize: true },
    });
    expect(stripped).toEqual({ core: { keep: 1 }, pf2e: { linkToActorSize: true } });
    expect(tokenGroupOf({ flags: stripped })).toBeNull();
  });

  it('finds group members and siblings on a scene', () => {
    const flagsA = withTokenGroup({}, { id: 'grp-a', linked: false });
    const flagsB = withTokenGroup({}, { id: 'grp-b', linked: false });
    const a1 = createDocument('Token', { flags: flagsA }, { id: 'a1' });
    const a2 = createDocument('Token', { flags: flagsA }, { id: 'a2' });
    const b1 = createDocument('Token', { flags: flagsB }, { id: 'b1' });
    const solo = createDocument('Token', {}, { id: 'solo' });
    const all = [a1, a2, b1, solo];

    expect(tokenGroupMembers('grp-a', all).map((t) => t.id)).toEqual(['a1', 'a2']);
    expect(tokenGroupSiblings(a1, all).map((t) => t.id)).toEqual(['a2']);
    expect(tokenGroupSiblings(solo, all)).toEqual([]);
  });

  it('stores tokenGroupId on Combatant and lets followTokens re-point tokenId to a surviving segment', () => {
    const tracker = new CombatTrackerEngine();
    const combat = tracker.createCombat({ activate: true });
    const added = tracker.addCombatant(combat.id, {
      name: 'Angelic Chorus',
      tokenId: 'seg-1',
      actorId: 'actor-1',
      sceneId: 'scene-1',
      tokenGroupId: 'grp-1',
      tokenGroupLinked: false,
    });
    expect(added.tokenGroupId).toBe('grp-1');
    expect(added.tokenGroupLinked).toBe(false);

    // Segment 1 is deleted, segment 2 survives: followTokens re-points tokenId without dropping combatant.
    const turns = tracker.followTokens((c) =>
      c.tokenGroupId === 'grp-1'
        ? { name: 'Angelic Chorus', img: '', isNpc: true, tokenId: 'seg-2' }
        : undefined,
    );
    expect(turns).toEqual([]);
    const updated = tracker.getCombat(combat.id)!.combatants[0]!;
    expect(updated.tokenId).toBe('seg-2');
    expect(updated.tokenGroupId).toBe('grp-1');
  });
});
