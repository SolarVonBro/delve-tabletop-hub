import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORLD_PERMISSIONS,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  encodeFogRleBase64,
  fogDocumentId,
  readFogCells,
  settingDocumentId,
  type SceneDocument,
  type WorldPermissionMatrix,
} from '@delve/shared';
import type { ClientCommandAction, EphemeralWireMessage } from '../protocol/index.js';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine } from './clientEngine.js';
import { HostStateEngine } from './hostEngine.js';

// 320 x 320 px: ten by ten cells
const SIZE = { cols: 10, rows: 10 };
const cellsAt = (...indexes: number[]): Uint8Array => {
  const cells = new Uint8Array(100);
  for (const index of indexes) cells[index] = 1;
  return cells;
};

async function setup(sceneData: Partial<SceneDocument> = {}) {
  const hidden = createDocument('Token', { name: 'Spy', hidden: true });
  const open = createDocument('Token', { name: 'Guard' });
  const scene = createDocument('Scene', {
    name: 'Hall',
    active: true,
    width: 320,
    height: 320,
    fogExploration: true,
    sharedFog: false,
    tokens: [hidden, open],
    ...sceneData,
  });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Fog', activeSceneId: scene.id }),
    gmUser: createDocument('User', { name: 'GM', role: USER_ROLES.GM }),
    batchWindowMs: 0,
  });
  host.upsertDocument('Scene', scene, { broadcast: false });
  const join = async (name: string) => {
    const pair = createMemoryTransportPair(name);
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({ auth: { displayName: name, authMethod: 'guest' } });
    await client.connect(pair.clientLink);
    const heard: EphemeralWireMessage[] = [];
    client.onEphemeral((msg) => heard.push(msg));
    return { client, heard, pair };
  };
  const ann = await join('Ann');
  const bob = await join('Bob');
  const permit = (extra: Partial<WorldPermissionMatrix>): void => {
    host.upsertDocument(
      'Setting',
      createDocument('Setting', {
        id: settingDocumentId('core', 'permissions'),
        namespace: 'core',
        key: 'permissions',
        scope: 'world',
        value: { ...DEFAULT_WORLD_PERMISSIONS, ...extra },
      }),
    );
  };
  const explore = (
    client: ClientStateEngine,
    cells: Uint8Array,
    extra: Partial<Extract<ClientCommandAction, { type: 'fog.explore' }>> = {},
  ): Promise<void> =>
    client.sendCommand({
      type: 'fog.explore',
      sceneId: scene.id,
      ...SIZE,
      cells: encodeFogRleBase64(cells),
      continues: false,
      ...extra,
    });
  const storedCells = (userId: string | null): number[] | null => {
    const doc = host.peekDocument('FogExploration', fogDocumentId(scene.id, userId));
    if (!doc) return null;
    return [...readFogCells(doc, SIZE)].flatMap((cell, index) => (cell ? [index] : []));
  };
  return { host, scene, hidden, open, ann, bob, permit, explore, storedCells };
}

