<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import { DuiButton, DuiCheckbox, DuiDialog, DuiNumberField, useI18n } from '@delve/ui';

/** Coins put into the purse or taken out of it (`add-coins-popup`, `remove-coins-popup`). */
const props = defineProps<{ mode: 'add' | 'remove' | null }>();
const emit = defineEmits<{ close: []; apply: [query: string] }>();
const { t } = useI18n();

const UNITS = ['pp', 'gp', 'sp', 'cp'] as const;
const amount = reactive<Record<(typeof UNITS)[number], number | null>>({
  pp: 0,
  gp: 0,
  sp: 0,
  cp: 0,
});
const byValue = ref(true);
watch(
  () => props.mode,
  () => {
    for (const unit of UNITS) amount[unit] = 0;
    byValue.value = true;
  },
);

function submit(): void {
  const query = new URLSearchParams(UNITS.map((unit) => [unit, String(amount[unit] ?? 0)]));
  if (props.mode === 'remove') query.set('byValue', String(byValue.value));
  emit('apply', `coins-${props.mode}:${query.toString()}`);
}
</script>

<template>
  <DuiDialog
    :open="mode !== null"
    :title="t(mode === 'remove' ? 'pf2e.gear.removeCoins' : 'pf2e.gear.addCoins')"
    size="sm"
    @close="emit('close')"
  >
    <form id="pf2e-coins-form" class="coins" @submit.prevent="submit">
      <DuiNumberField
        v-for="unit in UNITS"
        :key="unit"
        v-model="amount[unit]"
        :label="t(`pf2e.gear.coins.${unit}`)"
        :min="0"
        size="sm"
        :data-testid="`pf2e-coins-${unit}`"
      />
      <DuiCheckbox
        v-if="mode === 'remove'"
        v-model="byValue"
        class="wide"
        :label="t('pf2e.gear.byValue')"
      />
      <p v-if="mode === 'remove'" class="wide pf2e-muted">{{ t('pf2e.gear.byValueHint') }}</p>
    </form>
    <template #footer>
      <DuiButton variant="ghost" @click="emit('close')">{{ t('pf2e.common.cancel') }}</DuiButton>
      <DuiButton
        variant="primary"
        type="submit"
        form="pf2e-coins-form"
        data-testid="pf2e-coins-apply-btn"
      >
        {{ t(mode === 'remove' ? 'pf2e.gear.remove' : 'pf2e.gear.add') }}
      </DuiButton>
    </template>
  </DuiDialog>
</template>

<style scoped>
.coins {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.wide {
  grid-column: 1 / -1;
  margin: 0;
}
</style>
