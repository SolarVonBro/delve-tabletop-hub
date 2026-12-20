import { describe, expect, it } from 'vitest';
import {
  MemoryStorageAdapter,
  USER_ROLES,
  verifyUserPasswordProof,
  userPasswordProof,
  deriveUserPasswordVerifier,
} from '@delve/shared';
import { createAppPreferences, parseAppPreferences } from './appPreferences';
import { PackageHub } from './packageHub';
import { WorldRepository } from './worldRepository';
import { encodeQrMatrix, qrMatrixToSvgPath } from '../utils/qrCode';

describe('Phase 16 client state modules', () => {
  it('creates, lists, updates, backs up, imports, and deletes worlds with hashed user passwords', async () => {
    const storage = new MemoryStorageAdapter();
    await storage.open();
    const repo = new WorldRepository(storage);

    const w1 = await repo.createWorld({
      title: 'Хроники Серого Брода',
      description: 'Стартовая кампания',
      system: 'pf2e',
      allowGuests: false,
      includeStarterContent: true,
      locale: 'ru',
      players: [
        { name: 'Алиса', role: USER_ROLES.PLAYER, color: '#82aee0', password: 'secret-pass' },
        { name: 'Борис', role: USER_ROLES.TRUSTED, color: '#7fbf8e' },
      ],
    });
    expect(w1.allowGuests).toBe(false);
    expect(w1.activeSceneId).toBeTruthy();

    // Starter content has original names (no Paizo iconics)
    const actors = await storage.listDocuments(w1.id, 'Actor');
    expect(actors.length).toBeGreaterThanOrEqual(4);
    expect(actors.some((a) => /valeros|ezren|kyra|merisiel/i.test(a.name))).toBe(false);

    // User password stored as PBKDF2 verifier, verifiable via HMAC challenge
    const users = await repo.listWorldUsers(w1.id);
    const alice = users.find((u) => u.name === 'Алиса')!;
    expect(alice.passwordHash).toMatch(/^[0-9a-f]{64}$/);
    const expectedVerifier = await deriveUserPasswordVerifier('secret-pass', w1.id, alice.id);
    expect(alice.passwordHash).toBe(expectedVerifier);
    const proof = userPasswordProof(expectedVerifier, 'test-nonce');
    expect(verifyUserPasswordProof(alice.passwordHash!, 'test-nonce', proof)).toBe(true);

    // Second world + touchLastPlayed sorting
    const w2 = await repo.createWorld({
      title: 'Пустой мир',
      system: 'generic',
      allowGuests: true,
      includeStarterContent: false,
      locale: 'en',
    });
    await repo.touchLastPlayed(w1.id);
    const listed = await repo.listWorlds();
    expect(listed.map((w) => w.id)).toEqual([w1.id, w2.id]);

    // Export and import as a cloned world
    const backup = await repo.exportWorld(w1.id);
    expect(backup.filename.endsWith('.delveworld.zip')).toBe(true);
    const restored = await repo.importWorld(backup.bytes);
    expect(restored.world.id).not.toBe(w1.id);
    expect(restored.world.title).toBe('Хроники Серого Брода');
    expect((await repo.listWorlds()).length).toBe(3);

    // Update & delete
    const renamed = await repo.updateWorld(w2.id, { title: 'Переименованный', allowGuests: false });
    expect(renamed.title).toBe('Переименованный');
    expect(renamed.allowGuests).toBe(false);

    await repo.deleteWorld(w2.id);
    expect((await repo.listWorlds()).some((w) => w.id === w2.id)).toBe(false);
    repo.dispose();
  });

  it('pre-installs bundled systems & optional modules in PackageHub and persists custom packages', async () => {
    const store = new Map<string, string>();
    const memStore = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    const hub = new PackageHub({ storage: memStore });
    expect(hub.listInstalledByKind('system').map((s) => s.manifest.id)).toEqual([
      'pf2e',
      'generic',
    ]);
    expect(hub.listInstalledByKind('module').map((m) => m.manifest.id)).toEqual([
      'delve-roll-tables',
      'delve-card-decks',
    ]);
    // Bundled systems and built-in optional modules cannot be uninstalled
    expect(await hub.uninstall('pf2e')).toBe(false);
    expect(await hub.uninstall('delve-roll-tables')).toBe(false);

    // Install a non-bundled community module from catalog
    const customEntry = {
      ...hub.listCatalogByKind('module')[0]!,
      id: 'community-weather-fx',
      name: 'Community Weather FX',
      official: false,
    };
    await hub.installFromCatalog(customEntry);
    expect(
      hub.listInstalledByKind('module').some((m) => m.manifest.id === 'community-weather-fx'),
    ).toBe(true);

    // Re-instantiating PackageHub restores installed non-bundled packages
    const hub2 = new PackageHub({ storage: memStore });
    expect(
      hub2.listInstalledByKind('module').some((m) => m.manifest.id === 'community-weather-fx'),
    ).toBe(true);
    expect(await hub2.uninstall('community-weather-fx')).toBe(true);
  });

  it('parses and clamps app preferences safely', () => {
    const parsed = parseAppPreferences(
      JSON.stringify({ performanceProfile: 'eco', lanPort: 80, developerMode: true }),
    );
    expect(parsed.performanceProfile).toBe('eco');
    expect(parsed.lanPort).toBe(1024);
    expect(parsed.developerMode).toBe(true);

    const store = new Map<string, string>();
    const ctrl = createAppPreferences({
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v);
      },
    });
    ctrl.state.lanPort = 40000;
    ctrl.dispose();
  });

  it('encodes LAN and internet join URLs into valid QR matrices and SVG paths', () => {
    const qr = encodeQrMatrix('http://192.168.1.42:30120/#join/DLV-8F2K');
    expect(qr.size).toBeGreaterThanOrEqual(25);
    expect(qr.modules.length).toBe(qr.size * qr.size);
    // Top-left 7x7 finder outer border corner is dark
    expect(qr.modules[0]).toBe(1);
    expect(qr.modules[6]).toBe(1);
    expect(qr.modules[6 * qr.size]).toBe(1);
    const path = qrMatrixToSvgPath(qr);
    expect(path.startsWith('M0,0h1v1h-1z')).toBe(true);
  });
});
