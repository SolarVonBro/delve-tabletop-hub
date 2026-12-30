import {
  OWNERSHIP_LEVELS,
  applyDiff,
  cloneDefault,
  computeDiff,
  filterDocumentForUser,
  isGamemaster,
  resolveOwnership,
  type AclUser,
  type ActorDocument,
  type CoreDocumentType,
  type CoreDocumentTypeMap,
  type HostFilterContext,
  type SceneDocument,
  type TokenDocument,
} from '@delve/shared';
import type { WireDeltaOp } from '../protocol/index.js';

export const EMBEDDED_ARRAY_FIELDS: Partial<Record<CoreDocumentType, readonly string[]>> = {
  Actor: ['items'],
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

  /**
   * Records a transition. The documents are kept by reference: the host's store is immutable (every
   * mutation stores a new document object), so they can never change after being logged.
   */
  append<K extends CoreDocumentType>(entry: Omit<DeltaLogEntry<K>, 'seq'>): DeltaLogEntry<K> {
    this.currentSeq += 1;
    const record: DeltaLogEntry<K> = { ...entry, seq: this.currentSeq };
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
const equalJson = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

/**
 * Fast path for an actor change when the actor view does not depend on items (GM, owner, or no
 * view): filter both versions with only the items that changed. Unchanged items produce no item
 * op through the itemwise diff, so hundreds of unchanged descriptions are not walked per player.
 * When items are added/removed/reordered, the id sequence differs and the full filter runs (its
 * diff replaces the whole list, preserving order). Ownership is part of visibility and must match.
 */
function reduceActorItemsDelta<K extends CoreDocumentType>(
  collection: K,
  beforeDoc: CoreDocumentTypeMap[K] | null,
  afterDoc: CoreDocumentTypeMap[K] | null,
  user: AclUser,
  context?: HostFilterContext,
): { before: CoreDocumentTypeMap[K]; after: CoreDocumentTypeMap[K] } | null {
  if (collection !== 'Actor' || !beforeDoc || !afterDoc) return null;
  const before = beforeDoc as unknown as ActorDocument;
  const after = afterDoc as unknown as ActorDocument;
  if (!equalJson(before.ownership, after.ownership)) return null;
  const viewIndependent =
    !context?.actorView ||
    isGamemaster(user) ||
    resolveOwnership(before.ownership, user) >= OWNERSHIP_LEVELS.OWNER;
  if (!viewIndependent) return null;
  const beforeItems = Array.isArray(before.items) ? before.items : [];
  const afterItems = Array.isArray(after.items) ? after.items : [];
  if (beforeItems === afterItems && beforeItems.length === 0) {
    return {
      before: { ...before, items: [] } as unknown as CoreDocumentTypeMap[K],
      after: { ...after, items: [] } as unknown as CoreDocumentTypeMap[K],
    };
  }
  if (beforeItems.length !== afterItems.length) return null;
  const changedBefore: ActorDocument['items'] = [];
  const changedAfter: ActorDocument['items'] = [];
  for (let i = 0; i < beforeItems.length; i += 1) {
    const a = beforeItems[i]!;
    const b = afterItems[i]!;
    if (a.id !== b.id) return null;
    if (a === b || equalJson(a, b)) continue;
    changedBefore.push(a);
    changedAfter.push(b);
  }
  if (changedBefore.length === 0 && beforeItems.length > 0) {
    // Same content in cloned arrays: every item would filter identically.
    return {
      before: { ...before, items: [] } as unknown as CoreDocumentTypeMap[K],
      after: { ...after, items: [] } as unknown as CoreDocumentTypeMap[K],
    };
  }
  return {
    before: { ...before, items: changedBefore } as unknown as CoreDocumentTypeMap[K],
    after: { ...after, items: changedAfter } as unknown as CoreDocumentTypeMap[K],
  };
}

export function computeFilteredOpsForUser<K extends CoreDocumentType>(
  collection: K,
  id: string,
  beforeDoc: CoreDocumentTypeMap[K] | null,
  afterDoc: CoreDocumentTypeMap[K] | null,
  user: AclUser,
  context?: HostFilterContext,
): WireDeltaOp[] {
  const actorReduced = reduceActorItemsDelta(collection, beforeDoc, afterDoc, user, context);
  if (actorReduced) {
    return computeFilteredOpsFull(
      collection,
      id,
      actorReduced.before,
      actorReduced.after,
      user,
      context,
    );
  }
  const reduced =
    beforeDoc && afterDoc ? reduceToChangedItems(collection, beforeDoc, afterDoc) : null;
  if (reduced) {
    return computeFilteredOpsFull(collection, id, reduced.before, reduced.after, user, context);
  }
  return computeFilteredOpsFull(collection, id, beforeDoc, afterDoc, user, context);
}

/**
 * Collections whose ACL filter treats every embedded item on its own (`filterSceneForUser`: hidden
 * tokens, secret doors, GM regions… are decided per item) as long as the fields deciding whether the
 * whole document is visible stay the same.
 */
const ITEMWISE_FILTERED: Partial<Record<CoreDocumentType, readonly string[]>> = {
  Scene: ['ownership', 'active', 'navigation'],
};

/**
 * Fast path for the hot mutations (a token step, a door): with structural sharing, embedded items that
 * did not change keep their object identity. Both documents are cut down to the scalar fields plus the
 * changed, added and removed items, and the regular filter + diff runs on those — the same ops as on the
 * full documents (unchanged items filter identically and produce no op), without filtering and diffing
 * 100 tokens and 500 walls per player for every step. Returns null when the shortcut does not apply.
 */
function reduceToChangedItems<K extends CoreDocumentType>(
  collection: K,
  beforeDoc: CoreDocumentTypeMap[K],
  afterDoc: CoreDocumentTypeMap[K],
): { before: CoreDocumentTypeMap[K]; after: CoreDocumentTypeMap[K] } | null {
  const visibilityKeys = ITEMWISE_FILTERED[collection];
  const fields = EMBEDDED_ARRAY_FIELDS[collection];
  if (!visibilityKeys || !fields) return null;
  const before = beforeDoc as unknown as Record<string, unknown>;
  const after = afterDoc as unknown as Record<string, unknown>;
  for (const key of visibilityKeys) {
    if (!Object.is(before[key], after[key])) return null;
  }
  const reducedBefore: Record<string, unknown> = { ...before };
  const reducedAfter: Record<string, unknown> = { ...after };
  for (const field of fields) {
    const beforeArr = before[field];
    const afterArr = after[field];
    if (beforeArr === afterArr) {
      if (Array.isArray(beforeArr)) {
        reducedBefore[field] = [];
        reducedAfter[field] = [];
      }
      continue;
    }
    if (!Array.isArray(beforeArr) || !Array.isArray(afterArr)) return null;
    const beforeById = new Map<string, unknown>();
    for (const item of beforeArr as Array<Record<string, unknown>>) {
      if (typeof item?.['id'] === 'string') beforeById.set(item['id'], item);
    }
    const changedBefore: unknown[] = [];
    const changedAfter: unknown[] = [];
    const seen = new Set<string>();
    for (const item of afterArr as Array<Record<string, unknown>>) {
      const itemId = item?.['id'];
      if (typeof itemId !== 'string') continue;
      seen.add(itemId);
      const prev = beforeById.get(itemId);
      if (prev === item) continue;
      if (prev !== undefined) changedBefore.push(prev);
      changedAfter.push(item);
    }
    for (const [itemId, item] of beforeById) {
      if (!seen.has(itemId)) changedBefore.push(item);
    }
    reducedBefore[field] = changedBefore;
    reducedAfter[field] = changedAfter;
  }
  return {
    before: reducedBefore as unknown as CoreDocumentTypeMap[K],
    after: reducedAfter as unknown as CoreDocumentTypeMap[K],
  };
}

function computeFilteredOpsFull<K extends CoreDocumentType>(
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
  return diffFilteredDocs(collection, id, beforeFiltered, afterFiltered);
}

const idsOf = (list: unknown): unknown[] =>
  Array.isArray(list) ? (list as Array<Record<string, unknown>>).map((item) => item['id']) : [];

/**
 * Patches of single items do not tell their order, and in an encounter it says whose turn it is. True when
 * the order after the patches would be another one than the host has.
 */
function losesOrder(
  collection: CoreDocumentType,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): boolean {
  if (collection !== 'Combat') return false;
  const known = idsOf(before['combatants']);
  const now = idsOf(after['combatants']);
  const patched = [
    ...known.filter((id) => now.includes(id)),
    ...now.filter((id) => !known.includes(id)),
  ];
  return patched.some((id, index) => id !== now[index]);
}

function diffFilteredDocs<K extends CoreDocumentType>(
  collection: K,
  id: string,
  beforeFiltered: CoreDocumentTypeMap[K] | null,
  afterFiltered: CoreDocumentTypeMap[K] | null,
): WireDeltaOp[] {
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
  if (losesOrder(collection, beforeRec, afterRec)) {
    return [{ kind: 'doc.put', collection, id, doc: afterRec }];
  }
  const ops: WireDeltaOp[] = [];

  if (embeddedFields && embeddedFields.length > 0) {
    const scalarDiff = computeDiff(
      stripFields(beforeRec, embeddedFields),
      stripFields(afterRec, embeddedFields),
    );
    // Reordered, added or removed actor items keep the old whole-list replacement so the client's
    // array order stays identical to the host's; item edits in place use itemwise patches.
    if (collection === 'Actor') {
      const beforeIds = idsOf(beforeRec['items']);
      const afterIds = idsOf(afterRec['items']);
      const sameIds =
        beforeIds.length === afterIds.length &&
        beforeIds.every((value, index) => value === afterIds[index]);
      if (!sameIds) {
        scalarDiff['items'] = cloneDefault(afterRec['items'] ?? []);
        ops.push({ kind: 'doc.patch', collection, id, diff: scalarDiff });
        return ops;
      }
    }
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

/** Ops for an unchanged document that a user sees differently because the filter rules changed. */
export function computeRefilterOps<K extends CoreDocumentType>(
  collection: K,
  doc: CoreDocumentTypeMap[K],
  user: AclUser,
  before: HostFilterContext,
  after: HostFilterContext,
): WireDeltaOp[] {
  return diffFilteredDocs(
    collection,
    doc.id,
    filterDocumentForUser(collection, doc, user, before),
    filterDocumentForUser(collection, doc, user, after),
  );
}

/**
 * Tokens of an unchanged scene can look different to a player after the filter rules changed: the GM
 * switched a privacy setting or gave away an actor. Compares how the user saw `scene` under `before`
 * with how they see it under `after`. `tokenFilter` narrows the work to the tokens that can differ.
 */
export function computeTokenVisibilityOps(
  scene: SceneDocument,
  user: AclUser,
  before: HostFilterContext,
  after: HostFilterContext,
  tokenFilter?: (token: TokenDocument) => boolean,
): WireDeltaOp[] {
  const tokens = tokenFilter ? scene.tokens.filter(tokenFilter) : scene.tokens;
  if (tokens.length === 0) return [];
  const old = filterTokensForUser(scene, tokens, user, before);
  const next = filterTokensForUser(scene, tokens, user, after);
  if (!old || !next) return [];
  const oldById = new Map(old.map((t) => [t.id, t]));
  const ops: WireDeltaOp[] = [];
  for (const token of next) {
    const prev = oldById.get(token.id);
    const base = {
      collection: 'Scene' as const,
      parentId: scene.id,
      field: 'tokens',
      id: token.id,
    };
    if (!prev) {
      ops.push({ kind: 'embedded.put', ...base, doc: token as unknown as Record<string, unknown> });
      continue;
    }
    const diff = computeDiff(
      prev as unknown as Record<string, unknown>,
      token as unknown as Record<string, unknown>,
    );
    if (Object.keys(diff).length > 0) ops.push({ kind: 'embedded.patch', ...base, diff });
  }
  return ops;
}

/** The given tokens of `scene` as the user may see them; `null` when the scene itself is not visible. */
export function filterTokensForUser(
  scene: SceneDocument,
  tokens: readonly TokenDocument[],
  user: AclUser,
  context: HostFilterContext,
): TokenDocument[] | null {
  const bare: Record<string, unknown> = { ...scene };
  for (const field of EMBEDDED_ARRAY_FIELDS.Scene!) bare[field] = [];
  bare['tokens'] = tokens;
  return (
    filterDocumentForUser('Scene', bare as unknown as SceneDocument, user, context)?.tokens ?? null
  );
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
      // Copy-on-write: a new parent and list, the other items are shared (documents are immutable).
      const clonedParent = { ...parent };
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
      const clonedParent = { ...parent };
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
      const clonedParent = { ...parent };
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
