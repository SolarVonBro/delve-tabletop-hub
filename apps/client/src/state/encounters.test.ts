import { describe, expect, it } from 'vitest';
import {
  CombatTrackerEngine,
  createDocument,
  tokenGroupMembers,
  withTokenGroup,
  type ActorDocument,
  type TokenDocument,
} from '@delve/shared';
import {
  addTokensToCombat,
  combatantOfToken,
  followWorld,
  removeTokensFromCombat,
  type EncounterWorld,
} from './encounters';

function makeWorld() {
  const actors = new Map<string, ActorDocument>();
  const tokens = new Map<string, TokenDocument>();
  const owned = new Set<string>();
  const put = (id: string, type = 'npc', more: Partial<TokenDocument> = {}) => {
    actors.set(id, createDocument('Actor', { name: id, type, img: `${id}.webp` }, { id }));
    tokens.set(id, createDocument('Token', { name: id, actorId: id, ...more }, { id }));
  };
  const world: EncounterWorld = {
    tracker: new CombatTrackerEngine(),
    place(id) {
      if (id === 'unknown') return undefined;
      const token = tokens.get(id);
      return token ? { token, sceneId: 's1' } : null;
    },
    groupTokens: (groupId) => tokenGroupMembers(groupId, [...tokens.values()]),
    actorOf: (token) => actors.get(token.actorId ?? '') ?? null,
    hasPlayerOwner: (actor) => owned.has(actor.id),
    excludedAs: (actor) => (actor.type === 'familiar' ? 'Minion' : null),
    membersOf: (actor) => (actor.type === 'party' ? ['Hero', 'Cat', 'Away', 'Mage'] : null),
    tokenOf: (actorId) => tokens.get(actorId) ?? null,
  };
  const { id } = world.tracker.createCombat({ activate: true });
  const fighters = () => world.tracker.getCombat(id)!.combatants;
  return { world, id, tokens, owned, put, fighters };
}

