<script setup lang="ts">
import { DuiButton, DuiNumberField, DuiSelect, DuiSwitch, DuiTextField, useI18n } from '@delve/ui';
import type { RegionBehaviorField } from '@delve/sdk';
import { textOf, valueAt } from '../../state/regionBehaviors';
import PickList from './PickList.vue';

/** Fields that the game system or a module has described: of a region behavior or of a whole scene. */
defineProps<{
  fields: readonly RegionBehaviorField[];
  values: Readonly<Record<string, unknown>>;
  disabled?: boolean;
}>();
const emit = defineEmits<{ change: [key: string, value: unknown]; openSettings: [] }>();
const { t, locale } = useI18n();

const words = (text: RegionBehaviorField['label'] | undefined): string =>
  text === undefined ? '' : textOf(text, locale.value);
const optionsOf = (field: RegionBehaviorField) =>
  (field.options ?? []).map(({ value, label }) => ({ value: String(value), label: words(label) }));
/** The select works with strings, the document keeps what the system has given. */
const chosenOf = (field: RegionBehaviorField, value: string): string | number | boolean | null => {
  const option = field.options?.find((it) => String(it.value) === value);
  return option ? option.value : value;
};
const numberOf = (field: RegionBehaviorField, value: unknown): number | null =>
  value === null && field.whenEmpty !== undefined ? null : Number(value) || 0;
function enterNumber(field: RegionBehaviorField, value: number | null): void {
  const { key, step, whenEmpty } = field;
  const empty = whenEmpty === undefined ? 0 : null;
  emit('change', key, value === null ? empty : step ? Math.ceil(value / step) * step : value);
}
const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);
</script>

<template>
  <template v-for="field in fields" :key="field.key">
    <PickList
      v-if="field.type === 'choices'"
      :label="words(field.label)"
      :hint="words(field.hint)"
      :options="optionsOf(field)"
      :model-value="listOf(valueAt(values, field))"
      :disabled="disabled"
      @update:model-value="
        emit(
          'change',
          field.key,
          $event.map((value) => chosenOf(field, value)),
        )
      "
    />
    <div v-else-if="field.type === 'choice'" class="system-field">
      <DuiSelect
        :label="words(field.label)"
        :hint="words(field.hint)"
        :options="optionsOf(field)"
        :model-value="String(valueAt(values, field))"
        :disabled="disabled"
        size="sm"
        @update:model-value="emit('change', field.key, chosenOf(field, $event))"
      />
      <DuiButton
        v-if="field.overridesSetting"
        variant="ghost"
        size="sm"
        icon="settings"
        class="system-field__setting"
        @click="emit('openSettings')"
      >
        {{ t('game.windows.scene.worldSetting') }}
      </DuiButton>
    </div>
    <DuiSwitch
      v-else-if="field.type === 'boolean'"
      :label="words(field.label)"
      :description="words(field.hint)"
      :model-value="valueAt(values, field) === true"
      :disabled="disabled"
      @update:model-value="emit('change', field.key, $event)"
    />
    <DuiNumberField
      v-else-if="field.type === 'number'"
      :label="words(field.label)"
      :hint="words(field.hint)"
      :model-value="numberOf(field, valueAt(values, field))"
      :min="field.min"
      :max="field.max"
      :step="field.step"
      :nullable="field.whenEmpty !== undefined"
      :placeholder="words(field.whenEmpty)"
      :disabled="disabled"
      size="sm"
      @update:model-value="enterNumber(field, $event)"
    />
    <DuiTextField
      v-else
      :label="words(field.label)"
      :hint="words(field.hint)"
      :model-value="String(valueAt(values, field) ?? '')"
      :disabled="disabled"
      size="sm"
      @update:model-value="emit('change', field.key, $event)"
    />
  </template>
</template>

<style scoped>
.system-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.system-field__setting {
  align-self: flex-start;
}
</style>
