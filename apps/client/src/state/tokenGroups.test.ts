import { describe, expect, it } from 'vitest';
import { createDocument, tokenGroupOf, withTokenGroup } from '@delve/shared';
import {
  buildMultiTokenSpawnPlan,
  combatantMatchesToken,
  dedupeTokenIdsByGroup,
  extractSharedGroupSystemPatch,
  mergeSharedGroupSystemIntoDelta,
  shouldConfirmCombatantDelete,
  tokensOfCombatant,
} from './tokenGroups';

describe('multi-token troop group helpers', () => {
  it('lays out 4 contiguous 2×2 segments and preserves link intent on unlinked tokens', () => {
    const first = createDocument(
      'Token',
      { name: 'Angelic Chorus', actorId: 'chorus-actor', actorLink: false, x: 100, y: 200, width: 2, height: 2 },
      { id: 'seg-0' },
    );
    const plan = buildMultiTokenSpawnPlan(
      first,
      {
        count: 4,
        offsets: [
          [1, 0],
          [0, 1],
          [1, 1],
        ],
        forceUnlinked: true,
        buildFlags: (group) => ({ pf2e: { troop: { id: group.id, linked: group.linked } } }),
      },
      100,
      { groupId: 'grp-1' },
    );
    expect(plan.firstPatch.actorLink).toBe(false);
    expect(tokenGroupOf({ flags: plan.firstPatch.flags! })).toEqual({ id: 'grp-1', linked: false });
    expect(plan.firstPatch.flags?.pf2e).toMatchObject({ troop: { id: 'grp-1', linked: false } });
    expect(plan.extraTokens.map((t) => [t.x, t.y, t.actorLink])).toEqual([
      [300, 200, false],
      [100, 400, false],
      [300, 400, false],
    ]);

    const linkedFirst = createDocument(
      'Token',
      { name: 'Linked Troop', actorId: 'actor-linked', actorLink: true, x: 0, y: 0, width: 2, height: 2 },
      { id: 'seg-l0' },
    );
    const linkedPlan = buildMultiTokenSpawnPlan(
      linkedFirst,
      { count: 3, offsets: [[1, 0], [0, 1], [1, 1]], forceUnlinked: true },
      100,
    );
    expect(linkedPlan.group).toEqual({ id: 'actor-linked', linked: true });
    expect(linkedPlan.firstPatch.actorLink).toBe(false);
    expect(linkedPlan.extraTokens).toHaveLength(2);
  });

  it('propagates only HP and adjustment across siblings while leaving per-segment conditions intact', () => {
    const shared = extractSharedGroupSystemPatch({
      attributes: { hp: { value: 135, max: 210, temp: 5 }, ac: 32 },
      details: { adjustment: 'elite', blurb: 'custom' },
      conditions: { frightened: 2 },
    });
    expect(shared).toEqual({
      attributes: { hp: { value: 135, max: 210, temp: 5 } },
      details: { adjustment: 'elite' },
    });

    const siblingDelta = {
      system: {
        attributes: { hp: { value: 210, max: 210, temp: 0 } },
        conditions: { prone: true },
      },
      items: [{ id: 'effect-1' }],
    };
    const merged = mergeSharedGroupSystemIntoDelta(siblingDelta, shared!);
    expect(merged).toEqual({
      system: {
        attributes: { hp: { value: 135, max: 210, temp: 5 } },
        details: { adjustment: 'elite' },
        conditions: { prone: true },
      },
      items: [{ id: 'effect-1' }],
    });
  });

  it('deduplicates damage targets per troop group', () => {
    const flagsA = withTokenGroup({}, { id: 'troop-a', linked: false });
    const flagsB = withTokenGroup({}, { id: 'troop-b', linked: false });
    const map = new Map(
      [
        createDocument('Token', { flags: flagsA }, { id: 'a1' }),
        createDocument('Token', { flags: flagsA }, { id: 'a2' }),
        createDocument('Token', { flags: flagsA }, { id: 'a3' }),
        createDocument('Token', {}, { id: 'goblin' }),
        createDocument('Token', { flags: flagsB }, { id: 'b1' }),
        createDocument('Token', { flags: flagsB }, { id: 'b2' }),
      ].map((t) => [t.id, t]),
    );
    expect(
      dedupeTokenIdsByGroup(['a1', 'a2', 'goblin', 'a3', 'b1', 'b2'], (id) => map.get(id)),
    ).toEqual(['a1', 'goblin', 'b1']);
  });

  it('matches combatant segments and only confirms deletion when every segment of a troop is deleted', () => {
    const flags = withTokenGroup({}, { id: 'grp-t', linked: false });
    const s1 = createDocument('Token', { flags }, { id: 's1' });
    const s2 = createDocument('Token', { flags }, { id: 's2' });
    const s3 = createDocument('Token', { flags }, { id: 's3' });
    const solo = createDocument('Token', {}, { id: 'solo' });
    const troopCombatant = createDocument('Combatant', {
      tokenId: 's1',
      sceneId: 'sc1',
      tokenGroupId: 'grp-t',
    });
    const soloCombatant = createDocument('Combatant', { tokenId: 'solo', sceneId: 'sc1' });

    expect(combatantMatchesToken(troopCombatant, s3, 'sc1')).toBe(true);
    expect(tokensOfCombatant(troopCombatant, [s1, s2, s3, solo], 'sc1').map((t) => t.id)).toEqual([
      's1',
      's2',
      's3',
    ]);

    // Deleting 1 or 2 of 3 segments does not trigger combatant-delete confirmation
    expect(shouldConfirmCombatantDelete(['s1'], [troopCombatant], [s1, s2, s3], 'sc1')).toBe(false);
    expect(shouldConfirmCombatantDelete(['s1', 's2'], [troopCombatant], [s1, s2, s3], 'sc1')).toBe(
      false,
    );
    // Deleting all surviving segments DOES trigger confirmation
    expect(
      shouldConfirmCombatantDelete(['s1', 's2', 's3'], [troopCombatant], [s1, s2, s3], 'sc1'),
    ).toBe(true);
    expect(shouldConfirmCombatantDelete(['s3'], [troopCombatant], [s3], 'sc1')).toBe(true);
    // Non-troop combatant still prompts
    expect(shouldConfirmCombatantDelete(['solo'], [soloCombatant], [solo], 'sc1')).toBe(true);
  });
});
