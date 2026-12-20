<script setup lang="ts">
import DuiIcon from '../icons/DuiIcon.vue';
import type { Tone } from '../overlay/toasts';

withDefaults(
  defineProps<{
    tone?: Tone;
    variant?: 'soft' | 'solid' | 'outline';
    icon?: string;
    size?: 'sm' | 'md';
  }>(),
  { tone: 'neutral', variant: 'soft', icon: undefined, size: 'md' },
);
</script>

<template>
  <span class="dui-badge" :class="[`t-${tone}`, `v-${variant}`, `s-${size}`]">
    <DuiIcon v-if="icon" :name="icon" :size="size === 'sm' ? 12 : 14" />
    <slot />
  </span>
</template>

<style scoped>
.dui-badge {
  --c: var(--dui-text-secondary);
  --bg: var(--dui-hover);
  display: inline-flex;
  align-items: center;
  gap: var(--dui-space-1);
  height: 1.375rem;
  padding: 0 var(--dui-space-2);
  border-radius: var(--dui-radius-full);
  font-size: var(--dui-text-xs);
  font-weight: var(--dui-weight-semibold);
  line-height: 1;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  color: var(--c);
  background: var(--bg);
  border: 1px solid transparent;
}

.s-sm {
  height: 1.125rem;
  padding: 0 var(--dui-space-1-5);
}

.t-accent {
  --c: var(--dui-accent);
  --bg: var(--dui-accent-soft);
}
.t-success {
  --c: var(--dui-success);
  --bg: var(--dui-success-soft);
}
.t-warning {
  --c: var(--dui-warning);
  --bg: var(--dui-warning-soft);
}
.t-danger {
  --c: var(--dui-danger);
  --bg: var(--dui-danger-soft);
}
.t-info {
  --c: var(--dui-info);
  --bg: var(--dui-info-soft);
}

.v-solid {
  background: var(--c);
  color: var(--dui-bg);
}

.v-solid.t-neutral {
  background: var(--dui-text-secondary);
}

.v-outline {
  background: transparent;
  border-color: currentColor;
}
</style>
