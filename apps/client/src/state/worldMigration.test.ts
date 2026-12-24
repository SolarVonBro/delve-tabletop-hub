import { createDocument, type ActorDocument, type SceneDocument } from '@delve/shared';
import { describe, expect, it, vi } from 'vitest';
import { migrateStoredWorld } from './worldMigration';

type Doc = SceneDocument | ActorDocument;

function memoryStorage(data: Record<string, Doc[]>) {
  return {
    listDocuments: vi.fn((_world: string, collection: string) =>
      Promise.resolve(structuredClone(data[collection] ?? [])),
    ),
    putDocumentsBatch: vi.fn((_world: string, collection: string, docs: Doc[]) => {
      const next = new Map((data[collection] ?? []).map((d) => [d.id, d]));
      for (const d of docs) next.set(d.id, d);
      data[collection] = [...next.values()];
      return Promise.resolve();
    }),
  };
}

describe('migrateStoredWorld', () => {
  it('writes migrated documents back once and keeps unreadable ones', async () => {
    const scene = { ...createDocument('Scene', { name: 'Old' }), schemaVersion: 1 };
    scene.tokens = [
      createDocument('Token', { name: 'Guard', rotation: 30, sight: { angle: 90 } } as never),
    ];
    const broken = { ...createDocument('Scene', { name: 'Bad' }), schemaVersion: 1, grid: 5 };
    const data: Record<string, Doc[]> = { Scene: [scene, broken as never] };
    const storage = memoryStorage(data);

    const first = await migrateStoredWorld(storage as never, 'w');
    expect(first.migrated).toBe(1);
    expect(first.failed.map((f) => f.id)).toEqual([broken.id]);
    const saved = data.Scene as SceneDocument[];
    expect(saved.find((d) => d.id === scene.id)?.tokens[0]?.rotation).toBe(210);
    expect(saved.find((d) => d.id === broken.id)).toEqual(broken);

    const second = await migrateStoredWorld(storage as never, 'w');
    expect(second.migrated).toBe(0);
    expect(storage.putDocumentsBatch).toHaveBeenCalledTimes(1);
  });
});
