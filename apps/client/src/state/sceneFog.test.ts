import { describe, expect, it, vi } from 'vitest';
import {
  MemoryStorageAdapter,
  USER_ROLES,
  createDocument,
  encodeFogRleBase64,
  fogDocumentId,
  readFogCells,
} from '@delve/shared';
import { HostStateEngine } from '@delve/networking';
import { FogArchive, SceneFog } from './sceneFog';

const SIZE = { cols: 10, rows: 10 };
const cells = (...indexes: number[]): Uint8Array => {
  const out = new Uint8Array(100);
  for (const index of indexes) out[index] = 1;
  return out;
};
const indexes = (grid: Uint8Array): number[] =>
  [...grid].flatMap((cell, index) => (cell ? [index] : []));

async function setup() {
  const storage = new MemoryStorageAdapter();
  await storage.open();
  const scene = { id: 'hall', sharedFog: false };
  const shown = { party: [] as number[], own: [] as number[] };
  const changed = vi.fn();
  const archive = new FogArchive({
    storage,
    worldId: 'world',
    onChanged: (sceneId) => {
      changed(sceneId);
      fog.show();
    },
  });
  const fog = new SceneFog({
    archive,
    getCanvas: () => ({
      getFogGrid: () => ({ sceneId: scene.id, ...SIZE }),
      setPartyFog: (grid) => (shown.party = indexes(grid)),
      setExploredFog: (grid) => (shown.own = indexes(grid)),
    }),
    getScene: () => scene,
    getGmId: () => 'gm',
  });
  const explore = (userId: string | null, ...seen: number[]): void =>
    archive.put(
      createDocument('FogExploration', {
        id: fogDocumentId(scene.id, userId),
        sceneId: scene.id,
        userId,
        shared: userId === null,
        explored: encodeFogRleBase64(cells(...seen)),
        ...SIZE,
      }),
    );
  const stored = (userId: string | null): number[] | null => {
    const id = fogDocumentId(scene.id, userId);
    const doc = archive.list(scene.id).find((item) => item.id === id);
    return doc ? indexes(readFogCells(doc, SIZE)) : null;
  };
  return { storage, scene, archive, fog, shown, explore, stored, changed };
}

describe('explored fog on the side of the GM', () => {
  it('shows what the players have explored apart from what the GM has', async () => {
    const { fog, shown, explore, stored } = await setup();
    explore('ann', 1, 2);
    explore('bob', 5);
    fog.explored(cells(9));
    fog.show();
    expect(shown).toEqual({ party: [1, 2, 5], own: [9] });
    fog.flush();
    expect(stored('gm')).toEqual([9]);
    fog.show();
    expect(shown).toEqual({ party: [1, 2, 5], own: [9] });
  });

  it('the brush opens for everybody, also for those who come later, and closes for everybody', async () => {
    const { fog, shown, explore, stored } = await setup();
    explore('ann', 1, 2);
    explore('gm', 2);
    fog.paint('reveal', cells(2, 3));
    expect(stored(null)).toEqual([2, 3]);
    expect(stored('ann')).toEqual([1, 2]);
    fog.paint('hide', cells(2));
    expect([stored(null), stored('ann'), stored('gm')]).toEqual([[3], [1], [2]]);
    expect(shown.party).toEqual([1, 3]);
  });

  it('shared fog takes over what each player has explored', async () => {
    const { fog, scene, explore, stored } = await setup();
    explore('ann', 1);
    explore('bob', 2);
    explore('gm', 7);
    scene.sharedFog = true;
    fog.show();
    expect([stored(null), stored('ann'), stored('bob'), stored('gm')]).toEqual([
      [1, 2],
      null,
      null,
      [7],
    ]);
    // Apart again: nobody loses what the party has seen
    scene.sharedFog = false;
    fog.show();
    expect(stored(null)).toEqual([1, 2]);
  });

  it('a reset forgets the fog of one scene for all, and survives a restart', async () => {
    const { fog, storage, explore, archive, stored, shown } = await setup();
    explore('ann', 1);
    explore(null, 2);
    archive.put(
      createDocument('FogExploration', { id: fogDocumentId('cellar', 'ann'), sceneId: 'cellar' }),
    );
    fog.explored(cells(4));
    fog.reset('hall');
    fog.flush();
    expect(archive.list('hall')).toEqual([]);
    expect(shown).toEqual({ party: [], own: [] });
    explore('ann', 3);
    await archive.load();
    expect(stored('ann')).toEqual([3]);
    expect((await storage.listDocuments('world', 'FogExploration')).length).toBe(2);
  });

  it('goes through the host while a session is open', async () => {
    const { fog, storage, archive, explore, stored, shown, changed } = await setup();
    explore('ann', 1);
    const host = new HostStateEngine({
      world: createDocument('World', { id: 'world', title: 'World' }),
      gmUser: createDocument('User', { id: 'gm', name: 'GM', role: USER_ROLES.GM }),
      storage,
      batchWindowMs: 0,
    });
    archive.attach(host);
    const id = fogDocumentId('hall', 'ann');
    expect(host.peekDocument('FogExploration', id)).not.toBeNull();

    // A player explores: the host has changed the document
    host.upsertDocument('FogExploration', {
      ...host.getDocument('FogExploration', id)!,
      explored: encodeFogRleBase64(cells(1, 2)),
    });
    expect(changed).toHaveBeenLastCalledWith('hall');
    expect(shown.party).toEqual([1, 2]);
    fog.paint('hide', cells(1));
    expect(indexes(readFogCells(host.peekDocument('FogExploration', id)!, SIZE))).toEqual([2]);
    fog.reset('hall');
    expect(host.peekDocument('FogExploration', id)).toBeNull();
    expect(stored('ann')).toBeNull();
    archive.attach(null);
    host.dispose();
  });
});
