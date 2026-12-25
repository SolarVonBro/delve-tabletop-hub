import {
  USER_ROLES,
  createDocument,
  deriveUserPasswordVerifier,
  generateId,
  type StorageAdapter,
  type UserDocument,
  type UserRole,
  type WorldDocument,
} from '@delve/shared';
import {
  SDK_PACKAGE_VERSION,
  exportWorldBackupZip,
  importWorldBackupZip,
  type ExportWorldBackupResult,
  type ImportWorldBackupResult,
} from '@delve/sdk';
import { bakeProceduralMap } from '@delve/engine';
import { buildStarterContent, loadStarterHeroes } from './starterContent';
import { createWayhouseMapPlan } from './starterMap';

/** Bakes the starter scene map; `null` keeps the plain scene colour (no canvas encoder). */
export type StarterMapBaker = () => Promise<{ bytes: Uint8Array; mimeType: string } | null>;

export const defaultStarterMapBaker: StarterMapBaker = () =>
  bakeProceduralMap(createWayhouseMapPlan());

export interface WorldRepositoryOptions {
  /** Override (tests) or disable (`null`) the procedural starter map. */
  starterMapBaker?: StarterMapBaker | null;
}

const STARTER_MAP_TIMEOUT_MS = 30_000;

export const COVER_PRESETS = [
  {
    id: 'preset:brass',
    key: 'app.worlds.coverPresets.brass',
    gradient: 'linear-gradient(135deg, #2a241a 0%, #1c1c1e 55%, #3d3321 100%)',
    accent: '#c9b07a',
  },
  {
    id: 'preset:emerald',
    key: 'app.worlds.coverPresets.emerald',
    gradient: 'linear-gradient(135deg, #172a23 0%, #1b2220 55%, #264035 100%)',
    accent: '#7fbf8e',
  },
  {
    id: 'preset:crimson',
    key: 'app.worlds.coverPresets.crimson',
    gradient: 'linear-gradient(135deg, #321a1c 0%, #1f1b1d 55%, #462326 100%)',
    accent: '#e08074',
  },
  {
    id: 'preset:sapphire',
    key: 'app.worlds.coverPresets.sapphire',
    gradient: 'linear-gradient(135deg, #192434 0%, #1b1e24 55%, #253852 100%)',
    accent: '#82aee0',
  },
  {
    id: 'preset:parchment',
    key: 'app.worlds.coverPresets.parchment',
    gradient: 'linear-gradient(135deg, #3a3226 0%, #24211c 55%, #514433 100%)',
    accent: '#dcae62',
  },
] as const;

export interface CreateWorldPlayerInput {
  name: string;
  role: UserRole;
  color: string;
  password?: string;
  delveUid?: string | null;
}

export interface CreateWorldInput {
  title: string;
  description?: string;
  cover?: string | null;
  coverAssetHash?: string | null;
  system: string;
  systemVersion?: string;
  allowGuests: boolean;
  includeStarterContent: boolean;
  locale: 'ru' | 'en';
  delveWorldId?: string | null;
  delveWorldName?: string | null;
  delveCampaignId?: string | null;
  delveRoomId?: string | null;
  players?: CreateWorldPlayerInput[];
}

export interface UpdateWorldInput {
  title?: string;
  description?: string;
  cover?: string | null;
  coverAssetHash?: string | null;
  allowGuests?: boolean;
  delveWorldId?: string | null;
  delveWorldName?: string | null;
  delveCampaignId?: string | null;
  delveRoomId?: string | null;
}

export interface SaveWorldUserInput {
  id?: string;
  name: string;
  role: UserRole;
  color: string;
  /** `undefined` keeps existing password; `''` clears password; non-empty sets a new PBKDF2 verifier. */
  password?: string;
  delveUid?: string | null;
  characterId?: string | null;
}

function slugify(title: string): string {
  const s = title
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return s || 'world';
}

/**
 * Multi-world manager over any `StorageAdapter` (SQLite in desktop, Memory in browser trial).
 */
export class WorldRepository {
  private readonly coverObjectUrls = new Map<string, string>();

  private readonly starterMapBaker: StarterMapBaker | null;

  constructor(
    readonly storage: StorageAdapter,
    options: WorldRepositoryOptions = {},
  ) {
    this.starterMapBaker =
      options.starterMapBaker === undefined ? defaultStarterMapBaker : options.starterMapBaker;
  }

