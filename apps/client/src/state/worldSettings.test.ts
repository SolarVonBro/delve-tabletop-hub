import { describe, expect, it } from 'vitest';
import {
  ChatController,
  CORE_PERMISSIONS_SETTING,
  DEFAULT_WORLD_PERMISSIONS,
  MemoryStorageAdapter,
  OWNERSHIP_LEVELS,
  USER_ROLES,
  createDocument,
  settingDocumentId,
} from '@delve/shared';
import { ClientStateEngine, HostStateEngine, createMemoryTransportPair } from '@delve/networking';
import { ExtensionRegistry, type SettingDefinition } from '@delve/sdk';
import {
  bindClientDocuments,
  bindHostDocuments,
  type SessionDocumentSink,
} from '../multiplayer/sessionDocumentBridge';
import { CORE_NAMESPACE, WorldSettingsService } from './worldSettings';

const PWL: SettingDefinition<boolean> = {
  key: 'proficiencyWithoutLevel',
  name: 'pf2e.settings.proficiencyWithoutLevel.name',
  scope: 'world',
  type: 'boolean',
  default: false,
};
const HERO_POINTS: SettingDefinition<number> = {
  key: 'defaultHeroPoints',
  name: 'pf2e.settings.defaultHeroPoints.name',
  scope: 'world',
  type: 'number',
  default: 1,
  range: { min: 0, max: 3 },
};
const DICE_SKIN: SettingDefinition<string> = {
  key: 'diceSkin',
  name: 'Dice skin',
  scope: 'client',
  type: 'select',
  default: 'brass',
  choices: { brass: 'Brass', bone: 'Bone' },
};

function memoryLocalStorage(): Pick<Storage, 'getItem' | 'setItem'> & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

async function makeService(options: { gm?: boolean; storage?: MemoryStorageAdapter } = {}) {
  const storage = options.storage ?? new MemoryStorageAdapter();
  await storage.open();
  const registry = new ExtensionRegistry();
  registry.registerSetting('pf2e', PWL);
  registry.registerSetting('pf2e', HERO_POINTS);
  registry.registerSetting('dice', DICE_SKIN);
  const published: string[] = [];
  const local = memoryLocalStorage();
  const service = new WorldSettingsService({
    registry,
    storage,
    worldId: 'world_1',
    canEditWorld: () => options.gm ?? true,
    publish: (doc) => published.push(`${doc.namespace}.${doc.key}=${JSON.stringify(doc.value)}`),
    clientStorage: local,
  });
  return { storage, registry, service, published, local };
}

