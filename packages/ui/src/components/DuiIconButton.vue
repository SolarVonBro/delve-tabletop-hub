<script setup lang="ts">
import { computed } from 'vue';
import DuiIcon from '../icons/DuiIcon.vue';
import { vTooltip } from '../overlay/tooltip';
import type { ButtonVariant, ControlSize } from './DuiButton.vue';

const props = withDefaults(
  defineProps<{
    icon: string;
    /** Accessible name and tooltip text: an icon button always says what it does. */
    label: string;
    /** Hotkey shown in the tooltip. */
    kbd?: string;
    variant?: ButtonVariant;
    size?: ControlSize;
    /** Toggle state (aria-pressed); `undefined` for plain buttons. */
    pressed?: boolean;
    disabled?: boolean;
    tooltip?: boolean;
  }>(),
  {
    kbd: undefined,
    variant: 'ghost',
    size: 'md',
    pressed: undefined,
    disabled: false,
    tooltip: true,
  },
);

const tip = computed(() => (props.tooltip ? { text: props.label, kbd: props.kbd } : null));
const iconSize = computed(() => (props.size === 'sm' ? 16 : props.size === 'lg' ? 20 : 18));
</script>

<template>
  <button
    v-tooltip="tip"
    class="dui-icon-button"
    :class="[`v-${variant}`, `s-${size}`, { pressed }]"
    type="button"
    :aria-label="label"
    :aria-pressed="pressed"
    :disabled="disabled"
  >
    <DuiIcon :name="icon" :size="iconSize" />
  </button>
</template>

<style scoped>
.dui-icon-button {
  display: inline-grid;
  place-items: center;
  width: var(--dui-control-md);
  height: var(--dui-control-md);
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--dui-radius-md);
  cursor: pointer;
  flex: none;
  transition:
    background-color var(--dui-duration-fast) var(--dui-ease),
    border-color var(--dui-duration-fast) var(--dui-ease),
    color var(--dui-duration-fast) var(--dui-ease);
}

.s-sm {
  width: var(--dui-control-sm);
  height: var(--dui-control-sm);
}

.s-lg {
  width: var(--dui-control-lg);
  height: var(--dui-control-lg);
}

.v-ghost {
  background: transparent;
  color: var(--dui-text-secondary);
}

.v-ghost:hover:not(:disabled) {
  background: var(--dui-hover);
  color: var(--dui-text);
}

.v-ghost:active:not(:disabled) {
  background: var(--dui-pressed);
}

.v-secondary {
  background: var(--dui-raised);
  border-color: var(--dui-border);
  color: var(--dui-text);
}

.v-secondary:hover:not(:disabled) {
  border-color: var(--dui-border-strong);
}

.v-primary {
  background: var(--dui-accent);
  color: var(--dui-on-accent);
}

.v-primary:hover:not(:disabled) {
  background: var(--dui-accent-hover);
}

.v-danger {
  background: transparent;
  color: var(--dui-danger);
}

.v-danger:hover:not(:disabled) {
  background: var(--dui-danger-soft);
}

.pressed,
.pressed:hover:not(:disabled) {
  background: var(--dui-accent-soft-strong);
  color: var(--dui-accent);
}

.dui-icon-button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
</style>
