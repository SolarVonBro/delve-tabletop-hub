import { shallowReactive, type Directive } from 'vue';
import { toRect, type Placement, type Rect } from './position';

export interface TooltipOptions {
  text: string;
  /** Hotkey shown next to the text, e.g. "Ctrl+K". */
  kbd?: string;
  placement?: Placement;
}

export type TooltipBinding = string | TooltipOptions | null | undefined;

export const tooltipState = shallowReactive<{
  visible: boolean;
  text: string;
  kbd: string;
  placement: Placement;
  anchor: Rect;
}>({
  visible: false,
  text: '',
  kbd: '',
  placement: 'top',
  anchor: { x: 0, y: 0, width: 0, height: 0 },
});

const SHOW_DELAY = 450;
/** After one tooltip was visible, neighbours show at once (moving along a toolbar). */
const WARM_WINDOW = 400;

let timer: ReturnType<typeof setTimeout> | null = null;
let current: HTMLElement | null = null;
let lastHiddenAt = 0;
const bindings = new WeakMap<HTMLElement, TooltipOptions | null>();

function normalize(value: TooltipBinding): TooltipOptions | null {
  if (!value) return null;
  if (typeof value === 'string') return value.trim() ? { text: value } : null;
  return value.text?.trim() ? value : null;
}

function show(el: HTMLElement): void {
  const opts = bindings.get(el);
  if (!opts || !el.isConnected) return;
  current = el;
  tooltipState.text = opts.text;
  tooltipState.kbd = opts.kbd ?? '';
  tooltipState.placement = opts.placement ?? 'top';
  tooltipState.anchor = toRect(el.getBoundingClientRect());
  tooltipState.visible = true;
}

export function hideTooltip(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (tooltipState.visible) lastHiddenAt = Date.now();
  tooltipState.visible = false;
  current = null;
}

function schedule(el: HTMLElement): void {
  if (timer) clearTimeout(timer);
  if (Date.now() - lastHiddenAt < WARM_WINDOW || tooltipState.visible) {
    show(el);
    return;
  }
  timer = setTimeout(() => show(el), SHOW_DELAY);
}

interface Handlers {
  enter: () => void;
  leave: () => void;
  focus: () => void;
}
const handlers = new WeakMap<HTMLElement, Handlers>();

/** `v-tooltip="t('ui.close')"` or `v-tooltip="{ text, kbd: 'Ctrl+K' }"`: one shared tooltip element. */
export const vTooltip: Directive<HTMLElement, TooltipBinding> = {
  mounted(el, binding) {
    bindings.set(el, normalize(binding.value));
    const h: Handlers = {
      enter: () => schedule(el),
      leave: () => {
        if (current === el || timer) hideTooltip();
      },
      focus: () => {
        if (el.matches(':focus-visible')) show(el);
      },
    };
    handlers.set(el, h);
    el.addEventListener('pointerenter', h.enter);
    el.addEventListener('pointerleave', h.leave);
    el.addEventListener('pointerdown', h.leave);
    el.addEventListener('focus', h.focus);
    el.addEventListener('blur', h.leave);
  },
  updated(el, binding) {
    const next = normalize(binding.value);
    bindings.set(el, next);
    if (current === el) {
      if (next) {
        tooltipState.text = next.text;
        tooltipState.kbd = next.kbd ?? '';
      } else hideTooltip();
    }
  },
  beforeUnmount(el) {
    const h = handlers.get(el);
    if (h) {
      el.removeEventListener('pointerenter', h.enter);
      el.removeEventListener('pointerleave', h.leave);
      el.removeEventListener('pointerdown', h.leave);
      el.removeEventListener('focus', h.focus);
      el.removeEventListener('blur', h.leave);
    }
    if (current === el) hideTooltip();
    bindings.delete(el);
  },
};
