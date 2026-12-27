import type { HotbarSlotBinding, HudShortcutSource } from '@delve/shared';
import type { TokenHudDrawerItem } from '@delve/sdk';

export const DELVE_DRAG_MIME = 'application/x-delve-drag';

export type DragDocumentKind =
  | 'Scene'
  | 'Actor'
  | 'Item'
  | 'EmbeddedItem'
  | 'Condition'
  | 'Effect'
  | 'SystemAction'
  | 'JournalEntry'
  | 'Playlist'
  | 'Macro'
  | 'RollTable'
  | 'Cards'
  | 'CompendiumEntry'
  /** A `@UUID[...]` compendium link that has not been resolved to a Delve entry id yet. */
  | 'CompendiumUuid';

export interface DelveDragPayload {
  kind: DragDocumentKind;
  id: string;
  name: string;
  img?: string | null;
  packId?: string;
  documentType?: string;
  /** Type of an item from the compendium: `condition`, `effect`, `weapon`… */
  itemType?: string;
  uuid?: string;
  slug?: string;
  conditionValue?: number | null;
  rawDocument?: Record<string, unknown>;
  fromSlot?: number;
  /** Slot of the Persistent HUD this shortcut was dragged from. */
  fromShortcut?: number;
  actorId?: string;
  itemId?: string;
  actionKind?: 'strike' | 'spell' | 'skill' | 'save' | 'item' | 'action';
  subtitle?: string;
  /** Card of a HUD menu, or a way to use it: what a slot has to store. */
  hud?: HudShortcutSource;
  /** Token whose HUD the drag started in. */
  tokenId?: string;
  /** Internal marker of a payload built after resolving a compendium UUID; never read from the DOM. */
  fromCompendium?: boolean;
}

const CARD_KINDS = ['strike', 'spell', 'skill', 'save', 'item'] as const;

/** Payload of a card (or of one of its variants) dragged out of a HUD menu. */
export function hudDragPayload(
  source: HudShortcutSource,
  owner: { readonly actorId?: string; readonly tokenId?: string },
  item: TokenHudDrawerItem | null,
): DelveDragPayload {
  return {
    kind: 'SystemAction',
    id: source.ref,
    name: source.variant?.label ?? source.name,
    img: source.img ?? null,
    actorId: item?.actorId ?? owner.actorId,
    tokenId: owner.tokenId,
    itemId: item?.itemId,
    actionKind: CARD_KINDS.find((kind) => kind === item?.kind) ?? 'action',
    subtitle: source.override?.note ?? (source.variant ? source.name : item?.subtitle),
    hud: source,
  };
}

/** Icon under the pointer: 32 px, whatever the size of the dragged card (`createDraggable`). */
function setDragIcon(ev: DragEvent, src: string): void {
  if (!ev.dataTransfer?.setDragImage) return;
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-100px;top:0;width:32px;height:32px;';
  const img = document.createElement('img');
  img.src = src;
  img.width = 32;
  img.height = 32;
  box.append(img);
  document.body.append(box);
  ev.dataTransfer.setDragImage(box, 16, 16);
  setTimeout(() => box.remove());
}

export function writeDragPayload(ev: DragEvent, payload: DelveDragPayload): void {
  if (!ev.dataTransfer) return;
  if (payload.hud && payload.img) setDragIcon(ev, payload.img);
  const serialized = JSON.stringify(payload);
  ev.dataTransfer.setData(DELVE_DRAG_MIME, serialized);
  ev.dataTransfer.setData('text/plain', serialized);
  ev.dataTransfer.effectAllowed = 'copyMove';
}

export const isHudShortcutSource = (raw: unknown): raw is HudShortcutSource => {
  const s = raw as Partial<HudShortcutSource> | null;
  return (
    typeof s === 'object' &&
    s !== null &&
    (s.type === 'item' || s.type === 'macro') &&
    typeof s.ref === 'string' &&
    typeof s.name === 'string'
  );
};

