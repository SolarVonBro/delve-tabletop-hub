import { describe, expect, it } from 'vitest';
import {
  createDocument,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  type JournalEntryDocument,
  type NoteDocument,
} from '@delve/shared';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine } from './clientEngine.js';
import { HostStateEngine } from './hostEngine.js';

const { NONE, LIMITED, OBSERVER } = OWNERSHIP_LEVELS;

async function setup(access: number) {
  const entry = createDocument('JournalEntry', {
    id: 'inn',
    name: 'Inn',
    ownership: { default: access },
    pages: [
      createDocument('JournalPage', {
        id: 'bar',
        type: 'text',
        name: 'Bar',
        content: '<p>Ale</p>',
      }),
    ],
  });
  const scene = createDocument('Scene', {
    active: true,
    notes: [
      createDocument('Note', { id: 'pin', entryId: 'inn', pageId: 'bar' }),
      createDocument('Note', { id: 'plain', text: 'Well' }),
    ],
  });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Pins', activeSceneId: scene.id }),
    gmUser: createDocument('User', { name: 'GM', role: USER_ROLES.GM }),
    batchWindowMs: 0,
  });
  host.upsertDocument('JournalEntry', entry, { broadcast: false });
  host.upsertDocument('Scene', scene, { broadcast: false });
  const pair = createMemoryTransportPair('Ann');
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({ auth: { displayName: 'Ann', authMethod: 'guest' } });
  await client.connect(pair.clientLink);
  const pins = (): NoteDocument[] => client.getDocument('Scene', scene.id)?.notes ?? [];
  const entryOf = () => client.getDocument('JournalEntry', 'inn') as JournalEntryDocument | null;
  const users = entry.ownership.users;
  const change = async (patch: Partial<JournalEntryDocument>): Promise<void> => {
    host.upsertDocument('JournalEntry', { ...entry, ...patch });
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  const allow = (level: number) => change({ ownership: { default: level as never, users } });
  return { host, entry, pins, entryOf, change, allow };
}

describe('pins of a journal entry that changes', () => {
  it('come to a player with the access and go with it', async () => {
    const { pins, entryOf, allow } = await setup(NONE);
    expect(pins().map(({ id }) => id)).toEqual(['plain']);
    expect(entryOf() ?? null).toBeNull();

    await allow(OBSERVER);
    expect(pins().map(({ id }) => id)).toContain('pin');
    expect(entryOf()?.pages[0]?.content).toBe('<p>Ale</p>');

    await allow(NONE);
    expect(pins().map(({ id }) => id)).toEqual(['plain']);
    expect(entryOf() ?? null).toBeNull();
  });

  it('take the new name of a page that stays closed', async () => {
    const { entry, pins, entryOf, change } = await setup(LIMITED);
    const name = (): string | undefined => pins().find(({ id }) => id === 'pin')?.text;
    expect(name()).toBe('Bar');
    expect(entryOf()?.pages).toEqual([]);
    await change({ pages: [{ ...entry.pages[0]!, name: 'Cellar' }] });
    expect(name()).toBe('Cellar');
  });

  it('go when the entry is deleted', async () => {
    const { host, pins } = await setup(OBSERVER);
    expect(pins()).toHaveLength(2);
    host.deleteDocument('JournalEntry', 'inn');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(pins().map(({ id }) => id)).toEqual(['plain']);
  });
});
