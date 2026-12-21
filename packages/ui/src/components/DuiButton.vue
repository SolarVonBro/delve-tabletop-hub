<script setup lang="ts">
import { computed } from 'vue';
import DuiIcon from '../icons/DuiIcon.vue';
import DuiSpinner from './DuiSpinner.vue';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ControlSize = 'sm' | 'md' | 'lg';

const props = withDefaults(
  defineProps<{
    variant?: ButtonVariant;
    size?: ControlSize;
    /** Leading icon name. */
    icon?: string;
    /** Trailing icon name (chevron of a menu button). */
    iconEnd?: string;
    loading?: boolean;
    disabled?: boolean;
    /** Full width of the container. */
    block?: boolean;
    type?: 'button' | 'submit' | 'reset';
  }>(),
  {
    variant: 'secondary',
    size: 'md',
    icon: undefined,
    iconEnd: undefined,
    loading: false,
    disabled: false,
    block: false,
    type: 'button',
  },
);

const iconSize = computed(() => (props.size === 'sm' ? 16 : 18));
</script>

<template>
  <button
    class="dui-button"
    :class="[`v-${variant}`, `s-${size}`, { block, loading }]"
    :type="type"
    :disabled="disabled || loading"
    :aria-busy="loading || undefined"
  >
    <DuiSpinner v-if="loading" :size="iconSize" />
    <DuiIcon v-else-if="icon" :name="icon" :size="iconSize" />
    <span v-if="$slots.default" class="label"><slot /></span>
    <DuiIcon v-if="iconEnd" :name="iconEnd" :size="iconSize" class="end" />
  </button>
</template>

<style scoped>
.dui-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--dui-space-2);
  height: var(--dui-control-md);
  padding: 0 var(--dui-space-3);
  border: 1px solid transparent;
  border-radius: var(--dui-radius-md);
  font-size: var(--dui-text-md);
  font-weight: var(--dui-weight-medium);
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition:
    background-color var(--dui-duration-fast) var(--dui-ease),
    border-color var(--dui-duration-fast) var(--dui-ease),
    color var(--dui-duration-fast) var(--dui-ease);
}

.dui-button .label {
  overflow: hidden;
  text-overflow: ellipsis;
}

.dui-button.s-sm {
  height: var(--dui-control-sm);
  padding: 0 var(--dui-space-2);
  gap: var(--dui-space-1-5);
  font-size: var(--dui-text-sm);
}

.dui-button.s-lg {
  height: var(--dui-control-lg);
  padding: 0 var(--dui-space-5);
  font-weight: var(--dui-weight-semibold);
}

.dui-button.block {
  display: flex;
  width: 100%;
}

.v-primary {
  background: linear-gradient(180deg, var(--dui-accent-hover) 0%, var(--dui-accent) 100%);
  border-color: var(--dui-accent-hover);
  box-shadow:
    inset 0 1px 0 rgba(255, 248, 224, 0.35),
    var(--dui-shadow-1);
  color: var(--dui-on-accent);
  font-weight: var(--dui-weight-semibold);
}

.v-primary:hover:not(:disabled) {
  background: var(--dui-accent-hover);
  border-color: var(--dui-accent-hover);
}

.v-primary:active:not(:disabled) {
  background: var(--dui-accent-active);
}

.v-secondary {
  background: var(--dui-surface-grad);
  border-color: var(--dui-border-brass);
  box-shadow: inset 0 1px 0 var(--dui-bevel-top);
  color: var(--dui-text);
}

.v-secondary:hover:not(:disabled) {
  border-color: var(--dui-border-brass-strong);
  background-image: linear-gradient(var(--dui-hover), var(--dui-hover));
}

.v-secondary:active:not(:disabled) {
  background-image: linear-gradient(var(--dui-pressed), var(--dui-pressed));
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

.v-danger {
  background: var(--dui-danger-soft);
  color: var(--dui-danger);
}

.v-danger:hover:not(:disabled) {
  background: var(--dui-danger);
  color: var(--dui-on-danger);
}

.dui-button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.dui-button.loading:disabled {
  opacity: 0.8;
  cursor: progress;
}
</style>
