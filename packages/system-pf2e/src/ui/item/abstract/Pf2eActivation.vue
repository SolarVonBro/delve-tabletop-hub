<script setup lang="ts">
import { computed } from 'vue';
import {
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { ACTION_TYPES } from '../../../constants/index.js';
import { rec, text } from '../../../hud/shared.js';

/** What it takes to use an action or a feat, and how often (`partials/ability-activation.hbs`). */
const props = defineProps<{ sys: Record<string, unknown>; editable: boolean }>();
const emit = defineEmits<{ 'patch-system': [patch: Record<string, unknown>] }>();
const { t } = useI18n();

const PERIODS = ['turn', 'round', 'PT1M', 'PT10M', 'PT1H', 'PT24H', 'day', 'P1W', 'P1M', 'P1Y'];

const type = computed(() => text(props.sys.actionType) || 'passive');
const types = computed(() =>
  ACTION_TYPES.map((value) => ({ value, label: t(`pf2e.itemSheet.actionTypes.${value}`) })),
);
const counts = [1, 2, 3].map((value) => ({ value, label: String(value) }));

const frequency = computed(() => {
  const own = rec(props.sys.frequency);
  const max = Number(own.max) || 0;
  return max > 0 ? { value: Number(own.value ?? max), max, per: text(own.per) || 'day' } : null;
});
const periods = computed<SelectOption<string>[]>(() => {
  const own = frequency.value?.per ?? 'day';
  return [
    ...(PERIODS.includes(own) ? [] : [{ value: own, label: own }]),
    ...PERIODS.map((value) => ({ value, label: t(`pf2e.itemSheet.per.${value}`) })),
  ];
});
/** Uses that are left are counted on the sheet of the owner; there cannot be more of them than in all. */
function setFrequency(change: { max?: number; per?: string }): void {
  const own = frequency.value ?? { value: 1, max: 1, per: 'day' };
  const next = { ...own, ...change };
  const isFull = own.value >= own.max;
  const value = isFull ? next.max : Math.min(own.value, next.max);
  emit('patch-system', { frequency: { ...next, value } });
}
</script>

<template>
  <div class="activation" data-testid="pf2e-item-activation">
    <DuiSelect
      :model-value="type"
      :options="types"
      :label="t('pf2e.item.actionType')"
      :disabled="!editable"
      size="sm"
      data-testid="pf2e-item-action-type"
      @update:model-value="emit('patch-system', { actionType: $event })"
    />
    <DuiSelect
      v-if="type === 'action'"
      :model-value="Number(sys.actions ?? 1)"
      :options="counts"
      :label="t('pf2e.itemSheet.actions')"
      :disabled="!editable"
      size="sm"
      data-testid="pf2e-item-actions"
      @update:model-value="emit('patch-system', { actions: $event })"
    />
    <div v-if="frequency" class="frequency" data-testid="pf2e-item-frequency">
      <DuiNumberField
        :model-value="frequency.max"
        :label="t('pf2e.itemSheet.frequency')"
        :disabled="!editable"
        :min="1"
        :max="99"
        size="sm"
        @update:model-value="$event !== null && setFrequency({ max: $event })"
      />
      <DuiSelect
        :model-value="frequency.per"
        :options="periods"
        :label="t('pf2e.itemSheet.perPeriod')"
        :disabled="!editable"
        size="sm"
        @update:model-value="setFrequency({ per: $event })"
      />
      <DuiIconButton
        v-if="editable"
        icon="trash-2"
        size="sm"
        :label="t('pf2e.itemSheet.removeFrequency')"
        data-testid="pf2e-item-frequency-remove"
        @click="emit('patch-system', { frequency: null })"
      />
    </div>
    <div v-else class="at-will">
      <span class="pf2e-muted">{{ t('pf2e.itemSheet.frequency') }}</span>
      <DuiButton
        v-if="editable"
        variant="secondary"
        icon="plus"
        size="sm"
        data-testid="pf2e-item-frequency-add"
        @click="setFrequency({ max: 1, per: 'day' })"
      >
        {{ t('pf2e.itemSheet.atWillAdd') }}
      </DuiButton>
      <span v-else>{{ t('pf2e.itemSheet.atWill') }}</span>
    </div>
  </div>
</template>

<style scoped>
.activation {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 8px 12px;
}

.activation > * {
  flex: 0 1 180px;
  min-width: 0;
}

.frequency {
  display: flex;
  flex: 1 1 260px;
  align-items: end;
  gap: 8px;
}

.at-will {
  display: grid;
  justify-items: start;
  gap: 4px;
}
</style>
