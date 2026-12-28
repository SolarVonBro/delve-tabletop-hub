<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import {
  DuiButton,
  DuiIconButton,
  DuiNumberField,
  DuiSelect,
  DuiSwitch,
  DuiTextField,
  type SelectOption,
  useI18n,
} from '@delve/ui';
import { rec, text } from '../../hud/shared.js';
import Pf2eInfo from './physical/Pf2eInfo.vue';
import { badgeRange } from './settledChange.js';

/** What an effect counts: a number, one that is rolled, or a word for each value (`effect-sidebar.hbs`). */
type Badge = Record<string, unknown>;

const props = defineProps<{ badge: Badge | null; editable: boolean }>();
const emit = defineEmits<{ change: [badge: Badge | null] }>();
const { t } = useI18n();
const group = useId();

const NEW: Readonly<Record<string, Badge>> = {
  counter: { type: 'counter', value: 1 },
  formula: { type: 'formula', value: 1, formula: '1d20', evaluate: true },
};
const newType = ref('counter');
const typeOptions = computed<SelectOption<string>[]>(() =>
  Object.keys(NEW).map((value) => ({ value, label: t(`pf2e.itemSheet.badge.types.${value}`) })),
);

const type = computed(() => text(props.badge?.type) || 'counter');
const typeLabel = computed(() => t(`pf2e.itemSheet.badge.types.${type.value}`));
const labels = computed(() => {
  const own = props.badge?.labels;
  return Array.isArray(own) && own.length > 0 ? own.map(String) : null;
});
const value = computed(() => Number(props.badge?.value ?? 1));
const limit = (key: 'min' | 'max'): number | null => {
  const own = props.badge?.[key];
  return typeof own === 'number' ? own : null;
};
const patch = (change: Badge): void => emit('change', { ...props.badge, ...change });

/** A value below the lowest one says that the effect is over, so the field lets it in. */
const lowest = computed(() => badgeRange(props.badge ?? {}).lowest);

const REEVALUATIONS = ['never', 'initiative-roll', 'turn-start', 'turn-end'];
const reevaluations = computed<SelectOption<string>[]>(() =>
  REEVALUATIONS.map((it) => ({ value: it, label: t(`pf2e.itemSheet.badge.reevaluations.${it}`) })),
);
const reevaluate = computed(() => {
  const own = props.badge?.reevaluate;
  return text(own) || text(rec(own).event) || 'never';
});

const setLabels = (next: string[]): void => patch({ labels: next });
</script>

