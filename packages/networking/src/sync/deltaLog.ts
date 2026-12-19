import {
  applyDiff,
  cloneDefault,
  computeDiff,
  filterDocumentForUser,
  type AclUser,
  type CoreDocumentType,
  type CoreDocumentTypeMap,
  type HostFilterContext,
} from '@delve/shared';
import type { WireDeltaOp } from '../protocol/index.js';

export const EMBEDDED_ARRAY_FIELDS: Partial<Record<CoreDocumentType, readonly string[]>> = {
  Scene: [
    'tokens',
    'walls',
    'lights',
    'sounds',
    'tiles',
    'drawings',
    'templates',
    'notes',
    'regions',
  ],
  JournalEntry: ['pages'],
  RollTable: ['results'],
  Cards: ['cards'],
  Playlist: ['sounds'],
  Combat: ['combatants'],
};

export interface DeltaLogEntry<K extends CoreDocumentType = CoreDocumentType> {
  seq: number;
  timestamp: number;
  collection: K;
  id: string;
  beforeDoc: CoreDocumentTypeMap[K] | null;
  afterDoc: CoreDocumentTypeMap[K] | null;
  cmdId?: string;
  originUserId?: string;
}

/**
 * Bounded monotonic ring buffer storing authoritative document transitions
 * so reconnecting clients can catch up via `sync.resume(lastSeq)` with full per-user ACL filtering.
 */
export class DeltaRingBuffer {
  private readonly maxEntries: number;
  private readonly entries: DeltaLogEntry[] = [];
  private currentSeq = 0;

  constructor(maxEntries = 2048) {
    this.maxEntries = Math.max(16, maxEntries);
  }

  getSeq(): number {
    return this.currentSeq;
  }

  getOldestAvailableSeq(): number {
    return this.entries.length > 0 ? this.entries[0]!.seq : this.currentSeq;
  }

  append<K extends CoreDocumentType>(entry: Omit<DeltaLogEntry<K>, 'seq'>): DeltaLogEntry<K> {
    this.currentSeq += 1;
    const record: DeltaLogEntry<K> = {
      ...entry,
      seq: this.currentSeq,
      beforeDoc: entry.beforeDoc ? cloneDefault(entry.beforeDoc) : null,
      afterDoc: entry.afterDoc ? cloneDefault(entry.afterDoc) : null,
    };
    this.entries.push(record as unknown as DeltaLogEntry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }
    return record;
  }

  /**
   * Returns all entries strictly newer than `lastSeq`, or `null` if `lastSeq` fell out of the buffer
   * (or is ahead of the host's sequence) and a fresh snapshot is required.
   */
  getSince(lastSeq: number): DeltaLogEntry[] | null {
    if (lastSeq === this.currentSeq) return [];
    if (lastSeq > this.currentSeq || lastSeq < 0) return null;
    if (this.entries.length === 0) return null;

    const firstSeq = this.entries[0]!.seq;
    // We need `lastSeq + 1` to still be inside the buffer
    if (lastSeq + 1 < firstSeq) {
      return null;
    }

    const startIdx = lastSeq + 1 - firstSeq;
    return this.entries.slice(startIdx);
  }

  clear(): void {
    this.entries.length = 0;
  }
}

