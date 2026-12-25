import {
  inject,
  markRaw,
  onBeforeUnmount,
  onMounted,
  shallowRef,
  type Component,
  type InjectionKey,
  type ShallowRef,
} from 'vue';
import { viewportRect, type Rect } from '../overlay/position';
import { WindowStack, type WindowMemory, type WindowSpec, type WindowState } from './windowStack';

export interface WindowOpenOptions extends WindowSpec {
  /** Component rendered inside the window; gets `props` plus `windowId`. */
  component: Component;
  props?: Record<string, unknown>;
  /** Asked before closing (unsaved changes); returning false keeps the window open. */
  beforeClose?: () => boolean | Promise<boolean>;
}

/** A button that the content of a window puts into its title bar. */
export interface WindowControl {
  id: string;
  icon: string;
  label: string;
  /** Gets the button itself, so that a menu can open under it. */
  onClick: (button: HTMLElement) => void;
}

interface Entry {
  component: Component;
  props: Record<string, unknown>;
  beforeClose?: () => boolean | Promise<boolean>;
  controls?: () => readonly WindowControl[];
}

export interface WindowManager {
  readonly stack: WindowStack;
  /** Bumped on every change: read it to re-render (windows hold no deep reactivity). */
  readonly version: Readonly<ShallowRef<number>>;
  open(options: WindowOpenOptions): WindowState;
  /** Closes unless `beforeClose` refuses (or `force`). Resolves to whether it closed. */
  close(id: string, options?: { force?: boolean }): Promise<boolean>;
  closeTop(): Promise<boolean>;
  /** Lets the content of an open window answer `beforeClose` itself, e.g. to drop a preview. */
  guardClose(id: string, beforeClose: () => boolean | Promise<boolean>): void;
  /** Buttons that the content adds to the title bar; `null` takes them away. */
  setControls(id: string, controls: (() => readonly WindowControl[]) | null): void;
  content(id: string): Entry | undefined;
  setWorkArea(area: Rect): void;
  dispose(): void;
}

export const WINDOWS_KEY: InjectionKey<WindowManager> = Symbol('delve-windows');
/** Id of the window that a component is shown in. */
export const WINDOW_ID_KEY: InjectionKey<string> = Symbol('delve-window-id');
export const WINDOW_MEMORY_KEY = 'delve.ui.windows';

function loadMemory(storage: Pick<Storage, 'getItem'> | null): WindowMemory {
  try {
    const raw = storage?.getItem(WINDOW_MEMORY_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw) as Record<string, Partial<Rect>>;
    const out: WindowMemory = {};
    for (const [k, r] of Object.entries(data)) {
      if ([r.x, r.y, r.width, r.height].every((n) => typeof n === 'number' && Number.isFinite(n))) {
        out[k] = r as Rect;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function createWindowManager(
  options: {
    workArea?: Rect;
    heavyLimit?: number;
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  } = {},
): WindowManager {
  const storage =
    options.storage === undefined
      ? typeof localStorage !== 'undefined'
        ? localStorage
        : null
      : options.storage;
  const stack = new WindowStack({
    workArea: options.workArea ?? viewportRect(),
    heavyLimit: options.heavyLimit,
    memory: loadMemory(storage),
  });
  const entries = new Map<string, Entry>();
  const version = shallowRef(0);
  let saveTimer: ReturnType<typeof setTimeout> | null = null;

  const persist = (): void => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        storage?.setItem(WINDOW_MEMORY_KEY, JSON.stringify(stack.exportMemory()));
      } catch {
        // quota or private mode: positions are kept for this session only
      }
    }, 400);
  };

  const off = stack.onChange(() => {
    version.value++;
    persist();
  });

  const manager: WindowManager = {
    stack,
    version,
    open(opts) {
      const { component, props, beforeClose, ...spec } = opts;
      // Opening a window that is open already keeps the guard its content has set
      const previous = entries.get(spec.id);
      const guard = beforeClose ?? previous?.beforeClose;
      entries.set(spec.id, {
        component: markRaw(component),
        props: props ?? {},
        beforeClose: guard,
        controls: previous?.controls,
      });
      return stack.open(spec);
    },
    async close(id, closeOpts = {}) {
      const entry = entries.get(id);
      if (!closeOpts.force && entry?.beforeClose && !(await entry.beforeClose())) return false;
      entries.delete(id);
      return stack.close(id);
    },
    async closeTop() {
      const top = stack.top();
      return top ? manager.close(top.id) : false;
    },
    guardClose(id, beforeClose) {
      const entry = entries.get(id);
      if (entry) entries.set(id, { ...entry, beforeClose });
    },
    setControls(id, controls) {
      const entry = entries.get(id);
      if (!entry) return;
      entries.set(id, { ...entry, controls: controls ?? undefined });
      version.value++;
    },
    content: (id) => entries.get(id),
    setWorkArea: (area) => stack.setWorkArea(area),
    dispose() {
      off();
      if (saveTimer) clearTimeout(saveTimer);
    },
  };
  return manager;
}

export function useWindows(): WindowManager {
  const m = inject(WINDOWS_KEY, null);
  if (!m) throw new Error('Delve windows are not installed (app.use(createDelveUi()))');
  return m;
}

/** Puts buttons into the title bar of the window around the component, for as long as it is mounted. */
export function useWindowControls(controls: () => readonly WindowControl[]): void {
  const manager = inject(WINDOWS_KEY, null);
  const id = inject(WINDOW_ID_KEY, null);
  if (!manager || id === null) return;
  onMounted(() => manager.setControls(id, controls));
  onBeforeUnmount(() => {
    if (manager.content(id)?.controls === controls) manager.setControls(id, null);
  });
}
