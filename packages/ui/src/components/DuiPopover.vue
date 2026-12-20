<script setup lang="ts">
import { onBeforeUnmount, ref, toRef, watch } from 'vue';
import type { Placement } from '../overlay/position';
import { useFloating } from '../overlay/useFloating';

const props = withDefaults(
  defineProps<{
    open: boolean;
    placement?: Placement;
    /** At least as wide as the trigger (dropdowns). */
    matchWidth?: boolean;
    role?: 'dialog' | 'listbox' | 'menu';
    label?: string;
    /** Focus moves into the popover when it opens (not for listboxes driven from an input). */
    autoFocus?: boolean;
  }>(),
  {
    placement: 'bottom-start',
    matchWidth: false,
    role: 'dialog',
    label: undefined,
    autoFocus: true,
  },
);
const emit = defineEmits<{ 'update:open': [value: boolean] }>();

const trigger = ref<HTMLElement | null>(null);
const panel = ref<HTMLElement | null>(null);
const openRef = toRef(props, 'open');
const { x, y, minWidth } = useFloating(trigger, panel, openRef, {
  placement: props.placement,
  matchWidth: props.matchWidth,
});

function close(restoreFocus: boolean): void {
  emit('update:open', false);
  if (restoreFocus) {
    const focusable = trigger.value?.querySelector<HTMLElement>('button, [tabindex], input');
    focusable?.focus();
  }
}

function onPointerDown(ev: PointerEvent): void {
  const target = ev.target as Node;
  if (panel.value?.contains(target) || trigger.value?.contains(target)) return;
  close(false);
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') {
    ev.preventDefault();
    ev.stopPropagation();
    close(true);
  }
}

watch(openRef, (isOpen) => {
  if (isOpen) {
    document.addEventListener('pointerdown', onPointerDown, true);
    if (props.autoFocus) {
      requestAnimationFrame(() => {
        const first = panel.value?.querySelector<HTMLElement>(
          'button:not(:disabled), input, [tabindex]:not([tabindex="-1"])',
        );
        (first ?? panel.value)?.focus();
      });
    }
  } else {
    document.removeEventListener('pointerdown', onPointerDown, true);
  }
});
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown, true));

defineExpose({ close: () => close(false), trigger });
</script>

<template>
  <span ref="trigger" class="dui-popover-trigger"><slot name="trigger" /></span>
  <Teleport to="body">
    <div
      v-if="open"
      ref="panel"
      class="dui-popover"
      :role="role"
      :aria-label="label"
      tabindex="-1"
      :style="{
        transform: `translate(${x}px, ${y}px)`,
        minWidth: minWidth ? `${minWidth}px` : undefined,
      }"
      @keydown="onKey"
    >
      <slot />
    </div>
  </Teleport>
</template>

<style scoped>
.dui-popover-trigger {
  display: inline-flex;
  min-width: 0;
}
.dui-popover {
  position: fixed;
  left: 0;
  top: 0;
  z-index: var(--dui-z-popover);
  max-width: min(420px, calc(100vw - 16px));
  max-height: min(480px, calc(100vh - 16px));
  overflow: auto;
  padding: var(--dui-space-1);
  background: var(--dui-overlay);
  border: 1px solid var(--dui-border);
  border-radius: var(--dui-radius-lg);
  box-shadow: var(--dui-shadow-2);
  color: var(--dui-text);
}
</style>
