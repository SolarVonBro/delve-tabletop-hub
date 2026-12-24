import type { HotbarData, HotbarSlotBinding } from '@delve/shared';
import { withRecentWorld } from './hudSettings';

/** Hotbar of this user in this world, kept on this device (Foundry keeps it in the User document). */
const KEY = 'delve.hotbar.v1';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function safeStorage(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function readAll(storage: Store | null): Record<string, Partial<HotbarData> | undefined> {
  try {
    const data = JSON.parse(storage?.getItem(KEY) ?? '{}') as unknown;
    return typeof data === 'object' && data !== null && !Array.isArray(data)
      ? (data as Record<string, Partial<HotbarData>>)
      : {};
  } catch {
    return {};
  }
}

const isBinding = (raw: unknown): raw is HotbarSlotBinding => {
  const b = raw as Partial<HotbarSlotBinding> | null;
  return (
    typeof b === 'object' &&
    b !== null &&
    typeof b.slot === 'number' &&
    typeof b.kind === 'string' &&
    typeof b.targetId === 'string' &&
    typeof b.label === 'string'
  );
};

export function loadHotbar(key: string, storage: Store | null = safeStorage()): HotbarData {
  const raw = readAll(storage)[key];
  return {
    page: typeof raw?.page === 'number' ? raw.page : 1,
    locked: raw?.locked === true,
    slots: Array.isArray(raw?.slots) ? raw.slots.filter(isBinding) : [],
  };
}

export function saveHotbar(
  key: string,
  data: HotbarData,
  storage: Store | null = safeStorage(),
): void {
  try {
    storage?.setItem(KEY, JSON.stringify(withRecentWorld(readAll(storage), key, data)));
  } catch {
    // Quota or private mode: the hotbar then lives until the page is closed
  }
}
