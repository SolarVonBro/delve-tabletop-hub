<script setup lang="ts">
import { computed } from 'vue';
import type { Tone } from '../overlay/toasts';

const props = withDefaults(
  defineProps<{
    /** 0..1; null for an indeterminate bar. */
    value: number | null;
    tone?: Tone;
    label?: string;
    size?: 'sm' | 'md';
  }>(),
  { tone: 'accent', label: undefined, size: 'md' },
);

const pct = computed(() =>
  props.value === null ? null : Math.round(Math.min(1, Math.max(0, props.value)) * 100),
);
</script>

<template>
  <div
    class="dui-progress"
    :class="[`t-${tone}`, `s-${size}`, { indeterminate: pct === null }]"
    role="progressbar"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="pct ?? undefined"
  >
    <div class="fill" :style="pct === null ? undefined : { width: `${pct}%` }" />
  </div>
</template>

<style scoped>
.dui-progress {
  --c: var(--dui-accent);
  position: relative;
  height: 6px;
  border-radius: var(--dui-radius-full);
  background: var(--dui-sunken);
  overflow: hidden;
}
.s-sm {
  height: 4px;
}
.t-success {
  --c: var(--dui-success);
}
.t-warning {
  --c: var(--dui-warning);
}
.t-danger {
  --c: var(--dui-danger);
}
.t-info {
  --c: var(--dui-info);
}
.t-neutral {
  --c: var(--dui-text-muted);
}
.fill {
  height: 100%;
  background: var(--c);
  border-radius: inherit;
  transition: width var(--dui-duration-base) var(--dui-ease);
}
.indeterminate .fill {
  width: 35%;
  animation: dui-indeterminate 1.4s var(--dui-ease) infinite;
}
@keyframes dui-indeterminate {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(300%);
  }
}
</style>
