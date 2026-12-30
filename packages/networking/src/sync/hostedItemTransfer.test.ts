import { describe, expect, it } from 'vitest';
import {
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  type ActorDocument,
  type ItemDocument,
  type UserDocument,
} from '@delve/shared';
import { ClientStateEngine, HostStateEngine } from './index.js';
import { createMemoryTransportPair } from '../transport/index.js';

const FIELD_1 = '@Check[type:will|dc:27|showdc:gm]{Field one}';
const FIELD_2 = '@Check[type:fortitude|dc:29|showdc:gm]{Field two}';
const SUB_FIELD = '@Check[type:reflex|dc:31|showdc:gm]{Sub field}';
const SPELL_FIELD = '@Check[type:arcana|dc:33|showdc:gm]{Spell field}';

async function joinAs(
  host: HostStateEngine,
  peerId: string,
  user: UserDocument,
): Promise<ClientStateEngine> {
  const pair = createMemoryTransportPair(peerId);
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({
    auth: { displayName: user.name, authMethod: 'user', targetUserId: user.id },
    pingIntervalMs: 0,
  });
  await client.connect(pair.clientLink);
  return client;
}

function sheetUpdate(collection: 'Actor' | 'Item', id: string, patch: Record<string, unknown>) {
  return { type: 'doc.update' as const, collection, id, patch, replace: Object.keys(patch) };
}

function protectedContainer(id: string): ItemDocument {
  return createDocument('Item', {
    id,
    type: 'consumable',
    name: `Container ${id}`,
    system: {
      description: `First ${FIELD_1}`,
      identification: { unidentified: { description: `Second ${FIELD_2}` } },
      subitems: [
        createDocument('Item', {
          id: `${id}-sub`,
          type: 'action',
          name: 'Sub action',
          system: { description: `Sub ${SUB_FIELD}` },
        }),
      ],
      spell: {
        type: 'spell',
        name: 'Stored spell',
        img: '',
        system: { description: `Spell ${SPELL_FIELD}` },
      },
    },
  });
}

async function setup() {
  const gm = createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM });
  const alice = createDocument('User', { id: 'alice', name: 'Alice', role: USER_ROLES.PLAYER });
  const bob = createDocument('User', { id: 'bob', name: 'Bob', role: USER_ROLES.PLAYER });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Item Transfer' }),
    gmUser: gm,
    batchWindowMs: 0,
    rollResolver: {
      prepare: () => ({ formula: '1d20', card: {} }),
      rolled: () => undefined,
      transferItem: () => null,
    },
  });
  host.upsertDocument('User', alice, { broadcast: false });
  host.upsertDocument('User', bob, { broadcast: false });
  const equipment = protectedContainer('box');
  const source = createDocument('Actor', {
    id: 'source',
    name: 'Source',
    type: 'character',
    ownership: {
      default: OWNERSHIP_LEVELS.NONE,
      users: { [alice.id]: OWNERSHIP_LEVELS.OWNER },
    },
    items: [equipment],
  });
  const target = createDocument('Actor', {
    id: 'target',
    name: 'Target',
    type: 'character',
    ownership: {
      default: OWNERSHIP_LEVELS.NONE,
      users: { [alice.id]: OWNERSHIP_LEVELS.OWNER },
    },
    items: [],
  });
  const wrongTarget = createDocument('Actor', {
    id: 'wrong-target',
    name: 'Wrong Target',
    type: 'character',
    ownership: {
      default: OWNERSHIP_LEVELS.NONE,
      users: { [alice.id]: OWNERSHIP_LEVELS.OWNER },
    },
    items: [],
  });
  host.upsertDocument('Actor', source, { broadcast: false });
  host.upsertDocument('Actor', target, { broadcast: false });
  host.upsertDocument('Actor', wrongTarget, { broadcast: false });
  const client = await joinAs(host, 'peer-alice', alice);
  return { host, alice, bob, client, source, target, wrongTarget, equipment };
}

function movedItem(source: ActorDocument, client: ClientStateEngine): ItemDocument {
  const seen = client.getDocument('Actor', source.id)!;
  return structuredClone(seen.items.find((entry) => entry.id === 'box')!);
}

