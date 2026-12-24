<script setup lang="ts">
import { computed } from 'vue';
import { DuiCombobox, DuiIcon, useI18n, type SelectOption } from '@delve/ui';

/** Several values from a list; `free` takes words that are not in it. */
const props = defineProps<{
  modelValue: readonly string[];
  options: readonly SelectOption<string>[];
  placeholder: string;
  free?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();
const { t } = useI18n();

const left = computed(() => props.options.filter((option) => !props.modelValue.includes(option.value)));
const labelOf = (value: string): string =>
  props.options.find((option) => option.value === value)?.label ?? value;

function add(value: string): void {
  if (!props.modelValue.includes(value)) emit('update:modelValue', [...props.modelValue, value]);
}

function remove(value: string): void {
  emit(
    'update:modelValue',
    props.modelValue.filter((entry) => entry !== value),
  );
}
</script>

<template>
  <div class="tag-field">
    <div v-if="modelValue.length > 0" class="tags">
      <button
        v-for="value in modelValue"
        :key="value"
        type="button"
        class="tag"
        :title="t('pf2e.tools.checkPrompt.remove', { name: labelOf(value) })"
        @click="remove(value)"
      >
        {{ labelOf(value) }}
        <DuiIcon name="x" :size="12" />
      </button>
    </div>
    <DuiCombobox
      :key="modelValue.length"
      :model-value="null"
      :options="left"
      :placeholder="placeholder"
      :custom="free"
      size="sm"
      @update:model-value="add"
      @custom="add"
    />
  </div>
</template>

<style scoped>
.tag-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid var(--dui-border-brass-strong);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-accent-soft);
  color: var(--dui-text);
  font-size: var(--dui-text-sm);
  cursor: pointer;
}

.tag:hover {
  color: var(--dui-accent);
}
</style>
