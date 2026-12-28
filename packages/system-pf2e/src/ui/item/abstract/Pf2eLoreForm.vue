<script setup lang="ts">
import { computed } from 'vue';
import { DuiNumberField, DuiSelect, useI18n } from '@delve/ui';
import { getProficiencyOptions } from '../../pf2eSheetHelpers.js';
import type { AbstractFormEmits, AbstractFormProps } from './abstractForm.js';

/** `lore-details.hbs`: the lore of a creature is a number, that of a character is a rank. */
const props = defineProps<AbstractFormProps>();
const emit = defineEmits<AbstractFormEmits>();
const { t } = useI18n();

const isOfCreature = computed(
  () => props.ctx.getWorldActors().find((it) => it.id === props.ctx.parentActorId)?.type === 'npc',
);
const ranks = computed(() => getProficiencyOptions(props.locale));
</script>

<template>
  <div class="pf2e-card" data-testid="pf2e-item-form-lore">
    <div class="pf2e-card-head">{{ t('pf2e.proficiency.lores') }}</div>
    <DuiNumberField
      v-if="isOfCreature"
      :model-value="Number(sys.mod ?? 0)"
      :label="t('pf2e.npc.skills.modifier')"
      :disabled="!ctx.editable"
      :min="-999"
      :max="999"
      size="sm"
      data-testid="pf2e-item-lore-mod"
      @update:model-value="$event !== null && emit('patch-system', { mod: $event })"
    />
    <DuiSelect
      v-else
      :model-value="Number(sys.proficient ?? 1)"
      :options="ranks"
      :label="t('pf2e.itemSheet.proficiency')"
      :disabled="!ctx.editable"
      size="sm"
      data-testid="pf2e-item-lore-rank"
      @update:model-value="emit('patch-system', { proficient: $event })"
    />
  </div>
</template>