describe('authorized item transfer context', () => {
  it('restores every protected field, subitem and embedded spell once after a confirmed transfer', async () => {
    const { host, client, source, target, wrongTarget } = await setup();
    const filtered = movedItem(source, client);
    const serializedFiltered = JSON.stringify(filtered);
    expect(serializedFiltered).not.toContain('dc:27');
    expect(serializedFiltered).not.toContain('dc:29');
    expect(serializedFiltered).not.toContain('dc:31');
    expect(serializedFiltered).not.toContain('dc:33');
    expect(serializedFiltered).toContain('#j:ec:');

    // The host confirms the transfer to `target`, not to `wrong-target`.
    await client.sendCommand({
      type: 'item.transfer',
      transfer: {
        from: { actorId: source.id },
        to: { actorId: target.id },
        itemId: 'box',
        quantity: 1,
      },
    });
    await client.sendCommand(sheetUpdate('Actor', source.id, { items: [] }));

    // A different receiving actor cannot use the context and does not consume it.
    const wrongCopy = { ...filtered, id: 'box-wrong' };
    const wrongResult = await client.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdate('Actor', wrongTarget.id, { items: [wrongCopy] }),
    );
    expect(wrongResult?.protectedFields).toContain('system.description');
    const storedWrong = host.getDocument('Actor', wrongTarget.id)!.items[0]!;
    expect(String(storedWrong.system['description'])).not.toContain('dc:27');
    expect(JSON.stringify(storedWrong)).not.toContain('#j:');
    expect(JSON.stringify(storedWrong)).not.toContain('jref');

    // The confirmed receiver gets all fields of the whole tree back.
    const result = await client.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdate('Actor', target.id, { items: [filtered] }),
    );
    expect(result?.protectedFields ?? []).toEqual([]);
    const moved = host.getDocument('Actor', target.id)!.items[0]!;
    const identification = (
      moved.system['identification'] as {
        unidentified: { description: string };
      }
    ).unidentified.description;
    const subitem = (moved.system['subitems'] as ItemDocument[])[0]!;
    const spell = moved.system['spell'] as { system: { description: string } };
    expect(String(moved.system['description'])).toContain('dc:27');
    expect(identification).toContain('dc:29');
    expect(String(subitem.system['description'])).toContain('dc:31');
    expect(spell.system.description).toContain('dc:33');
    const serializedMoved = JSON.stringify(moved);
    expect(serializedMoved).not.toContain('#j:');
    expect(serializedMoved).not.toContain('jref');

    // The context is consumed after the whole item was processed.
    const secondCopy = { ...filtered, id: 'box-copy' };
    const afterConsume = await client.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdate('Actor', target.id, {
        items: [...host.getDocument('Actor', target.id)!.items, secondCopy],
      }),
    );
    expect(afterConsume?.protectedFields).toContain('system.description');
    const copied = host
      .getDocument('Actor', target.id)!
      .items.find((entry) => entry.id === 'box-copy')!;
    expect(String(copied.system['description'])).not.toContain('dc:27');
    expect(JSON.stringify(copied)).not.toContain('#j:');
    expect(JSON.stringify(copied)).not.toContain('jref');
  });

  it('does not create transfer permission from an ordinary removal and clears it on disconnect', async () => {
    const { host, alice, client, source, target, equipment } = await setup();
    const filtered = movedItem(source, client);

    // Ordinary removal without item.transfer: no permission to restore into the receiver.
    await client.sendCommand(sheetUpdate('Actor', source.id, { items: [] }));
    const ordinary = await client.sendCommand<{ protectedFields?: string[] }>(
      sheetUpdate('Actor', target.id, { items: [{ ...filtered, id: 'ordinary-copy' }] }),
    );
    expect(ordinary?.protectedFields).toContain('system.description');
    const storedOrdinary = host.getDocument('Actor', target.id)!.items[0]!;
    expect(String(storedOrdinary.system['description'])).not.toContain('dc:27');
    expect(JSON.stringify(storedOrdinary)).not.toContain('#j:');
    expect(JSON.stringify(storedOrdinary)).not.toContain('jref');

    // Restore the original item, then confirm a transfer and disconnect before it is received.
    const restoredSource = host.getDocument('Actor', source.id)!;
    host.upsertDocument('Actor', { ...restoredSource, items: [equipment] });
    await client.sendCommand({
      type: 'item.transfer',
      transfer: {
        from: { actorId: source.id },
        to: { actorId: target.id },
        itemId: 'box',
        quantity: 1,
      },
    });
    host.detachPeer('peer-alice');
    const nextClient = await joinAs(host, 'peer-alice-2', alice);
    const freshFiltered = movedItem(source, nextClient);
    host.upsertDocument('Actor', { ...host.getDocument('Actor', source.id)!, items: [] });
    await nextClient.sendCommand(
      sheetUpdate('Actor', target.id, {
        items: [{ ...freshFiltered, id: 'after-disconnect' }],
      }),
    );
    const afterDisconnect = host
      .getDocument('Actor', target.id)!
      .items.find((entry) => entry.id === 'after-disconnect')!;
    expect(String(afterDisconnect.system['description'])).not.toContain('dc:27');
    expect(JSON.stringify(afterDisconnect)).not.toContain('#j:');
    expect(JSON.stringify(afterDisconnect)).not.toContain('jref');
  });
});
