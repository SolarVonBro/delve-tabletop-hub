<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, DuiDialog, DuiSelect, useI18n } from '@delve/ui';
import {
  SENSE_ACUITIES,
  SENSE_TYPES,
  hasFixedAcuity,
  hasRange,
  senseName,
  type SenseAcuity,
} from '../../constants/index.js';
import type { Pf2eSenseEntry } from '../../schemas/index.js';
import type { Pf2eLocale } from '../pf2eSheetHelpers.js';
import Pf2eStatField from './Pf2eStatField.vue';

/** Senses of a creature: which, how sharp and how far (`senses.hbs` of `foundryvtt/pf2e`). */
const props = defineProps<{
  open: boolean;
  vision: boolean;
  /** As they are written. */
  stored: readonly Pf2eSenseEntry[];
  /** With those that rules give. */
  prepared: readonly Pf2eSenseEntry[];
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{
  close: [];
  vision: [value: boolean];
  change: [senses: Pf2eSenseEntry[]];
}>();
const { t } = useI18n();

const rows = computed(() => {
  const own = new Map(props.stored.map((sense) => [sense.type, sense]));
  const all = new Map(props.prepared.map((sense) => [sense.type, sense]));
  return [...new Set<string>([...SENSE_TYPES, ...own.keys(), ...all.keys()])].map((type) => ({
    type,
    label: senseName(type, props.locale),
    // A sense that only a rule gives cannot be taken away here
    given: !own.has(type) && all.has(type),
    sense: own.get(type) ?? all.get(type),
  }));
});
const acuities = computed(() =>
  SENSE_ACUITIES.map((value) => ({ value, label: t(`pf2e.npc.senses.acuities.${value}`) })),
);

function toggle(type: string, on: boolean): void {
  const rest = props.stored.filter((sense) => sense.type !== type);
  emit('change', on ? [...rest, { type, acuity: 'precise', range: null }] : rest);
}

function patch(type: string, change: { acuity?: SenseAcuity; range?: number | null }): void {
  emit(
    'change',
    props.stored.map((sense) => (sense.type === type ? { ...sense, ...change } : sense)),
  );
}
</script>

<template>
  <DuiDialog :open="open" :title="t('pf2e.npc.senses.title')" @update:open="emit('close')">
    <table class="senses" data-testid="pf2e-npc-senses-dialog">
      <thead>
        <tr>
          <th>{{ t('pf2e.npc.senses.sense') }}</th>
          <th>{{ t('pf2e.npc.senses.acuity') }}</th>
          <th>{{ t('pf2e.npc.senses.range') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <DuiCheckbox
              :model-value="vision"
              :label="t('pf2e.npc.senses.vision')"
              data-testid="pf2e-npc-vision"
              @update:model-value="emit('vision', $event)"
            />
          </td>
          <td />
          <td />
        </tr>
        <tr v-for="row in rows" :key="row.type">
          <td>
            <DuiCheckbox
              :model-value="row.sense !== undefined"
              :label="row.label"
              :disabled="row.given"
              :title="row.given ? t('pf2e.npc.senses.given') : undefined"
              :data-testid="`pf2e-npc-sense-${row.type}`"
              @update:model-value="toggle(row.type, $event)"
            />
          </td>
          <td>
            <DuiSelect
              v-if="row.sense && !hasFixedAcuity(row.type)"
              :model-value="row.sense.acuity"
              :options="acuities"
              :disabled="row.given"
              size="sm"
              @update:model-value="patch(row.type, { acuity: $event })"
            />
          </td>
          <td>
            <Pf2eStatField
              v-if="row.sense && hasRange(row.type)"
              :value="row.sense.range"
              :base="row.sense.range"
              :label="`${row.label}: ${t('pf2e.npc.senses.range')}`"
              nullable
              placeholder="—"
              :min="0"
              :disabled="row.given"
              :data-testid="`pf2e-npc-sense-range-${row.type}`"
              @change="patch(row.type, { range: $event })"
            />
          </td>
        </tr>
      </tbody>
    </table>
  </DuiDialog>
</template>

<style scoped>
.senses {
  width: 100%;
  border-collapse: collapse;
}

th {
  padding: 0 8px 4px 0;
  color: var(--dui-text-muted);
  font-size: 0.76rem;
  font-weight: 600;
  text-align: left;
}

td {
  height: 34px;
  padding-right: 8px;
  border-top: 1px solid var(--dui-divider);
}
</style>
