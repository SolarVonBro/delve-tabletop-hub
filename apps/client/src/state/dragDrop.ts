import type { HotbarSlotBinding } from '@delve/shared';

export const DELVE_DRAG_MIME = 'application/x-delve-drag';

export type DragDocumentKind =
  | 'Scene'
  | 'Actor'
  | 'Item'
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
  fromSlot?: number;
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
    return {
      kind: parsed.kind as DragDocumentKind,
      id: parsed.id,
      name: typeof parsed.name === 'string' ? parsed.name : parsed.id,
      img: parsed.img ?? null,
      packId: parsed.packId,
      documentType: parsed.documentType,
      fromSlot: parsed.fromSlot,
      actorId: parsed.actorId,
      itemId: parsed.itemId,
      actionKind: parsed.actionKind,
      formula: parsed.formula,
      damageFormula: parsed.damageFormula,
      subtitle: parsed.subtitle,
    };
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
    SystemAction: 'action',
    JournalEntry: 'journal',
    Actor: 'actor',
    Scene: 'scene',
    Playlist: 'playlist',
    Cards: null,
    CompendiumEntry: payload.documentType === 'Item' ? 'item' : 'journal',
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
