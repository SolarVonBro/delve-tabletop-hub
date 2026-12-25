<script setup lang="ts">
import type { ActorDocument } from '@delve/shared';
import type { SheetContext } from '@delve/sdk';
import { useI18n } from '@delve/ui';
import type { SpecialResource } from '../../crafting/index.js';
import Pf2eDeltaInput from '../Pf2eDeltaInput.vue';
import { actOnSheet } from '../sheetRolls.js';

/** What the prepared formulas cost and what the character has (`resourceRow` of `crafting.hbs`). */
defineProps<{ ctx: SheetContext<ActorDocument>; resource: SpecialResource; cost: number }>();
const { t } = useI18n();
</script>

<template>
  <div class="resource" :data-resource="resource.slug" data-testid="pf2e-crafting-resource">
    <span :class="{ over: cost > resource.value }">
      {{ `${t('pf2e.crafting.totalCost')}: ${cost}` }}
    </span>
    <label>
      {{ `${resource.label}:` }}
      <Pf2eDeltaInput
        :value="resource.value"
        :max="resource.max"
        :label="resource.label"
        :disabled="!ctx.editable"
        @change="actOnSheet(ctx, `adjust-resource:${resource.slug}:${$event - resource.value}`)"
      />
      {{ `/ ${resource.max}` }}
    </label>
  </div>
</template>

<style scoped>
.resource {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 16px;
  padding: 4px 8px;
  border-radius: var(--dui-radius-sm);
  background: var(--dui-sunken);
  font-size: 0.84rem;
}

label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.over {
  color: var(--dui-danger);
}
</style>