describe('tokens in an encounter', () => {
  it('enter it once, hidden ones stay hidden, minions stay out', () => {
    const { world, id, put, owned, fighters } = makeWorld();
    put('Hero', 'character');
    put('Orc', 'npc', { hidden: true });
    put('Cat', 'familiar');
    owned.add('Hero');
    const add = () => addTokensToCombat(world, id, ['Hero', 'Orc', 'Cat', 'Orc', 'nobody']);
    expect(add()).toEqual([{ name: 'Cat', kind: 'Minion' }]);
    add();
    const seen = fighters().map(({ name, hidden, isNpc, img, sceneId }) => ({ name, hidden, isNpc, img, sceneId }));
    expect(seen).toEqual([
      { name: 'Hero', hidden: false, isNpc: false, img: 'Hero.webp', sceneId: 's1' },
      { name: 'Orc', hidden: true, isNpc: true, img: 'Orc.webp', sceneId: 's1' },
    ]);
  });

  it('of a party give way to its members', () => {
    const { world, id, put, fighters } = makeWorld();
    for (const name of ['Hero', 'Mage']) put(name, 'character');
    put('Cat', 'familiar');
    put('Party', 'party', { hidden: true });
    addTokensToCombat(world, id, ['Hero']);
    expect(addTokensToCombat(world, id, ['Party'])).toEqual([]);
    expect(fighters().map((c) => [c.name, c.hidden])).toEqual([['Hero', false], ['Mage', true]]);
  });

  it('get a combatant for a roll of initiative when they have none', () => {
    const { world, id, put, fighters } = makeWorld();
    put('Orc');
    put('Cat', 'familiar');
    const first = combatantOfToken(world, id, 'Orc');
    expect(first?.name).toBe('Orc');
    expect(combatantOfToken(world, id, 'Orc')?.id).toBe(first?.id);
    expect(combatantOfToken(world, id, 'Cat')).toBeNull();
    expect(fighters()).toHaveLength(1);
  });

  it('take their combatants along: a new name, a new owner, a deleted token', () => {
    const { world, id, put, tokens, owned, fighters } = makeWorld();
    put('A');
    put('B');
    put('C');
    addTokensToCombat(world, id, ['A', 'B', 'C']);
    world.tracker.setInitiatives(id, [
      { id: fighters()[0]!.id, value: 20 },
      { id: fighters()[1]!.id, value: 15 },
      { id: fighters()[2]!.id, value: 10 },
    ]);
    world.tracker.move(id, 'start');
    tokens.set('B', { ...tokens.get('B')!, name: 'Boss' });
    owned.add('C');
    expect(followWorld(world)).toEqual([]);
    expect(fighters().map((c) => [c.name, c.isNpc])).toEqual([['A', true], ['Boss', true], ['C', false]]);
    tokens.delete('A');
    expect(followWorld(world)[0]?.started?.combatant.name).toBe('Boss');
    expect(removeTokensFromCombat(world, id, ['C'])).toEqual([]);
    expect(removeTokensFromCombat(world, id, ['B', 'zzz'])).toHaveLength(1);
    expect(fighters()).toEqual([]);
  });

  it('are left alone while the scenes are not loaded', () => {
    const { world, id, fighters } = makeWorld();
    world.tracker.addCombatant(id, { name: 'Far', tokenId: 'unknown' });
    world.tracker.addCombatant(id, { name: 'By hand' });
    expect(followWorld(world)).toEqual([]);
    expect(fighters()).toHaveLength(2);
  });

  it('merges multi-segment troop tokens into one combatant and keeps it until the last segment dies', () => {
    const { world, id, tokens, put, fighters } = makeWorld();
    const troopFlags = withTokenGroup({}, { id: 'troop-grp', linked: false });
    put('Chorus', 'npc', { flags: troopFlags });
    const baseActorId = tokens.get('Chorus')!.actorId!;
    for (const segId of ['seg-2', 'seg-3', 'seg-4']) {
      tokens.set(
        segId,
        createDocument('Token', { name: 'Chorus', actorId: baseActorId, flags: troopFlags }, { id: segId }),
      );
    }

    // Adding all 4 segments creates ONE combatant
    addTokensToCombat(world, id, ['Chorus', 'seg-2', 'seg-3', 'seg-4']);
    expect(fighters()).toHaveLength(1);
    expect(fighters()[0]).toMatchObject({ tokenId: 'Chorus', tokenGroupId: 'troop-grp' });

    // Rolling initiative from segment 3 reuses the single combatant
    expect(combatantOfToken(world, id, 'seg-3')?.id).toBe(fighters()[0]!.id);
    expect(fighters()).toHaveLength(1);

    // Deleting the lead segment ('Chorus') keeps the combatant alive and re-points tokenId to seg-2
    tokens.delete('Chorus');
    expect(followWorld(world)).toEqual([]);
    expect(fighters()).toHaveLength(1);
    expect(fighters()[0]!.tokenId).toBe('seg-2');

    // Deleting remaining segments finally removes the combatant
    tokens.delete('seg-2');
    tokens.delete('seg-3');
    expect(followWorld(world)).toEqual([]);
    expect(fighters()).toHaveLength(1);
    expect(fighters()[0]!.tokenId).toBe('seg-4');
    tokens.delete('seg-4');
    followWorld(world);
    expect(fighters()).toEqual([]);

    // Re-add and verify removing via any segment removes the troop combatant
    tokens.set('seg-4', createDocument('Token', { name: 'Chorus', actorId: baseActorId, flags: troopFlags }, { id: 'seg-4' }));
    tokens.set('seg-5', createDocument('Token', { name: 'Chorus', actorId: baseActorId, flags: troopFlags }, { id: 'seg-5' }));
    addTokensToCombat(world, id, ['seg-4']);
    removeTokensFromCombat(world, id, ['seg-5']);
    expect(fighters()).toEqual([]);
  });
});
