import {
  createDocument,
  type ActorDocument,
  type DelveSyncMetadata,
  type OwnershipConfig,
} from '@delve/shared';
import type { DelveActorMapper, DelveActorMappingContext, DelveMappedActor } from '@delve/sdk';
import { stripDelveSecrets } from '../delve/html.js';
import type { DelveEntity } from '../delve/types.js';
import { delveFlags, type ArticlePayload } from './journals.js';

/**
 * Delve characters (articles of type `character`) and PF2e NPC Studio statblocks ↔ VTT actors.
 *
 * The article text is stored on the actor twice: the full HTML (with secret blocks) under
 * `flags.delve.gm.html` — the `gm` key never leaves the host — and the readable copy under
 * `flags.delve.html` plus the system's biography field (via the mapper's `articleHtmlPath`).
 */
const clampName = (name: string): string => (name.trim() || 'Персонаж').slice(0, 160);

function readFlags(doc: ActorDocument): Record<string, unknown> {
  return (doc.flags.delve ?? {}) as Record<string, unknown>;
}

export function projectActorArticle(doc: ActorDocument): ArticlePayload {
  const flags = readFlags(doc);
  const gm = (flags.gm ?? {}) as Record<string, unknown>;
  const html =
    typeof gm.html === 'string' ? gm.html : typeof flags.html === 'string' ? flags.html : '';
  return { name: clampName(doc.name), html, gmNotes: doc.gmNotes };
}

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const segs = path.split('.');
  let cursor = target;
  for (let i = 0; i < segs.length - 1; i++) {
    const s = segs[i]!;
    const next = cursor[s];
    if (!next || typeof next !== 'object' || Array.isArray(next)) cursor[s] = {};
    else cursor[s] = { ...(next as Record<string, unknown>) };
    cursor = cursor[s] as Record<string, unknown>;
  }
  cursor[segs[segs.length - 1]!] = value;
}

export interface ActorApplyMeta {
  readonly localId: string;
  readonly delveWorldId: string;
  readonly siteUrl: string;
  readonly ownership: OwnershipConfig;
  readonly folderId: string | null;
  readonly img: string | null;
  readonly sync: DelveSyncMetadata;
  readonly now: number;
  readonly mapper: DelveActorMapper | null;
  readonly ctx: DelveActorMappingContext;
}

/** Delve character article → actor (system data only on creation: stats edited in the VTT are kept). */
export function applyCharacterToActor(
  existing: ActorDocument | null,
  entity: DelveEntity,
  payload: ArticlePayload,
  meta: ActorApplyMeta,
): ActorDocument {
  const readable = stripDelveSecrets(payload.html);
  let mapped: DelveMappedActor | null = null;
  if (!existing && meta.mapper?.mapCharacterArticle) {
    mapped = meta.mapper.mapCharacterArticle(
      {
        id: entity.id,
        name: payload.name,
        kind: entity.kind,
        imageId: entity.imageId,
        fields: entity.fields,
        readableHtml: readable,
        excerpt: entity.excerpt,
      },
      meta.ctx,
    );
  }
  const base =
    existing ??
    createDocument(
      'Actor',
      {
        name: payload.name,
        type: mapped?.type ?? 'base',
        folder: meta.folderId,
        system: mapped?.system ?? {},
        items: (mapped?.items ?? []) as never,
      },
      { id: meta.localId, now: meta.now },
    );
  const next: ActorDocument = {
    ...base,
    name: payload.name,
    img: meta.img ?? base.img,
    gmNotes: payload.gmNotes,
    ownership: meta.ownership,
    system: { ...base.system },
    flags: {
      ...base.flags,
      delve: {
        ...delveFlags(entity, meta.delveWorldId, meta.siteUrl),
        html: readable,
        gm: { html: payload.html },
      },
    },
    delveSync: meta.sync,
    updatedAt: meta.now,
  };
  if (meta.img) {
    next.prototypeToken = {
      ...base.prototypeToken,
      name: payload.name,
      texture: { ...base.prototypeToken.texture, src: base.prototypeToken.texture.src || meta.img },
    };
  }
  const htmlPath = meta.mapper?.articleHtmlPath?.(next.type) ?? null;
  if (htmlPath && htmlPath.startsWith('system.')) {
    setPath(next.system, htmlPath.slice('system.'.length), readable);
  }
  return next;
}

export interface NpcApplyMeta extends Omit<ActorApplyMeta, 'mapper'> {
  readonly mapper: DelveActorMapper;
  readonly recordId: string;
}

/** NPC Studio record → actor through the active system's mapper (`null` when it cannot map it). */
export function applyNpcRecordToActor(
  existing: ActorDocument | null,
  record: Readonly<Record<string, unknown>>,
  meta: NpcApplyMeta,
): ActorDocument | null {
  const mapped = meta.mapper.mapNpcRecord?.(record, { ...meta.ctx, existingActor: existing });
  if (!mapped) return null;
  const name = clampName(mapped.name ?? String(record.name ?? 'NPC'));
  const base =
    existing ??
    createDocument(
      'Actor',
      { name, type: mapped.type, folder: meta.folderId },
      { id: meta.localId, now: meta.now },
    );
  const img = mapped.img || meta.img || base.img;
  const tokenImg = mapped.tokenImg || img;
  return {
    ...base,
    name,
    type: existing ? base.type : mapped.type,
    img,
    system: mapped.system,
    items: (mapped.items ?? base.items) as ActorDocument['items'],
    gmNotes: mapped.gmNotes ?? base.gmNotes,
    ownership: meta.ownership,
    prototypeToken: {
      ...base.prototypeToken,
      name,
      texture: { ...base.prototypeToken.texture, src: tokenImg || base.prototypeToken.texture.src },
    },
    flags: {
      ...base.flags,
      delve: {
        npcId: meta.recordId,
        worldId: meta.delveWorldId,
        entityId: (record.entityId as string | null) ?? null,
      },
    },
    delveSync: meta.sync,
    updatedAt: meta.now,
  };
}
