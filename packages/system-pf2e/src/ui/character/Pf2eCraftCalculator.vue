<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { DuiButton, DuiIcon, DuiNumberField, DuiSelect, useI18n } from '@delve/ui';
import {
  costAfter,
  craftBar,
  craftCosts,
  craftingFeatOf,
  type CraftDegree,
  type Formula,
} from '../../crafting/index.js';
import { crafterOf, craftBarText } from '../../hud/crafting.js';
import { getStatistic } from '../../hud/stats.js';
import { itemSlugOf } from '../../effects/index.js';
import { copperToCoins, formatCoins } from '../../inventory/index.js';
import { formatSigned, type Pf2eLocale } from '../pf2eSheetHelpers.js';
import { actOnSheet } from '../sheetRolls.js';
import { craftAction } from './craftingSheet.js';

/** Time and cost of crafting before the check: by a known formula, or of a dropped item without one. */
const props = defineProps<{
  ctx: SheetContext<ActorDocument>;
  actor: ActorDocument;
  formulas: readonly Formula[];
  /** What is counted; it need not be among the formulas. */
  formula: Formula | null;
  locale: Pf2eLocale;
}>();
const emit = defineEmits<{ pick: [uuid: string] }>();
const { t } = useI18n();

const quantity = ref(1);
const days = ref(0);
watch(
  () => props.formula?.uuid,
  () => {
    quantity.value = props.formula?.batchSize ?? 1;
    days.value = 0;
  },
  { immediate: true },
);

const options = computed(() => {
  const own = props.formula;
  const listed = own && !props.formulas.some((it) => it.uuid === own.uuid) ? [own] : [];
  return [...listed, ...props.formulas].map((it) => ({
    value: it.uuid,
    label: `${it.item.name} (${t('pf2e.crafting.level', { n: it.level })})`,
  }));
});
const hasFormula = computed(() => props.formulas.some((it) => it.uuid === props.formula?.uuid));
const crafter = computed(() => crafterOf(props.actor));
const modifier = computed(() => getStatistic(props.actor, 'crafting', props.locale)?.mod ?? 0);
const costs = computed(
  () =>
    props.formula &&
    craftCosts(props.formula, quantity.value, crafter.value, { hasFormula: hasFormula.value }),
);
const bar = computed(() => {
  const reason = props.formula && craftBar(props.formula, crafter.value);
  const say = (ru: string, en: string): string => (props.locale === 'ru' ? ru : en);
  return reason ? craftBarText(reason, props.formula!, say) : '';
});
/** Without the feat only some abilities make such things: a warning, not a refusal. */
const missingFeat = computed(() => {
  const feat = props.formula && craftingFeatOf(props.formula);
  if (!feat || props.actor.items.some((it) => it.type === 'feat' && itemSlugOf(it) === feat)) {
    return '';
  }
  return t(`pf2e.crafting.feats.${feat}`);
});

const money = (copper: number): string => formatCoins(copperToCoins(copper), props.locale);
const DEGREES: readonly CraftDegree[] = ['success', 'criticalSuccess'];
const results = computed(() =>
  costs.value
    ? DEGREES.map((degree) => ({
        degree,
        perDay: money(costs.value!.perDay[degree]),
        daysToFree: costs.value!.daysToFree[degree],
        total: money(costAfter(costs.value!, degree, days.value)),
      }))
    : [],
);

function roll(ev: MouseEvent): void {
  if (!props.formula) return;
  const params = { uuid: props.formula.uuid, quantity: quantity.value, days: days.value, check: 1 };
  actOnSheet(props.ctx, craftAction('craft-item', params), ev);
}
</script>