function stripFields(
  obj: Record<string, unknown>,
  fields: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const skip = new Set(fields);
  for (const [k, v] of Object.entries(obj)) {
    if (!skip.has(k)) {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Computes minimal, strictly ACL-filtered wire delta operations for a specific user
 * from an authoritative `(beforeDoc, afterDoc)` mutation.
 *
 * Guarantees:
 * - Hidden tokens, GM notes, secret doors, blind/GM rolls, and private journals NEVER leak.
 * - Unhiding an entity automatically emits `embedded.put` / `doc.put` with full filtered data.
 * - Hiding an entity automatically emits `embedded.delete` / `doc.delete` so it vanishes cleanly.
 */
export function computeFilteredOpsForUser<K extends CoreDocumentType>(
  collection: K,
  id: string,
  beforeDoc: CoreDocumentTypeMap[K] | null,
  afterDoc: CoreDocumentTypeMap[K] | null,
  user: AclUser,
  context?: HostFilterContext,
): WireDeltaOp[] {
  const beforeFiltered = beforeDoc
    ? filterDocumentForUser(collection, beforeDoc, user, context)
    : null;
  const afterFiltered = afterDoc
    ? filterDocumentForUser(collection, afterDoc, user, context)
    : null;

  if (!beforeFiltered && !afterFiltered) {
    return [];
  }
  if (!beforeFiltered && afterFiltered) {
    return [
      {
        kind: 'doc.put',
        collection,
        id,
        doc: afterFiltered as unknown as Record<string, unknown>,
      },
    ];
  }
  if (beforeFiltered && !afterFiltered) {
    return [{ kind: 'doc.delete', collection, id }];
  }

  const beforeRec = beforeFiltered as unknown as Record<string, unknown>;
  const afterRec = afterFiltered as unknown as Record<string, unknown>;
  const embeddedFields = EMBEDDED_ARRAY_FIELDS[collection];
  const ops: WireDeltaOp[] = [];

  if (embeddedFields && embeddedFields.length > 0) {
    const scalarDiff = computeDiff(
      stripFields(beforeRec, embeddedFields),
      stripFields(afterRec, embeddedFields),
    );
    if (Object.keys(scalarDiff).length > 0) {
      ops.push({ kind: 'doc.patch', collection, id, diff: scalarDiff });
    }

    for (const field of embeddedFields) {
      const beforeArr = Array.isArray(beforeRec[field])
        ? (beforeRec[field] as Array<Record<string, unknown>>)
        : [];
      const afterArr = Array.isArray(afterRec[field])
        ? (afterRec[field] as Array<Record<string, unknown>>)
        : [];

      const beforeMap = new Map<string, Record<string, unknown>>();
      for (const item of beforeArr) {
        if (typeof item['id'] === 'string') beforeMap.set(item['id'], item);
      }
      const afterMap = new Map<string, Record<string, unknown>>();
      for (const item of afterArr) {
        if (typeof item['id'] === 'string') afterMap.set(item['id'], item);
      }

      for (const [itemId] of beforeMap) {
        if (!afterMap.has(itemId)) {
          ops.push({
            kind: 'embedded.delete',
            collection,
            parentId: id,
            field,
            id: itemId,
          });
        }
      }

      for (const [itemId, afterItem] of afterMap) {
        const beforeItem = beforeMap.get(itemId);
        if (!beforeItem) {
          ops.push({
            kind: 'embedded.put',
            collection,
            parentId: id,
            field,
            id: itemId,
            doc: cloneDefault(afterItem),
          });
        } else {
          const itemDiff = computeDiff(beforeItem, afterItem);
          if (Object.keys(itemDiff).length > 0) {
            ops.push({
              kind: 'embedded.patch',
              collection,
              parentId: id,
              field,
              id: itemId,
              diff: itemDiff,
            });
          }
        }
      }
    }
    return ops;
  }

  const diff = computeDiff(beforeRec, afterRec);
  if (Object.keys(diff).length > 0) {
    ops.push({ kind: 'doc.patch', collection, id, diff });
  }
  return ops;
}

/**
 * Applies a single `WireDeltaOp` to an in-memory client document collection map.
 */
export function applyWireDeltaOp(
  collections: Map<CoreDocumentType, Map<string, Record<string, unknown>>>,
  op: WireDeltaOp,
): void {
  let colMap = collections.get(op.collection);
  if (!colMap) {
    colMap = new Map();
    collections.set(op.collection, colMap);
  }

  switch (op.kind) {
    case 'doc.put':
      colMap.set(op.id, cloneDefault(op.doc));
      return;

    case 'doc.patch': {
      const existing = colMap.get(op.id);
      if (!existing) return;
      colMap.set(op.id, applyDiff(existing, op.diff));
      return;
    }

    case 'doc.delete':
      colMap.delete(op.id);
      return;

    case 'embedded.put': {
      const parent = colMap.get(op.parentId);
      if (!parent) return;
      const clonedParent = cloneDefault(parent);
      const list = Array.isArray(clonedParent[op.field])
        ? [...(clonedParent[op.field] as Array<Record<string, unknown>>)]
        : [];
      const idx = list.findIndex((item) => item['id'] === op.id);
      if (idx >= 0) {
        list[idx] = cloneDefault(op.doc);
      } else {
        list.push(cloneDefault(op.doc));
      }
      clonedParent[op.field] = list;
      colMap.set(op.parentId, clonedParent);
      return;
    }

    case 'embedded.patch': {
      const parent = colMap.get(op.parentId);
      if (!parent) return;
      const clonedParent = cloneDefault(parent);
      const list = Array.isArray(clonedParent[op.field])
        ? [...(clonedParent[op.field] as Array<Record<string, unknown>>)]
        : [];
      const idx = list.findIndex((item) => item['id'] === op.id);
      if (idx < 0) return;
      list[idx] = applyDiff(list[idx]!, op.diff);
      clonedParent[op.field] = list;
      colMap.set(op.parentId, clonedParent);
      return;
    }

    case 'embedded.delete': {
      const parent = colMap.get(op.parentId);
      if (!parent) return;
      const clonedParent = cloneDefault(parent);
      const list = Array.isArray(clonedParent[op.field])
        ? (clonedParent[op.field] as Array<Record<string, unknown>>).filter(
            (item) => item['id'] !== op.id,
          )
        : [];
      clonedParent[op.field] = list;
      colMap.set(op.parentId, clonedParent);
      return;
    }
  }
}