<template>
  <div class="badge" data-testid="pf2e-item-badge">
    <div v-if="!badge" class="line">
      <DuiSelect
        v-model="newType"
        class="grow"
        :options="typeOptions"
        :label="t('pf2e.itemSheet.badge.type')"
        :disabled="!editable"
        size="sm"
      />
      <DuiButton
        variant="secondary"
        icon="plus"
        size="sm"
        :disabled="!editable"
        data-testid="pf2e-item-badge-add"
        @click="emit('change', { ...NEW[newType] })"
      >
        {{ t('pf2e.itemSheet.badge.add') }}
      </DuiButton>
    </div>
    <template v-else>
      <div class="line">
        <DuiTextField
          v-if="type === 'formula'"
          class="grow"
          :model-value="text(badge.formula)"
          :label="typeLabel"
          :disabled="!editable"
          size="sm"
          data-testid="pf2e-item-badge-formula"
          @update:model-value="patch({ formula: $event })"
        />
        <DuiNumberField
          v-else
          class="grow"
          :model-value="value"
          :label="typeLabel"
          :min="type === 'counter' ? lowest - 1 : undefined"
          :disabled="!editable || labels !== null"
          size="sm"
          data-testid="pf2e-item-badge-value"
          @update:model-value="$event !== null && patch({ value: $event })"
        />
        <DuiIconButton
          v-if="editable"
          icon="x"
          size="sm"
          :label="t('pf2e.itemSheet.badge.remove')"
          data-testid="pf2e-item-badge-remove"
          @click="emit('change', null)"
        />
      </div>
      <DuiSelect
        v-if="type === 'formula'"
        :model-value="reevaluate"
        :options="reevaluations"
        :label="t('pf2e.itemSheet.badge.reevaluate')"
        :disabled="!editable"
        size="sm"
        @update:model-value="patch({ reevaluate: $event === 'never' ? null : $event })"
      />
      <template v-if="labels">
        <DuiSwitch
          :model-value="badge.loop === true"
          :label="t('pf2e.itemSheet.badge.loop')"
          :disabled="!editable"
          data-testid="pf2e-item-badge-loop"
          @update:model-value="patch({ loop: $event })"
        />
        <div class="line head">
          <span class="grow">{{ t('pf2e.itemSheet.badge.labels') }}</span>
          <Pf2eInfo :text="t('pf2e.itemSheet.badge.labelsHint')" />
          <DuiIconButton
            v-if="editable"
            icon="plus"
            size="sm"
            :label="t('pf2e.itemSheet.badge.addLabel')"
            data-testid="pf2e-item-badge-label-add"
            @click="setLabels([...labels, ''])"
          />
        </div>
        <div v-for="(label, i) in labels" :key="i" class="line" data-testid="pf2e-item-badge-label">
          <label v-if="type !== 'formula'" class="pick">
            <input
              type="radio"
              :name="group"
              :checked="value === i + 1"
              :disabled="!editable"
              :aria-label="t('pf2e.itemSheet.badge.pick', { n: i + 1 })"
              @change="patch({ value: i + 1 })"
            />
            <span>{{ i + 1 }}</span>
          </label>
          <DuiTextField
            class="grow"
            :model-value="label"
            :placeholder="t('pf2e.itemSheet.badge.newLabel')"
            :aria-label="t('pf2e.itemSheet.badge.label', { n: i + 1 })"
            :disabled="!editable"
            size="sm"
            @update:model-value="setLabels(labels.map((it, at) => (at === i ? $event : it)))"
          />
          <DuiIconButton
            v-if="editable"
            icon="x"
            size="sm"
            :label="t('pf2e.itemSheet.badge.removeLabel', { n: i + 1 })"
            @click="setLabels(labels.filter((_, at) => at !== i))"
          />
        </div>
      </template>
      <template v-else>
        <div class="line">
          <DuiNumberField
            class="grow"
            :model-value="limit('min')"
            :label="t('pf2e.itemSheet.badge.min')"
            placeholder="1"
            :disabled="!editable"
            :steppers="false"
            nullable
            size="sm"
            data-testid="pf2e-item-badge-min"
            @update:model-value="patch({ min: $event })"
          />
          <DuiNumberField
            class="grow"
            :model-value="limit('max')"
            :label="t('pf2e.itemSheet.badge.max')"
            placeholder="∞"
            :disabled="!editable"
            :steppers="false"
            nullable
            size="sm"
            data-testid="pf2e-item-badge-max"
            @update:model-value="patch({ max: $event })"
          />
        </div>
        <DuiButton
          v-if="editable"
          variant="secondary"
          icon="plus"
          size="sm"
          data-testid="pf2e-item-badge-label-first"
          @click="setLabels([''])"
        >
          {{ t('pf2e.itemSheet.badge.addLabel') }}
        </DuiButton>
      </template>
    </template>
  </div>
</template>

<style scoped>
.badge {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--dui-divider);
}

.line {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 4px;
}

.head {
  align-items: center;
  color: var(--dui-text-muted);
  font-size: var(--dui-text-sm);
}

.grow {
  flex: 1;
  min-width: 0;
}

.pick {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 28px;
  cursor: pointer;
}

.pick input {
  margin: 0;
  accent-color: var(--dui-accent);
}
</style>
