<script setup lang="ts">
import { computed } from 'vue';
import type { DegreeOfSuccess, RollDcInfo } from '@delve/shared';
import { DuiIcon, useI18n } from '@delve/ui';

/**
 * Whom the check went against and how it ended (`target-dc-result.hbs` of `foundryvtt/pf2e`). The host
 * sends the players only what they may see; the GM sees everything, with a mark on what is hidden.
 */
const props = defineProps<{ roll: Record<string, unknown>; isGm: boolean }>();
const { t } = useI18n();

const text = (key: string): string => {
  const value = props.roll[key];
  return typeof value === 'string' ? value : '';
};
const number = (key: string): number | null => {
  const value = props.roll[key];
  return typeof value === 'number' ? value : null;
};
const signed = (value: number): string => (value < 0 ? String(value) : `+${value}`);

const isAttack = computed(() => ['attack', 'spell'].includes(text('kind')));
const isSave = computed(() => {
  const check = props.roll['check'] as { card?: unknown } | undefined;
  return check?.card !== undefined;
});

const dc = computed(() => {
  const value = number('dc');
  if (value === null) return null;
  const info = props.roll['dcInfo'] as RollDcInfo | undefined;
  return {
    label: info?.label ?? t(isAttack.value ? 'sheets.chat.ac' : 'sheets.chat.dc'),
    value,
    before: info?.preadjusted !== undefined && info.preadjusted !== value ? info.preadjusted : null,
    tone: info?.preadjusted === undefined ? '' : info.preadjusted < value ? 'up' : 'down',
    reasons: (info?.circumstances ?? []).map((c) => `${c.label}: ${signed(c.value)}`).join('\n'),
    hidden: props.roll['dcHidden'] === true,
  };
});

const degreeName = (degree: string): string =>
  t(`sheets.chat.${isAttack.value ? 'attackDegree' : 'degree'}.${degree}`);

const result = computed(() => {
  const degree = text('degreeOfSuccess') as DegreeOfSuccess | '';
  if (!degree) return null;
  const total = number('total');
  return {
    degree,
    name: degreeName(degree),
    before: text('unadjustedDegree') ? degreeName(text('unadjustedDegree')) : null,
    reason: text('adjustedBy'),
    offset: dc.value && total !== null ? signed(total - dc.value.value) : null,
    hidden: props.roll['resultHidden'] === true,
  };
});
</script>

<template>
  <div v-if="text('targetName') || dc || result" class="check-result" data-testid="chat-check-result">
    <p v-if="text('targetName') || dc" class="line">
      <span v-if="text('targetName')">
        {{ t(isSave ? 'sheets.chat.origin' : 'sheets.chat.target', { name: text('targetName') }) }}
      </span>
      <span v-if="dc" class="dc" data-testid="chat-check-dc">
        ({{ dc.label }}
        <template v-if="dc.before !== null"><s>{{ dc.before }}</s>{{ ' ' }}</template>
        <strong :class="dc.tone" :title="dc.reasons || undefined">{{ dc.value }}</strong>)
      </span>
      <DuiIcon
        v-if="isGm && dc?.hidden"
        name="eye-off"
        :size="12"
        :title="t('sheets.chat.hiddenFromPlayers')"
      />
    </p>
    <p v-if="result" class="line" data-testid="chat-check-degree">
      <span>{{ t('sheets.chat.result') }}</span>
      <s v-if="result.before">{{ result.before }}</s>
      <strong :class="result.degree" :title="result.reason || undefined">{{ result.name }}</strong>
      <span v-if="result.offset">{{ t('sheets.chat.resultBy', { offset: result.offset }) }}</span>
      <DuiIcon
        v-if="isGm && result.hidden"
        name="eye-off"
        :size="12"
        :title="t('sheets.chat.hiddenFromPlayers')"
      />
    </p>
  </div>
</template>

<style scoped>
.check-result {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--dui-text-sm);
}

.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  margin: 0;
}

s {
  opacity: 0.6;
}

[title] {
  cursor: help;
}

.up,
.criticalSuccess {
  color: var(--dui-success);
}

.success {
  color: var(--dui-info);
}

.failure {
  color: var(--dui-warning);
}

.down,
.criticalFailure {
  color: var(--dui-danger);
}
</style>
