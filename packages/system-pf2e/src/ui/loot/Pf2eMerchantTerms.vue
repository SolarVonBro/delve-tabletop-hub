<script setup lang="ts">
import { DuiNumberField, DuiSwitch, useI18n } from '@delve/ui';
import type { LootSystemData } from '../../schemas/index.js';

/** Terms of a merchant: at 100 % things cost what the rules say. */
type Terms = LootSystemData['merchant'];
const props = defineProps<{ terms: Terms }>();
const emit = defineEmits<{ change: [terms: Terms] }>();
const { t } = useI18n();

const RATES = [
  { key: 'buyMultiplier', label: 'pf2e.loot.buyPrice' },
  { key: 'sellMultiplier', label: 'pf2e.loot.sellPrice' },
] as const;
const SWITCHES = [
  { key: 'unlimitedStock', label: 'pf2e.loot.unlimitedStock' },
  { key: 'infiniteFunds', label: 'pf2e.loot.infiniteFunds' },
] as const;

const change = (patch: Partial<Terms>): void => emit('change', { ...props.terms, ...patch });
</script>

<template>
  <section data-testid="pf2e-merchant-terms">
    <h3>{{ t('pf2e.loot.merchantPricing') }}</h3>
    <div class="terms">
      <DuiNumberField
        v-for="{ key, label } in RATES"
        :key="key"
        :model-value="Math.round(terms[key] * 100)"
        :label="t(label)"
        :min="0"
        size="sm"
        :data-testid="`pf2e-merchant-${key}`"
        @update:model-value="$event !== null && change({ [key]: $event / 100 })"
      />
      <DuiSwitch
        v-for="{ key, label } in SWITCHES"
        :key="key"
        :model-value="terms[key]"
        :label="t(label)"
        :data-testid="`pf2e-merchant-${key}`"
        @update:model-value="change({ [key]: $event })"
      />
    </div>
  </section>
</template>

<style scoped src="../character/sidebar.css"></style>
<style scoped>
.terms {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}

.terms :deep(.dui-switch) {
  gap: 8px;
}
</style>