describe('explored fog on the host', () => {
  it('keeps it per player and adds what each of them sees; nobody gets the fog of another', async () => {
    const { ann, bob, explore, storedCells, scene } = await setup();
    const [annId, bobId] = [ann.client.userId!, bob.client.userId!];
    await explore(ann.client, cellsAt(1, 2));
    await explore(ann.client, cellsAt(2, 3), { continues: true });
    await explore(bob.client, cellsAt(50));
    expect(storedCells(annId)).toEqual([1, 2, 3]);
    expect(storedCells(bobId)).toEqual([50]);

    const own = fogDocumentId(scene.id, annId);
    expect(ann.client.listDocuments('FogExploration').map((doc) => doc.id)).toEqual([own]);
    expect(ann.client.getDocument('FogExploration', own)).toMatchObject({ ...SIZE, userId: annId });
  });

  it('keeps one for the party when the scene shares it', async () => {
    const { ann, bob, explore, storedCells, scene } = await setup({ sharedFog: true });
    await explore(ann.client, cellsAt(1));
    await explore(bob.client, cellsAt(2));
    expect(storedCells(null)).toEqual([1, 2]);
    expect(storedCells(ann.client.userId)).toBeNull();
    expect(ann.client.getDocument('FogExploration', fogDocumentId(scene.id, null))?.shared).toBe(
      true,
    );
  });

  it('drops what was seen before a reset, of another size, or without fog', async () => {
    const { host, ann, explore, storedCells, scene } = await setup();
    const annId = ann.client.userId!;
    await explore(ann.client, cellsAt(1));
    host.deleteDocument('FogExploration', fogDocumentId(scene.id, annId));
    expect(ann.client.listDocuments('FogExploration')).toEqual([]);

    await explore(ann.client, cellsAt(1, 2), { continues: true });
    await explore(ann.client, cellsAt(1, 2), { cols: 9 });
    expect(storedCells(annId)).toBeNull();
    await explore(ann.client, cellsAt(7));
    expect(storedCells(annId)).toEqual([7]);

    host.upsertDocument('Scene', { ...scene, fogExploration: false });
    await explore(ann.client, cellsAt(8), { continues: true });
    expect(storedCells(annId)).toEqual([7]);
    await expect(explore(ann.client, cellsAt(1), { sceneId: 'nowhere' })).rejects.toThrow();
  });

  it('never lets a player write or remove fog directly', async () => {
    const { host, ann, explore, scene } = await setup();
    await explore(ann.client, cellsAt(1));
    const id = fogDocumentId(scene.id, ann.client.userId!);
    const target = { collection: 'FogExploration' as const, id };
    await expect(
      ann.client.sendCommand({ ...target, type: 'doc.update', patch: { explored: '' } }),
    ).rejects.toThrow();
    await expect(ann.client.sendCommand({ ...target, type: 'doc.delete' })).rejects.toThrow();
    expect(host.peekDocument('FogExploration', id)).not.toBeNull();
  });
});

describe('things players put on the map', () => {
  const place = (scene: SceneDocument, field: string, data: Record<string, unknown>) => ({
    type: 'embedded.create' as const,
    collection: 'Scene' as const,
    parentId: scene.id,
    field,
    data,
  });

  it('a drawing hidden by its author stays on their own screen only', async () => {
    const { ann, bob, scene } = await setup();
    await ann.client.sendCommand(place(scene, 'drawings', { id: 'line', x: 10 }));
    const drawings = (client: ClientStateEngine) =>
      client.getDocument('Scene', scene.id)!.drawings.map((doc) => doc.id);
    expect(drawings(bob.client)).toEqual(['line']);

    const target = {
      collection: 'Scene' as const,
      parentId: scene.id,
      field: 'drawings',
      id: 'line',
    };
    await expect(
      bob.client.sendCommand({ ...target, type: 'embedded.update', patch: { x: 1 } }),
    ).rejects.toThrow();
    await ann.client.sendCommand({ ...target, type: 'embedded.update', patch: { hidden: true } });
    expect(drawings(bob.client)).toEqual([]);
    expect(drawings(ann.client)).toEqual(['line']);
    await ann.client.sendCommand({ ...target, type: 'embedded.delete' });
    expect(drawings(ann.client)).toEqual([]);
  });

  it('a pin needs the right to place pins, and a linked one the entry it belongs to', async () => {
    const { host, ann, permit, scene } = await setup();
    const entry = (level: 0 | 2 | 3) => {
      const doc = createDocument('JournalEntry', {
        name: 'Letter',
        ownership: { default: level, users: {} },
      });
      host.upsertDocument('JournalEntry', doc);
      return doc.id;
    };
    const own = entry(OWNERSHIP_LEVELS.OWNER);
    const foreign = entry(OWNERSHIP_LEVELS.OBSERVER);
    const pin = (id: string, entryId: string | null = null) =>
      ann.client.sendCommand(place(scene, 'notes', { id, text: id, entryId }));

    await expect(pin('early')).rejects.toThrow();
    permit({ noteCreate: [USER_ROLES.PLAYER] });
    await pin('free');
    await pin('own', own);
    await expect(pin('foreign', foreign)).rejects.toThrow();
    const notes = () => host.getDocument('Scene', scene.id)!.notes;
    expect(notes().map((note) => note.id)).toEqual(['free', 'own']);

    const target = { collection: 'Scene' as const, parentId: scene.id, field: 'notes' };
    const edit = (id: string, patch: Record<string, unknown>) =>
      ann.client.sendCommand({ ...target, type: 'embedded.update', id, patch });
    await edit('own', { x: 40 });
    expect(notes()[1]!.x).toBe(40);
    await expect(edit('free', { entryId: foreign })).rejects.toThrow();

    permit({ noteCreate: [] });
    await expect(edit('free', { x: 1 })).rejects.toThrow();
    await expect(
      ann.client.sendCommand({ ...target, type: 'embedded.delete', id: 'free' }),
    ).rejects.toThrow();
  });
});