describe('world settings service (phase 20)', () => {
  it('stores world settings as Setting documents of the world and publishes them to the session', async () => {
    const { storage, registry, service, published } = await makeService();
    await service.load();
    registry.setSetting('pf2e', PWL.key, true);
    registry.setSetting('pf2e', HERO_POINTS.key, 9);
    await service.flush();

    const stored = await storage.getDocument(
      'world_1',
      'Setting',
      settingDocumentId('pf2e', PWL.key),
    );
    expect(stored).toMatchObject({ namespace: 'pf2e', key: PWL.key, scope: 'world', value: true });
    // Out-of-range numbers are clamped by the definition before anything is stored.
    expect(registry.getSetting('pf2e', HERO_POINTS.key)).toBe(3);
    expect(published).toEqual(['pf2e.proficiencyWithoutLevel=true', 'pf2e.defaultHeroPoints=3']);

    // Another session of the same world restores them.
    const again = await makeService({ storage });
    await again.service.load();
    expect(again.registry.getSetting('pf2e', PWL.key)).toBe(true);
    expect(again.registry.getSetting('pf2e', HERO_POINTS.key)).toBe(3);
  });

  it('keeps client settings on this computer only', async () => {
    const { storage, registry, service, published, local } = await makeService();
    await service.load();
    registry.setSetting('dice', DICE_SKIN.key, 'bone');
    registry.setSetting('dice', DICE_SKIN.key, 'not-a-choice');
    await service.flush();
    expect(await storage.listDocuments('world_1', 'Setting')).toEqual([]);
    expect(published).toEqual([]);
    expect(JSON.parse(local.data.get('delve.settings.client.v1')!)).toEqual({
      'dice.diceSkin': 'brass',
    });
  });

  it('opening another world starts from defaults instead of the previous world', async () => {
    const { registry, service } = await makeService();
    await service.load();
    registry.setSetting('pf2e', PWL.key, true);
    await service.flush();

    const otherStorage = new MemoryStorageAdapter();
    await otherStorage.open();
    const other = new WorldSettingsService({
      registry,
      storage: otherStorage,
      worldId: 'world_2',
      canEditWorld: () => true,
      clientStorage: null,
    });
    await other.load();
    expect(registry.getSetting('pf2e', PWL.key)).toBe(false);
  });

  it('a player applies what the host sent but never writes world settings back', async () => {
    const { storage, registry, service, published } = await makeService({ gm: false });
    await service.load({ world: false });
    const before = service.revision.value;
    service.applyRemote([
      createDocument('Setting', {
        id: settingDocumentId('pf2e', PWL.key),
        namespace: 'pf2e',
        key: PWL.key,
        scope: 'world',
        value: true,
      }),
    ]);
    expect(registry.getSetting('pf2e', PWL.key)).toBe(true);
    expect(service.revision.value).toBeGreaterThan(before);

    // Even a direct change does not persist or publish on a player's machine.
    registry.setSetting('pf2e', PWL.key, false);
    await service.flush();
    expect(published).toEqual([]);
    expect(await storage.listDocuments('world_1', 'Setting')).toEqual([]);
  });

  it('exposes typed core settings with safe fallbacks', async () => {
    const { service } = await makeService();
    await service.load();
    expect(service.permissions()).toEqual(DEFAULT_WORLD_PERMISSIONS);
    expect(service.defaultOwnershipLevel()).toBe(OWNERSHIP_LEVELS.NONE);
    service.set('defaultOwnership', 'observer');
    expect(service.defaultOwnershipLevel()).toBe(OWNERSHIP_LEVELS.OBSERVER);
    service.set('defaultOwnership', 'owner');
    expect(service.defaultOwnershipLevel()).toBe(OWNERSHIP_LEVELS.NONE);
    service.set('playerRollMode', 'blindroll');
    expect(service.playerRollMode()).toBe('blindroll');
    service.set(CORE_PERMISSIONS_SETTING.key, { pingMap: [], hack: [1] });
    expect(service.permissions().pingMap).toEqual([]);
    expect(service.permissions().doorToggle).toEqual(DEFAULT_WORLD_PERMISSIONS.doorToggle);
    expect(service.worldDocuments().map((d) => `${d.namespace}.${d.key}`)).toContain(
      `${CORE_NAMESPACE}.${CORE_PERMISSIONS_SETTING.key}`,
    );
  });
});

describe('world settings reach players through the session (phase 20)', () => {
  function sink(service: WorldSettingsService): SessionDocumentSink {
    return {
      getActors: () => [],
      setActors: () => {},
      chat: new ChatController(),
      onChanged: () => {},
      settings: {
        worldDocuments: () => service.worldDocuments(),
        applyRemote: (docs) => service.applyRemote(docs),
      },
    };
  }

  it('seeds the session with the GM settings and delivers every later change', async () => {
    const gmSide = await makeService();
    await gmSide.service.load();
    gmSide.registry.setSetting('pf2e', PWL.key, true);

    const hostStorage = new MemoryStorageAdapter();
    await hostStorage.open();
    const host = new HostStateEngine({
      world: createDocument('World', { title: 'Settings' }),
      gmUser: createDocument('User', { name: 'GM', role: USER_ROLES.GM }),
      storage: hostStorage,
      batchWindowMs: 0,
    });
    const hostBridge = bindHostDocuments(host, sink(gmSide.service));

    const pair = createMemoryTransportPair('peer_player');
    host.attachPeer(pair.hostLink);
    const client = new ClientStateEngine({ auth: { displayName: 'Ann', authMethod: 'guest' } });
    await client.connect(pair.clientLink);
    const playerSide = await makeService({ gm: false });
    await playerSide.service.load({ world: false });
    const clientBridge = bindClientDocuments(client, sink(playerSide.service));

    // The snapshot carries the GM's rules (and the permission matrix the host enforces).
    expect(playerSide.registry.getSetting('pf2e', PWL.key)).toBe(true);
    expect(client.getDocument('Setting', settingDocumentId('core', 'permissions'))).not.toBe(null);

    // A change in the GM's Settings window is published into the session and reaches the player.
    const service = new WorldSettingsService({
      registry: gmSide.registry,
      storage: gmSide.storage,
      worldId: 'world_1',
      canEditWorld: () => true,
      publish: (doc) => host.upsertDocument('Setting', doc),
      clientStorage: null,
    });
    gmSide.registry.setSetting('pf2e', HERO_POINTS.key, 2);
    expect(playerSide.registry.getSetting('pf2e', HERO_POINTS.key)).toBe(2);
    // The player's copy is never echoed back as a write.
    expect(playerSide.published).toEqual([]);

    service.dispose();
    hostBridge.dispose();
    clientBridge.dispose();
  });
});
