import { shallowReactive } from 'vue';
import type { Placement, Rect } from './position';

export interface MenuItem {
  id: string;
  label: string;
  icon?: string;
  kbd?: string;
  /** Destructive action, painted red. */
  danger?: boolean;
  disabled?: boolean;
  /** Shows a check mark (toggle items). */
  checked?: boolean;
  children?: MenuEntry[];
  onSelect?: () => void;
}

export type MenuEntry = MenuItem | { separator: true } | { heading: string };

export function isMenuItem(entry: MenuEntry): entry is MenuItem {
  return 'id' in entry;
}

export const menuState = shallowReactive<{
  open: boolean;
  entries: MenuEntry[];
  anchor: Rect;
  placement: Placement;
  /** Element focused before the menu opened, focused again when it closes. */
  returnFocus: HTMLElement | null;
}>({
  open: false,
  entries: [],
  anchor: { x: 0, y: 0, width: 0, height: 0 },
  placement: 'bottom-start',
  returnFocus: null,
});

function rememberFocus(): HTMLElement | null {
  return typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
}

/** Context menu at the pointer (right click on a token, a document, a folder). */
export function openContextMenu(
  at: { clientX: number; clientY: number },
  entries: MenuEntry[],
): void {
  if (!entries.length) return;
  menuState.returnFocus = rememberFocus();
  menuState.entries = entries;
  menuState.anchor = { x: at.clientX, y: at.clientY, width: 0, height: 0 };
  menuState.placement = 'right-start';
  menuState.open = true;
}

/** Menu attached to an element (a "more" button). */
export function openMenuAt(
  anchor: HTMLElement | Rect,
  entries: MenuEntry[],
  placement: Placement = 'bottom-start',
): void {
  if (!entries.length) return;
  menuState.returnFocus = rememberFocus();
  const rect =
    anchor instanceof HTMLElement
      ? (({ left, top, width, height }) => ({ x: left, y: top, width, height }))(
          anchor.getBoundingClientRect(),
        )
      : anchor;
  menuState.entries = entries;
  menuState.anchor = rect;
  menuState.placement = placement;
  menuState.open = true;
}

export function closeMenu(options: { restoreFocus?: boolean } = {}): void {
  if (!menuState.open) return;
  menuState.open = false;
  const target = menuState.returnFocus;
  menuState.returnFocus = null;
  if (options.restoreFocus !== false && target?.isConnected) target.focus();
}
