import { nextTick, onBeforeUnmount, ref, watch, type Ref } from 'vue';
import { computePosition, toRect, viewportRect, type Placement, type Side } from './position';

/**
 * Keeps a floating element positioned next to its anchor while `open` is true. Listeners for scroll
 * and resize exist only while open, so closed popovers cost nothing.
 */
export function useFloating(
  anchor: Ref<HTMLElement | null>,
  floating: Ref<HTMLElement | null>,
  open: Ref<boolean>,
  options: { placement?: Placement; gap?: number; matchWidth?: boolean } = {},
) {
  const x = ref(0);
  const y = ref(0);
  const side = ref<Side>('bottom');
  const minWidth = ref<number | null>(null);
  let frame = 0;

  const update = (): void => {
    const a = anchor.value;
    const f = floating.value;
    if (!a || !f) return;
    const anchorRect = toRect(a.getBoundingClientRect());
    if (options.matchWidth) minWidth.value = anchorRect.width;
    const size = { width: Math.max(f.offsetWidth, minWidth.value ?? 0), height: f.offsetHeight };
    const pos = computePosition(
      anchorRect,
      size,
      options.placement ?? 'bottom-start',
      viewportRect(),
      options.gap ?? 6,
    );
    x.value = pos.x;
    y.value = pos.y;
    side.value = pos.side;
  };

  const schedule = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  };

  const attach = (): void => {
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
  };
  const detach = (): void => {
    window.removeEventListener('resize', schedule);
    window.removeEventListener('scroll', schedule, { capture: true });
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };

  watch(
    open,
    async (isOpen) => {
      if (isOpen) {
        await nextTick();
        update();
        attach();
      } else {
        detach();
      }
    },
    { immediate: true },
  );
  onBeforeUnmount(detach);

  return { x, y, side, minWidth, update };
}
