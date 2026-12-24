<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '@delve/ui';
import { unrecoverableHp } from '../actors/index.js';
import type { RuleElementSynthetics } from '../rules/elements/index.js';

/** Maximum HP of a sheet; an asterisk tells that a part of it cannot be healed for now. */
const props = defineProps<{ maxHp: number; synthetics?: RuleElementSynthetics }>();

const { t } = useI18n();
const lost = computed(() => unrecoverableHp(props.synthetics));
</script>

<template>
  <strong>
    {{ maxHp
    }}<span
      v-if="lost > 0"
      class="pf2e-unrecoverable"
      :title="t('pf2e.character.unrecoverableHp', { value: lost })"
      data-testid="pf2e-unrecoverable-hp"
      >*</span
    >
  </strong>
</template>

<style scoped>
.pf2e-unrecoverable {
  color: var(--dui-danger);
  cursor: help;
}
</style>
