<script setup lang="ts">
import { computed } from 'vue';
import { DuiCheckbox, useI18n } from '@delve/ui';
import type { AbstractFormEmits, AbstractFormProps } from './abstractForm.js';
import Pf2eActivation from './Pf2eActivation.vue';
import Pf2eSelfEffect from './Pf2eSelfEffect.vue';
import { useFormDrop } from './useFormDrop.js';

/** `action-details.hbs` */
const props = defineProps<AbstractFormProps>();
const emit = defineEmits<AbstractFormEmits>();
const { t } = useI18n();

const isPassive = computed(() => props.sys.actionType === 'passive');
const { over, dropping } = useFormDrop(props.ctx, (item, uuid) => {
  if (item.type !== 'effect' || isPassive.value) return false;
  emit('patch-system', { selfEffect: { uuid, name: item.name } });
  return true;
});
</script>

<template>
  <div class="pf2e-form" data-testid="pf2e-item-form-action" v-on="dropping">
    <div class="pf2e-card">
      <div class="pf2e-card-head">{{ t('pf2e.item.actionProperties') }}</div>
      <Pf2eActivation
        :sys="sys"
        :editable="ctx.editable"
        @patch-system="emit('patch-system', $event)"
      />
      <DuiCheckbox
        :model-value="sys.deathNote === true"
        :label="t('pf2e.itemSheet.deathNote')"
        :title="t('pf2e.itemSheet.deathNoteHint')"
        :disabled="!ctx.editable"
        data-testid="pf2e-item-death-note"
        @update:model-value="emit('patch-system', { deathNote: $event })"
      />
    </div>
    <Pf2eSelfEffect
      v-if="!isPassive"
      :ctx="ctx"
      :sys="sys"
      :locale="locale"
      :over="over"
      @remove="emit('patch-system', { selfEffect: null })"
    />
  </div>
</template>