describe('cursors and rulers of the others', () => {
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  const ruler = (
    sceneId: string,
    tokenId: string | null,
  ): Extract<EphemeralWireMessage, { type: 'ruler.preview' }> => ({
    type: 'ruler.preview',
    userId: 'somebody',
    sceneId,
    waypoints: [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
    ],
    color: '#fff',
    label: '10 ft',
    tokenId,
  });

  it('go to everybody under their real name, but not without the right', async () => {
    const { ann, bob, permit, scene } = await setup();
    ann.client.sendEphemeral(ruler(scene.id, null), true);
    await settle();
    expect(bob.heard).toMatchObject([{ type: 'ruler.preview', userId: ann.client.userId }]);
    permit({ showRuler: [] });
    ann.client.sendEphemeral(ruler(scene.id, null), true);
    await settle();
    expect(bob.heard).toHaveLength(1);
  });

  it('only the GM moves the views of the others, at a sound zoom', async () => {
    const { host, ann, bob, scene } = await setup();
    const ping = { sceneId: scene.id, x: 1, y: 2, color: '#fff', style: 'pull', zoom: 2 } as const;
    ann.client.sendEphemeral({ type: 'ping.map', userId: '', ...ping }, true);
    host.pingAsHost(ping);
    await settle();
    expect(bob.heard).toMatchObject([
      { userId: ann.client.userId, style: 'pulse' },
      { userId: host.gmUserId, style: 'pull', zoom: 2 },
    ]);
    expect(bob.heard[0]).not.toHaveProperty('zoom');
  });

  it('the ruler of a hidden or unknown token stays with the GM', async () => {
    const { host, ann, scene, hidden, open } = await setup();
    const { userId: _user, ...message } = ruler(scene.id, hidden.id);
    host.showAsHost({ ...message, userId: '' });
    host.showAsHost({ ...message, userId: '', tokenId: 'gone' });
    host.showAsHost({ ...message, userId: '', tokenId: open.id });
    await settle();
    expect(ann.heard).toMatchObject([{ userId: host.gmUserId, tokenId: open.id }]);
  });

  it('disappear with the person who leaves', async () => {
    const { host, ann, bob, scene } = await setup();
    const atHost: EphemeralWireMessage[] = [];
    host.onEphemeral((_peer, msg) => atHost.push(msg));
    ann.client.sendEphemeral(ruler(scene.id, null), true);
    const annId = ann.client.userId!;
    ann.pair.clientLink.close();
    await settle();
    const gone = [
      { type: 'cursor', userId: annId, sceneId: '' },
      { type: 'ruler.preview', userId: annId, waypoints: [] },
    ];
    expect(bob.heard.slice(-2)).toMatchObject(gone);
    expect(atHost.slice(-2)).toMatchObject(gone);
  });

  it('stay when the person is back before their old connection is given up', async () => {
    const { host, ann, bob } = await setup();
    const annId = ann.client.userId!;
    const again = createMemoryTransportPair('Ann again');
    host.attachPeer(again.hostLink);
    await ann.client.connect(again.clientLink);
    ann.pair.hostLink.close();
    await settle();
    expect(ann.client.userId).toBe(annId);
    expect(host.getLobbyPlayers().filter((player) => player.userId === annId)).toMatchObject([
      { online: true },
    ]);
    expect(host.peekDocument('User', annId)?.active).toBe(true);
    expect(bob.heard).toEqual([]);
  });
});

