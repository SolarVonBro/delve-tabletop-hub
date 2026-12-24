import type { HotbarSlotBinding } from '@delve/shared';

export const DELVE_DRAG_MIME = 'application/x-delve-drag';

export type DragDocumentKind =
  | 'Scene'
  | 'Actor'
  | 'Item'
  | 'Condition'
  | 'Effect'
  | 'SystemAction'
  | 'JournalEntry'
  | 'Playlist'
  | 'Macro'
  | 'RollTable'
  | 'Cards'
  | 'CompendiumEntry';

export interface DelveDragPayload {
  kind: DragDocumentKind;
  id: string;
  name: string;
  img?: string | null;
  packId?: string;
  documentType?: string;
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
  formula?: string;
  damageFormula?: string;
  subtitle?: string;
}

export function writeDragPayload(ev: DragEvent, payload: DelveDragPayload): void {
  if (!ev.dataTransfer) return;
  const serialized = JSON.stringify(payload);
  ev.dataTransfer.setData(DELVE_DRAG_MIME, serialized);
  ev.dataTransfer.setData('text/plain', serialized);
  ev.dataTransfer.effectAllowed = 'copyMove';
}

export function readDragPayload(ev: DragEvent): DelveDragPayload | null {
  if (!ev.dataTransfer) return null;
  const raw = ev.dataTransfer.getData(DELVE_DRAG_MIME) || ev.dataTransfer.getData('text/plain');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DelveDragPayload>;
    if (!parsed || typeof parsed.kind !== 'string' || typeof parsed.id !== 'string') {
      return null;
    }
    const result: DelveDragPayload = {
      kind: parsed.kind as DragDocumentKind,
      id: parsed.id,
      name: typeof parsed.name === 'string' ? parsed.name : parsed.id,
      img: parsed.img ?? null,
    };
    if (parsed.packId !== undefined) result.packId = parsed.packId;
    if (parsed.documentType !== undefined) result.documentType = parsed.documentType;
    if (parsed.uuid !== undefined) result.uuid = parsed.uuid;
    if (parsed.slug !== undefined) result.slug = parsed.slug;
    if (parsed.conditionValue !== undefined) result.conditionValue = parsed.conditionValue;
    if (parsed.rawDocument !== undefined) result.rawDocument = parsed.rawDocument;
    if (parsed.fromSlot !== undefined) result.fromSlot = parsed.fromSlot;
    if (typeof parsed.fromShortcut === 'number') result.fromShortcut = parsed.fromShortcut;
    if (parsed.actorId !== undefined) result.actorId = parsed.actorId;
    if (parsed.itemId !== undefined) result.itemId = parsed.itemId;
    if (parsed.actionKind !== undefined) result.actionKind = parsed.actionKind;
    if (parsed.formula !== undefined) result.formula = parsed.formula;
    if (parsed.damageFormula !== undefined) result.damageFormula = parsed.damageFormula;
    if (parsed.subtitle !== undefined) result.subtitle = parsed.subtitle;
    return result;
  } catch {
    return null;
  }
}

export function dragPayloadToHotbarBinding(
  payload: DelveDragPayload,
): Omit<HotbarSlotBinding, 'slot'> | null {
  const kindMap: Record<DragDocumentKind, HotbarSlotBinding['kind'] | null> = {
    Macro: 'macro',
    RollTable: 'rollTable',
    Item: 'item',
    Condition: null,
    Effect: null,
    SystemAction: 'action',
    JournalEntry: 'journal',
    Actor: 'actor',
    Scene: 'scene',
    Playlist: 'playlist',
    Cards: null,
    CompendiumEntry: payload.documentType === 'Actor' ? 'actor' : 'item',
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
    formula: payload.formula,
    damageFormula: payload.damageFormula,
    subtitle: payload.subtitle,
  };
}
