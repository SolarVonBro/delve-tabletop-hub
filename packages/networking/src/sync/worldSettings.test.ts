import { describe, expect, it } from 'vitest';
import {
  CORE_PERMISSIONS_SETTING,
  DEFAULT_WORLD_PERMISSIONS,
  MemoryStorageAdapter,
  USER_ROLES,
  createDocument,
  settingDocumentId,
  type EphemeralWireMessage,
} from '@delve/shared';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine, HostStateEngine } from './index.js';

const PERMS_ID = settingDocumentId(
  CORE_PERMISSIONS_SETTING.namespace,
  CORE_PERMISSIONS_SETTING.key,
);

async function setup() {
  const storage = new MemoryStorageAdapter();
  await storage.open();
  const gm = createDocument('User', { name: 'GM', role: USER_ROLES.GM });
  const scene = createDocument('Scene', {
    name: 'Hall',
    walls: [createDocument('Wall', { c: [0, 0, 100, 0], door: 'door', ds: 'closed' }) as never],
  });
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Settings' }),
    gmUser: gm,
    storage,
    batchWindowMs: 0,
  });
  host.upsertDocument('Scene', scene, { broadcast: false });
  host.upsertDocument(
    'Setting',
    createDocument('Setting', {
      id: settingDocumentId('pf2e', 'proficiencyWithoutLevel'),
      namespace: 'pf2e',
      key: 'proficiencyWithoutLevel',
      scope: 'world',
      value: false,
    }),
    { broadcast: false },
  );
  const pair = createMemoryTransportPair('peer_player');
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({ auth: { displayName: 'Player', authMethod: 'guest' } });
  await client.connect(pair.clientLink);
  return { host, client, scene, pair };
}

function setPermissions(host: HostStateEngine, value: unknown): void {
  host.upsertDocument(
    'Setting',
    createDocument('Setting', {
      id: PERMS_ID,
      namespace: CORE_PERMISSIONS_SETTING.namespace,
      key: CORE_PERMISSIONS_SETTING.key,
      scope: 'world',
      value,
    }),
  );
}

describe('world settings and the role permission matrix over the network (phase 20)', () => {
  it('delivers world settings to players in the snapshot and on every change', async () => {
    const { host, client } = await setup();
    const id = settingDocumentId('pf2e', 'proficiencyWithoutLevel');
    expect(client.getDocument('Setting', id)?.value).toBe(false);

    host.upsertDocument('Setting', { ...host.getDocument('Setting', id)!, value: true });
    expect(client.getDocument('Setting', id)?.value).toBe(true);

    // Another user's client setting never reaches this player.
    host.upsertDocument(
      'Setting',
      createDocument('Setting', {
        id: settingDocumentId('core', 'volume', 'someone_else'),
        namespace: 'core',
        key: 'volume',
        scope: 'client',
        userId: 'someone_else',
        value: 0.1,
      }),
    );
    expect(client.getDocument('Setting', settingDocumentId('core', 'volume', 'someone_else'))).toBe(
      null,
    );
  });

  it('players cannot create, change or delete world settings', async () => {
    const { host, client } = await setup();
    const id = settingDocumentId('pf2e', 'proficiencyWithoutLevel');
    await expect(
      client.sendCommand({ type: 'doc.update', collection: 'Setting', id, patch: { value: true } }),
    ).rejects.toThrow();
    await expect(
      client.sendCommand({
        type: 'doc.create',
        collection: 'Setting',
        data: { id: PERMS_ID, namespace: 'core', key: 'permissions', value: {} },
      }),
    ).rejects.toThrow();
    await expect(
      client.sendCommand({ type: 'doc.delete', collection: 'Setting', id }),
    ).rejects.toThrow();
    expect(host.getDocument('Setting', id)?.value).toBe(false);
    expect(host.getDocument('Setting', PERMS_ID)).toBe(null);
  });

  it('enforces the matrix from the world setting: drawings, doors and targets', async () => {
    const { host, client, scene } = await setup();
    const drawing = {
      type: 'embedded.create' as const,
      collection: 'Scene' as const,
      parentId: scene.id,
      field: 'drawings',
      data: { ...createDocument('Drawing', { x: 0, y: 0 }) } as Record<string, unknown>,
    };

    // Defaults: players draw and open doors.
    await client.sendCommand(drawing);
    expect(host.getDocument('Scene', scene.id)!.drawings).toHaveLength(1);

    setPermissions(host, { ...DEFAULT_WORLD_PERMISSIONS, drawingCreate: [], doorToggle: [] });
    await expect(client.sendCommand(drawing)).rejects.toThrow();
    const wallId = host.getDocument('Scene', scene.id)!.walls[0]!.id;
    await expect(
      client.sendCommand({ type: 'door.toggle', sceneId: scene.id, wallId }),
    ).rejects.toThrow();
    expect(host.getDocument('Scene', scene.id)!.drawings).toHaveLength(1);
    expect(host.getDocument('Scene', scene.id)!.walls[0]!.ds).toBe('closed');

    // The GM grants doors back: the next command goes through without restarting the session.
    setPermissions(host, { ...DEFAULT_WORLD_PERMISSIONS, doorToggle: [USER_ROLES.PLAYER] });
    await client.sendCommand({ type: 'door.toggle', sceneId: scene.id, wallId });
    expect(host.getDocument('Scene', scene.id)!.walls[0]!.ds).toBe('open');
  });

  it('drops pings and cursors of players without the permission', async () => {
    const { host, client, scene } = await setup();
    const seen: string[] = [];
    host.onEphemeral((_peer, msg) => seen.push(msg.type));
    const ping: EphemeralWireMessage = {
      type: 'ping.map',
      userId: 'x',
      sceneId: scene.id,
      x: 1,
      y: 2,
      style: 'pulse',
      color: '#fff',
    };
    client.sendEphemeral(ping, true);
    await Promise.resolve();
    expect(seen).toEqual(['ping.map']);
    const { type: _type, userId: _user, ...place } = ping;
    const heard: EphemeralWireMessage[] = [];
    client.onEphemeral((msg) => heard.push(msg));
    host.pingAsHost({ ...place, style: 'pull' });
    await Promise.resolve();
    expect(heard).toMatchObject([{ type: 'ping.map', userId: host.gmUserId, x: 1, style: 'pull' }]);

    setPermissions(host, { ...DEFAULT_WORLD_PERMISSIONS, pingMap: [], showCursor: [] });
    client.sendEphemeral(ping, true);
    client.sendEphemeral(
      { type: 'cursor', userId: 'x', sceneId: scene.id, x: 1, y: 1, color: '#fff' },
      true,
    );
    await Promise.resolve();
    expect(seen).toEqual(['ping.map']);
  });
});
