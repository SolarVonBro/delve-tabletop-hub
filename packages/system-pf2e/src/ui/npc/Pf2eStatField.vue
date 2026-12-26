<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { vTooltip } from '@delve/ui';
import { formatSigned } from '../pf2eSheetHelpers.js';

/**
 * Number of a stat block: tells what it is now and takes what is written (`data-property` of
 * `foundryvtt/pf2e`). A color says that something has changed it.
 */
const props = withDefaults(
  defineProps<{
    /** With everything that changes it. */
    value: number | null;
    /** As it is written. */
    base: number | null;
    label: string;
    hint?: string;
    signed?: boolean;
    /** An empty field means that there is no such number. */
    nullable?: boolean;
    placeholder?: string;
    min?: number;
    max?: number;
    disabled?: boolean;
  }>(),
  {
    hint: undefined,
    signed: false,
    nullable: false,
    placeholder: undefined,
    min: -999,
    max: 9999,
    disabled: false,
  },
);
const emit = defineEmits<{ change: [value: number | null] }>();

const editing = ref(false);
const shown = computed(() => {
  const number = editing.value ? props.base : props.value;
  if (number === null) return '';
  return props.signed ? formatSigned(number) : String(number);
});
const change = computed(() => {
  if (props.base === null || props.value === null || props.value === props.base) return undefined;
  return props.value > props.base ? 'higher' : 'lower';
});

async function start(ev: FocusEvent): Promise<void> {
  const field = ev.target as HTMLInputElement;
  editing.value = true;
  await nextTick();
  if (document.activeElement === field) field.select();
}

function apply(ev: Event): void {
  const field = ev.target as HTMLInputElement;
  const typed = field.value.trim().replace(/[\u2212\u2013]/g, '-');
  const number = Math.trunc(Number(typed));
  if (typed ? Number.isFinite(number) : props.nullable) {
    const next = typed ? Math.max(props.min, Math.min(props.max, number)) : null;
    if (next !== props.base) emit('change', next);
  }
  // What was typed gives way to the stored number, even when that has not changed
  void nextTick(() => (field.value = shown.value));
}
</script>

<template>
  <input
    v-tooltip="hint"
    type="text"
    inputmode="numeric"
    class="pf2e-mini-num stat"
    :data-change="change"
    :value="shown"
    :placeholder="placeholder"
    :aria-label="label"
    :disabled="disabled"
    @focus="start"
    @blur="editing = false"
    @change="apply"
    @keydown.enter="($event.target as HTMLInputElement).blur()"
  />
</template>

<style scoped>
.stat:disabled {
  border-color: transparent;
  background: none;
  opacity: 1;
}

.stat[data-change='higher'] {
  color: var(--dui-success);
}

.stat[data-change='lower'] {
  color: var(--dui-danger);
}
</style>
