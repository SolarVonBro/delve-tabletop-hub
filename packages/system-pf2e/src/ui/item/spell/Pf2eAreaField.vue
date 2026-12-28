<script setup lang="ts">
import { computed } from 'vue';
import { DuiNumberField, DuiSelect, type SelectOption, useI18n } from '@delve/ui';
import { rec, text } from '../../../hud/shared.js';
import type { SpellArea } from '../../../magic/index.js';
import { SPELL_AREA_LABELS } from '../../compendiumBrowserConfig.js';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';

/** Size and shape of an area: without one of them there is no area. */
const props = defineProps<{
  area: unknown;
  editable: boolean;
  locale: Pf2eLocale;
  hint?: string;
  /** The area cannot be emptied here, only taken away as a whole. */
  required?: boolean;
}>();
const emit = defineEmits<{ change: [area: SpellArea | null] }>();
const { t } = useI18n();

const SHAPES = ['burst', 'cone', 'emanation', 'line', 'square'] as const;
const shapes = computed<SelectOption<string>[]>(() => [
  ...(props.required ? [] : [{ value: '', label: '—' }]),
  ...SHAPES.map((value) => ({ value, label: SPELL_AREA_LABELS[value][props.locale] })),
]);
const size = computed(() => Number(rec(props.area).value) || null);
const shape = computed(() => text(rec(props.area).type));

function set(value: number | null, type: string): void {
  if ((value === null || !type) && props.required) return;
  // Whatever is filled in first brings the other with it
  const isNew = size.value === null && !shape.value;
  if (!isNew && (value === null || !type)) emit('change', null);
  else {
    emit('change', {
      value: Math.max(5, Math.ceil((value ?? 5) / 5) * 5),
      type: (type || 'burst') as SpellArea['type'],
    });
  }
}
</script>

<template>
  <div class="area" data-testid="pf2e-spell-area">
    <DuiNumberField
      :model-value="size"
      :label="t('pf2e.item.areaSizeFt')"
      :hint="hint"
      :disabled="!editable"
      :min="5"
      :step="5"
      :nullable="!required"
      size="sm"
      data-testid="pf2e-area-size"
      @update:model-value="set($event, shape)"
    />
    <DuiSelect
      :model-value="shape"
      :options="shapes"
      :label="t('pf2e.itemSheet.spell.areaShape')"
      :disabled="!editable"
      size="sm"
      data-testid="pf2e-area-shape"
      @update:model-value="set(size, String($event))"
    />
  </div>
</template>

<style scoped>
.area {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
</style>