  /** Bakes and stores the starter map; any failure falls back to the plain scene colour. */
  private async bakeStarterMap(): Promise<string | null> {
    if (!this.starterMapBaker) return null;
    try {
      const baked = await Promise.race([
        this.starterMapBaker(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), STARTER_MAP_TIMEOUT_MS)),
      ]);
      if (!baked) return null;
      const meta = await this.storage.putAsset(baked.bytes, {
        mimeType: baked.mimeType,
        filename: 'starter-wayhouse.webp',
      });
      return meta.hash;
    } catch {
      return null;
    }
  }

  private async ensureOpen(): Promise<void> {
    if (!this.storage.isOpen()) {
      await this.storage.open();
    }
  }

  async listWorlds(): Promise<WorldDocument[]> {
    await this.ensureOpen();
    const worlds = await this.storage.listWorlds();
    return worlds.sort(
      (a, b) => (b.lastPlayedAt ?? b.updatedAt ?? 0) - (a.lastPlayedAt ?? a.updatedAt ?? 0),
    );
  }

  async getWorld(worldId: string): Promise<WorldDocument | null> {
    await this.ensureOpen();
    return this.storage.getDocument(worldId, 'World', worldId);
  }

  async createWorld(input: CreateWorldInput): Promise<WorldDocument> {
    await this.ensureOpen();
    const title = input.title.trim() || (input.locale === 'ru' ? 'Новый мир' : 'New World');
    const worldId = `world_${generateId()}`;
    const now = Date.now();
    const starter = input.includeStarterContent
      ? buildStarterContent(input.locale, title, {
          backgroundAssetHash: await this.bakeStarterMap(),
          heroes: await loadStarterHeroes(),
        })
      : null;

    const world = createDocument('World', {
      id: worldId,
      title,
      slug: slugify(title),
      description: input.description?.trim() ?? '',
      cover: input.cover ?? COVER_PRESETS[0].id,
      coverAssetHash: input.coverAssetHash ?? null,
      system: input.system || 'pf2e',
      systemVersion: input.systemVersion ?? SDK_PACKAGE_VERSION,
      coreVersion: SDK_PACKAGE_VERSION,
      activeSceneId: starter?.scenes[0]?.id ?? null,
      allowGuests: input.allowGuests,
      defaultLocale: input.locale,
      delveWorldId: input.delveWorldId ?? null,
      delveWorldName: input.delveWorldName ?? null,
      delveCampaignId: input.delveCampaignId ?? null,
      delveRoomId: input.delveRoomId ?? null,
      lastPlayedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    const gmUser = createDocument('User', {
      id: `gm_${worldId}`,
      name: input.locale === 'ru' ? 'Мастер' : 'Game Master',
      role: USER_ROLES.GM,
      color: '#c9b07a',
      active: false,
    });

    const playerDocs: UserDocument[] = [];
    for (const p of input.players ?? []) {
      const cleanName = p.name.trim();
      if (!cleanName) continue;
      const safeRole: UserRole = p.role === USER_ROLES.GM ? USER_ROLES.ASSISTANT : p.role;
      const uid = generateId();
      const passwordHash =
        p.password && p.password.length > 0
          ? await deriveUserPasswordVerifier(p.password, worldId, uid)
          : null;
      playerDocs.push(
        createDocument('User', {
          id: uid,
          name: cleanName,
          role: safeRole,
          color: p.color || '#82aee0',
          delveUid: p.delveUid ?? null,
          passwordHash,
        }),
      );
    }

    await this.storage.transaction(worldId, async (tx) => {
      await tx.putDocument('World', world);
      await tx.putDocument('User', gmUser);
      for (const u of playerDocs) await tx.putDocument('User', u);
      if (starter) {
        for (const f of starter.folders) await tx.putDocument('Folder', f);
        for (const s of starter.scenes) await tx.putDocument('Scene', s);
        for (const a of starter.actors) await tx.putDocument('Actor', a);
        for (const j of starter.journals) await tx.putDocument('JournalEntry', j);
        for (const c of starter.combats) await tx.putDocument('Combat', c);
        for (const pl of starter.playlists) await tx.putDocument('Playlist', pl);
      }
    });

    return world;
  }

  async updateWorld(worldId: string, patch: UpdateWorldInput): Promise<WorldDocument> {
    const existing = await this.getWorld(worldId);
    if (!existing) throw new Error(`World "${worldId}" not found.`);
    const title = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
    const updated: WorldDocument = {
      ...existing,
      ...patch,
      title,
      slug: patch.title !== undefined ? slugify(title) : existing.slug,
      updatedAt: Date.now(),
    };
    await this.storage.putDocument(worldId, 'World', updated);
    return updated;
  }

  async touchLastPlayed(worldId: string): Promise<WorldDocument | null> {
    const existing = await this.getWorld(worldId);
    if (!existing) return null;
    const now = Date.now();
    const updated: WorldDocument = { ...existing, lastPlayedAt: now, updatedAt: now };
    await this.storage.putDocument(worldId, 'World', updated);
    return updated;
  }

  async deleteWorld(worldId: string): Promise<void> {
    await this.storage.deleteWorld(worldId);
  }

  async listWorldUsers(worldId: string): Promise<UserDocument[]> {
    return this.storage.listDocuments(worldId, 'User');
  }

  async saveWorldUser(worldId: string, input: SaveWorldUserInput): Promise<UserDocument> {
    const existing = input.id ? await this.storage.getDocument(worldId, 'User', input.id) : null;
    const id = existing?.id ?? input.id ?? generateId();
    const safeRole: UserRole =
      existing?.role === USER_ROLES.GM
        ? USER_ROLES.GM
        : input.role === USER_ROLES.GM
          ? USER_ROLES.ASSISTANT
          : input.role;

    let passwordHash = existing?.passwordHash ?? null;
    if (input.password !== undefined) {
      passwordHash =
        input.password.length > 0
          ? await deriveUserPasswordVerifier(input.password, worldId, id)
          : null;
    }

    const doc: UserDocument = existing
      ? {
          ...existing,
          name: input.name.trim() || existing.name,
          role: safeRole,
          color: input.color || existing.color,
          passwordHash,
          delveUid: input.delveUid !== undefined ? input.delveUid : existing.delveUid,
          characterId: input.characterId !== undefined ? input.characterId : existing.characterId,
          updatedAt: Date.now(),
        }
      : createDocument('User', {
          id,
          name: input.name.trim(),
          role: safeRole,
          color: input.color || '#82aee0',
          passwordHash,
          delveUid: input.delveUid ?? null,
          characterId: input.characterId ?? null,
        });

    await this.storage.putDocument(worldId, 'User', doc);
    return doc;
  }

  async deleteWorldUser(worldId: string, userId: string): Promise<boolean> {
    const existing = await this.storage.getDocument(worldId, 'User', userId);
    if (!existing || existing.role === USER_ROLES.GM) return false;
    return this.storage.deleteDocument(worldId, 'User', userId);
  }

  async storeCoverImage(
    bytes: Uint8Array,
    mimeType: string,
    filename?: string,
  ): Promise<{ hash: string; url: string }> {
    const meta = await this.storage.putAsset(bytes, { mimeType, filename });
    const url = await this.getAssetObjectUrl(meta.hash);
    return { hash: meta.hash, url: url ?? '' };
  }

  async getAssetObjectUrl(hash: string): Promise<string | null> {
    const cached = this.coverObjectUrls.get(hash);
    if (cached) return cached;
    const asset = await this.storage.getAsset(hash);
    if (!asset) return null;
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
    const copy = new Uint8Array(asset.data.byteLength);
    copy.set(asset.data);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type: asset.meta.mimeType }));
    this.coverObjectUrls.set(hash, url);
    return url;
  }

  async exportWorld(worldId: string): Promise<ExportWorldBackupResult> {
    return exportWorldBackupZip(this.storage, worldId, {
      coreVersion: SDK_PACKAGE_VERSION,
      onlyReferencedAssets: true,
    });
  }

  async importWorld(
    bytes: Uint8Array,
  ): Promise<ImportWorldBackupResult & { world: WorldDocument }> {
    const existingIds = new Set((await this.listWorlds()).map((w) => w.id));
    // First import into a fresh ID if one already exists to never clobber an active campaign.
    const probe = await importWorldBackupZip(this.storage, bytes, {
      targetWorldId: `world_${generateId()}`,
      overwrite: true,
    });

    // Normalize the World document's own `id` to match `probe.worldId` so `getWorld(id)` finds it.
    const storedWorlds = await this.storage.listDocuments(probe.worldId, 'World');
    const sourceWorld = storedWorlds[0];
    const now = Date.now();
    const normalized: WorldDocument = sourceWorld
      ? {
          ...sourceWorld,
          id: probe.worldId,
          updatedAt: now,
        }
      : createDocument('World', {
          id: probe.worldId,
          title: probe.manifest.worldTitle || 'Imported World',
          updatedAt: now,
        });

    if (sourceWorld && sourceWorld.id !== probe.worldId) {
      await this.storage.deleteDocument(probe.worldId, 'World', sourceWorld.id);
    }
    await this.storage.putDocument(probe.worldId, 'World', normalized);
    void existingIds;
    return { ...probe, world: normalized };
  }

  dispose(): void {
    for (const url of this.coverObjectUrls.values()) {
      URL.revokeObjectURL(url);
    }
    this.coverObjectUrls.clear();
  }
}
