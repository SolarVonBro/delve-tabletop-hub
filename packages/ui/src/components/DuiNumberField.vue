<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { useI18n } from '../i18n/i18n';
import DuiIcon from '../icons/DuiIcon.vue';
import DuiField from './DuiField.vue';
import type { ControlSize } from './DuiButton.vue';
import { clampNumber, parseNumberInput, stepNumber } from './numberField';

const props = withDefaults(
  defineProps<{
    modelValue: number | null;
    min?: number;
    max?: number;
    step?: number;
    label?: string;
    hint?: string;
    error?: string;
    /** Unit after the number ("ft", "%"). */
    suffix?: string;
    /** What an empty field stands for. */
    placeholder?: string;
    size?: ControlSize;
    disabled?: boolean;
    /** Allows clearing the field to null. */
    nullable?: boolean;
    inline?: boolean;
    steppers?: boolean;
  }>(),
  {
    min: undefined,
    max: undefined,
    step: 1,
    label: undefined,
    hint: undefined,
    error: undefined,
    suffix: undefined,
    placeholder: undefined,
    size: 'md',
    disabled: false,
    nullable: false,
    inline: false,
    steppers: true,
  },
);

const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>();
const { t, n } = useI18n();
const id = useId();
const focused = ref(false);
const draft = ref('');

const constraints = computed(() => ({ min: props.min, max: props.max, step: props.step }));
const display = computed(() =>
  props.modelValue === null
    ? ''
    : n(props.modelValue, { maximumFractionDigits: 6, useGrouping: false }),
);

watch(
  display,
  (v) => {
    if (!focused.value) draft.value = v;
  },
  { immediate: true },
);

function commit(): void {
  const parsed = parseNumberInput(draft.value);
  if (parsed === null) {
    if (props.nullable) emit('update:modelValue', null);
    draft.value = display.value;
    return;
  }
  const value = clampNumber(parsed, constraints.value);
  if (value !== props.modelValue) emit('update:modelValue', value);
  draft.value = n(value, { maximumFractionDigits: 6, useGrouping: false });
}

function nudge(direction: 1 | -1, multiplier = 1): void {
  if (props.disabled) return;
  const current = parseNumberInput(draft.value) ?? props.modelValue;
  const value = stepNumber(current, direction, constraints.value, multiplier);
  emit('update:modelValue', value);
  draft.value = n(value, { maximumFractionDigits: 6, useGrouping: false });
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
    ev.preventDefault();
    nudge(ev.key === 'ArrowUp' ? 1 : -1, ev.shiftKey ? 10 : 1);
  } else if (ev.key === 'Enter') {
    commit();
  } else if (ev.key === 'Escape' && draft.value !== display.value) {
    ev.preventDefault();
    ev.stopPropagation();
    draft.value = display.value;
  }
}

function onWheel(ev: WheelEvent): void {
  if (!focused.value || ev.deltaY === 0) return;
  ev.preventDefault();
  nudge(ev.deltaY < 0 ? 1 : -1, ev.shiftKey ? 10 : 1);
}

const atMin = computed(
  () => props.min !== undefined && props.modelValue !== null && props.modelValue <= props.min,
);
const atMax = computed(
  () => props.max !== undefined && props.modelValue !== null && props.modelValue >= props.max,
);
</script>

<template>
  <DuiField :for="id" :label="label" :hint="hint" :error="error" :inline="inline">
    <div class="dui-input number" :class="[`s-${size}`, { invalid: !!error, disabled }]">
      <button
        v-if="steppers"
        type="button"
        class="step"
        tabindex="-1"
        :aria-label="t('ui.number.decrease')"
        :disabled="disabled || atMin"
        @click="nudge(-1, $event.shiftKey ? 10 : 1)"
      >
        <DuiIcon name="minus" :size="14" />
      </button>
      <input
        :id="id"
        v-model="draft"
        type="text"
        inputmode="decimal"
        role="spinbutton"
        :placeholder="placeholder"
        :aria-valuenow="modelValue ?? undefined"
        :aria-valuemin="min"
        :aria-valuemax="max"
        :aria-invalid="!!error || undefined"
        :disabled="disabled"
        autocomplete="off"
        @focus="focused = true"
        @blur="
          focused = false;
          commit();
        "
        @keydown="onKey"
        @wheel="onWheel"
      />
      <span v-if="suffix" class="adornment suffix">{{ suffix }}</span>
      <button
        v-if="steppers"
        type="button"
        class="step"
        tabindex="-1"
        :aria-label="t('ui.number.increase')"
        :disabled="disabled || atMax"
        @click="nudge(1, $event.shiftKey ? 10 : 1)"
      >
        <DuiIcon name="plus" :size="14" />
      </button>
    </div>
  </DuiField>
</template>

<style scoped src="./input.css"></style>
<style scoped>
.number {
  padding: 0 2px;
  gap: 0;
}
.number > input {
  text-align: center;
  font-variant-numeric: tabular-nums;
  padding: 0 var(--dui-space-1);
}
.suffix {
  padding-right: var(--dui-space-1);
  font-size: var(--dui-text-sm);
}
.step {
  display: grid;
  place-items: center;
  width: 1.75rem;
  height: calc(100% - 4px);
  padding: 0;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: transparent;
  color: var(--dui-text-muted);
  cursor: pointer;
  flex: none;
}
.step:hover:not(:disabled) {
  background: var(--dui-hover);
  color: var(--dui-text);
}
.step:disabled {
  opacity: 0.35;
  cursor: default;
}
</style>
