<script setup lang="ts">
import { computed } from 'vue';
import { DuiNumberField, DuiSelect, type SelectOption, useI18n } from '@delve/ui';

/** A number and a unit of time (`templates/items/partials/duration.hbs`). */
const props = defineProps<{
  value: number;
  unit: string;
  units: readonly string[];
  label: string;
  editable: boolean;
}>();
const emit = defineEmits<{ change: [duration: { value: number; unit: string }] }>();
const { t } = useI18n();

const options = computed<SelectOption<string>[]>(() =>
  props.units.map((value) => ({ value, label: t(`pf2e.itemSheet.timeUnits.${value}`) })),
);
/** "Unlimited" and "until the encounter ends" have no number. */
const isCounted = computed(() => props.unit !== 'unlimited' && props.unit !== 'encounter');

const setUnit = (unit: string): void => {
  const isEndless = unit === 'unlimited' || unit === 'encounter';
  emit('change', { value: isEndless ? -1 : Math.max(props.value, 1), unit });
};
</script>

<template>
  <div class="duration">
    <DuiNumberField
      v-if="isCounted"
      :model-value="Math.max(value, 0)"
      :label="label"
      :disabled="!editable"
      :min="0"
      size="sm"
      @update:model-value="$event !== null && emit('change', { value: $event, unit })"
    />
    <DuiSelect
      :model-value="unit"
      :options="options"
      :label="isCounted ? t('pf2e.item.unit') : label"
      :disabled="!editable"
      size="sm"
      @update:model-value="setUnit"
    />
  </div>
</template>

<style scoped>
.duration {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(72px, 1fr));
  gap: 6px;
}
</style>
