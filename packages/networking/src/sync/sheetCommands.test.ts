import { describe, expect, it } from 'vitest';
import {
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  computeDegreeOfSuccess,
  createDocument,
} from '@delve/shared';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine, HostStateEngine, sanitizeRollCard } from './index.js';

async function setup() {
  const storage = new MemoryStorageAdapter();
  await storage.open();
  const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
  const hero = createDocument('Actor', {
    name: 'Hero',
    type: 'character',
    ownership: { default: OWNERSHIP_LEVELS.OWNER, users: {} },
    system: { conditions: { frightened: 2, prone: true }, hp: 20 },
  });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Sheets' }),
    gmUser: gm,
    storage,
    batchWindowMs: 0,
  });
  host.upsertDocument('Actor', hero, { broadcast: false });
  const pair = createMemoryTransportPair('peer_player');
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({ auth: { displayName: 'Player', authMethod: 'guest' } });
  await client.connect(pair.clientLink);
  return { host, client, hero };
}

describe('sheet commands from players (phase 19)', () => {
  it('rolls a sheet card on the host with the modifier breakdown, DC and degree of success', async () => {
    const { host, client, hero } = await setup();
    await client.sendCommand({
      type: 'chat.roll',
      formula: '1d20+9',
      flavor: 'Longsword Strike',
      rollMode: 'public',
      card: {
        kind: 'attack',
        modifiers: [
          { label: 'Strength', value: 4, type: 'ability' },
          { label: 'Trained', value: 3, type: 'proficiency' },
          { label: 'Frightened', value: -2, type: 'status', suppressed: true },
        ],
        traits: ['versatile-p'],
        dc: 18,
        damageFormula: '1d8+4',
        damageType: 'slashing',
      },
      speaker: { actorId: hero.id },
    });

    const [msg] = host.listDocuments('ChatMessage');
    const roll = msg!.rolls[0] as Record<string, unknown>;
    expect(msg!.flavor).toBe('Longsword Strike');
    expect(msg!.speaker.actor).toBe(hero.id);
    expect(roll['kind']).toBe('attack');
    expect(roll['dc']).toBe(18);
    expect(roll['damageFormula']).toBe('1d8+4');
    expect(roll['traits']).toEqual(['versatile-p']);
    expect(roll['modifiers']).toEqual([
      { label: 'Strength', modifier: 4, type: 'ability', enabled: true, suppressed: false },
      { label: 'Trained', modifier: 3, type: 'proficiency', enabled: true, suppressed: false },
      { label: 'Frightened', modifier: -2, type: 'status', enabled: true, suppressed: true },
    ]);
    const terms = roll['terms'] as Array<{ faces?: number; results?: Array<{ value: number }> }>;
    const natural = terms.find((t) => t.faces === 20)!.results![0]!.value;
    expect(roll['degreeOfSuccess']).toBe(
      computeDegreeOfSuccess(roll['total'] as number, 18, natural),
    );

    // The player receives the same card through the session.
    const seen = client.listDocuments('ChatMessage')[0]!.rolls[0] as Record<string, unknown>;
    expect(seen['modifiers']).toEqual(roll['modifiers']);
    expect(seen['degreeOfSuccess']).toBe(roll['degreeOfSuccess']);
  });

  it('never trusts a card: sizes are bounded, junk is dropped and the degree is recomputed', () => {
    const card = sanitizeRollCard({
      kind: 'exploit',
      modifiers: [...Array.from({ length: 100 }, (_, i) => ({ label: `m${i}`, value: 1 }))],
      traits: ['x'.repeat(500), 42],
      dc: 'NaN',
      degreeOfSuccess: 'criticalSuccess',
      damageFormula: 'd'.repeat(1000),
      __proto__: { polluted: true },
    });
    expect(card.kind).toBeUndefined();
    expect(card.modifiers).toHaveLength(48);
    expect(card.traits).toEqual(['x'.repeat(40)]);
    expect(card.dc).toBeUndefined();
    expect(card.degreeOfSuccess).toBeUndefined();
    expect(card.damageFormula).toHaveLength(200);
    expect(sanitizeRollCard({ modifiers: [{ label: 'a', value: Infinity }] }).modifiers).toEqual(
      [],
    );
    expect(sanitizeRollCard(null)).toEqual({});
  });

  it('replaces whole fields on request so removed keys disappear, but never ownership', async () => {
    const { host, client, hero } = await setup();

    // Default deep merge keeps keys the patch does not mention.
    await client.sendCommand({
      type: 'doc.update',
      collection: 'Actor',
      id: hero.id,
      patch: { system: { conditions: { prone: false } } },
    });
    expect(host.getDocument('Actor', hero.id)!.system['conditions']).toEqual({
      frightened: 2,
      prone: false,
    });

    // `replace` drops what the sheet removed (the condition list is now just `prone: false`).
    await client.sendCommand({
      type: 'doc.update',
      collection: 'Actor',
      id: hero.id,
      patch: {
        system: { conditions: { prone: false }, hp: 15 },
        ownership: { default: OWNERSHIP_LEVELS.NONE, users: {} },
      },
      replace: ['system', 'ownership', 'id'],
    });
    const stored = host.getDocument('Actor', hero.id)!;
    expect(stored.system).toEqual({ conditions: { prone: false }, hp: 15 });
    expect(stored.id).toBe(hero.id);
    expect(stored.ownership.default).toBe(OWNERSHIP_LEVELS.OWNER);
    expect(client.getDocument('Actor', hero.id)!.system).toEqual({
      conditions: { prone: false },
      hp: 15,
    });
  });
});
