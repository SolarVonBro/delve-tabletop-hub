import { computed, onBeforeUnmount, onMounted, readonly, ref, type WritableComputedRef } from 'vue';
import type { TokenHudDrawerGroup } from '@delve/sdk';

/**
 * The sidebar of `pf2e-hud` (`sidebar/base.ts`): one for the whole screen, opened from the Persistent HUD
 * or from the Token HUD, closed by a left press on the canvas, faded while something is being dragged.
 */
export type HudSidebarOwner = 'persistent' | 'token';
export type HudSidebarId = TokenHudDrawerGroup['id'];

const open = ref<{ readonly owner: HudSidebarOwner; readonly id: HudSidebarId } | null>(null);

/** Sidebar opened by this HUD. Opening one closes the sidebar of the other HUD. */
export function useHudSidebar(owner: HudSidebarOwner): WritableComputedRef<HudSidebarId | null> {
  const id = computed<HudSidebarId | null>({
    get: () => (open.value?.owner === owner ? open.value.id : null),
    set: (next) => {
      if (next) open.value = { owner, id: next };
      else if (open.value?.owner === owner) open.value = null;
    },
  });
  onBeforeUnmount(() => {
    id.value = null;
  });
  return id;
}

/** `false` when no sidebar was open. */
export function closeHudSidebar(): boolean {
  if (!open.value) return false;
  open.value = null;
  return true;
}

// --- Wheel -------------------------------------------------------------------------------------------

/** HUD parts that lie over the canvas (toolbars and windows keep the wheel for themselves). */
const HUD_SURFACES =
  '.pf2e-persistent-hud, .hud-empty, .exploded-hud-anchor, .foundry-token-hud, .effects-panel, .token-variant-bar, .game-hotbar';

/** The wheel turns over a HUD panel, and nothing under the pointer needs it for scrolling. */
export function isHudWheelFree(ev: WheelEvent): boolean {
  if (!(ev.target instanceof Element) || !ev.target.closest(HUD_SURFACES)) return false;
  for (let el: Element | null = ev.target; el && el !== ev.currentTarget; el = el.parentElement) {
    if (el instanceof HTMLSelectElement) return false;
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return false;
  }
  return true;
}

// --- Drag and drop -----------------------------------------------------------------------------------

const dragging = ref(false);

/** Something is being dragged: HUD panels fade and let the pointer through to the slots below them. */
export const hudDragActive = readonly(dragging);

/** Follows every drag of the page while the calling component is mounted. */
export function useHudDragFade(): void {
  let frame = 0;
  const onStart = (): void => {
    // The browser cancels a drag when its source stops taking the pointer during `dragstart`
    frame = requestAnimationFrame(() => {
      dragging.value = true;
    });
  };
  // At once, unlike the module (500 ms): the next card may be grabbed right away, and a press that fell
  // through the panel would close it. Only the opacity comes back slowly.
  const onEnd = (): void => {
    cancelAnimationFrame(frame);
    dragging.value = false;
  };
  onMounted(() => {
    window.addEventListener('dragstart', onStart, true);
    window.addEventListener('dragend', onEnd, true);
  });
  onBeforeUnmount(() => {
    window.removeEventListener('dragstart', onStart, true);
    window.removeEventListener('dragend', onEnd, true);
    onEnd();
  });
}
