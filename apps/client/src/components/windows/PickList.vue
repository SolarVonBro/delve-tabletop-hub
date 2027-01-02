<script setup lang="ts">
import { computed } from 'vue';
import { DuiIcon, DuiSelect, useI18n, type SelectOption } from '@delve/ui';

/** Several of a list: what is chosen stands as chips, the rest waits in the select. */
const props = defineProps<{
  label: string;
  hint?: string;
  options: readonly SelectOption<string>[];
  modelValue: readonly string[];
  /** Nothing to choose from. */
  emptyText?: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();
const { t } = useI18n();

const chosen = computed(() =>
  props.modelValue.map((value) => ({
    value,
    label:
      props.options.find((option) => option.value === value)?.label ??
      t('game.regions.fields.missing'),
  })),
);
const rest = computed(() => props.options.filter(({ value }) => !props.modelValue.includes(value)));
</script>

<template>
  <div class="pick-list" role="group" :aria-label="label">
    <span class="pick-list__label">{{ label }}</span>
    <ul v-if="chosen.length > 0" class="pick-list__chips">
      <li v-for="item in chosen" :key="item.value">
        <span>{{ item.label }}</span>
        <button
          type="button"
          :disabled="disabled"
          :aria-label="t('game.regions.fields.remove', { name: item.label })"
          @click="
            emit(
              'update:modelValue',
              modelValue.filter((value) => value !== item.value),
            )
          "
        >
          <DuiIcon name="x" :size="12" />
        </button>
      </li>
    </ul>
    <DuiSelect
      v-if="rest.length > 0"
      :model-value="null"
      :options="[...rest]"
      :placeholder="t('game.regions.fields.add')"
      :disabled="disabled"
      size="sm"
      @update:model-value="emit('update:modelValue', [...modelValue, $event])"
    />
    <p v-else-if="options.length === 0 && emptyText" class="pick-list__hint">{{ emptyText }}</p>
    <p v-if="hint && options.length > 0" class="pick-list__hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.pick-list {
  display: flex;
  flex-direction: column;
  gap: var(--dui-space-1-5);
  min-width: 0;
}
.pick-list__label {
  color: var(--dui-text-secondary);
  font-size: var(--dui-text-sm);
  font-weight: var(--dui-weight-medium);
}
.pick-list__chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--dui-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.pick-list__chips li {
  display: inline-flex;
  align-items: center;
  gap: var(--dui-space-1);
  max-width: 100%;
  padding: 2px 4px 2px 8px;
  border: 1px solid var(--dui-border-brass);
  border-radius: var(--dui-radius-sm);
  background: var(--dui-accent-soft);
  color: var(--dui-text);
  font-size: var(--dui-text-xs);
}
.pick-list__chips span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pick-list__chips button {
  display: inline-flex;
  padding: 3px;
  border: 0;
  border-radius: var(--dui-radius-sm);
  background: none;
  color: var(--dui-text-muted);
  cursor: pointer;
}
.pick-list__chips button:hover {
  background: var(--dui-hover);
  color: var(--dui-text);
}
.pick-list__hint {
  margin: 0;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-xs);
}
</style>
