<script setup lang="ts">
import { computed, useId } from 'vue';
import { useI18n } from '../i18n/i18n';

const props = withDefaults(
  defineProps<{
    modelValue: number;
    min?: number;
    max?: number;
    step?: number;
    label?: string;
    /** Shows the value next to the label. */
    showValue?: boolean;
    format?: (value: number) => string;
    disabled?: boolean;
    /** Label, track and value in one row: for toolbars and dense settings. */
    inline?: boolean;
  }>(),
  {
    min: 0,
    max: 100,
    step: 1,
    label: undefined,
    showValue: true,
    format: undefined,
    disabled: false,
    inline: false,
  },
);
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();
const { n } = useI18n();
const id = useId();
const shown = computed(() => (props.format ? props.format(props.modelValue) : n(props.modelValue)));
const fill = computed(
  () => `${((props.modelValue - props.min) / Math.max(1e-9, props.max - props.min)) * 100}%`,
);
</script>

<template>
  <div class="dui-slider" :class="{ disabled, inline }">
    <div v-if="label || showValue" class="head">
      <label v-if="label" :for="id" class="label">{{ label }}</label>
      <span v-if="showValue" class="value">{{ shown }}</span>
    </div>
    <input
      :id="id"
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :value="modelValue"
      :disabled="disabled"
      :aria-valuetext="shown"
      :style="{ '--fill': fill }"
      @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
    />
  </div>
</template>

<style scoped>
.dui-slider {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1);
}
.disabled {
  opacity: 0.5;
}
.inline {
  flex-direction: row;
  align-items: center;
  gap: var(--dui-space-2);
}
.inline .head {
  display: contents;
}
.inline .label {
  order: 0;
  white-space: nowrap;
}
.inline input {
  order: 1;
  flex: 1;
  min-width: 4rem;
}
.inline .value {
  order: 2;
  min-width: 3ch;
  text-align: right;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--dui-space-2);
}
.label {
  font-size: var(--dui-text-sm);
  font-weight: var(--dui-weight-medium);
  color: var(--dui-text-secondary);
}
.value {
  font-size: var(--dui-text-sm);
  font-variant-numeric: tabular-nums;
  color: var(--dui-text);
}
input[type='range'] {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 1.25rem;
  margin: 0;
  background: transparent;
  cursor: pointer;
}
input[type='range']:focus-visible {
  box-shadow: none;
}
input[type='range']::-webkit-slider-runnable-track {
  height: 4px;
  border-radius: 999px;
  background:
    linear-gradient(var(--dui-accent), var(--dui-accent)) 0 / var(--fill) 100% no-repeat,
    var(--dui-border-strong);
}
input[type='range']::-moz-range-track {
  height: 4px;
  border-radius: 999px;
  background: var(--dui-border-strong);
}
input[type='range']::-moz-range-progress {
  height: 4px;
  border-radius: 999px;
  background: var(--dui-accent);
}
input[type='range']::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 1rem;
  height: 1rem;
  margin-top: -6px;
  border-radius: 50%;
  background: var(--dui-text);
  border: 3px solid var(--dui-accent);
  box-shadow: var(--dui-shadow-1);
}
input[type='range']::-moz-range-thumb {
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 50%;
  background: var(--dui-text);
  border: 3px solid var(--dui-accent);
}
input[type='range']:focus-visible::-webkit-slider-thumb {
  box-shadow: var(--dui-focus-ring);
}
input[type='range']:focus-visible::-moz-range-thumb {
  box-shadow: var(--dui-focus-ring);
}
</style>
