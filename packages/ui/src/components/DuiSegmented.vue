<script setup lang="ts" generic="T extends string | number">
import DuiIcon from '../icons/DuiIcon.vue';
import { vTooltip } from '../overlay/tooltip';

export interface SegmentOption<V> {
  value: V;
  label: string;
  icon?: string;
  /** Show only the icon; the label becomes the tooltip and accessible name. */
  iconOnly?: boolean;
  disabled?: boolean;
}

withDefaults(
  defineProps<{
    modelValue: T;
    options: SegmentOption<T>[];
    /** Accessible name of the group. */
    label: string;
    size?: 'sm' | 'md';
    block?: boolean;
  }>(),
  { size: 'md', block: false },
);
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

function onKey(ev: KeyboardEvent, options: SegmentOption<T>[], current: T): void {
  const enabled = options.filter((o) => !o.disabled);
  const idx = enabled.findIndex((o) => o.value === current);
  let next = -1;
  if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (idx + 1) % enabled.length;
  else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp')
    next = (idx - 1 + enabled.length) % enabled.length;
  if (next < 0) return;
  ev.preventDefault();
  emit('update:modelValue', enabled[next]!.value);
  const group = ev.currentTarget as HTMLElement;
  requestAnimationFrame(() => group.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
}
</script>

<template>
  <div
    class="dui-segmented"
    :class="[`s-${size}`, { block }]"
    role="radiogroup"
    :aria-label="label"
    @keydown="onKey($event, options, modelValue)"
  >
    <button
      v-for="opt in options"
      :key="String(opt.value)"
      v-tooltip="opt.iconOnly ? opt.label : null"
      type="button"
      role="radio"
      class="seg"
      :class="{ on: opt.value === modelValue, iconOnly: opt.iconOnly }"
      :aria-checked="opt.value === modelValue"
      :aria-label="opt.iconOnly ? opt.label : undefined"
      :tabindex="opt.value === modelValue ? 0 : -1"
      :disabled="opt.disabled"
      @click="emit('update:modelValue', opt.value)"
    >
      <DuiIcon v-if="opt.icon" :name="opt.icon" :size="16" />
      <span v-if="!opt.iconOnly">{{ opt.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.dui-segmented {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: var(--dui-radius-md);
  background: var(--dui-sunken);
  border: 1px solid var(--dui-border);
}
.block {
  display: flex;
}
.block .seg {
  flex: 1;
}
.seg {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--dui-space-1-5);
  height: calc(var(--dui-control-md) - 6px);
  padding: 0 var(--dui-space-3);
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-sm);
  font-weight: var(--dui-weight-medium);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--dui-duration-fast) var(--dui-ease),
    color var(--dui-duration-fast) var(--dui-ease);
}
.s-sm .seg {
  height: calc(var(--dui-control-sm) - 6px);
  padding: 0 var(--dui-space-2);
}
.seg.iconOnly {
  padding: 0;
  width: calc(var(--dui-control-md) - 6px);
}
.seg:hover:not(:disabled):not(.on) {
  color: var(--dui-text);
  background: var(--dui-hover);
}
.seg.on {
  background: var(--dui-raised);
  color: var(--dui-text);
  box-shadow:
    var(--dui-shadow-1),
    inset 0 0 0 1px var(--dui-border);
}
.seg:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
</style>
