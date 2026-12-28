<script setup lang="ts">
import { vTooltip, useI18n } from '@delve/ui';

/** Strike with its multiple attack penalties, damage and critical damage (`attackDamage` of `strike.hbs`). */
defineProps<{
  attacks: readonly string[];
  /** Breakdown of the attack roll. */
  hint?: string;
  damage: string;
  /** The button tells the damage itself instead of its name: that of a creature has nothing to explain. */
  formula?: boolean;
  critical: string;
  /** Tells the rows of one weapon apart in tests. */
  testId: string;
  /** Attack roll cannot be made (for example, the last bomb is spent). */
  disabled?: boolean;
  /** Read-only preview: every game action is blocked. */
  readonly?: boolean;
}>();
const emit = defineEmits<{
  attack: [step: number, ev: MouseEvent];
  damage: [critical: boolean, ev: MouseEvent];
}>();
const { t } = useI18n();
</script>

<template>
  <div class="attack-buttons">
    <button
      v-for="(label, step) in attacks"
      :key="step"
      v-tooltip="step === 0 ? hint : undefined"
      type="button"
      class="pf2e-roll-btn"
      :class="{ primary: step === 0, blocked: disabled || readonly }"
      :disabled="disabled || readonly"
      :data-testid="`${testId}-roll-${step + 1}`"
      @click="emit('attack', step, $event)"
    >
      {{ step === 0 ? `${t('pf2e.common.strike')} ${label}` : label }}
    </button>
    <button
      v-tooltip="formula ? t('pf2e.common.damage') : damage"
      type="button"
      class="pf2e-roll-btn harm"
      :class="{ blocked: readonly }"
      :disabled="readonly"
      :data-testid="`${testId}-damage`"
      @click="emit('damage', false, $event)"
    >
      {{ formula ? damage : t('pf2e.common.damage') }}
    </button>
    <button
      v-tooltip="critical"
      type="button"
      class="pf2e-roll-btn harm"
      :class="{ blocked: readonly }"
      :disabled="readonly"
      :data-testid="`${testId}-critical`"
      @click="emit('damage', true, $event)"
    >
      {{ t('pf2e.common.crit') }}
    </button>
    <slot />
  </div>
</template>

<style scoped>
.attack-buttons {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.harm {
  color: var(--dui-danger);
}
</style>