describe('regions of players', () => {
  const circle = { type: 'circle', x: 100, y: 100, radius: 50, hole: false };

  it('belong to the one who has placed them, and do nothing by themselves', async () => {
    const { host, scene, open, ann, bob, permit } = await setup();
    const [annId, bobId] = [ann.client.userId!, bob.client.userId!];
    const target = { collection: 'Scene', parentId: scene.id, field: 'regions' } as const;
    const create = (data: Record<string, unknown>, client = ann.client): Promise<void> =>
      client.sendCommand({ ...target, type: 'embedded.create', data });
    const update = (patch: Record<string, unknown>, client = ann.client): Promise<void> =>
      client.sendCommand({ ...target, type: 'embedded.update', id: 'area', patch });
    const stored = () => host.peekDocument('Scene', scene.id)!.regions;

    await create({
      id: 'area',
      visibility: 'always',
      shapes: [circle],
      ownership: { default: OWNERSHIP_LEVELS.OWNER, users: { [bobId]: OWNERSHIP_LEVELS.OWNER } },
      attachment: { token: open.id },
    });
    expect(stored()).toMatchObject([
      {
        ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [annId]: OWNERSHIP_LEVELS.OWNER } },
        // The guard is not hers
        attachment: { token: null },
      },
    ]);
    expect(stored()[0]!.ownership.users[bobId]).toBeUndefined();
    expect(bob.client.peekActiveScene()?.regions).toHaveLength(1);

    const behaviors = [createDocument('RegionBehavior', { type: 'pauseGame' })];
    await expect(create({ shapes: [circle], behaviors })).rejects.toThrow();
    await update({ shapes: [{ ...circle, x: 200 }], behaviors, attachment: { token: open.id } });
    expect(stored()[0]).toMatchObject({
      shapes: [{ x: 200 }],
      behaviors: [],
      attachment: { token: null },
    });
    await expect(update({ name: 'Mine' }, bob.client)).rejects.toThrow();
    const remove = (client: ClientStateEngine) =>
      client.sendCommand({ ...target, type: 'embedded.delete', id: 'area' });
    await expect(remove(bob.client)).rejects.toThrow();
    await remove(ann.client);
    expect(stored()).toEqual([]);

    host.setPausedAsHost(true);
    await expect(create({ shapes: [circle] })).rejects.toThrow();
    host.setPausedAsHost(false);
    permit({ regionCreate: [] });
    await expect(create({ shapes: [circle] })).rejects.toThrow();
  });

  it('follow the token they are attached to, whoever moves it', async () => {
    const guard = createDocument('Token', { name: 'Guard', x: 0, y: 0 }, { id: 'guard' });
    const { host, scene, ann } = await setup({
      tokens: [guard],
      regions: [
        createDocument(
          'Region',
          {
            visibility: 'always',
            attachment: { token: 'guard' },
            shapes: [{ type: 'circle', x: 50, y: 50, radius: 100 }],
          },
          { id: 'aura' },
        ),
      ],
    });
    host.patchTokensAsHost(scene.id, [{ id: 'guard', patch: { x: 200, y: 100 } }]);
    const shape = () => ann.client.peekActiveScene()!.regions[0]!.shapes[0];
    expect(shape()).toMatchObject({ x: 250, y: 150 });

    // The GM's canvas sends the whole scene with the region carried already: it does not go twice as far
    const current = host.peekDocument('Scene', scene.id)!;
    host.upsertDocument('Scene', {
      ...current,
      tokens: [{ ...current.tokens[0]!, x: 300 }],
      regions: [{ ...current.regions[0]!, shapes: [{ ...circle, x: 350, y: 150, radius: 100 }] }],
    } as SceneDocument);
    expect(shape()).toMatchObject({ x: 350, y: 150 });
  });
});