<template>
  <section class="pf2e-card" data-testid="pf2e-craft-calculator">
    <header>
      <h3>{{ t('pf2e.crafting.calculator') }}</h3>
      <DuiButton
        v-if="formula"
        variant="primary"
        icon="hammer"
        size="sm"
        :disabled="bar !== '' || !ctx.editable"
        data-testid="pf2e-roll-crafting-btn"
        @click="roll"
      >
        {{
          `${t('pf2e.crafting.roll')} (${formatSigned(modifier)} · ${t('pf2e.common.dc')} ${formula.dc})`
        }}
      </DuiButton>
    </header>
    <div class="inputs">
      <DuiSelect
        :model-value="formula?.uuid ?? null"
        :options="options"
        :label="t('pf2e.crafting.item')"
        :placeholder="t('pf2e.crafting.chooseItem')"
        size="sm"
        data-testid="pf2e-calc-item"
        @update:model-value="emit('pick', $event)"
      />
      <DuiNumberField
        v-model="quantity"
        :label="t('pf2e.crafting.quantity')"
        :min="formula?.per ?? 1"
        :step="formula?.per ?? 1"
        :max="9999"
        size="sm"
        data-testid="pf2e-calc-quantity"
      />
      <DuiNumberField
        v-model="days"
        :label="t('pf2e.crafting.extraDays')"
        :min="0"
        :max="9999"
        size="sm"
        data-testid="pf2e-calc-days"
      />
    </div>
    <p v-if="!formula || !costs" class="pf2e-muted">{{ t('pf2e.crafting.calculatorHint') }}</p>
    <template v-else>
      <p v-if="bar" class="note bar" data-testid="pf2e-calc-refusal">
        <DuiIcon name="triangle-alert" :size="14" />
        {{ bar }}
      </p>
      <p v-if="missingFeat" class="note" data-testid="pf2e-calc-feat">
        <DuiIcon name="triangle-alert" :size="14" />
        {{ missingFeat }}
      </p>
      <dl class="facts" data-testid="pf2e-calc-facts">
        <div>
          <dt>{{ t('pf2e.crafting.dc') }}</dt>
          <dd>{{ formula.dc }}</dd>
        </div>
        <div>
          <dt>{{ t('pf2e.crafting.price') }}</dt>
          <dd>{{ money(costs.price) }}</dd>
        </div>
        <div>
          <dt>{{ t('pf2e.crafting.materials') }}</dt>
          <dd>{{ money(costs.materials) }}</dd>
        </div>
        <div>
          <dt>{{ t('pf2e.crafting.setupDays') }}</dt>
          <dd>
            {{ costs.setupDays }}
            <small>{{
              t(hasFormula ? 'pf2e.crafting.byFormula' : 'pf2e.crafting.noFormula')
            }}</small>
          </dd>
        </div>
      </dl>
      <table class="results">
        <thead>
          <tr>
            <th scope="col">{{ t('pf2e.crafting.result') }}</th>
            <th scope="col">{{ t('pf2e.crafting.perDay') }}</th>
            <th scope="col">{{ t('pf2e.crafting.daysToFree') }}</th>
            <th scope="col">{{ t('pf2e.crafting.totalAfter', { n: days }) }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in results" :key="row.degree" :data-degree="row.degree">
            <th scope="row">{{ t(`pf2e.crafting.degrees.${row.degree}`) }}</th>
            <td>{{ row.perDay }}</td>
            <td>{{ row.daysToFree }}</td>
            <td>{{ row.total }}</td>
          </tr>
          <tr data-degree="failure">
            <th scope="row">{{ t('pf2e.crafting.degrees.failure') }}</th>
            <td colspan="3">{{ t('pf2e.crafting.failureText') }}</td>
          </tr>
          <tr data-degree="criticalFailure">
            <th scope="row">{{ t('pf2e.crafting.degrees.criticalFailure') }}</th>
            <td colspan="3">{{ t('pf2e.crafting.lost', { sum: money(costs.lost) }) }}</td>
          </tr>
        </tbody>
      </table>
    </template>
  </section>
</template>

<style scoped>
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 30px;
}

h3 {
  margin: 0;
  color: var(--dui-accent);
  font-family: var(--dui-font-heading);
  font-size: 1.05rem;
}

.inputs {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 96px 128px;
  align-items: end;
  gap: 8px;
}

.note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--dui-warning);
  font-size: 0.82rem;
}

.note.bar {
  color: var(--dui-danger);
}

.facts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
}

.facts > div {
  padding: 5px 8px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
}

dt {
  color: var(--dui-text-muted);
  font-size: 0.72rem;
}

dd {
  margin: 0;
  font-weight: 600;
}

dd small {
  color: var(--dui-text-muted);
  font-weight: 400;
}

.results {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.82rem;
}

.results th,
.results td {
  padding: 4px 8px;
  border-top: 1px solid var(--dui-divider);
  text-align: left;
}

.results thead th {
  border-top: 0;
  color: var(--dui-text-muted);
  font-size: 0.72rem;
  font-weight: 400;
}

.results tbody th {
  font-weight: 600;
}
</style>
