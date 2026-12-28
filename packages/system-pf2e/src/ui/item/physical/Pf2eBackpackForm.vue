<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, DuiNumberField, DuiSelect, useI18n } from '@delve/ui';
import type { Pf2eLocale } from '../../pf2eSheetHelpers.js';
import Pf2eApexField from './Pf2eApexField.vue';
import { bulkFrom, bulkOptions } from './physicalForm.js';

/** Details of a container (`backpack-details.hbs`). */
const props = defineProps<{
  sys: Record<string, unknown>;
  editable: boolean;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ 'patch-system': [patch: Record<string, unknown>] }>();
const { t } = useI18n();
/** What it weighs in the hands or put away; the column on the left has its Bulk when worn. */
const bulk = computed(() => String(props.sys.bulk ?? '-'));
const bulks = computed(() =>
  bulkOptions(bulk.value, {
    negligible: t('pf2e.itemSheet.bulkNegligible'),
    light: t('pf2e.itemSheet.bulkLight'),
  }),
);
const isStowing = computed(() => props.sys.stowing !== false);
</script>

<template>
  <div class="pf2e-card" data-testid="pf2e-item-form-backpack">
    <div class="pf2e-card-head">{{ t('pf2e.itemSheet.basics') }}</div>
    <div class="pf2e-grid-3 pbf-row">
      <Pf2eApexField
        :sys="sys"
        :editable="editable"
        :locale="locale"
        @patch-system="emit('patch-system', $event)"
      />
      <DuiSelect
        :model-value="bulk"
        :options="bulks"
        :label="t('pf2e.itemSheet.bulkStowed')"
        :disabled="!editable"
        size="sm"
        data-testid="pf2e-item-stowed-bulk"
        @update:model-value="emit('patch-system', { bulk: bulkFrom($event) })"
      />
      <template v-if="isStowing">
        <DuiNumberField
          :model-value="Number(sys.bulkCapacity ?? 4)"
          :label="t('pf2e.item.capacityBulk')"
          :disabled="!editable"
          :min="0"
          size="sm"
          data-testid="pf2e-item-capacity"
          @update:model-value="$event !== null && emit('patch-system', { bulkCapacity: $event })"
        />
        <DuiNumberField
          :model-value="Number(sys.bulkReduction ?? 2)"
          :label="t('pf2e.item.bulkReduction')"
          :disabled="!editable"
          :min="0"
          size="sm"
          @update:model-value="$event !== null && emit('patch-system', { bulkReduction: $event })"
        />
      </template>
    </div>
    <DuiCheckbox
      :model-value="isStowing"
      :label="t('pf2e.item.stowing')"
      :disabled="!editable"
      data-testid="pf2e-item-stowing"
      @update:model-value="emit('patch-system', { stowing: $event })"
    />
  </div>
</template>

<style scoped>
/* A long label takes two lines: the fields themselves stay level */
.pbf-row {
  align-items: end;
}
</style>
