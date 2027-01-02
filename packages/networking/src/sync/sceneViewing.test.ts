import { describe, expect, it } from 'vitest';
import { createDocument, OWNERSHIP_LEVELS, USER_ROLES } from '@delve/shared';
import type { ScenePictures } from '../protocol/index.js';
import { createMemoryTransportPair } from '../transport/index.js';
import { ClientStateEngine } from './clientEngine.js';
import { HostStateEngine } from './hostEngine.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function table() {
  const open = { default: OWNERSHIP_LEVELS.OBSERVER, users: {} };
  const scenes = [
    createDocument('Scene', { id: 'hall', active: true, navigation: true }),
    createDocument('Scene', { id: 'yard', active: false, navigation: true, ownership: open }),
    createDocument('Scene', { id: 'lair', active: false, navigation: true }),
    createDocument('Scene', { id: 'attic', active: false, navigation: false, ownership: open }),
  ];
  const host = new HostStateEngine({
    world: createDocument('World', { title: 'Scenes', activeSceneId: 'hall' }),
    gmUser: createDocument('User', { name: 'GM', role: USER_ROLES.GM }),
    batchWindowMs: 0,
  });
  for (const scene of scenes) host.upsertDocument('Scene', scene, { broadcast: false });
  const pair = createMemoryTransportPair('ann');
  host.attachPeer(pair.hostLink);
  const client = new ClientStateEngine({ auth: { displayName: 'Ann', authMethod: 'guest' } });
  await client.connect(pair.clientLink);
  await settle();
  const view = (sceneId: string) => client.sendCommand({ type: 'scene.view', sceneId });
  return { host, client, view };
}

describe('scenes of the navigation bar', () => {
  it('reach a player only with the rights to them', async () => {
    const { host, client } = await table();
    const known = () => client.peekScenes().map(({ id }) => id);
    expect(known()).toEqual(['hall', 'yard']);
    const lair = host.getDocument('Scene', 'lair')!;
    host.upsertDocument('Scene', {
      ...lair,
      ownership: { default: OWNERSHIP_LEVELS.NONE, users: { [client.userId!]: 2 } },
    });
    await settle();
    expect(known()).toEqual(['hall', 'yard', 'lair']);
  });

  it('are opened by the player alone, until the GM activates one for all', async () => {
    const { host, client, view } = await table();
    await view('yard');
    await settle();
    expect(client.peekActiveScene()?.id).toBe('yard');
    expect(host.sceneOfUser(client.userId!)).toBe('yard');
    for (const closed of ['lair', 'attic', 'nowhere']) {
      await expect(view(closed)).rejects.toThrow('NOT_FOUND');
    }
    await view('hall');
    await settle();
    expect(client.peekActiveScene()?.id).toBe('hall');

    await view('yard');
    host.upsertDocument('Scene', { ...host.getDocument('Scene', 'hall')!, active: false });
    host.upsertDocument('Scene', { ...host.getDocument('Scene', 'lair')!, active: true });
    await settle();
    expect(client.peekActiveScene()?.id).toBe('lair');
  });

  it('are loaded ahead by everybody when the GM asks for it', async () => {
    const { host, client } = await table();
    const asked: ScenePictures[] = [];
    client.onPreload((pictures) => asked.push(pictures));
    host.preloadScene({ maps: ['map'], files: ['orc'] });
    await settle();
    expect(asked).toEqual([{ maps: ['map'], files: ['orc'] }]);
  });
});
