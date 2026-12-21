import type { TokenHudDrawerItem } from '@delve/sdk';
import type { DelveDragPayload } from './dragDrop';

export const HUD_SHORTCUT_SLOTS_PER_PAGE = 10; // 2 rows × 5 columns (PF2e HUD grid)
export const HUD_SHORTCUT_PAGES = 4;

export interface HudShortcutEntry {
  readonly id: string;
  readonly label: string;
  readonly img?: string | null;
  readonly kind:
    | 'strike'
    | 'spell'
    | 'skill'
    | 'save'
    | 'action'
    | 'feat'
    | 'item'
    | 'macro'
    | 'condition';
  readonly formula?: string;
  readonly damageFormula?: string;
  readonly damageType?: string;
  readonly itemId?: string;
  readonly actorId?: string;
  readonly actionId?: string;
  readonly conditionSlug?: string;
  readonly subtitle?: string;
}

type StoredShortcutsMap = Record<string, Record<number, HudShortcutEntry>>;

const STORAGE_KEY = 'delve.hud.shortcuts.v1';

function readAll(): StoredShortcutsMap {
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as StoredShortcutsMap) : {};
  } catch {
    return {};
  }
}

function writeAll(map: StoredShortcutsMap): void {
  try {
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota / private mode
  }
}

export function loadActorHudShortcuts(actorKey: string): Record<number, HudShortcutEntry> {
  if (!actorKey) return {};
  return { ...(readAll()[actorKey] ?? {}) };
}

export function saveActorHudShortcut(
  actorKey: string,
  slotIndex: number,
  entry: HudShortcutEntry | null,
): Record<number, HudShortcutEntry> {
  if (!actorKey) return {};
  const all = readAll();
  const next: Record<number, HudShortcutEntry> = { ...(all[actorKey] ?? {}) };
  if (entry) next[slotIndex] = entry;
  else delete next[slotIndex];
  all[actorKey] = next;
  writeAll(all);
  return next;
}

export function dragPayloadToHudShortcut(payload: DelveDragPayload): HudShortcutEntry | null {
  if (payload.kind === 'Condition') {
    return {
      id: payload.id,
      label: payload.name,
      img: payload.img ?? null,
      kind: 'condition',
      conditionSlug: payload.slug ?? payload.id,
    };
  }
  if (payload.kind === 'Macro') {
    return {
      id: payload.id,
      label: payload.name,
      img: payload.img ?? null,
      kind: 'macro',
    };
  }
  if (payload.kind === 'SystemAction') {
    return {
      id: payload.id,
      label: payload.name,
      img: payload.img ?? null,
      kind: payload.actionKind ?? 'action',
      formula: payload.formula,
      damageFormula: payload.damageFormula,
      itemId: payload.itemId,
      actorId: payload.actorId,
      subtitle: payload.subtitle,
    };
  }
  if (payload.kind === 'Item') {
    return {
      id: payload.id,
      label: payload.name,
      img: payload.img ?? null,
      kind: 'item',
      itemId: payload.id,
      actorId: payload.actorId,
    };
  }
  return null;
}

export function drawerItemToHudShortcut(item: TokenHudDrawerItem): HudShortcutEntry {
  return {
    id: item.id,
    label: item.label,
    img: item.img ?? null,
    kind: item.kind === 'toggle' ? 'action' : (item.kind ?? 'action'),
    formula: item.formula,
    damageFormula: item.damageFormula,
    damageType: item.damageType,
    itemId: item.itemId,
    actorId: item.actorId,
    actionId: item.actionId,
    conditionSlug: item.conditionSlug,
    subtitle: item.subtitle,
  };
}
