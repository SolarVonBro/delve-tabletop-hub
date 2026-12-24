import {
  DOCUMENT_MODELS,
  type ActorDocument,
  type SceneDocument,
  type StorageAdapter,
} from '@delve/shared';

/** Collections whose documents have migration steps. */
const MIGRATED = ['Scene', 'Actor'] as const;

export interface WorldMigrationReport {
  /** Documents rewritten by this run. */
  migrated: number;
  /** Documents that could not be read; they stay in storage as they were. */
  failed: Array<{ collection: string; id: string; reason: string }>;
}

/**
 * Brings the stored documents of a world to the current schema version. Runs when the world opens; each
 * document carries its version, so a second run has nothing to do.
 */
export async function migrateStoredWorld(
  storage: Pick<StorageAdapter, 'listDocuments' | 'putDocumentsBatch'>,
  worldId: string,
): Promise<WorldMigrationReport> {
  const report: WorldMigrationReport = { migrated: 0, failed: [] };
  for (const collection of MIGRATED) {
    const model = DOCUMENT_MODELS[collection];
    const next: Array<SceneDocument | ActorDocument> = [];
    for (const doc of await storage.listDocuments(worldId, collection)) {
      if (doc.schemaVersion >= model.currentVersion) continue;
      try {
        next.push(model.fromStorage(doc).document);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        report.failed.push({ collection, id: doc.id, reason });
      }
    }
    if (next.length === 0) continue;
    await storage.putDocumentsBatch(worldId, collection, next as never);
    report.migrated += next.length;
  }
  return report;
}
