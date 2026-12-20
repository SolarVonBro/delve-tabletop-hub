<script setup lang="ts" generic="T extends string | number">
import { useId } from 'vue';

export interface RadioOption<V> {
  value: V;
  label: string;
  description?: string;
  disabled?: boolean;
}

withDefaults(
  defineProps<{
    modelValue: T;
    options: RadioOption<T>[];
    label?: string;
    horizontal?: boolean;
    disabled?: boolean;
  }>(),
  { label: undefined, horizontal: false, disabled: false },
);
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();
const name = useId();
</script>

<template>
  <fieldset class="dui-radios" :class="{ horizontal }" :disabled="disabled">
    <legend v-if="label" class="legend">{{ label }}</legend>
    <label
      v-for="opt in options"
      :key="String(opt.value)"
      class="option"
      :class="{ disabled: opt.disabled }"
    >
      <input
        class="dui-visually-hidden"
        type="radio"
        :name="name"
        :value="opt.value"
        :checked="opt.value === modelValue"
        :disabled="opt.disabled"
        @change="emit('update:modelValue', opt.value)"
      />
      <span class="dot" :class="{ on: opt.value === modelValue }" aria-hidden="true" />
      <span class="text">
        <span>{{ opt.label }}</span>
        <span v-if="opt.description" class="description">{{ opt.description }}</span>
      </span>
    </label>
  </fieldset>
</template>

<style scoped>
.dui-radios {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-2);
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
}
.horizontal {
  flex-direction: row;
  flex-wrap: wrap;
  gap: var(--dui-space-4);
}
.legend {
  padding: 0;
  margin-bottom: var(--dui-space-1-5);
  font-size: var(--dui-text-sm);
  font-weight: var(--dui-weight-medium);
  color: var(--dui-text-secondary);
}
.option {
  display: inline-flex;
  align-items: flex-start;
  gap: var(--dui-space-2);
  cursor: pointer;
}
.option.disabled,
.dui-radios:disabled .option {
  opacity: 0.5;
  cursor: not-allowed;
}
.dot {
  position: relative;
  flex: none;
  width: 1.125rem;
  height: 1.125rem;
  margin-top: 1px;
  border-radius: 50%;
  border: 1.5px solid var(--dui-border-strong);
  background: var(--dui-sunken);
  transition: border-color var(--dui-duration-fast) var(--dui-ease);
}
.dot.on {
  border-color: var(--dui-accent);
}
.dot.on::after {
  content: '';
  position: absolute;
  inset: 3px;
  border-radius: 50%;
  background: var(--dui-accent);
}
input:focus-visible + .dot {
  box-shadow: var(--dui-focus-ring);
}
.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.description {
  font-size: var(--dui-text-sm);
  color: var(--dui-text-muted);
}
</style>
