<script setup lang="ts">
import { DuiIconButton, useI18n } from '@delve/ui';
import Pf2eDeltaInput from '../Pf2eDeltaInput.vue';

/** `- 4 +` of a formula: one step is the number of pieces the price is for; a number may be typed. */
defineProps<{ value: number; name: string; min?: number; disabled?: boolean }>();
const emit = defineEmits<{ step: [change: 'increase' | 'decrease']; set: [value: number] }>();
const { t } = useI18n();
</script>

<template>
  <span class="stepper">
    <DuiIconButton
      icon="minus"
      size="sm"
      :label="t('pf2e.crafting.decrease')"
      :disabled="disabled"
      data-testid="pf2e-craft-decrease"
      @click="emit('step', 'decrease')"
    />
    <Pf2eDeltaInput
      :value="value"
      :min="min ?? 0"
      :max="9999"
      :label="`${t('pf2e.crafting.quantity')}: ${name}`"
      :disabled="disabled"
      data-testid="pf2e-craft-quantity"
      @change="emit('set', $event)"
    />
    <DuiIconButton
      icon="plus"
      size="sm"
      :label="t('pf2e.crafting.increase')"
      :disabled="disabled"
      data-testid="pf2e-craft-increase"
      @click="emit('step', 'increase')"
    />
  </span>
</template>

<style scoped>
.stepper {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 1px;
}

.stepper :deep(input) {
  width: 36px;
  text-align: center;
}
</style>