export function readDragPayload(ev: DragEvent): DelveDragPayload | null {
  if (!ev.dataTransfer) return null;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DelveDragPayload>;
    if (!parsed || typeof parsed.kind !== 'string') return null;
    const uuid = typeof parsed.uuid === 'string' && parsed.uuid ? parsed.uuid : null;
    const id =
      typeof parsed.id === 'string' && parsed.id
        ? parsed.id
        : parsed.kind === 'CompendiumUuid'
          ? (uuid ?? '')
          : '';
    if (!id) return null;
    const result: DelveDragPayload = {
      kind: parsed.kind as DragDocumentKind,
      id,
      name: typeof parsed.name === 'string' ? parsed.name : id,
      img: parsed.img ?? null,
    };
    if (parsed.packId !== undefined) result.packId = parsed.packId;
    if (parsed.documentType !== undefined) result.documentType = parsed.documentType;
    if (parsed.itemType !== undefined) result.itemType = parsed.itemType;
    if (parsed.uuid !== undefined) result.uuid = parsed.uuid;
    if (parsed.slug !== undefined) result.slug = parsed.slug;
    if (parsed.conditionValue !== undefined) result.conditionValue = parsed.conditionValue;
    if (parsed.rawDocument !== undefined) result.rawDocument = parsed.rawDocument;
    if (parsed.fromSlot !== undefined) result.fromSlot = parsed.fromSlot;
    if (typeof parsed.fromShortcut === 'number') result.fromShortcut = parsed.fromShortcut;
    if (parsed.actorId !== undefined) result.actorId = parsed.actorId;
    if (parsed.itemId !== undefined) result.itemId = parsed.itemId;
    if (parsed.actionKind !== undefined) result.actionKind = parsed.actionKind;
    if (parsed.subtitle !== undefined) result.subtitle = parsed.subtitle;
    if (parsed.hud !== undefined && isHudShortcutSource(parsed.hud)) result.hud = parsed.hud;
    if (typeof parsed.tokenId === 'string') result.tokenId = parsed.tokenId;
    return result;
  } catch {
    return null;
  }
}

export function dragPayloadToHotbarBinding(
  payload: DelveDragPayload,
): Omit<HotbarSlotBinding, 'slot'> | null {
  if (payload.hud) {
    if (!payload.actorId) return null;
    return {
      kind: 'hud',
      targetId: payload.id,
      label: payload.name,
      img: payload.img ?? undefined,
      actorId: payload.actorId,
      tokenId: payload.tokenId,
      subtitle: payload.subtitle,
      hud: payload.hud,
    };
  }
  const itemType =
    payload.kind === 'Condition' || payload.kind === 'Effect'
      ? payload.kind.toLowerCase()
      : payload.itemType;
  if (itemType === 'condition' || itemType === 'effect') {
    return {
      kind: itemType,
      targetId: itemType === 'condition' ? (payload.slug ?? payload.id) : payload.id,
      label: payload.name,
      img: payload.img ?? undefined,
      ...(payload.rawDocument ? { rawDocument: payload.rawDocument } : {}),
    };
  }
  const kindMap: Record<DragDocumentKind, HotbarSlotBinding['kind'] | null> = {
    Macro: 'macro',
    RollTable: 'rollTable',
    Item: 'item',
    EmbeddedItem: null,
    Condition: null,
    Effect: null,
    SystemAction: 'action',
    JournalEntry: 'journal',
    Actor: 'actor',
    Scene: 'scene',
    Playlist: 'playlist',
    Cards: null,
    CompendiumEntry: payload.documentType === 'Actor' ? 'actor' : 'item',
    CompendiumUuid: null,
  };
  const mapped = kindMap[payload.kind];
  if (!mapped) return null;
  return {
    kind: mapped,
    targetId: payload.id,
    label: payload.name,
    img: payload.img ?? undefined,
    actorId: payload.actorId,
    itemId: payload.itemId,
    actionKind: payload.actionKind,
    subtitle: payload.subtitle,
  };
}
