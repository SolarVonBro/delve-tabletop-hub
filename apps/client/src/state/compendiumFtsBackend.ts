import { createDocument, type StorageAdapter } from '@delve/shared';
import type {
  CompendiumBackendRecord,
  CompendiumBackendSearchOptions,
  CompendiumSearchBackend,
} from '@delve/sdk';

const COMPENDIUM_WORLD_PREFIX = '__compendium__:';
const VERSION_DOC_ID = '__pack_version__';

function foldSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/\u0451/g, '\u0435')
    .trim();
}

/**
 * Storage-backed Compendium Search Backend:
 * - On Desktop (Tauri SQLite): persists entries under reserved world `__compendium__:<packKey>`
 *   (excluded from `listWorlds()`, which filters `collection = 'World'`) and queries them via
 *   SQLite WAL + FTS5 trigram full-text search (`StorageAdapter.listDocuments({ search })`).
 * - On Web / Memory: holds an in-memory normalized index for instant zero-storage searches.
 */
export function createCompendiumSearchBackend(storage: StorageAdapter): CompendiumSearchBackend {
  const isSqlite = storage.backend === 'sqlite';

  if (isSqlite) {
    return {
      backend: 'sqlite-fts5',

      async getSeededVersion(packKey: string): Promise<string | null> {
        const worldId = `${COMPENDIUM_WORLD_PREFIX}${packKey}`;
        const doc = await storage.getDocument(worldId, 'Setting', VERSION_DOC_ID);
        if (!doc) return null;
        return typeof doc.value === 'string' ? doc.value : null;
      },

      async seedPack(
        packKey: string,
        version: string,
        records: readonly CompendiumBackendRecord[],
      ): Promise<void> {
        const worldId = `${COMPENDIUM_WORLD_PREFIX}${packKey}`;
        await storage.deleteWorld(worldId);

        const docs = records.map((rec) =>
          createDocument(
            'Item',
            {
              name: rec.altName ? `${rec.name} ${rec.altName}` : rec.name,
              type: rec.type,
              system: {
                description: rec.description ?? '',
                compendiumRecord: rec,
              },
            },
            { id: rec.id },
          ),
        );

        await storage.putDocumentsBatch(worldId, 'Item', docs);
        await storage.putDocument(
          worldId,
          'Setting',
          createDocument(
            'Setting',
            {
              namespace: packKey,
              key: 'version',
              scope: 'world',
              value: version,
            },
            { id: VERSION_DOC_ID },
          ),
        );
      },

      async search(
        packKey: string,
        query: CompendiumBackendSearchOptions,
      ): Promise<CompendiumBackendRecord[]> {
        const worldId = `${COMPENDIUM_WORLD_PREFIX}${packKey}`;
        const docs = await storage.listDocuments(worldId, 'Item', {
          type: query.type || undefined,
          search: query.text?.trim() || undefined,
          limit: query.limit ?? 100,
          offset: query.offset ?? 0,
        });
        const out: CompendiumBackendRecord[] = [];
        for (const d of docs) {
          const rec = d.system?.['compendiumRecord'] as CompendiumBackendRecord | undefined;
          if (rec) out.push(rec);
        }
        return out;
      },

      async count(packKey: string): Promise<number> {
        const worldId = `${COMPENDIUM_WORLD_PREFIX}${packKey}`;
        return storage.countDocuments(worldId, 'Item');
      },
    };
  }

  // Lightweight in-memory backend for Web / IndexedDB / tests (avoids bloating browser IDB)
  const versions = new Map<string, string>();
  const packs = new Map<
    string,
    Array<{ rec: CompendiumBackendRecord; blob: string; typeLower: string }>
  >();

  return {
    backend: 'memory',

    async getSeededVersion(packKey: string): Promise<string | null> {
      return versions.get(packKey) ?? null;
    },

    async seedPack(
      packKey: string,
      version: string,
      records: readonly CompendiumBackendRecord[],
    ): Promise<void> {
      versions.set(packKey, version);
      packs.set(
        packKey,
        records.map((rec) => ({
          rec,
          typeLower: rec.type.toLowerCase(),
          blob: foldSearch(`${rec.name} ${rec.altName ?? ''} ${rec.type} ${rec.description ?? ''}`),
        })),
      );
    },

    async search(
      packKey: string,
      query: CompendiumBackendSearchOptions,
    ): Promise<CompendiumBackendRecord[]> {
      const list = packs.get(packKey) ?? [];
      const typeFilter = query.type?.toLowerCase() ?? '';
      const tokens = query.text ? foldSearch(query.text).split(/\s+/).filter(Boolean) : [];
      const offset = query.offset ?? 0;
      const limit = query.limit ?? 100;

      const matched: CompendiumBackendRecord[] = [];
      for (const item of list) {
        if (typeFilter && item.typeLower !== typeFilter) continue;
        if (tokens.length > 0 && !tokens.every((tok) => item.blob.includes(tok))) continue;
        matched.push(item.rec);
      }
      return matched.slice(offset, offset + limit);
    },

    async count(packKey: string): Promise<number> {
      return packs.get(packKey)?.length ?? 0;
    },
  };
}
