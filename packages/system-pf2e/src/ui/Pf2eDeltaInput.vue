<script setup lang="ts">
/** Number of a sheet that also takes "+5" and "-3" (`data-allow-delta` of `foundryvtt/pf2e`). */
const props = withDefaults(
  defineProps<{
    value: number;
    /** Accessible name of the field. */
    label: string;
    min?: number;
    max?: number;
    disabled?: boolean;
  }>(),
  { min: 0, max: undefined, disabled: false },
);
const emit = defineEmits<{ change: [value: number] }>();

function apply(ev: Event): void {
  const field = ev.target as HTMLInputElement;
  const typed = field.value.trim().replace(/[\u2212\u2013]/g, '-');
  const number = Math.trunc(Number(typed));
  if (!typed || !Number.isFinite(number)) {
    field.value = String(props.value);
    return;
  }
  const wanted = /^[+-]/.test(typed) ? props.value + number : number;
  const next = Math.max(props.min, Math.min(props.max ?? Infinity, wanted));
  field.value = String(next);
  if (next !== props.value) emit('change', next);
}
</script>

<template>
  <input
    type="text"
    inputmode="numeric"
    class="pf2e-mini-num"
    :value="value"
    :aria-label="label"
    :disabled="disabled"
    @focus="($event.target as HTMLInputElement).select()"
    @change="apply"
  />
</template>
