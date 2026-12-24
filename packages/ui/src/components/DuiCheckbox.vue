<script setup lang="ts">
import { useId } from 'vue';
import DuiIcon from '../icons/DuiIcon.vue';

withDefaults(
  defineProps<{
    modelValue: boolean;
    label?: string;
    /** The label is for screen readers only: the row says it already. */
    hideLabel?: boolean;
    description?: string;
    indeterminate?: boolean;
    disabled?: boolean;
  }>(),
  { label: undefined, hideLabel: false, description: undefined, indeterminate: false, disabled: false },
);
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const id = useId();
</script>

<template>
  <label class="dui-check" :class="{ disabled }" :for="id">
    <input
      :id="id"
      class="dui-visually-hidden"
      type="checkbox"
      :checked="modelValue"
      :indeterminate="indeterminate"
      :disabled="disabled"
      :aria-describedby="description ? `${id}-d` : undefined"
      @change="emit('update:modelValue', ($event.target as HTMLInputElement).checked)"
    />
    <span class="box" :class="{ on: modelValue || indeterminate }" aria-hidden="true">
      <DuiIcon v-if="indeterminate" name="minus" :size="14" :stroke-width="2.5" />
      <DuiIcon v-else-if="modelValue" name="check" :size="14" :stroke-width="2.5" />
    </span>
    <span
      v-if="label || $slots.default || description"
      class="text"
      :class="{ 'dui-visually-hidden': hideLabel }"
    >
      <span class="label"
        ><slot>{{ label }}</slot></span
      >
      <span v-if="description" :id="`${id}-d`" class="description">{{ description }}</span>
    </span>
  </label>
</template>

<style scoped>
.dui-check {
  display: inline-flex;
  align-items: flex-start;
  gap: var(--dui-space-2);
  cursor: pointer;
  min-height: 1.25rem;
}
.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.box {
  display: grid;
  place-items: center;
  flex: none;
  width: 1.125rem;
  height: 1.125rem;
  margin-top: 1px;
  border: 1.5px solid var(--dui-border-strong);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  color: var(--dui-on-accent);
  transition:
    background-color var(--dui-duration-fast) var(--dui-ease),
    border-color var(--dui-duration-fast) var(--dui-ease);
}
.dui-check:hover .box:not(.on) {
  border-color: var(--dui-text-muted);
}
.box.on {
  background: var(--dui-accent);
  border-color: var(--dui-accent);
}
input:focus-visible + .box {
  box-shadow: var(--dui-focus-ring);
}
.text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.label {
  color: var(--dui-text);
}
.description {
  font-size: var(--dui-text-sm);
  color: var(--dui-text-muted);
}
</style>
